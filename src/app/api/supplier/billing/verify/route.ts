import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { verifySupplierRequest } from "@/lib/auth";
import { getClientIp, logPlatformAudit, logSupplierAudit } from "@/lib/audit";
import { verifySameOrigin } from "@/lib/platformConfig";
import { invalidateSupplierEntitlements } from "@/lib/entitlements";
import {
  calculateSaasTaxFromSubtotal,
  computeSubscriptionPeriodEnd,
  generateNextSupplierSubscriptionInvoiceNo,
  resolveEffectiveRazorpayCredentials,
  verifyRazorpayPaymentSignature,
} from "@/lib/razorpay";

/**
 * Supplier Razorpay Payment Signature Verification & Atomic Plan Activation
 * (`POST /api/supplier/billing/verify`)
 */
export async function POST(req: NextRequest) {
  const originCheck = verifySameOrigin(req);
  if (!originCheck.ok && originCheck.response) return originCheck.response;

  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_billing" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const supplierAccountId = auth.session.supplierAccountId;
  const ip = getClientIp(req);

  try {
    const body = await req.json();
    const planId = parseInt(String(body.planId || ""), 10);
    const paymentId = String(body.razorpay_payment_id || "").trim();
    const orderId = body.razorpay_order_id ? String(body.razorpay_order_id).trim() : null;
    const subscriptionId = body.razorpay_subscription_id
      ? String(body.razorpay_subscription_id).trim()
      : null;
    const signature = String(body.razorpay_signature || "").trim();
    const paymentMethod = body.paymentMethod ? String(body.paymentMethod).trim() : "razorpay";
    const razorpayCustomerId = body.razorpay_customer_id
      ? String(body.razorpay_customer_id).trim()
      : null;

    if (!planId || isNaN(planId) || !paymentId || !signature || (!orderId && !subscriptionId)) {
      return NextResponse.json(
        { success: false, message: "Missing payment verification details." },
        { status: 400 }
      );
    }

    const effectiveCreds = await resolveEffectiveRazorpayCredentials();
    const signatureValid = verifyRazorpayPaymentSignature({
      paymentId,
      orderId,
      subscriptionId,
      signature,
      secretOverride: effectiveCreds.keySecret,
    });

    if (!signatureValid) {
      await logSupplierAudit({
        supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        action: "SUPPLIER_PAYMENT_SIGNATURE_FAILED",
        entity: "supplier_subscription_payments",
        details: { paymentId, orderId, subscriptionId },
        ipAddress: ip,
      });
      return NextResponse.json(
        { success: false, message: "Payment verification failed. Payment not trusted." },
        { status: 400 }
      );
    }

    const [plan, account] = await Promise.all([
      prisma.subscriptionPlan.findUnique({ where: { id: planId } }),
      prisma.supplierAccount.findUnique({
        where: { id: supplierAccountId },
        select: { id: true, accountStatus: true },
      }),
    ]);

    if (!plan || plan.planScope !== "supplier") {
      return NextResponse.json({ success: false, message: "Distributor plan not found." }, { status: 404 });
    }
    if (!account || account.accountStatus === "suspended" || account.accountStatus === "archived") {
      return NextResponse.json(
        { success: false, message: "Your distributor account is currently paused. Please contact support." },
        { status: 403 }
      );
    }

    if (orderId) {
      const orderPayment = await prisma.supplierSubscriptionPayment.findFirst({
        where: { razorpayOrderId: orderId },
      });
      if (
        !orderPayment ||
        orderPayment.supplierAccountId !== supplierAccountId ||
        orderPayment.planId !== plan.id
      ) {
        return NextResponse.json(
          { success: false, message: "Payment order record not found or does not match your selected plan." },
          { status: 400 }
        );
      }
    }

    if (subscriptionId) {
      const existingSubRow = await prisma.supplierSubscription.findUnique({
        where: { razorpaySubscriptionId: subscriptionId },
      });
      if (
        existingSubRow &&
        (existingSubRow.supplierAccountId !== supplierAccountId || existingSubRow.planId !== plan.id)
      ) {
        return NextResponse.json(
          { success: false, message: "Subscription belongs to a different account or plan." },
          { status: 400 }
        );
      }
    }

    const alreadyCaptured = await prisma.supplierSubscriptionPayment.findUnique({
      where: { razorpayPaymentId: paymentId },
    });
    if (alreadyCaptured && alreadyCaptured.status === "captured") {
      invalidateSupplierEntitlements(supplierAccountId);
      return NextResponse.json({
        success: true,
        alreadyProcessed: true,
        invoiceNo: alreadyCaptured.invoiceNo,
        message: "Payment already verified and your plan is active.",
      });
    }

    const now = new Date();
    const result = await runInTransaction(async (tx) => {
      const existingActive = await tx.supplierSubscription.findFirst({
        where: { supplierAccountId, status: { in: ["active", "grace_period"] } },
        orderBy: { id: "desc" },
        include: { plan: { select: { priceInr: true } } },
      });

      const periodStart = now;
      const baseAnchor =
        existingActive &&
        existingActive.planId === plan.id &&
        Number(existingActive.plan.priceInr) > 0 &&
        existingActive.currentPeriodEnd > now
          ? existingActive.currentPeriodEnd
          : now;
      const periodEnd = computeSubscriptionPeriodEnd(baseAnchor, plan.billingCycle, plan.intervalCount);

      let subscription;
      if (subscriptionId) {
        subscription = await tx.supplierSubscription.upsert({
          where: { razorpaySubscriptionId: subscriptionId },
          update: {
            planId: plan.id,
            status: "active",
            billingMode: "razorpay_subscription",
            razorpayCustomerId,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            graceEndsAt: null,
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            autoRenew: true,
          },
          create: {
            supplierAccountId,
            planId: plan.id,
            status: "active",
            billingMode: "razorpay_subscription",
            razorpaySubscriptionId: subscriptionId,
            razorpayCustomerId,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            autoRenew: true,
          },
        });
      } else {
        subscription = await tx.supplierSubscription.create({
          data: {
            supplierAccountId,
            planId: plan.id,
            status: "active",
            billingMode: "razorpay_order",
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            autoRenew: false,
          },
        });
      }

      await tx.supplierSubscription.updateMany({
        where: {
          supplierAccountId,
          id: { not: subscription.id },
          status: { in: ["active", "trialing", "grace_period"] },
        },
        data: { status: "expired", autoRenew: false },
      });

      await tx.supplierAccount.update({
        where: { id: supplierAccountId },
        data: {
          accountStatus: "active",
          suspensionReason: null,
          suspendedAt: null,
          // Premium plans automatically unlock Verified Directory eligibility if requested or keep existing
          ...(plan.code === "SUPPLIER_PREMIUM" ? { isVerifiedDirectory: true } : {}),
        },
      });

      let paymentRecord = orderId
        ? await tx.supplierSubscriptionPayment.findFirst({
            where: { supplierAccountId, razorpayOrderId: orderId },
          })
        : null;

      const hadPaidBefore = Boolean(existingActive && Number(existingActive.plan.priceInr) > 0);

      if (paymentRecord) {
        paymentRecord = await tx.supplierSubscriptionPayment.update({
          where: { id: paymentRecord.id },
          data: {
            subscriptionId: subscription.id,
            status: "captured",
            razorpayPaymentId: paymentId,
            razorpaySubscriptionId: subscriptionId,
            razorpaySignatureVerified: true,
            paymentMethod,
            paidAt: now,
            paymentType: hadPaidBefore ? "upgrade_proration" : "initial",
          },
        });
      } else {
        const invoiceNo = await generateNextSupplierSubscriptionInvoiceNo(tx);
        const tax = calculateSaasTaxFromSubtotal(Number(plan.priceInr), 18);
        paymentRecord = await tx.supplierSubscriptionPayment.create({
          data: {
            subscriptionId: subscription.id,
            supplierAccountId,
            planId: plan.id,
            invoiceNo,
            amountSubtotal: tax.amountSubtotal,
            gstPercent: tax.gstPercent,
            gstAmount: tax.gstAmount,
            totalAmount: tax.totalAmount,
            currency: "INR",
            paymentType: hadPaidBefore ? "upgrade_proration" : "initial",
            status: "captured",
            razorpayOrderId: orderId,
            razorpayPaymentId: paymentId,
            razorpaySubscriptionId: subscriptionId,
            razorpaySignatureVerified: true,
            paymentMethod,
            paidAt: now,
          },
        });
      }

      return { subscription, paymentRecord };
    });

    invalidateSupplierEntitlements(supplierAccountId);

    await Promise.all([
      logSupplierAudit({
        supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        action: "SUPPLIER_SUBSCRIPTION_ACTIVATED",
        entity: "supplier_subscriptions",
        entityId: result.subscription.id,
        details: {
          planCode: plan.code,
          invoiceNo: result.paymentRecord.invoiceNo,
          razorpayPaymentId: paymentId,
        },
        ipAddress: ip,
      }),
      logPlatformAudit({
        action: "SUPPLIER_PAYMENT_VERIFIED_AND_ACTIVATED",
        entity: "supplier_subscription_payments",
        entityId: result.paymentRecord.id,
        details: {
          supplierAccountId,
          planCode: plan.code,
          invoiceNo: result.paymentRecord.invoiceNo,
          totalAmount: Number(result.paymentRecord.totalAmount),
        },
        ipAddress: ip,
      }),
    ]);

    return NextResponse.json({
      success: true,
      subscription: result.subscription,
      payment: {
        ...result.paymentRecord,
        amountSubtotal: Number(result.paymentRecord.amountSubtotal),
        gstAmount: Number(result.paymentRecord.gstAmount),
        totalAmount: Number(result.paymentRecord.totalAmount),
      },
      invoiceNo: result.paymentRecord.invoiceNo,
      message: `${plan.name} activated! Invoice ${result.paymentRecord.invoiceNo} is ready.`,
    });
  } catch (err: any) {
    console.error("[POST /api/supplier/billing/verify Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to verify payment" },
      { status: 500 }
    );
  }
}
