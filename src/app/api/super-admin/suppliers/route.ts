import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySuperAdminRequest } from "@/lib/auth";
import { normalizeMonthlyMrr } from "@/lib/saasFeatures";
import { ensureDefaultSupplierPlansSeeded } from "@/lib/supplierFeatures";

/**
 * CEO / Super Admin Global Distributors Directory API
 * (`GET /api/super-admin/suppliers`)
 */
export async function GET(req: NextRequest) {
  const auth = await verifySuperAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const search = (searchParams.get("search") || "").trim().toLowerCase();
  const statusFilter = (searchParams.get("status") || "all").toLowerCase();
  const planFilter = (searchParams.get("planCode") || "all").toUpperCase();
  const verifiedFilter = (searchParams.get("verified") || "all").toLowerCase();

  try {
    await ensureDefaultSupplierPlansSeeded().catch(() => {});

    const now = new Date();
    const monthStartUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));

    const [accounts, plans, activeSubs] = await Promise.all([
      prisma.supplierAccount.findMany({
        orderBy: [{ id: "desc" }],
        include: {
          suppliers: {
            where: { connectionStatus: "linked" },
            select: {
              id: true,
              storeId: true,
              name: true,
              store: { select: { id: true, storeName: true, city: true } },
              _count: { select: { purchaseOrders: true, batches: true } },
            },
          },
          supplierUsers: {
            select: { id: true, name: true, username: true, role: true, active: true, lastLogin: true },
          },
          _count: {
            select: {
              catalogItems: true,
              returnClaims: true,
              rfqQuotes: true,
              auditLogs: true,
            },
          },
          subscriptions: {
            orderBy: { id: "desc" },
            take: 1,
            include: {
              plan: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  priceInr: true,
                  billingCycle: true,
                  intervalCount: true,
                },
              },
            },
          },
        },
      }),
      prisma.subscriptionPlan.findMany({
        where: { planScope: "supplier", isActive: true },
        orderBy: [{ sortOrder: "asc" }, { priceInr: "asc" }],
        select: { id: true, code: true, name: true, priceInr: true, billingCycle: true },
      }),
      prisma.supplierSubscription.findMany({
        where: { status: { in: ["active", "grace_period"] } },
        orderBy: { id: "desc" },
        include: {
          plan: { select: { priceInr: true, billingCycle: true, intervalCount: true, code: true } },
        },
      }),
    ]);

    let supplierMrr = 0;
    const seenMrrAcc = new Set<number>();
    for (const s of activeSubs) {
      const price = Number(s.plan.priceInr);
      if (price > 0 && (!s.currentPeriodEnd || s.currentPeriodEnd >= now) && !seenMrrAcc.has(s.supplierAccountId)) {
        seenMrrAcc.add(s.supplierAccountId);
        supplierMrr += normalizeMonthlyMrr(price, s.plan.billingCycle, s.plan.intervalCount);
      }
    }

    const monthlyOrdersCountMap = new Map<number, number>();
    const poGroups = await prisma.purchaseOrder.findMany({
      where: {
        status: { not: "draft" },
        poDate: { gte: monthStartUtc },
        supplier: { supplierAccountId: { not: null } },
      },
      select: { supplier: { select: { supplierAccountId: true } } },
    });
    for (const po of poGroups) {
      const accId = po.supplier?.supplierAccountId;
      if (accId) {
        monthlyOrdersCountMap.set(accId, (monthlyOrdersCountMap.get(accId) || 0) + 1);
      }
    }

    let paidCount = 0;
    let freeCount = 0;
    let verifiedCount = 0;
    let suspendedCount = 0;

    const enriched = accounts.map((acc) => {
      const latestSub = acc.subscriptions[0] || null;
      const planCode = latestSub?.plan?.code || "SUPPLIER_FREE";
      const planName = latestSub?.plan?.name || "Free Distributor";
      const planPrice = Number(latestSub?.plan?.priceInr || 0);
      const subStatus = latestSub?.status || "active";

      if (acc.accountStatus === "suspended") suspendedCount++;
      if (acc.isVerifiedDirectory) verifiedCount++;
      if (planPrice > 0 && (subStatus === "active" || subStatus === "grace_period")) {
        paidCount++;
      } else {
        freeCount++;
      }

      const activeUsers = acc.supplierUsers.filter((u) => u.active).length;
      const lastLogin = acc.supplierUsers.reduce<Date | null>((latest, u) => {
        if (!u.lastLogin) return latest;
        if (!latest || u.lastLogin > latest) return u.lastLogin;
        return latest;
      }, null);

      const totalPos = acc.suppliers.reduce((sum, s) => sum + s._count.purchaseOrders, 0);

      return {
        id: acc.id,
        companyName: acc.companyName,
        contactName: acc.contactName,
        phone: acc.phone,
        email: acc.email,
        city: acc.city,
        state: acc.state,
        gstNo: acc.gstNo,
        dlNo: acc.dlNo,
        inviteCode: acc.inviteCode,
        accountStatus: acc.accountStatus,
        isVerifiedDirectory: acc.isVerifiedDirectory,
        planCode,
        planName,
        planPrice,
        subscriptionStatus: subStatus,
        currentPeriodEnd: latestSub?.currentPeriodEnd || null,
        connectedStoresCount: acc.suppliers.length,
        connectedStoresPreview: acc.suppliers.slice(0, 3).map((s) => s.store?.storeName || s.name),
        staffCount: acc.supplierUsers.length,
        activeStaffCount: activeUsers,
        catalogCount: acc._count.catalogItems,
        monthlyOrdersCount: monthlyOrdersCountMap.get(acc.id) || 0,
        totalOrdersCount: totalPos,
        returnClaimsCount: acc._count.returnClaims,
        auditLogsCount: acc._count.auditLogs,
        lastLogin,
        createdAt: acc.createdAt,
      };
    });

    const filtered = enriched.filter((row) => {
      if (statusFilter !== "all" && row.accountStatus.toLowerCase() !== statusFilter) return false;
      if (planFilter !== "ALL" && row.planCode.toUpperCase() !== planFilter) return false;
      if (verifiedFilter === "verified" && !row.isVerifiedDirectory) return false;
      if (verifiedFilter === "unverified" && row.isVerifiedDirectory) return false;
      if (search) {
        const hay = [
          row.companyName,
          row.contactName,
          row.email,
          row.phone,
          row.gstNo,
          row.dlNo,
          row.city,
          row.state,
          row.inviteCode,
          row.planName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return NextResponse.json({
      success: true,
      suppliers: filtered,
      plans: plans.map((p) => ({ ...p, priceInr: Number(p.priceInr) })),
      summary: {
        totalDistributors: accounts.length,
        paidDistributors: paidCount,
        freeDistributors: freeCount,
        verifiedDirectoryCount: verifiedCount,
        suspendedCount,
        monthlyPlanRevenue: Math.round(supplierMrr * 100) / 100,
      },
    });
  } catch (err: any) {
    console.error("[GET /api/super-admin/suppliers Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to load distributors list" },
      { status: 500 }
    );
  }
}
