import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { verifySupplierRequest } from "@/lib/auth";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { verifySameOrigin } from "@/lib/platformConfig";
import {
  calculateSaasTaxFromSubtotal,
  generateNextSupplierSubscriptionInvoiceNo,
  razorpayRequest,
  resolveEffectiveRazorpayCredentials,
  syncPlanToRazorpay,
} from "@/lib/razorpay";

/**
 * Supplier Plan Checkout Initiator (`POST /api/supplier/billing/checkout`)
 * Supports both Razorpay Auto-Pay Subscriptions and One-Time / Prorated Upgrade Orders.
 */
export async function POST(req: NextRequest) {
  const originCheck = verifySameOrigin(req);
  if (!originCheck.ok && originCheck.response) return originCheck.response;

  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_billing" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const supplierAccountId = auth.session.supplierAccountId;

  try {
    const body = await req.json();
    const planId = parseInt(String(body.planId || ""), 10);
    const requestedMode = body.mode ? String(body.mode).toLowerCase() : null;

    if (!planId || isNaN(planId)) {
      return NextResponse.json({ success: false, message: "Please select a valid plan." }, { status: 400 });
    }

    let plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan || !plan.isActive || plan.planScope !== "supplier") {
      return NextResponse.json(
        { success: false, message: "Selected distributor plan is not available." },
        { status: 404 }
      );
    }

    const basePrice = Number(plan.priceInr);
    if (basePrice <= 0) {
      return NextResponse.json(
        { success: false, message: "Free Distributor plan does not require payment." },
        { status: 400 }
      );
    }

    const account = await prisma.supplierAccount.findUnique({
      where: { id: supplierAccountId },
      select: {
        id: true,
        companyName: true,
        contactName: true,
        email: true,
        phone: true,
      },
    });
    if (!account) {
      return NextResponse.json({ success: false, message: "Distributor account not found." }, { status: 404 });
    }

    const mode: "subscription" | "order" =
      plan.billingCycle === "lifetime"
        ? "order"
        : requestedMode === "subscription"
        ? "subscription"
        : "order";

    const rzpCreds = await resolveEffectiveRazorpayCredentials();
    const razorpayKeyId = rzpCreds.keyId || null;
    if (!razorpayKeyId || !rzpCreds.keySecret) {
      return NextResponse.json(
        { success: false, message: "Online payment is not configured yet. Please contact platform support." },
        { status: 500 }
      );
    }

    const prefill = {
      name: account.contactName || auth.session.name || account.companyName,
      email: account.email || auth.session.email,
      contact: account.phone || auth.session.phone || "",
    };

    if (mode === "subscription") {
      if (!plan.razorpayPlanId || plan.razorpaySyncStatus !== "synced") {
        const syncRes = await syncPlanToRazorpay(plan.id);
        if (!syncRes.success) {
          return NextResponse.json(
            {
              success: false,
              message: `Could not prepare payment plan: ${syncRes.error || "Unknown error"}`,
            },
            { status: 502 }
          );
        }
        plan = (await prisma.subscriptionPlan.findUnique({ where: { id: plan.id } }))!;
      }

      const existingSub = await prisma.supplierSubscription.findFirst({
        where: { supplierAccountId, razorpayCustomerId: { not: null } },
        orderBy: { id: "desc" },
        select: { razorpayCustomerId: true },
      });

      let razorpayCustomerId = existingSub?.razorpayCustomerId || null;
      if (!razorpayCustomerId) {
        const rzpCust = await razorpayRequest<{ id: string }>("POST", "/customers", {
          name: prefill.name,
          email: prefill.email,
          contact: prefill.contact || undefined,
          fail_existing: 0,
          notes: {
            accountType: "supplier",
            supplierAccountId: String(supplierAccountId),
            companyName: account.companyName,
          },
        });
        razorpayCustomerId = rzpCust.id;
      }

      const totalCount =
        plan.billingCycle === "yearly" ? 10 : plan.billingCycle === "quarterly" ? 20 : 60;
      const subTax = calculateSaasTaxFromSubtotal(basePrice, 18);

      const rzpSub = await razorpayRequest<{ id: string; status: string }>("POST", "/subscriptions", {
        plan_id: plan.razorpayPlanId,
        total_count: totalCount,
        customer_notify: 1,
        notes: {
          accountType: "supplier",
          supplierAccountId: String(supplierAccountId),
          planId: String(plan.id),
          planCode: plan.code,
          supplierUserId: String(auth.session.supplierUserId),
          razorpayCustomerId: razorpayCustomerId || "",
          amountSubtotal: String(subTax.amountSubtotal),
          gstAmount: String(subTax.gstAmount),
          totalAmount: String(subTax.totalAmount),
        },
      });

      await logSupplierAudit({
        supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        action: "SUPPLIER_CHECKOUT_SUBSCRIPTION_INITIATED",
        entity: "supplier_subscriptions",
        details: {
          planId: plan.id,
          planCode: plan.code,
          razorpaySubscriptionId: rzpSub.id,
          razorpayCustomerId,
        },
        ipAddress: getClientIp(req),
      });

      return NextResponse.json({
        success: true,
        mode: "subscription",
        razorpayKeyId,
        subscriptionId: rzpSub.id,
        customerId: razorpayCustomerId,
        amountPaise: Math.round(subTax.totalAmount * 100),
        gstBreakdown: subTax,
        currency: "INR",
        plan: {
          id: plan.id,
          code: plan.code,
          name: plan.name,
          priceInr: basePrice,
          billingCycle: plan.billingCycle,
        },
        prefill,
      });
    }

    // One-time / Prorated Upgrade Order flow
    const activePaidSub = await prisma.supplierSubscription.findFirst({
      where: { supplierAccountId, status: "active" },
      orderBy: [{ id: "desc" }],
      include: { plan: { select: { priceInr: true } } },
    });

    const now = new Date();
    let prorationCreditInr = 0;
    let remainingDays = 0;
    let isUpgradeProration = false;

    if (
      activePaidSub &&
      Number(activePaidSub.plan.priceInr) > 0 &&
      basePrice > Number(activePaidSub.plan.priceInr) &&
      activePaidSub.currentPeriodEnd > now
    ) {
      const totalMs = Math.max(
        86_400_000,
        activePaidSub.currentPeriodEnd.getTime() - activePaidSub.currentPeriodStart.getTime()
      );
      const remMs = Math.max(0, activePaidSub.currentPeriodEnd.getTime() - now.getTime());
      remainingDays = Math.floor(remMs / 86_400_000);
      const rawCredit = Number(activePaidSub.plan.priceInr) * (remMs / totalMs);
      prorationCreditInr = Math.min(Math.max(0, basePrice - 1), Math.round(rawCredit * 100) / 100);
      if (prorationCreditInr > 0) isUpgradeProration = true;
    }

    const netSubtotal = Math.max(1, Math.round((basePrice - prorationCreditInr) * 100) / 100);
    const tax = calculateSaasTaxFromSubtotal(netSubtotal, 18);
    const amountPaise = Math.round(tax.totalAmount * 100);
    const receiptRef = `SUP${supplierAccountId}-P${plan.id}-${Date.now()}`.slice(0, 40);

    const rzpOrder = await razorpayRequest<{ id: string; amount: number; currency: string }>(
      "POST",
      "/orders",
      {
        amount: amountPaise,
        currency: "INR",
        receipt: receiptRef,
        notes: {
          accountType: "supplier",
          supplierAccountId: String(supplierAccountId),
          planId: String(plan.id),
          planCode: plan.code,
          supplierUserId: String(auth.session.supplierUserId),
          amountSubtotal: String(tax.amountSubtotal),
          gstAmount: String(tax.gstAmount),
          prorationCreditInr: String(prorationCreditInr),
        },
      }
    );

    const pendingPayment = await runInTransaction(async (tx) => {
      const invoiceNo = await generateNextSupplierSubscriptionInvoiceNo(tx);
      return tx.supplierSubscriptionPayment.create({
        data: {
          supplierAccountId,
          planId: plan.id,
          invoiceNo,
          amountSubtotal: tax.amountSubtotal,
          gstPercent: tax.gstPercent,
          gstAmount: tax.gstAmount,
          totalAmount: tax.totalAmount,
          currency: "INR",
          paymentType: isUpgradeProration ? "upgrade_proration" : "initial",
          status: "created",
          razorpayOrderId: rzpOrder.id,
        },
      });
    });

    await logSupplierAudit({
      supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      action: "SUPPLIER_CHECKOUT_ORDER_INITIATED",
      entity: "supplier_subscription_payments",
      entityId: pendingPayment.id,
      details: {
        planCode: plan.code,
        razorpayOrderId: rzpOrder.id,
        prorationCreditInr,
        totalAmount: tax.totalAmount,
      },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      mode: "order",
      razorpayKeyId,
      orderId: rzpOrder.id,
      amountPaise: rzpOrder.amount,
      currency: rzpOrder.currency,
      paymentRecordId: pendingPayment.id,
      invoiceNo: pendingPayment.invoiceNo,
      prorationCreditInr,
      remainingDays,
      gstBreakdown: tax,
      plan: {
        id: plan.id,
        code: plan.code,
        name: plan.name,
        priceInr: basePrice,
        billingCycle: plan.billingCycle,
      },
      prefill,
    });
  } catch (err: any) {
    console.error("[POST /api/supplier/billing/checkout Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.description || err?.message || "Could not start payment checkout" },
      { status: err?.status || 500 }
    );
  }
}
