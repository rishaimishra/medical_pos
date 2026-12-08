import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { logPlatformAudit } from "@/lib/audit";
import { escapeHtml, sendEmail } from "@/lib/email";
import {
  invalidateStoreEntitlements,
  invalidateSupplierEntitlements,
} from "@/lib/entitlements";
import {
  calculateSaasTaxFromInclusiveTotal,
  calculateSaasTaxFromSubtotal,
  computeSubscriptionPeriodEnd,
  generateNextSubscriptionInvoiceNo,
  generateNextSupplierSubscriptionInvoiceNo,
  resolveEffectiveRazorpayCredentials,
  verifyRazorpayWebhookSignature,
} from "@/lib/razorpay";

/**
 * MODULE 3.5.3: Idempotent Razorpay Webhook Processor (`POST /api/webhooks/razorpay`)
 * - Validates `x-razorpay-signature` via timing-safe HMAC-SHA256 on exact raw body text
 * - Protects against duplicate delivery using `RazorpayWebhookEvent.eventId`
 * - Handles subscription activation, recurring renewal charges, payment failures (7d grace),
 *   halt/cancellation, and refunds inside atomic transactions
 */
export async function POST(req: NextRequest) {
  let rawBody = "";
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json({ success: false, message: "Unreadable request body" }, { status: 400 });
  }

  const effectiveCreds = await resolveEffectiveRazorpayCredentials();
  const signatureHeader = req.headers.get("x-razorpay-signature");
  if (!verifyRazorpayWebhookSignature(rawBody, signatureHeader, effectiveCreds.webhookSecret)) {
    return NextResponse.json(
      { success: false, message: "Invalid Razorpay webhook signature." },
      { status: 401 }
    );
  }

  let payload: any = {};
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ success: false, message: "Malformed webhook JSON payload." }, { status: 400 });
  }

  const headerEventId = req.headers.get("x-razorpay-event-id")?.trim();
  const fallbackHash = crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 32);
  const eventId = headerEventId || payload?.id || `rzp_evt_${fallbackHash}`;
  const eventType = String(payload?.event || "unknown");

  try {
    // 1. Strict Replay Protection Check
    const existingEvent = await prisma.razorpayWebhookEvent.findUnique({
      where: { eventId },
    });
    if (existingEvent?.processed) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        eventId,
        eventType,
        message: "Event already processed idempotently.",
      });
    }

    await prisma.razorpayWebhookEvent.upsert({
      where: { eventId },
      update: {
        eventType,
        payloadJson: rawBody,
        signatureVerified: true,
      },
      create: {
        eventId,
        eventType,
        payloadJson: rawBody,
        signatureVerified: true,
        processed: false,
      },
    });

    const subEntity = payload?.payload?.subscription?.entity || null;
    const payEntity = payload?.payload?.payment?.entity || null;
    const invEntity = payload?.payload?.invoice?.entity || null;
    const refEntity = payload?.payload?.refund?.entity || null;
    const dispEntity = payload?.payload?.dispute?.entity || null;

    const rzpSubId: string | null =
      subEntity?.id || payEntity?.subscription_id || invEntity?.subscription_id || null;
    const rzpPayId: string | null =
      payEntity?.id || refEntity?.payment_id || dispEntity?.payment_id || null;
    const rzpOrderId: string | null = payEntity?.order_id || invEntity?.order_id || null;

    const notesAccountType = String(
      subEntity?.notes?.accountType || payEntity?.notes?.accountType || ""
    ).toLowerCase();
    const notesSupplierAccountId = parseInt(
      String(subEntity?.notes?.supplierAccountId || payEntity?.notes?.supplierAccountId || ""),
      10
    );
    const notesStoreId = parseInt(
      String(subEntity?.notes?.storeId || payEntity?.notes?.storeId || ""),
      10
    );
    const notesPlanId = parseInt(
      String(subEntity?.notes?.planId || payEntity?.notes?.planId || ""),
      10
    );

    let affectedStoreId: number | null = !isNaN(notesStoreId) ? notesStoreId : null;
    let affectedSupplierAccountId: number | null = !isNaN(notesSupplierAccountId)
      ? notesSupplierAccountId
      : null;
    let notifyRetryEmailStoreId: number | null = null;
    let notifyRetryEmailSupplierAccountId: number | null = null;
    let failureReasonText = "";

    // Check if event belongs to a Supplier Subscription / Payment
    const matchedSupSub = rzpSubId
      ? await prisma.supplierSubscription.findUnique({
          where: { razorpaySubscriptionId: rzpSubId },
          select: { id: true, supplierAccountId: true },
        })
      : null;
    const matchedSupPay =
      !matchedSupSub && (rzpPayId || rzpOrderId)
        ? await prisma.supplierSubscriptionPayment.findFirst({
            where: rzpPayId
              ? { razorpayPaymentId: rzpPayId }
              : { razorpayOrderId: rzpOrderId! },
            select: { id: true, supplierAccountId: true },
          })
        : null;

    const matchedStorePay =
      !matchedSupSub && !matchedSupPay && !affectedStoreId && (rzpPayId || rzpOrderId)
        ? await prisma.subscriptionPayment.findFirst({
            where: rzpPayId
              ? { razorpayPaymentId: rzpPayId }
              : { razorpayOrderId: rzpOrderId! },
            select: { id: true, storeId: true },
          })
        : null;
    if (matchedStorePay && !affectedStoreId) {
      affectedStoreId = matchedStorePay.storeId;
    }

    const isSupplierEvent =
      notesAccountType === "supplier" ||
      Boolean(affectedSupplierAccountId) ||
      Boolean(matchedSupSub) ||
      Boolean(matchedSupPay);

    if (isSupplierEvent) {
      await runInTransaction(async (tx) => {
        const cfg = await tx.platformConfig.findFirst({ orderBy: { id: "asc" } });
        const graceDays = cfg?.gracePeriodDays || 7;

        let localSupSub = rzpSubId
          ? await tx.supplierSubscription.findUnique({
              where: { razorpaySubscriptionId: rzpSubId },
              include: { plan: true },
            })
          : null;

        if (!localSupSub && affectedSupplierAccountId) {
          localSupSub = await tx.supplierSubscription.findFirst({
            where: { supplierAccountId: affectedSupplierAccountId },
            orderBy: { id: "desc" },
            include: { plan: true },
          });
        }

        if (localSupSub && !affectedSupplierAccountId) {
          affectedSupplierAccountId = localSupSub.supplierAccountId;
        } else if (matchedSupPay && !affectedSupplierAccountId) {
          affectedSupplierAccountId = matchedSupPay.supplierAccountId;
        }

        const now = new Date();

        if (eventType === "subscription.authenticated" || eventType === "subscription.activated") {
          if (!localSupSub && affectedSupplierAccountId && !isNaN(notesPlanId)) {
            const plan = await tx.subscriptionPlan.findUnique({ where: { id: notesPlanId } });
            if (plan) {
              const end = computeSubscriptionPeriodEnd(now, plan.billingCycle, plan.intervalCount);
              localSupSub = await tx.supplierSubscription.create({
                data: {
                  supplierAccountId: affectedSupplierAccountId,
                  planId: plan.id,
                  status: "active",
                  billingMode: "razorpay_subscription",
                  razorpaySubscriptionId: rzpSubId,
                  razorpayCustomerId: subEntity?.customer_id || null,
                  currentPeriodStart: now,
                  currentPeriodEnd: end,
                  autoRenew: true,
                },
                include: { plan: true },
              });
            }
          } else if (localSupSub) {
            localSupSub = await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: {
                status: "active",
                graceEndsAt: null,
                cancelledAt: null,
                cancelAtPeriodEnd: false,
                ...(rzpSubId && !localSupSub.razorpaySubscriptionId
                  ? { razorpaySubscriptionId: rzpSubId }
                  : {}),
              },
              include: { plan: true },
            });
          }

          if (localSupSub) {
            await tx.supplierSubscription.updateMany({
              where: {
                supplierAccountId: localSupSub.supplierAccountId,
                id: { not: localSupSub.id },
                status: { in: ["active", "trialing", "grace_period"] },
              },
              data: { status: "expired", autoRenew: false },
            });
          }

          if (affectedSupplierAccountId) {
            const acc = await tx.supplierAccount.findUnique({
              where: { id: affectedSupplierAccountId },
              select: { accountStatus: true },
            });
            if (acc && acc.accountStatus !== "suspended" && acc.accountStatus !== "archived") {
              await tx.supplierAccount.update({
                where: { id: affectedSupplierAccountId },
                data: { accountStatus: "active", suspensionReason: null, suspendedAt: null },
              });
            }
          }
        } else if (eventType === "subscription.charged" || eventType === "invoice.paid") {
          let targetPlan = localSupSub?.plan || null;
          if (!targetPlan && !isNaN(notesPlanId)) {
            targetPlan = await tx.subscriptionPlan.findUnique({ where: { id: notesPlanId } });
          }

          if (localSupSub && targetPlan) {
            const anchor = localSupSub.currentPeriodEnd > now ? localSupSub.currentPeriodEnd : now;
            const nextEnd = subEntity?.current_end
              ? new Date(Number(subEntity.current_end) * 1000)
              : computeSubscriptionPeriodEnd(anchor, targetPlan.billingCycle, targetPlan.intervalCount);

            localSupSub = await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: {
                status: "active",
                currentPeriodStart: now,
                currentPeriodEnd: nextEnd,
                graceEndsAt: null,
                ...(rzpSubId && !localSupSub.razorpaySubscriptionId
                  ? { razorpaySubscriptionId: rzpSubId }
                  : {}),
              },
              include: { plan: true },
            });

            await tx.supplierSubscription.updateMany({
              where: {
                supplierAccountId: localSupSub.supplierAccountId,
                id: { not: localSupSub.id },
                status: { in: ["active", "trialing", "grace_period"] },
              },
              data: { status: "expired", autoRenew: false },
            });

            const acc = await tx.supplierAccount.findUnique({
              where: { id: localSupSub.supplierAccountId },
              select: { accountStatus: true },
            });
            if (acc && acc.accountStatus !== "suspended" && acc.accountStatus !== "archived") {
              await tx.supplierAccount.update({
                where: { id: localSupSub.supplierAccountId },
                data: { accountStatus: "active", suspensionReason: null, suspendedAt: null },
              });
            }
          }

          if (rzpPayId && (localSupSub || (affectedSupplierAccountId && targetPlan))) {
            const existingPay = await tx.supplierSubscriptionPayment.findUnique({
              where: { razorpayPaymentId: rzpPayId },
            });
            if (!existingPay) {
              const targetAccId = localSupSub?.supplierAccountId || affectedSupplierAccountId!;
              const resolvedPlan = targetPlan!;
              const basePlanPrice = Number(resolvedPlan.priceInr);
              const paidInr = payEntity?.amount
                ? Number(payEntity.amount) / 100
                : Math.round(basePlanPrice * 1.18 * 100) / 100;
              const tax =
                Math.abs(paidInr - basePlanPrice) < 0.5
                  ? calculateSaasTaxFromSubtotal(basePlanPrice, 18)
                  : calculateSaasTaxFromInclusiveTotal(paidInr, 18);
              const invoiceNo = await generateNextSupplierSubscriptionInvoiceNo(tx);

              await tx.supplierSubscriptionPayment.create({
                data: {
                  subscriptionId: localSupSub?.id || null,
                  supplierAccountId: targetAccId,
                  planId: resolvedPlan.id,
                  invoiceNo,
                  amountSubtotal: tax.amountSubtotal,
                  gstPercent: tax.gstPercent,
                  gstAmount: tax.gstAmount,
                  totalAmount: tax.totalAmount,
                  currency: "INR",
                  paymentType: localSupSub ? "renewal" : "initial",
                  status: "captured",
                  razorpayOrderId: rzpOrderId,
                  razorpayPaymentId: rzpPayId,
                  razorpaySubscriptionId: rzpSubId,
                  razorpaySignatureVerified: true,
                  paymentMethod: payEntity?.method || "razorpay",
                  paidAt: now,
                },
              });
            } else if (existingPay.status !== "captured") {
              await tx.supplierSubscriptionPayment.update({
                where: { id: existingPay.id },
                data: { status: "captured", paidAt: now, razorpaySignatureVerified: true },
              });
            }
          }
        } else if (eventType === "payment.captured" || eventType === "order.paid") {
          const orderPay = rzpOrderId
            ? await tx.supplierSubscriptionPayment.findFirst({
                where: { razorpayOrderId: rzpOrderId },
                include: { plan: true },
              })
            : null;
          const targetAccId = orderPay?.supplierAccountId || affectedSupplierAccountId;
          const resolvedPlanId = orderPay?.planId || (!isNaN(notesPlanId) ? notesPlanId : null);
          const resolvedPlan =
            orderPay?.plan ||
            (resolvedPlanId ? await tx.subscriptionPlan.findUnique({ where: { id: resolvedPlanId } }) : null);

          if (targetAccId && resolvedPlan) {
            const alreadyCaptured = rzpPayId
              ? await tx.supplierSubscriptionPayment.findUnique({ where: { razorpayPaymentId: rzpPayId } })
              : null;

            if (!alreadyCaptured || alreadyCaptured.status !== "captured") {
              const end = computeSubscriptionPeriodEnd(
                now,
                resolvedPlan.billingCycle,
                resolvedPlan.intervalCount
              );
              const sub = await tx.supplierSubscription.create({
                data: {
                  supplierAccountId: targetAccId,
                  planId: resolvedPlan.id,
                  status: "active",
                  billingMode: "razorpay_order",
                  currentPeriodStart: now,
                  currentPeriodEnd: end,
                  autoRenew: false,
                },
              });

              await tx.supplierSubscription.updateMany({
                where: {
                  supplierAccountId: targetAccId,
                  id: { not: sub.id },
                  status: { in: ["active", "trialing", "grace_period"] },
                },
                data: { status: "expired", autoRenew: false },
              });

              const acc = await tx.supplierAccount.findUnique({
                where: { id: targetAccId },
                select: { accountStatus: true },
              });
              if (acc && acc.accountStatus !== "suspended" && acc.accountStatus !== "archived") {
                await tx.supplierAccount.update({
                  where: { id: targetAccId },
                  data: {
                    accountStatus: "active",
                    suspensionReason: null,
                    suspendedAt: null,
                    ...(resolvedPlan.code === "SUPPLIER_PREMIUM" ? { isVerifiedDirectory: true } : {}),
                  },
                });
              }

              if (orderPay) {
                await tx.supplierSubscriptionPayment.update({
                  where: { id: orderPay.id },
                  data: {
                    subscriptionId: sub.id,
                    status: "captured",
                    razorpayPaymentId: rzpPayId,
                    razorpaySignatureVerified: true,
                    paymentMethod: payEntity?.method || "razorpay",
                    paidAt: now,
                  },
                });
              } else if (rzpPayId) {
                const paidInr = payEntity?.amount
                  ? Number(payEntity.amount) / 100
                  : Math.round(Number(resolvedPlan.priceInr) * 1.18 * 100) / 100;
                const tax = calculateSaasTaxFromInclusiveTotal(paidInr, 18);
                const invoiceNo = await generateNextSupplierSubscriptionInvoiceNo(tx);
                await tx.supplierSubscriptionPayment.create({
                  data: {
                    subscriptionId: sub.id,
                    supplierAccountId: targetAccId,
                    planId: resolvedPlan.id,
                    invoiceNo,
                    amountSubtotal: tax.amountSubtotal,
                    gstPercent: tax.gstPercent,
                    gstAmount: tax.gstAmount,
                    totalAmount: tax.totalAmount,
                    currency: "INR",
                    paymentType: "initial",
                    status: "captured",
                    razorpayOrderId: rzpOrderId,
                    razorpayPaymentId: rzpPayId,
                    razorpaySignatureVerified: true,
                    paymentMethod: payEntity?.method || "razorpay",
                    paidAt: now,
                  },
                });
              }
            }
          }
        } else if (eventType === "subscription.pending" || eventType === "payment.failed") {
          const graceUntil = new Date(now.getTime() + graceDays * 24 * 60 * 60 * 1000);
          failureReasonText =
            payEntity?.error_description || payEntity?.error_reason || "Subscription renewal charge failed";

          if (localSupSub) {
            await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: { status: "grace_period", graceEndsAt: graceUntil },
            });
            const acc = await tx.supplierAccount.findUnique({
              where: { id: localSupSub.supplierAccountId },
              select: { accountStatus: true },
            });
            if (acc && acc.accountStatus !== "suspended" && acc.accountStatus !== "archived") {
              await tx.supplierAccount.update({
                where: { id: localSupSub.supplierAccountId },
                data: { accountStatus: "grace_period" },
              });
            }
            notifyRetryEmailSupplierAccountId = localSupSub.supplierAccountId;
          } else if (affectedSupplierAccountId) {
            const acc = await tx.supplierAccount.findUnique({
              where: { id: affectedSupplierAccountId },
              select: { accountStatus: true },
            });
            if (acc && acc.accountStatus !== "suspended" && acc.accountStatus !== "archived") {
              await tx.supplierAccount.update({
                where: { id: affectedSupplierAccountId },
                data: { accountStatus: "grace_period" },
              });
            }
            notifyRetryEmailSupplierAccountId = affectedSupplierAccountId;
          }

          if (rzpPayId && (localSupSub || (affectedSupplierAccountId && !isNaN(notesPlanId)))) {
            const targetAccId = localSupSub?.supplierAccountId || affectedSupplierAccountId!;
            const targetPlanId = localSupSub?.planId || notesPlanId;
            const existingPay = await tx.supplierSubscriptionPayment.findUnique({
              where: { razorpayPaymentId: rzpPayId },
            });
            if (!existingPay) {
              const invoiceNo = await generateNextSupplierSubscriptionInvoiceNo(tx);
              const totalFail = payEntity?.amount ? Number(payEntity.amount) / 100 : 0;
              const tax = calculateSaasTaxFromInclusiveTotal(totalFail, 18);
              await tx.supplierSubscriptionPayment.create({
                data: {
                  subscriptionId: localSupSub?.id || null,
                  supplierAccountId: targetAccId,
                  planId: targetPlanId,
                  invoiceNo,
                  amountSubtotal: tax.amountSubtotal,
                  gstPercent: tax.gstPercent,
                  gstAmount: tax.gstAmount,
                  totalAmount: tax.totalAmount,
                  currency: "INR",
                  paymentType: "renewal",
                  status: "failed",
                  razorpayOrderId: rzpOrderId,
                  razorpayPaymentId: rzpPayId,
                  razorpaySubscriptionId: rzpSubId,
                  failureReason: failureReasonText,
                },
              });
            } else {
              await tx.supplierSubscriptionPayment.update({
                where: { id: existingPay.id },
                data: { status: "failed", failureReason: failureReasonText },
              });
            }
          }
        } else if (eventType === "subscription.paused") {
          const graceUntil = new Date(now.getTime() + graceDays * 24 * 60 * 60 * 1000);
          if (localSupSub) {
            await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: { status: "grace_period", autoRenew: false, graceEndsAt: graceUntil },
            });
            const acc = await tx.supplierAccount.findUnique({
              where: { id: localSupSub.supplierAccountId },
              select: { accountStatus: true },
            });
            if (acc && acc.accountStatus !== "suspended" && acc.accountStatus !== "archived") {
              await tx.supplierAccount.update({
                where: { id: localSupSub.supplierAccountId },
                data: { accountStatus: "grace_period" },
              });
            }
          }
        } else if (eventType === "subscription.resumed") {
          if (localSupSub) {
            await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: { status: "active", autoRenew: true, graceEndsAt: null, cancelAtPeriodEnd: false },
            });
            const acc = await tx.supplierAccount.findUnique({
              where: { id: localSupSub.supplierAccountId },
              select: { accountStatus: true },
            });
            if (acc && acc.accountStatus !== "suspended" && acc.accountStatus !== "archived") {
              await tx.supplierAccount.update({
                where: { id: localSupSub.supplierAccountId },
                data: { accountStatus: "active", suspensionReason: null, suspendedAt: null },
              });
            }
          }
        } else if (eventType === "subscription.completed") {
          if (localSupSub) {
            await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: { autoRenew: false, cancelAtPeriodEnd: true },
            });
          }
        } else if (eventType === "subscription.halted" || eventType === "subscription.cancelled") {
          const nextStatus = eventType === "subscription.halted" ? "suspended" : "cancelled";
          if (localSupSub) {
            await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: { status: nextStatus, cancelledAt: now, autoRenew: false },
            });
          }
        } else if (eventType === "refund.processed" || eventType === "payment.dispute.lost") {
          const targetPaymentId = refEntity?.payment_id || dispEntity?.payment_id || rzpPayId;
          if (targetPaymentId) {
            await tx.supplierSubscriptionPayment.updateMany({
              where: { razorpayPaymentId: targetPaymentId },
              data: {
                status: "refunded",
                ...(eventType === "payment.dispute.lost"
                  ? { failureReason: "Payment dispute / chargeback lost" }
                  : {}),
              },
            });
          }
          if (eventType === "payment.dispute.lost" && localSupSub) {
            await tx.supplierSubscription.update({
              where: { id: localSupSub.id },
              data: { status: "grace_period", autoRenew: false },
            });
          }
        }

        await tx.razorpayWebhookEvent.update({
          where: { eventId },
          data: { processed: true, processedAt: new Date(), errorMessage: null },
        });
      });

      if (affectedSupplierAccountId) {
        invalidateSupplierEntitlements(affectedSupplierAccountId);
      }

      await logPlatformAudit({
        action: `SUPPLIER_RAZORPAY_WEBHOOK_${eventType.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}`,
        entity: "razorpay_webhook_events",
        details: { eventId, eventType, affectedSupplierAccountId, rzpSubId, rzpPayId },
      });

      if (notifyRetryEmailSupplierAccountId) {
        const acc = await prisma.supplierAccount.findUnique({
          where: { id: notifyRetryEmailSupplierAccountId },
          select: { companyName: true, email: true },
        });
        if (acc?.email) {
          sendEmail({
            to: acc.email,
            subject: `[Action Required] Distributor Plan Payment Failed — 7-Day Grace Period (${acc.companyName})`,
            html: `<p>Your distributor subscription payment failed (${escapeHtml(
              failureReasonText
            )}).</p><p>You have a <strong>7-day grace period</strong>. Please update your payment at <strong>/supplier/billing</strong>.</p>`,
            text: `Your distributor plan payment failed (${failureReasonText}). Update payment at /supplier/billing.`,
          }).catch(() => {});
        }
      }

      return NextResponse.json({
        success: true,
        eventId,
        eventType,
        scope: "supplier",
        processed: true,
      });
    }

    await runInTransaction(async (tx) => {
      const cfg = await tx.platformConfig.findFirst({ orderBy: { id: "asc" } });
      const graceDays = cfg?.gracePeriodDays || 7;

      let localSub = rzpSubId
        ? await tx.storeSubscription.findUnique({
            where: { razorpaySubscriptionId: rzpSubId },
            include: { plan: true },
          })
        : null;

      if (!localSub && affectedStoreId) {
        localSub = await tx.storeSubscription.findFirst({
          where: { storeId: affectedStoreId },
          orderBy: { id: "desc" },
          include: { plan: true },
        });
      }

      if (localSub && !affectedStoreId) {
        affectedStoreId = localSub.storeId;
      }

      const now = new Date();

      if (eventType === "subscription.authenticated" || eventType === "subscription.activated") {
        if (!localSub && affectedStoreId && !isNaN(notesPlanId)) {
          const plan = await tx.subscriptionPlan.findUnique({ where: { id: notesPlanId } });
          if (plan) {
            const end = computeSubscriptionPeriodEnd(now, plan.billingCycle, plan.intervalCount);
            localSub = await tx.storeSubscription.create({
              data: {
                storeId: affectedStoreId,
                planId: plan.id,
                status: "active",
                billingMode: "razorpay_subscription",
                razorpaySubscriptionId: rzpSubId,
                razorpayCustomerId: subEntity?.customer_id || null,
                currentPeriodStart: now,
                currentPeriodEnd: end,
                autoRenew: true,
              },
              include: { plan: true },
            });
          }
        } else if (localSub) {
          localSub = await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: {
              status: "active",
              graceEndsAt: null,
              cancelledAt: null,
              cancelAtPeriodEnd: false,
              ...(rzpSubId && !localSub.razorpaySubscriptionId ? { razorpaySubscriptionId: rzpSubId } : {}),
            },
            include: { plan: true },
          });
        }

        if (localSub) {
          await tx.storeSubscription.updateMany({
            where: {
              storeId: localSub.storeId,
              id: { not: localSub.id },
              status: { in: ["active", "trialing", "grace_period"] },
            },
            data: { status: "expired", autoRenew: false },
          });
        }

        if (affectedStoreId) {
          const st = await tx.settings.findUnique({ where: { id: affectedStoreId }, select: { storeStatus: true } });
          if (st && st.storeStatus !== "suspended" && st.storeStatus !== "archived") {
            await tx.settings.update({
              where: { id: affectedStoreId },
              data: { storeStatus: "active", suspensionReason: null, suspendedAt: null },
            });
          }
        }
      } else if (eventType === "subscription.charged" || eventType === "invoice.paid") {
        let targetPlan = localSub?.plan || null;
        if (!targetPlan && !isNaN(notesPlanId)) {
          targetPlan = await tx.subscriptionPlan.findUnique({ where: { id: notesPlanId } });
        }

        if (localSub && targetPlan) {
          const anchor = localSub.currentPeriodEnd > now ? localSub.currentPeriodEnd : now;
          const nextEnd = subEntity?.current_end
            ? new Date(Number(subEntity.current_end) * 1000)
            : computeSubscriptionPeriodEnd(anchor, targetPlan.billingCycle, targetPlan.intervalCount);

          localSub = await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: {
              status: "active",
              currentPeriodStart: now,
              currentPeriodEnd: nextEnd,
              graceEndsAt: null,
              ...(rzpSubId && !localSub.razorpaySubscriptionId ? { razorpaySubscriptionId: rzpSubId } : {}),
            },
            include: { plan: true },
          });

          await tx.storeSubscription.updateMany({
            where: {
              storeId: localSub.storeId,
              id: { not: localSub.id },
              status: { in: ["active", "trialing", "grace_period"] },
            },
            data: { status: "expired", autoRenew: false },
          });

          const st = await tx.settings.findUnique({ where: { id: localSub.storeId }, select: { storeStatus: true } });
          if (st && st.storeStatus !== "suspended" && st.storeStatus !== "archived") {
            await tx.settings.update({
              where: { id: localSub.storeId },
              data: { storeStatus: "active", suspensionReason: null, suspendedAt: null },
            });
          }
        }

        if (rzpPayId && (localSub || (affectedStoreId && targetPlan))) {
          const existingPay = await tx.subscriptionPayment.findUnique({
            where: { razorpayPaymentId: rzpPayId },
          });
          if (!existingPay) {
            const targetStoreId = localSub?.storeId || affectedStoreId!;
            const resolvedPlan = targetPlan!;
            const basePlanPrice = Number(resolvedPlan.priceInr);
            const paidInr = payEntity?.amount
              ? Number(payEntity.amount) / 100
              : Math.round(basePlanPrice * 1.18 * 100) / 100;
            const tax =
              Math.abs(paidInr - basePlanPrice) < 0.5
                ? calculateSaasTaxFromSubtotal(basePlanPrice, 18)
                : calculateSaasTaxFromInclusiveTotal(paidInr, 18);
            const invoiceNo = await generateNextSubscriptionInvoiceNo(tx);

            await tx.subscriptionPayment.create({
              data: {
                subscriptionId: localSub?.id || null,
                storeId: targetStoreId,
                planId: resolvedPlan.id,
                invoiceNo,
                amountSubtotal: tax.amountSubtotal,
                gstPercent: tax.gstPercent,
                gstAmount: tax.gstAmount,
                totalAmount: tax.totalAmount,
                currency: "INR",
                paymentType: localSub ? "renewal" : "initial",
                status: "captured",
                razorpayOrderId: rzpOrderId,
                razorpayPaymentId: rzpPayId,
                razorpaySubscriptionId: rzpSubId,
                razorpaySignatureVerified: true,
                paymentMethod: payEntity?.method || "razorpay",
                paidAt: now,
              },
            });
          } else if (existingPay.status !== "captured") {
            await tx.subscriptionPayment.update({
              where: { id: existingPay.id },
              data: { status: "captured", paidAt: now, razorpaySignatureVerified: true },
            });
          }
        }
      } else if (eventType === "payment.captured" || eventType === "order.paid") {
        const orderPay = rzpOrderId
          ? await tx.subscriptionPayment.findFirst({
              where: { razorpayOrderId: rzpOrderId },
              include: { plan: true },
            })
          : null;
        const targetStoreId = orderPay?.storeId || affectedStoreId;
        const resolvedPlanId = orderPay?.planId || (!isNaN(notesPlanId) ? notesPlanId : null);
        const resolvedPlan =
          orderPay?.plan ||
          (resolvedPlanId ? await tx.subscriptionPlan.findUnique({ where: { id: resolvedPlanId } }) : null);

        if (targetStoreId && resolvedPlan) {
          const alreadyCaptured = rzpPayId
            ? await tx.subscriptionPayment.findUnique({ where: { razorpayPaymentId: rzpPayId } })
            : null;
          if (!alreadyCaptured || alreadyCaptured.status !== "captured") {
            const end = computeSubscriptionPeriodEnd(now, resolvedPlan.billingCycle, resolvedPlan.intervalCount);
            const sub = await tx.storeSubscription.create({
              data: {
                storeId: targetStoreId,
                planId: resolvedPlan.id,
                status: "active",
                billingMode: "razorpay_order",
                currentPeriodStart: now,
                currentPeriodEnd: end,
                autoRenew: false,
              },
            });
            await tx.storeSubscription.updateMany({
              where: {
                storeId: targetStoreId,
                id: { not: sub.id },
                status: { in: ["active", "trialing", "grace_period"] },
              },
              data: { status: "expired", autoRenew: false },
            });
            const st = await tx.settings.findUnique({ where: { id: targetStoreId }, select: { storeStatus: true } });
            if (st && st.storeStatus !== "suspended" && st.storeStatus !== "archived") {
              await tx.settings.update({
                where: { id: targetStoreId },
                data: { storeStatus: "active", suspensionReason: null, suspendedAt: null },
              });
            }
            if (orderPay) {
              await tx.subscriptionPayment.update({
                where: { id: orderPay.id },
                data: {
                  subscriptionId: sub.id,
                  status: "captured",
                  razorpayPaymentId: rzpPayId,
                  razorpaySignatureVerified: true,
                  paymentMethod: payEntity?.method || "razorpay",
                  paidAt: now,
                },
              });
            } else if (rzpPayId) {
              const paidInr = payEntity?.amount
                ? Number(payEntity.amount) / 100
                : Math.round(Number(resolvedPlan.priceInr) * 1.18 * 100) / 100;
              const tax = calculateSaasTaxFromInclusiveTotal(paidInr, 18);
              const invoiceNo = await generateNextSubscriptionInvoiceNo(tx);
              await tx.subscriptionPayment.create({
                data: {
                  subscriptionId: sub.id,
                  storeId: targetStoreId,
                  planId: resolvedPlan.id,
                  invoiceNo,
                  amountSubtotal: tax.amountSubtotal,
                  gstPercent: tax.gstPercent,
                  gstAmount: tax.gstAmount,
                  totalAmount: tax.totalAmount,
                  currency: "INR",
                  paymentType: "initial",
                  status: "captured",
                  razorpayOrderId: rzpOrderId,
                  razorpayPaymentId: rzpPayId,
                  razorpaySignatureVerified: true,
                  paymentMethod: payEntity?.method || "razorpay",
                  paidAt: now,
                },
              });
            }
          }
        }
      } else if (eventType === "subscription.paused") {
        const graceUntil = new Date(now.getTime() + graceDays * 24 * 60 * 60 * 1000);
        if (localSub) {
          await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: { status: "grace_period", autoRenew: false, graceEndsAt: graceUntil },
          });
          const st = await tx.settings.findUnique({ where: { id: localSub.storeId }, select: { storeStatus: true } });
          if (st && st.storeStatus !== "suspended" && st.storeStatus !== "archived") {
            await tx.settings.update({ where: { id: localSub.storeId }, data: { storeStatus: "grace_period" } });
          }
        }
      } else if (eventType === "subscription.resumed") {
        if (localSub) {
          await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: { status: "active", autoRenew: true, graceEndsAt: null, cancelAtPeriodEnd: false },
          });
          const st = await tx.settings.findUnique({ where: { id: localSub.storeId }, select: { storeStatus: true } });
          if (st && st.storeStatus !== "suspended" && st.storeStatus !== "archived") {
            await tx.settings.update({
              where: { id: localSub.storeId },
              data: { storeStatus: "active", suspensionReason: null, suspendedAt: null },
            });
          }
        }
      } else if (eventType === "subscription.completed") {
        if (localSub) {
          await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: { autoRenew: false, cancelAtPeriodEnd: true },
          });
        }
      } else if (eventType === "subscription.pending" || eventType === "payment.failed") {
        const graceUntil = new Date(now.getTime() + graceDays * 24 * 60 * 60 * 1000);
        failureReasonText =
          payEntity?.error_description || payEntity?.error_reason || "Subscription renewal charge failed";

        if (localSub) {
          await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: {
              status: "grace_period",
              graceEndsAt: graceUntil,
            },
          });
          await tx.settings.update({
            where: { id: localSub.storeId },
            data: { storeStatus: "grace_period" },
          });
          notifyRetryEmailStoreId = localSub.storeId;
        } else if (affectedStoreId) {
          await tx.settings.update({
            where: { id: affectedStoreId },
            data: { storeStatus: "grace_period" },
          });
          notifyRetryEmailStoreId = affectedStoreId;
        }

        if (rzpPayId && (localSub || (affectedStoreId && !isNaN(notesPlanId)))) {
          const targetStoreId = localSub?.storeId || affectedStoreId!;
          const targetPlanId = localSub?.planId || notesPlanId;
          const existingPay = await tx.subscriptionPayment.findUnique({
            where: { razorpayPaymentId: rzpPayId },
          });
          if (!existingPay) {
            const invoiceNo = await generateNextSubscriptionInvoiceNo(tx);
            const totalFail = payEntity?.amount ? Number(payEntity.amount) / 100 : 0;
            const tax = calculateSaasTaxFromInclusiveTotal(totalFail, 18);
            await tx.subscriptionPayment.create({
              data: {
                subscriptionId: localSub?.id || null,
                storeId: targetStoreId,
                planId: targetPlanId,
                invoiceNo,
                amountSubtotal: tax.amountSubtotal,
                gstPercent: tax.gstPercent,
                gstAmount: tax.gstAmount,
                totalAmount: tax.totalAmount,
                currency: "INR",
                paymentType: "renewal",
                status: "failed",
                razorpayOrderId: rzpOrderId,
                razorpayPaymentId: rzpPayId,
                razorpaySubscriptionId: rzpSubId,
                failureReason: failureReasonText,
              },
            });
          } else {
            await tx.subscriptionPayment.update({
              where: { id: existingPay.id },
              data: { status: "failed", failureReason: failureReasonText },
            });
          }
        }
      } else if (eventType === "subscription.halted" || eventType === "subscription.cancelled") {
        const nextStatus = eventType === "subscription.halted" ? "suspended" : "cancelled";
        if (localSub) {
          await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: {
              status: nextStatus,
              cancelledAt: now,
              autoRenew: false,
            },
          });
          if (eventType === "subscription.halted" || localSub.currentPeriodEnd <= now) {
            await tx.settings.update({
              where: { id: localSub.storeId },
              data: {
                storeStatus: "suspended",
                suspensionReason: "Subscription halted or cancelled after payment retry exhaustion.",
                suspendedAt: now,
              },
            });
          }
        }
      } else if (eventType === "refund.processed" || eventType === "payment.dispute.lost") {
        const targetPaymentId = refEntity?.payment_id || dispEntity?.payment_id || rzpPayId;
        if (targetPaymentId) {
          await tx.subscriptionPayment.updateMany({
            where: { razorpayPaymentId: targetPaymentId },
            data: {
              status: "refunded",
              ...(eventType === "payment.dispute.lost"
                ? { failureReason: "Payment dispute / chargeback lost" }
                : {}),
            },
          });
        }
        if (eventType === "payment.dispute.lost" && localSub) {
          await tx.storeSubscription.update({
            where: { id: localSub.id },
            data: { status: "grace_period", autoRenew: false },
          });
        }
      }

      await tx.razorpayWebhookEvent.update({
        where: { eventId },
        data: { processed: true, processedAt: new Date(), errorMessage: null },
      });
    });

    if (affectedStoreId) {
      invalidateStoreEntitlements(affectedStoreId);
    }

    if (!eventType.startsWith("payment.downtime.")) {
      await logPlatformAudit({
        storeId: affectedStoreId,
        action: `RAZORPAY_WEBHOOK_${eventType.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}`,
        entity: "razorpay_webhook_events",
        details: { eventId, eventType, rzpSubId, rzpPayId },
      });
    }

    // Non-blocking payment retry email alert to Store Owner on failure / grace period transition
    if (notifyRetryEmailStoreId) {
      const store = await prisma.settings.findUnique({
        where: { id: notifyRetryEmailStoreId },
        select: { storeName: true, ownerEmail: true, storeEmail: true },
      });
      const targetEmail = store?.ownerEmail || store?.storeEmail;
      if (targetEmail) {
        sendEmail({
          to: targetEmail,
          subject: `[Action Required] Subscription Renewal Failed — 7-Day Grace Period Active (${store?.storeName})`,
          html: `<p>Your Razorpay subscription renewal failed (${escapeHtml(
            failureReasonText
          )}).</p><p>Your POS terminal remains open under a <strong>7-day Grace Period</strong>. Please update payment details at <strong>/admin/billing</strong> to prevent service interruption.</p>`,
          text: `Subscription renewal failed (${failureReasonText}). Your store is in a 7-day grace period; update payment at /admin/billing.`,
        }).catch(() => {});
      }
    }

    return NextResponse.json({
      success: true,
      eventId,
      eventType,
      processed: true,
    });
  } catch (err: any) {
    console.error("[POST /api/webhooks/razorpay Error]:", err);
    await prisma.razorpayWebhookEvent
      .updateMany({
        where: { eventId },
        data: { errorMessage: (err?.message || "Webhook error").slice(0, 1000) },
      })
      .catch(() => {});
    return NextResponse.json(
      { success: false, message: err?.message || "Webhook processing failed" },
      { status: 500 }
    );
  }
}
