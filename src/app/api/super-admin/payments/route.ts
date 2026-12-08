import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { verifySuperAdminRequest } from "@/lib/auth";
import { verifySameOrigin } from "@/lib/platformConfig";
import { getClientIp, logPlatformAudit } from "@/lib/audit";
import { invalidateStoreEntitlements, invalidateSupplierEntitlements } from "@/lib/entitlements";
import {
  calculateSaasTaxFromSubtotal,
  computeSubscriptionPeriodEnd,
  generateNextSubscriptionInvoiceNo,
  generateNextSupplierSubscriptionInvoiceNo,
} from "@/lib/razorpay";

/**
 * MODULE 3.5: Global SaaS Payments, Offline Grants, Refunds & GST Tax Invoices API
 * (`/api/super-admin/payments`) — covers both Pharmacy Store Plans and Distributor Plans.
 */
export async function GET(req: NextRequest) {
  const auth = await verifySuperAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const scope = (searchParams.get("scope") || "all").toLowerCase(); // all | store | supplier
  const statusFilter = (searchParams.get("status") || "all").toLowerCase();
  const typeFilter = (searchParams.get("paymentType") || "all").toLowerCase();
  const storeIdParam = searchParams.get("storeId");
  const search = (searchParams.get("search") || "").trim().toLowerCase();

  try {
    const storeWhere: any = {};
    const supWhere: any = {};
    if (statusFilter !== "all") {
      storeWhere.status = statusFilter;
      supWhere.status = statusFilter;
    }
    if (typeFilter !== "all") {
      storeWhere.paymentType = typeFilter;
      supWhere.paymentType = typeFilter;
    }
    if (storeIdParam && storeIdParam !== "all") {
      const sId = parseInt(storeIdParam, 10);
      if (!isNaN(sId)) storeWhere.storeId = sId;
    }

    const [
      storePayments,
      supplierPayments,
      allStorePayKpi,
      allSupPayKpi,
      recentWebhooks,
      platformCfg,
      plans,
      stores,
      supplierAccounts,
    ] = await Promise.all([
      scope === "supplier"
        ? Promise.resolve([])
        : prisma.subscriptionPayment.findMany({
            where: storeWhere,
            orderBy: { createdAt: "desc" },
            take: 150,
            include: {
              store: {
                select: {
                  id: true,
                  storeName: true,
                  storeGst: true,
                  storeAddress: true,
                  ownerEmail: true,
                  storeEmail: true,
                  city: true,
                  state: true,
                },
              },
              plan: { select: { id: true, code: true, name: true, billingCycle: true } },
            },
          }),
      scope === "store" || (storeIdParam && storeIdParam !== "all")
        ? Promise.resolve([])
        : prisma.supplierSubscriptionPayment.findMany({
            where: supWhere,
            orderBy: { createdAt: "desc" },
            take: 150,
            include: {
              supplierAccount: {
                select: {
                  id: true,
                  companyName: true,
                  gstNo: true,
                  address: true,
                  email: true,
                  city: true,
                  state: true,
                },
              },
              plan: { select: { id: true, code: true, name: true, billingCycle: true } },
            },
          }),
      scope === "supplier"
        ? Promise.resolve([])
        : prisma.subscriptionPayment.findMany({
            select: { status: true, amountSubtotal: true, gstAmount: true, totalAmount: true },
          }),
      scope === "store"
        ? Promise.resolve([])
        : prisma.supplierSubscriptionPayment.findMany({
            select: { status: true, amountSubtotal: true, gstAmount: true, totalAmount: true },
          }),
      prisma.razorpayWebhookEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        select: {
          id: true,
          eventId: true,
          eventType: true,
          signatureVerified: true,
          processed: true,
          processedAt: true,
          errorMessage: true,
          createdAt: true,
        },
      }),
      prisma.platformConfig.findFirst({ orderBy: { id: "asc" } }),
      prisma.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: [{ planScope: "asc" }, { sortOrder: "asc" }, { priceInr: "asc" }],
        select: { id: true, planScope: true, code: true, name: true, priceInr: true, billingCycle: true },
      }),
      prisma.settings.findMany({
        where: { OR: [{ setupDone: true }, { branches: { some: {} } }] },
        orderBy: { id: "asc" },
        select: { id: true, storeName: true },
      }),
      prisma.supplierAccount.findMany({
        orderBy: { id: "asc" },
        select: { id: true, companyName: true },
      }),
    ]);

    let netPreGst = 0;
    let netGst = 0;
    let netTotal = 0;
    let totalRefunded = 0;
    let capturedCount = 0;
    let failedCount = 0;
    let refundedCount = 0;

    for (const p of [...allStorePayKpi, ...allSupPayKpi]) {
      if (p.status === "captured") {
        capturedCount++;
        netPreGst += Number(p.amountSubtotal);
        netGst += Number(p.gstAmount);
        netTotal += Number(p.totalAmount);
      } else if (p.status === "refunded") {
        refundedCount++;
        totalRefunded += Number(p.totalAmount);
        netPreGst -= Number(p.amountSubtotal);
        netGst -= Number(p.gstAmount);
        netTotal -= Number(p.totalAmount);
      } else if (p.status === "failed") {
        failedCount++;
      }
    }

    const unified = [
      ...storePayments.map((p) => ({
        uid: `store-${p.id}`,
        id: p.id,
        tenantType: "store" as const,
        invoiceNo: p.invoiceNo,
        storeId: p.storeId,
        supplierAccountId: null as number | null,
        storeName: p.store?.storeName || `Store #${p.storeId}`,
        storeGst: p.store?.storeGst || null,
        storeAddress: p.store?.storeAddress || null,
        planId: p.planId,
        planCode: p.plan?.code || "PLAN",
        planName: p.plan?.name || "Subscription Plan",
        amountSubtotal: Number(p.amountSubtotal),
        gstPercent: Number(p.gstPercent),
        gstAmount: Number(p.gstAmount),
        totalAmount: Number(p.totalAmount),
        currency: p.currency,
        paymentType: p.paymentType,
        status: p.status,
        paymentMethod: p.paymentMethod,
        razorpayOrderId: p.razorpayOrderId,
        razorpayPaymentId: p.razorpayPaymentId,
        razorpaySubscriptionId: p.razorpaySubscriptionId,
        failureReason: p.failureReason,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      })),
      ...supplierPayments.map((p) => ({
        uid: `supplier-${p.id}`,
        id: p.id,
        tenantType: "supplier" as const,
        invoiceNo: p.invoiceNo,
        storeId: null as number | null,
        supplierAccountId: p.supplierAccountId,
        storeName: p.supplierAccount?.companyName || `Distributor #${p.supplierAccountId}`,
        storeGst: p.supplierAccount?.gstNo || null,
        storeAddress: p.supplierAccount?.address || null,
        planId: p.planId,
        planCode: p.plan?.code || "PLAN",
        planName: p.plan?.name || "Distributor Plan",
        amountSubtotal: Number(p.amountSubtotal),
        gstPercent: Number(p.gstPercent),
        gstAmount: Number(p.gstAmount),
        totalAmount: Number(p.totalAmount),
        currency: p.currency,
        paymentType: p.paymentType,
        status: p.status,
        paymentMethod: p.paymentMethod,
        razorpayOrderId: p.razorpayOrderId,
        razorpayPaymentId: p.razorpayPaymentId,
        razorpaySubscriptionId: p.razorpaySubscriptionId,
        failureReason: p.failureReason,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      })),
    ]
      .filter((p) => {
        if (!search) return true;
        const hay = [
          p.invoiceNo,
          p.razorpayPaymentId,
          p.razorpayOrderId,
          p.razorpaySubscriptionId,
          p.storeName,
          p.storeGst,
          p.planName,
          p.planCode,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(search);
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 150);

    return NextResponse.json({
      success: true,
      payments: unified,
      recentWebhooks,
      plans: plans.map((pl) => ({ ...pl, priceInr: Number(pl.priceInr) })),
      stores,
      supplierAccounts,
      platformCompany: {
        platformName: platformCfg?.platformName || "Medical POS Cloud",
        legalEntityName: platformCfg?.legalEntityName || "Medical POS SaaS Pvt. Ltd.",
        gstNo: platformCfg?.gstNo || null,
        sacCode: platformCfg?.sacCode || "998314",
        billingAddress: platformCfg?.billingAddress || "India",
      },
      summary: {
        netPreGst: Math.round(netPreGst * 100) / 100,
        netGst: Math.round(netGst * 100) / 100,
        netTotal: Math.round(netTotal * 100) / 100,
        totalRefunded: Math.round(totalRefunded * 100) / 100,
        capturedCount,
        failedCount,
        refundedCount,
      },
    });
  } catch (err: any) {
    console.error("[GET /api/super-admin/payments Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to load payments ledger" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const originCheck = verifySameOrigin(req);
  if (!originCheck.ok && originCheck.response) return originCheck.response;

  const auth = await verifySuperAdminRequest(req, ["ceo", "platform_admin", "finance_ops"]);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const action = String(body.action || "record_offline_payment").toLowerCase();
    const tenantType = String(body.tenantType || "store").toLowerCase() === "supplier" ? "supplier" : "store";
    const ip = getClientIp(req);

    if (action === "record_offline_payment") {
      const planId = parseInt(String(body.planId || ""), 10);
      const paymentMethod = String(body.paymentMethod || "bank_neft").trim().toLowerCase();
      const referenceNotes = body.referenceNotes ? String(body.referenceNotes).trim() : null;

      if (tenantType === "supplier") {
        const supplierAccountId = parseInt(String(body.supplierAccountId || ""), 10);
        if (!supplierAccountId || isNaN(supplierAccountId) || !planId || isNaN(planId)) {
          return NextResponse.json(
            { success: false, message: "Distributor and plan are required." },
            { status: 400 }
          );
        }

        const [account, plan] = await Promise.all([
          prisma.supplierAccount.findUnique({ where: { id: supplierAccountId } }),
          prisma.subscriptionPlan.findUnique({ where: { id: planId } }),
        ]);
        if (!account || !plan || plan.planScope !== "supplier") {
          return NextResponse.json({ success: false, message: "Distributor or Plan not found." }, { status: 404 });
        }

        const customSubtotal =
          body.amountSubtotal !== undefined && body.amountSubtotal !== ""
            ? parseFloat(String(body.amountSubtotal))
            : Number(plan.priceInr);
        const safeSubtotal = !isNaN(customSubtotal) && customSubtotal >= 0 ? customSubtotal : Number(plan.priceInr);
        const tax = calculateSaasTaxFromSubtotal(safeSubtotal, 18);
        const now = new Date();
        const periodEnd = computeSubscriptionPeriodEnd(now, plan.billingCycle, plan.intervalCount);

        const { subscription, payment } = await runInTransaction(async (tx) => {
          await tx.supplierSubscription.updateMany({
            where: {
              supplierAccountId,
              status: { in: ["active", "trialing", "grace_period", "past_due"] },
            },
            data: { status: "expired", autoRenew: false },
          });

          const sub = await tx.supplierSubscription.create({
            data: {
              supplierAccountId,
              planId: plan.id,
              status: "active",
              billingMode: "manual_grant",
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              autoRenew: false,
              grantedByPlatformUserId: auth.session!.platformUserId,
              notes: referenceNotes || `Offline ${paymentMethod.toUpperCase()} payment recorded by ${auth.session!.name}`,
            },
          });

          await tx.supplierAccount.update({
            where: { id: supplierAccountId },
            data: {
              accountStatus: "active",
              suspensionReason: null,
              suspendedAt: null,
              ...(plan.code === "SUPPLIER_PREMIUM" ? { isVerifiedDirectory: true } : {}),
            },
          });

          const invoiceNo = await generateNextSupplierSubscriptionInvoiceNo(tx);
          const pay = await tx.supplierSubscriptionPayment.create({
            data: {
              subscriptionId: sub.id,
              supplierAccountId,
              planId: plan.id,
              invoiceNo,
              amountSubtotal: tax.amountSubtotal,
              gstPercent: tax.gstPercent,
              gstAmount: tax.gstAmount,
              totalAmount: tax.totalAmount,
              currency: "INR",
              paymentType: "manual_offline",
              status: "captured",
              paymentMethod,
              paidAt: now,
            },
          });

          return { subscription: sub, payment: pay };
        });

        invalidateSupplierEntitlements(supplierAccountId);
        await logPlatformAudit({
          platformUserId: auth.session.platformUserId,
          action: "SUPPLIER_OFFLINE_PAYMENT_RECORDED",
          entity: "supplier_subscription_payments",
          entityId: payment.id,
          details: {
            supplierAccountId,
            invoiceNo: payment.invoiceNo,
            planCode: plan.code,
            totalAmount: tax.totalAmount,
            paymentMethod,
          },
          ipAddress: ip,
        });

        return NextResponse.json(
          {
            success: true,
            subscription,
            payment: {
              ...payment,
              amountSubtotal: Number(payment.amountSubtotal),
              gstAmount: Number(payment.gstAmount),
              totalAmount: Number(payment.totalAmount),
            },
            message: `Recorded distributor payment & issued GST invoice ${payment.invoiceNo}.`,
          },
          { status: 201 }
        );
      }

      const storeId = parseInt(String(body.storeId || ""), 10);
      if (!storeId || isNaN(storeId) || !planId || isNaN(planId)) {
        return NextResponse.json({ success: false, message: "storeId and planId are required." }, { status: 400 });
      }

      const [store, plan] = await Promise.all([
        prisma.settings.findUnique({ where: { id: storeId } }),
        prisma.subscriptionPlan.findUnique({ where: { id: planId } }),
      ]);
      if (!store || !plan) {
        return NextResponse.json({ success: false, message: "Store or Plan not found." }, { status: 404 });
      }

      const customSubtotal =
        body.amountSubtotal !== undefined && body.amountSubtotal !== ""
          ? parseFloat(String(body.amountSubtotal))
          : Number(plan.priceInr);
      const safeSubtotal = !isNaN(customSubtotal) && customSubtotal >= 0 ? customSubtotal : Number(plan.priceInr);
      const tax = calculateSaasTaxFromSubtotal(safeSubtotal, 18);
      const now = new Date();
      const periodEnd = computeSubscriptionPeriodEnd(now, plan.billingCycle, plan.intervalCount);

      const { subscription, payment } = await runInTransaction(async (tx) => {
        await tx.storeSubscription.updateMany({
          where: { storeId, status: { in: ["active", "trialing", "grace_period", "past_due"] } },
          data: { status: "expired", autoRenew: false },
        });

        const sub = await tx.storeSubscription.create({
          data: {
            storeId,
            planId: plan.id,
            status: "active",
            billingMode: "manual_grant",
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            autoRenew: false,
            grantedByPlatformUserId: auth.session!.platformUserId,
            notes: referenceNotes || `Offline ${paymentMethod.toUpperCase()} payment recorded by ${auth.session!.name}`,
          },
        });

        await tx.settings.update({
          where: { id: storeId },
          data: { storeStatus: "active", suspensionReason: null, suspendedAt: null },
        });

        const invoiceNo = await generateNextSubscriptionInvoiceNo(tx);
        const pay = await tx.subscriptionPayment.create({
          data: {
            subscriptionId: sub.id,
            storeId,
            planId: plan.id,
            invoiceNo,
            amountSubtotal: tax.amountSubtotal,
            gstPercent: tax.gstPercent,
            gstAmount: tax.gstAmount,
            totalAmount: tax.totalAmount,
            currency: "INR",
            paymentType: "manual_offline",
            status: "captured",
            paymentMethod,
            paidAt: now,
          },
        });

        return { subscription: sub, payment: pay };
      });

      invalidateStoreEntitlements(storeId);
      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        storeId,
        action: "OFFLINE_PAYMENT_RECORDED",
        entity: "subscription_payments",
        entityId: payment.id,
        details: {
          invoiceNo: payment.invoiceNo,
          planCode: plan.code,
          totalAmount: tax.totalAmount,
          paymentMethod,
        },
        ipAddress: ip,
      });

      return NextResponse.json(
        {
          success: true,
          subscription,
          payment: {
            ...payment,
            amountSubtotal: Number(payment.amountSubtotal),
            gstAmount: Number(payment.gstAmount),
            totalAmount: Number(payment.totalAmount),
          },
          message: `Recorded offline payment & generated GST invoice ${payment.invoiceNo}.`,
        },
        { status: 201 }
      );
    }

    if (action === "mark_refunded") {
      const paymentId = parseInt(String(body.paymentId || ""), 10);
      const reason = String(body.reason || "Refund processed by platform finance").trim();
      if (!paymentId || isNaN(paymentId)) {
        return NextResponse.json({ success: false, message: "Valid paymentId is required." }, { status: 400 });
      }

      if (tenantType === "supplier") {
        const existing = await prisma.supplierSubscriptionPayment.findUnique({ where: { id: paymentId } });
        if (!existing) {
          return NextResponse.json({ success: false, message: "Distributor payment record not found." }, { status: 404 });
        }
        const updated = await prisma.supplierSubscriptionPayment.update({
          where: { id: paymentId },
          data: { status: "refunded", failureReason: reason },
        });
        await logPlatformAudit({
          platformUserId: auth.session.platformUserId,
          action: "SUPPLIER_PAYMENT_MARKED_REFUNDED",
          entity: "supplier_subscription_payments",
          entityId: paymentId,
          details: { supplierAccountId: existing.supplierAccountId, invoiceNo: existing.invoiceNo, reason },
          ipAddress: ip,
        });
        return NextResponse.json({
          success: true,
          payment: updated,
          message: `Invoice ${existing.invoiceNo} marked as refunded.`,
        });
      }

      const existing = await prisma.subscriptionPayment.findUnique({ where: { id: paymentId } });
      if (!existing) {
        return NextResponse.json({ success: false, message: "Payment record not found." }, { status: 404 });
      }

      const updated = await prisma.subscriptionPayment.update({
        where: { id: paymentId },
        data: { status: "refunded", failureReason: reason },
      });

      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        storeId: existing.storeId,
        action: "PAYMENT_MARKED_REFUNDED",
        entity: "subscription_payments",
        entityId: paymentId,
        details: { invoiceNo: existing.invoiceNo, reason },
        ipAddress: ip,
      });

      return NextResponse.json({
        success: true,
        payment: updated,
        message: `Invoice ${existing.invoiceNo} marked as refunded.`,
      });
    }

    return NextResponse.json({ success: false, message: "Unsupported payment action." }, { status: 400 });
  } catch (err: any) {
    console.error("[POST /api/super-admin/payments Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to process payment operation" },
      { status: 500 }
    );
  }
}
