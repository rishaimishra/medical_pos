import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { hashPassword, verifySuperAdminRequest } from "@/lib/auth";
import { getClientIp, logPlatformAudit, logSupplierAudit } from "@/lib/audit";
import {
  invalidateSupplierEntitlements,
  resolveSupplierEntitlements,
} from "@/lib/entitlements";
import {
  calculateSaasTaxFromSubtotal,
  computeSubscriptionPeriodEnd,
  generateNextSupplierSubscriptionInvoiceNo,
} from "@/lib/razorpay";
import {
  SUPPLIER_FEATURE_REGISTRY,
  SUPPLIER_QUOTA_REGISTRY,
  parseSupplierCustomFeaturesJson,
  parseSupplierCustomLimitsJson,
} from "@/lib/supplierFeatures";

/**
 * CEO / Super Admin 360° Single Distributor Management API
 * (`GET / PATCH /api/super-admin/suppliers/[id]`)
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifySuperAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { id: rawId } = await params;
  const supplierAccountId = parseInt(rawId, 10);
  if (!supplierAccountId || isNaN(supplierAccountId)) {
    return NextResponse.json({ success: false, message: "Invalid distributor ID" }, { status: 400 });
  }

  try {
    const account = await prisma.supplierAccount.findUnique({ where: { id: supplierAccountId } });
    if (!account) {
      return NextResponse.json({ success: false, message: "Distributor not found" }, { status: 404 });
    }

    const now = new Date();
    const monthStartUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));

    const [
      entitlements,
      linkedStores,
      staffUsers,
      customRoles,
      subscriptions,
      payments,
      catalogCount,
      activeSchemesCount,
      monthlyOrdersCount,
      recentOrders,
      recentClaims,
      supplierAuditLogs,
      platformAuditLogs,
      allSupplierPlans,
    ] = await Promise.all([
      resolveSupplierEntitlements(supplierAccountId),
      prisma.supplier.findMany({
        where: { supplierAccountId },
        include: {
          store: {
            select: { id: true, storeName: true, storeStatus: true, city: true, state: true },
          },
          _count: { select: { purchaseOrders: true, batches: true, payments: true } },
        },
        orderBy: { id: "asc" },
      }),
      prisma.supplierUser.findMany({
        where: { supplierAccountId },
        include: { customRole: { select: { id: true, name: true, slug: true } } },
        orderBy: [{ active: "desc" }, { id: "asc" }],
      }),
      prisma.supplierRole.findMany({
        where: { supplierAccountId },
        orderBy: { name: "asc" },
      }),
      prisma.supplierSubscription.findMany({
        where: { supplierAccountId },
        orderBy: { id: "desc" },
        include: { plan: true },
        take: 10,
      }),
      prisma.supplierSubscriptionPayment.findMany({
        where: { supplierAccountId },
        orderBy: { createdAt: "desc" },
        include: { plan: { select: { code: true, name: true } } },
        take: 25,
      }),
      prisma.supplierCatalogItem.count({ where: { supplierAccountId } }),
      prisma.supplierCatalogItem.count({ where: { supplierAccountId, schemeActive: true } }),
      prisma.purchaseOrder.count({
        where: { supplier: { supplierAccountId }, status: { not: "draft" }, poDate: { gte: monthStartUtc } },
      }),
      prisma.purchaseOrder.findMany({
        where: { supplier: { supplierAccountId }, status: { not: "draft" } },
        orderBy: { id: "desc" },
        take: 20,
        include: {
          supplier: { select: { id: true, name: true, store: { select: { storeName: true } } } },
          branch: { select: { code: true, name: true } },
        },
      }),
      prisma.supplierReturnClaim.findMany({
        where: { supplierAccountId },
        orderBy: { id: "desc" },
        take: 15,
        include: { store: { select: { storeName: true } }, creditNote: true },
      }),
      prisma.supplierAuditLog.findMany({
        where: { supplierAccountId },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { supplierUser: { select: { name: true, username: true, role: true } } },
      }),
      prisma.platformAuditLog.findMany({
        where: {
          OR: [
            { entity: "supplier_accounts", entityId: supplierAccountId },
            { details: { contains: `"supplierAccountId":${supplierAccountId}` } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 30,
        include: { platformUser: { select: { name: true, role: true } } },
      }),
      prisma.subscriptionPlan.findMany({
        where: { planScope: "supplier", isActive: true },
        orderBy: [{ sortOrder: "asc" }, { priceInr: "asc" }],
      }),
    ]);

    const connectedLinkedCount = linkedStores.filter((s) => s.connectionStatus === "linked").length;
    const activeStaffCount = staffUsers.filter((u) => u.active).length;

    const latestSub = subscriptions[0] || null;
    const customLimits = parseSupplierCustomLimitsJson(latestSub?.customLimitsJson);
    const customFeatures = parseSupplierCustomFeaturesJson(latestSub?.customFeaturesJson);

    return NextResponse.json({
      success: true,
      account,
      entitlements,
      usage: {
        maxConnectedStores: connectedLinkedCount,
        maxSupplierStaff: activeStaffCount,
        maxCatalogSkus: catalogCount,
        maxMonthlyOrders: monthlyOrdersCount,
        maxActiveSchemes: activeSchemesCount,
      },
      customLimits,
      customFeatures,
      linkedStores: linkedStores.map((s) => ({
        id: s.id,
        storeId: s.storeId,
        storeName: s.store?.storeName || s.name,
        storeStatus: s.store?.storeStatus || "active",
        city: s.store?.city,
        state: s.store?.state,
        connectionStatus: s.connectionStatus,
        paymentTerms: s.paymentTerms,
        ordersCount: s._count.purchaseOrders,
        batchesCount: s._count.batches,
        paymentsCount: s._count.payments,
      })),
      staffUsers: staffUsers.map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username,
        email: u.email,
        phone: u.phone,
        role: u.role,
        customRoleName: u.customRole?.name || null,
        active: u.active,
        verified: u.verified,
        lastLogin: u.lastLogin,
        createdAt: u.createdAt,
      })),
      customRoles,
      subscriptions,
      payments: payments.map((p) => ({
        ...p,
        amountSubtotal: Number(p.amountSubtotal),
        gstAmount: Number(p.gstAmount),
        totalAmount: Number(p.totalAmount),
      })),
      recentOrders: recentOrders.map((po) => ({
        id: po.id,
        poNumber: po.poNumber,
        poDate: po.poDate,
        status: po.status,
        total: Number(po.total),
        invoiceNo: po.invoiceNo,
        storeName: po.supplier?.store?.storeName || po.supplier?.name || "Store",
        branchName: po.branch?.name || "Main",
      })),
      recentClaims: recentClaims.map((c) => ({
        ...c,
        totalAmount: Number(c.totalAmount),
        storeName: c.store?.storeName,
        creditNoteNo: c.creditNote?.creditNoteNo || null,
      })),
      supplierAuditLogs,
      platformAuditLogs,
      plans: allSupplierPlans.map((p) => ({ ...p, priceInr: Number(p.priceInr) })),
      featureRegistry: SUPPLIER_FEATURE_REGISTRY,
      quotaRegistry: SUPPLIER_QUOTA_REGISTRY,
    });
  } catch (err: any) {
    console.error("[GET /api/super-admin/suppliers/[id] Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to load distributor details" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifySuperAdminRequest(req, ["ceo", "platform_admin"]);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { id: rawId } = await params;
  const supplierAccountId = parseInt(rawId, 10);
  if (!supplierAccountId || isNaN(supplierAccountId)) {
    return NextResponse.json({ success: false, message: "Invalid distributor ID" }, { status: 400 });
  }

  const ip = getClientIp(req);

  try {
    const body = await req.json();
    const action = String(body.action || "").toLowerCase();

    const account = await prisma.supplierAccount.findUnique({ where: { id: supplierAccountId } });
    if (!account) {
      return NextResponse.json({ success: false, message: "Distributor not found" }, { status: 404 });
    }

    if (action === "toggle_account_status") {
      const nextStatus = String(body.accountStatus || "").toLowerCase();
      if (!["active", "suspended", "grace_period"].includes(nextStatus)) {
        return NextResponse.json({ success: false, message: "Invalid status." }, { status: 400 });
      }
      const updated = await prisma.supplierAccount.update({
        where: { id: supplierAccountId },
        data: {
          accountStatus: nextStatus,
          suspensionReason: nextStatus === "suspended" ? String(body.reason || "Paused by platform owner") : null,
          suspendedAt: nextStatus === "suspended" ? new Date() : null,
        },
      });
      invalidateSupplierEntitlements(supplierAccountId);
      await Promise.all([
        logPlatformAudit({
          platformUserId: auth.session.platformUserId,
          action: "SUPPLIER_ACCOUNT_STATUS_UPDATED",
          entity: "supplier_accounts",
          entityId: supplierAccountId,
          details: { supplierAccountId, nextStatus, reason: body.reason || null },
          ipAddress: ip,
        }),
        logSupplierAudit({
          supplierAccountId,
          action: "PLATFORM_UPDATED_ACCOUNT_STATUS",
          entity: "supplier_accounts",
          entityId: supplierAccountId,
          details: { nextStatus, reason: body.reason || null },
          ipAddress: ip,
        }),
      ]);
      return NextResponse.json({ success: true, account: updated });
    }

    if (action === "toggle_verified_directory") {
      const nextVerified = Boolean(body.isVerifiedDirectory);
      const updated = await prisma.supplierAccount.update({
        where: { id: supplierAccountId },
        data: { isVerifiedDirectory: nextVerified },
      });
      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        action: nextVerified ? "SUPPLIER_DIRECTORY_VERIFIED" : "SUPPLIER_DIRECTORY_UNVERIFIED",
        entity: "supplier_accounts",
        entityId: supplierAccountId,
        details: { supplierAccountId, companyName: account.companyName },
        ipAddress: ip,
      });
      return NextResponse.json({ success: true, isVerifiedDirectory: updated.isVerifiedDirectory });
    }

    if (action === "toggle_user_active") {
      const userId = parseInt(String(body.userId || ""), 10);
      const nextActive = Boolean(body.active);
      const targetUser = await prisma.supplierUser.findFirst({
        where: { id: userId, supplierAccountId },
      });
      if (!targetUser) {
        return NextResponse.json({ success: false, message: "Distributor user not found." }, { status: 404 });
      }
      if (targetUser.role.toLowerCase() === "owner" && targetUser.active && !nextActive) {
        const otherOwners = await prisma.supplierUser.count({
          where: { supplierAccountId, role: "owner", active: true, id: { not: userId } },
        });
        if (otherOwners < 1) {
          return NextResponse.json(
            { success: false, message: "Cannot disable the last active Owner login for this distributor." },
            { status: 400 }
          );
        }
      }
      const updated = await prisma.supplierUser.update({
        where: { id: userId },
        data: { active: nextActive },
      });
      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        action: updated.active ? "SUPPLIER_STAFF_ACTIVATED" : "SUPPLIER_STAFF_DEACTIVATED",
        entity: "supplier_users",
        entityId: userId,
        details: { supplierAccountId, username: updated.username },
        ipAddress: ip,
      });
      return NextResponse.json({ success: true, active: updated.active });
    }

    if (action === "reset_user_password") {
      const userId = parseInt(String(body.userId || ""), 10);
      const newPassword = String(body.newPassword || "");
      if (newPassword.length < 6) {
        return NextResponse.json(
          { success: false, message: "Password must be at least 6 characters." },
          { status: 400 }
        );
      }
      const targetUser = await prisma.supplierUser.findFirst({
        where: { id: userId, supplierAccountId },
      });
      if (!targetUser) {
        return NextResponse.json({ success: false, message: "Distributor user not found." }, { status: 404 });
      }
      const passwordHash = await hashPassword(newPassword);
      await prisma.supplierUser.update({
        where: { id: userId },
        data: { password: passwordHash },
      });
      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        action: "SUPPLIER_STAFF_PASSWORD_RESET",
        entity: "supplier_users",
        entityId: userId,
        details: { supplierAccountId, username: targetUser.username },
        ipAddress: ip,
      });
      return NextResponse.json({ success: true, message: `Password updated for ${targetUser.username}.` });
    }

    if (action === "grant_plan") {
      const planId = parseInt(String(body.planId || ""), 10);
      const periodDays = parseInt(String(body.periodDays || "30"), 10);
      const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
      if (!plan || plan.planScope !== "supplier") {
        return NextResponse.json({ success: false, message: "Valid distributor plan required." }, { status: 400 });
      }
      const now = new Date();
      const end =
        periodDays > 0
          ? new Date(now.getTime() + periodDays * 86_400_000)
          : computeSubscriptionPeriodEnd(now, plan.billingCycle, plan.intervalCount);

      const created = await runInTransaction(async (tx) => {
        await tx.supplierSubscription.updateMany({
          where: { supplierAccountId, status: { in: ["active", "trialing", "grace_period"] } },
          data: { status: "expired", autoRenew: false },
        });
        const sub = await tx.supplierSubscription.create({
          data: {
            supplierAccountId,
            planId: plan.id,
            status: "active",
            billingMode: "manual_grant",
            currentPeriodStart: now,
            currentPeriodEnd: end,
            autoRenew: false,
            grantedByPlatformUserId: auth.session!.platformUserId,
            notes: body.notes ? String(body.notes) : "Granted by Platform Owner",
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
        return sub;
      });
      invalidateSupplierEntitlements(supplierAccountId);
      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        action: "SUPPLIER_PLAN_MANUALLY_GRANTED",
        entity: "supplier_subscriptions",
        entityId: created.id,
        details: { supplierAccountId, planCode: plan.code, validUntil: end.toISOString() },
        ipAddress: ip,
      });
      return NextResponse.json({ success: true, subscription: created, message: `Assigned ${plan.name}.` });
    }

    if (action === "set_custom_overrides") {
      const latest = await prisma.supplierSubscription.findFirst({
        where: { supplierAccountId },
        orderBy: { id: "desc" },
      });
      if (!latest) {
        return NextResponse.json(
          { success: false, message: "Assign a plan first before setting custom limits." },
          { status: 400 }
        );
      }
      await prisma.supplierSubscription.update({
        where: { id: latest.id },
        data: {
          customLimitsJson: body.customLimits ? JSON.stringify(body.customLimits) : null,
          customFeaturesJson: body.customFeatures ? JSON.stringify(body.customFeatures) : null,
        },
      });
      invalidateSupplierEntitlements(supplierAccountId);
      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        action: "SUPPLIER_CUSTOM_LIMITS_UPDATED",
        entity: "supplier_subscriptions",
        entityId: latest.id,
        details: { supplierAccountId, customLimits: body.customLimits },
        ipAddress: ip,
      });
      return NextResponse.json({ success: true, message: "Custom distributor limits saved." });
    }

    if (action === "record_offline_payment") {
      const planId = parseInt(String(body.planId || ""), 10);
      const periodDays = Math.max(1, parseInt(String(body.periodDays || "30"), 10) || 30);
      const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
      if (!plan || plan.planScope !== "supplier") {
        return NextResponse.json({ success: false, message: "Valid distributor plan required." }, { status: 400 });
      }
      const subtotal =
        body.amountSubtotal !== undefined && Number(body.amountSubtotal) >= 0
          ? Number(body.amountSubtotal)
          : Number(plan.priceInr);
      const tax = calculateSaasTaxFromSubtotal(subtotal, 18);
      const now = new Date();
      const end = new Date(now.getTime() + periodDays * 86_400_000);

      const res = await runInTransaction(async (tx) => {
        await tx.supplierSubscription.updateMany({
          where: { supplierAccountId, status: { in: ["active", "trialing", "grace_period"] } },
          data: { status: "expired", autoRenew: false },
        });
        const sub = await tx.supplierSubscription.create({
          data: {
            supplierAccountId,
            planId: plan.id,
            status: "active",
            billingMode: "manual_grant",
            currentPeriodStart: now,
            currentPeriodEnd: end,
            autoRenew: false,
            grantedByPlatformUserId: auth.session!.platformUserId,
            notes: body.referenceNotes ? String(body.referenceNotes) : "Offline payment recorded",
          },
        });
        const invoiceNo = await generateNextSupplierSubscriptionInvoiceNo(tx);
        const payment = await tx.supplierSubscriptionPayment.create({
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
            paymentMethod: String(body.paymentMethod || "bank_neft"),
            paidAt: now,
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
        return { sub, payment };
      });
      invalidateSupplierEntitlements(supplierAccountId);
      await logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        action: "SUPPLIER_OFFLINE_PAYMENT_RECORDED",
        entity: "supplier_subscription_payments",
        entityId: res.payment.id,
        details: { supplierAccountId, invoiceNo: res.payment.invoiceNo, totalAmount: Number(res.payment.totalAmount) },
        ipAddress: ip,
      });
      return NextResponse.json({
        success: true,
        payment: res.payment,
        message: `Offline payment recorded (${res.payment.invoiceNo}).`,
      });
    }

    return NextResponse.json({ success: false, message: "Unsupported action." }, { status: 400 });
  } catch (err: any) {
    console.error("[PATCH /api/super-admin/suppliers/[id] Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to update distributor" },
      { status: 500 }
    );
  }
}
