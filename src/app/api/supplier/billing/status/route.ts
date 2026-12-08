import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { getClientIp, logPlatformAudit, logSupplierAudit } from "@/lib/audit";
import {
  invalidateSupplierEntitlements,
  resolveSupplierEntitlements,
} from "@/lib/entitlements";
import {
  isRazorpayConfiguredAsync,
  razorpayRequest,
  resolveEffectiveRazorpayCredentials,
} from "@/lib/razorpay";
import {
  SUPPLIER_FEATURE_REGISTRY,
  SUPPLIER_QUOTA_REGISTRY,
  ensureDefaultSupplierPlansSeeded,
  parseSupplierFeaturesJson,
} from "@/lib/supplierFeatures";

/**
 * Supplier Plan Status, Usage Meters, GST Invoices & Renewal Cancel API
 * (`GET / PATCH /api/supplier/billing/status`)
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const supplierAccountId = auth.session.supplierAccountId;

  try {
    await ensureDefaultSupplierPlansSeeded().catch(() => {});

    const now = new Date();
    const monthStartUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));

    const [
      entitlements,
      accountInfo,
      platformCfg,
      latestSub,
      plans,
      payments,
      connectedStoresCount,
      staffCount,
      catalogCount,
      monthlyOrdersCount,
      activeSchemesCount,
    ] = await Promise.all([
      resolveSupplierEntitlements(supplierAccountId),
      prisma.supplierAccount.findUnique({
        where: { id: supplierAccountId },
        select: {
          id: true,
          companyName: true,
          contactName: true,
          phone: true,
          email: true,
          address: true,
          city: true,
          state: true,
          gstNo: true,
          dlNo: true,
          inviteCode: true,
          accountStatus: true,
          isVerifiedDirectory: true,
        },
      }),
      prisma.platformConfig.findFirst({
        orderBy: { id: "asc" },
        select: {
          platformName: true,
          legalEntityName: true,
          gstNo: true,
          sacCode: true,
          billingAddress: true,
          supportEmail: true,
          supportPhone: true,
        },
      }),
      prisma.supplierSubscription.findFirst({
        where: { supplierAccountId },
        orderBy: [{ id: "desc" }],
        include: { plan: { select: { priceInr: true, code: true, name: true } } },
      }),
      prisma.subscriptionPlan.findMany({
        where: { planScope: "supplier", isActive: true, isPublic: true },
        orderBy: [{ sortOrder: "asc" }, { priceInr: "asc" }, { id: "asc" }],
      }),
      prisma.supplierSubscriptionPayment.findMany({
        where: { supplierAccountId },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: { plan: { select: { code: true, name: true } } },
      }),
      prisma.supplier.count({
        where: { supplierAccountId, connectionStatus: "linked" },
      }),
      prisma.supplierUser.count({
        where: { supplierAccountId, active: true },
      }),
      prisma.supplierCatalogItem.count({
        where: { supplierAccountId },
      }),
      prisma.purchaseOrder.count({
        where: {
          supplier: { supplierAccountId },
          status: { not: "draft" },
          poDate: { gte: monthStartUtc },
        },
      }),
      prisma.supplierCatalogItem.count({
        where: { supplierAccountId, schemeActive: true },
      }),
    ]);

    const usageMap: Record<string, number> = {
      maxConnectedStores: connectedStoresCount,
      maxSupplierStaff: staffCount,
      maxCatalogSkus: catalogCount,
      maxMonthlyOrders: monthlyOrdersCount,
      maxActiveSchemes: activeSchemesCount,
    };

    const usageMeters = SUPPLIER_QUOTA_REGISTRY.map((q) => {
      const used = usageMap[q.key] ?? 0;
      const limit = entitlements.limits[q.key];
      const percent =
        limit === -1 ? 0 : limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : used > 0 ? 100 : 0;
      return {
        key: q.key,
        label: q.label,
        unit: q.unit,
        description: q.description,
        used,
        limit,
        percent,
      };
    });

    let prorationCreditInr = 0;
    if (
      latestSub &&
      latestSub.status === "active" &&
      Number(latestSub.plan.priceInr) > 0 &&
      latestSub.currentPeriodEnd > now
    ) {
      const totalMs = Math.max(
        86_400_000,
        latestSub.currentPeriodEnd.getTime() - latestSub.currentPeriodStart.getTime()
      );
      const remMs = Math.max(0, latestSub.currentPeriodEnd.getTime() - now.getTime());
      prorationCreditInr =
        Math.round(Number(latestSub.plan.priceInr) * (remMs / totalMs) * 100) / 100;
    }

    const effRazorpay = await resolveEffectiveRazorpayCredentials();

    return NextResponse.json({
      success: true,
      entitlements,
      subscriptionDetails: latestSub
        ? {
            id: latestSub.id,
            status: latestSub.status,
            billingMode: latestSub.billingMode,
            razorpaySubscriptionId: latestSub.razorpaySubscriptionId,
            autoRenew: latestSub.autoRenew,
            cancelAtPeriodEnd: latestSub.cancelAtPeriodEnd,
            cancelledAt: latestSub.cancelledAt,
            currentPeriodStart: latestSub.currentPeriodStart,
            currentPeriodEnd: latestSub.currentPeriodEnd,
            currentPlanPriceInr: Number(latestSub.plan.priceInr),
            prorationCreditInr,
          }
        : null,
      accountInfo,
      platformCompany: platformCfg || {
        platformName: "Medical POS Cloud",
        legalEntityName: "Medical POS SaaS Pvt. Ltd.",
        gstNo: null,
        sacCode: "998314",
        billingAddress: "India",
        supportEmail: null,
        supportPhone: null,
      },
      usageMeters,
      plans: plans.map((p) => ({
        id: p.id,
        planScope: p.planScope,
        code: p.code,
        name: p.name,
        tagline: p.tagline,
        description: p.description,
        billingCycle: p.billingCycle,
        intervalCount: p.intervalCount,
        priceInr: Number(p.priceInr),
        setupFeeInr: Number(p.setupFeeInr),
        trialDays: p.trialDays,
        isRecommended: p.isRecommended,
        razorpayReady: Boolean(p.razorpayPlanId && p.razorpaySyncStatus === "synced"),
        limits: {
          maxConnectedStores: p.maxConnectedStores,
          maxSupplierStaff: p.maxSupplierStaff,
          maxCatalogSkus: p.maxCatalogSkus,
          maxMonthlyOrders: p.maxMonthlyOrders,
          maxActiveSchemes: p.maxActiveSchemes,
        },
        features: parseSupplierFeaturesJson(p.featuresJson),
      })),
      payments: payments.map((pay) => ({
        id: pay.id,
        invoiceNo: pay.invoiceNo,
        planCode: pay.plan.code,
        planName: pay.plan.name,
        amountSubtotal: Number(pay.amountSubtotal),
        gstPercent: Number(pay.gstPercent),
        gstAmount: Number(pay.gstAmount),
        totalAmount: Number(pay.totalAmount),
        currency: pay.currency,
        paymentType: pay.paymentType,
        status: pay.status,
        paymentMethod: pay.paymentMethod,
        paidAt: pay.paidAt,
        createdAt: pay.createdAt,
      })),
      featureRegistry: SUPPLIER_FEATURE_REGISTRY,
      quotaRegistry: SUPPLIER_QUOTA_REGISTRY,
      razorpayConfigured: Boolean(effRazorpay.keyId && effRazorpay.keySecret),
      razorpayKeyId: effRazorpay.keyId || null,
    });
  } catch (err: any) {
    console.error("[GET /api/supplier/billing/status Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to load distributor billing status" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_billing" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const supplierAccountId = auth.session.supplierAccountId;

  try {
    const body = await req.json();
    const action = String(body.action || "").toLowerCase();

    const latestSub = await prisma.supplierSubscription.findFirst({
      where: { supplierAccountId, status: { in: ["active", "trialing", "grace_period"] } },
      orderBy: [{ id: "desc" }],
      include: { plan: true },
    });

    if (!latestSub || Number(latestSub.plan.priceInr) <= 0) {
      return NextResponse.json(
        { success: false, message: "No active paid plan found to cancel." },
        { status: 404 }
      );
    }

    if (action === "cancel_subscription") {
      if (latestSub.razorpaySubscriptionId && (await isRazorpayConfiguredAsync())) {
        try {
          await razorpayRequest(
            "POST",
            `/subscriptions/${latestSub.razorpaySubscriptionId}/cancel`,
            { cancel_at_cycle_end: 1 }
          );
        } catch (rzpErr: any) {
          console.warn("[Razorpay Cancel Supplier Sub Notice]:", rzpErr?.message || rzpErr);
        }
      }

      const updated = await prisma.supplierSubscription.update({
        where: { id: latestSub.id },
        data: {
          cancelAtPeriodEnd: true,
          autoRenew: false,
          cancelledAt: new Date(),
        },
      });

      await Promise.all([
        logSupplierAudit({
          supplierAccountId,
          supplierUserId: auth.session.supplierUserId,
          action: "SUPPLIER_SUBSCRIPTION_CANCEL_SCHEDULED",
          entity: "supplier_subscriptions",
          entityId: updated.id,
          details: { currentPeriodEnd: updated.currentPeriodEnd.toISOString() },
          ipAddress: getClientIp(req),
        }),
        logPlatformAudit({
          action: "SUPPLIER_CANCEL_AT_PERIOD_END_ENABLED",
          entity: "supplier_subscriptions",
          entityId: updated.id,
          details: { supplierAccountId, planCode: latestSub.plan.code },
          ipAddress: getClientIp(req),
        }),
      ]);

      invalidateSupplierEntitlements(supplierAccountId);
      return NextResponse.json({
        success: true,
        subscription: updated,
        message: `Auto-renewal turned off. Your paid plan remains active until ${updated.currentPeriodEnd.toLocaleDateString(
          "en-IN"
        )}.`,
      });
    }

    return NextResponse.json({ success: false, message: "Unsupported billing action." }, { status: 400 });
  } catch (err: any) {
    console.error("[PATCH /api/supplier/billing/status Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to update renewal setting" },
      { status: 500 }
    );
  }
}
