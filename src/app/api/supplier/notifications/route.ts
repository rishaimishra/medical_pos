import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { resolveSupplierEntitlements } from "@/lib/entitlements";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";

/**
 * Supplier Notification Bell & CEO Platform Broadcasts API
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const accountId = auth.session.supplierAccountId;

  try {
    const [entitlements, linkedCtx] = await Promise.all([
      resolveSupplierEntitlements(accountId),
      getLinkedStoreSupplierContext(accountId, auth.session.supplierId),
    ]);

    const supplierIds = linkedCtx.supplierIds;
    const now = new Date();
    const plus90Days = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    const [
      pendingQuotes,
      readyToShip,
      unreadMessages,
      pendingStoreInvites,
      pendingReturns,
      openPriceRequests,
      nearExpiryCount,
      announcements,
    ] = await Promise.all([
      supplierIds.length > 0
        ? prisma.purchaseOrder.count({ where: { supplierId: { in: supplierIds }, status: "pending" } })
        : Promise.resolve(0),
      supplierIds.length > 0
        ? prisma.purchaseOrder.count({ where: { supplierId: { in: supplierIds }, status: "confirmed" } })
        : Promise.resolve(0),
      supplierIds.length > 0
        ? prisma.supplierMessage.count({
            where: { supplierId: { in: supplierIds }, direction: "out", status: "unread" },
          })
        : Promise.resolve(0),
      prisma.supplier.count({
        where: { supplierAccountId: accountId, connectionStatus: "pending_supplier_approval" },
      }),
      prisma.supplierReturnClaim.count({
        where: {
          status: "pending",
          OR: [
            { supplierAccountId: accountId },
            ...(supplierIds.length > 0 ? [{ supplierId: { in: supplierIds } }] : []),
          ],
        },
      }),
      entitlements.features.supplierDirectoryAndRfqs
        ? prisma.supplierRfq.count({
            where: {
              status: "open",
              quotes: { none: { supplierAccountId: accountId } },
            },
          })
        : Promise.resolve(0),
      entitlements.features.supplierNearExpiryAlerts && supplierIds.length > 0
        ? prisma.batch.count({
            where: {
              supplierId: { in: supplierIds },
              quantity: { gt: 0 },
              expiryDate: { lte: plus90Days },
            },
          })
        : Promise.resolve(0),
      prisma.platformAnnouncement.findMany({
        where: {
          active: true,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          targetAudience: { in: ["suppliers", "all"] },
          AND: [
            {
              OR: [
                { targetSupplierAccountId: null },
                { targetSupplierAccountId: accountId },
              ],
            },
            {
              OR: [
                { targetPlanCode: null },
                { targetPlanCode: entitlements.planCode },
              ],
            },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    const totalAttention =
      pendingQuotes +
      readyToShip +
      unreadMessages +
      pendingStoreInvites +
      pendingReturns +
      openPriceRequests +
      nearExpiryCount +
      announcements.length;

    return NextResponse.json({
      success: true,
      counts: {
        pendingQuotes,
        readyToShip,
        unreadMessages,
        pendingStoreInvites,
        pendingReturns,
        openPriceRequests,
        nearExpiryCount,
        announcements: announcements.length,
        totalAttention,
      },
      announcements,
      billingAlert: entitlements.inGracePeriod
        ? "Your subscription renewal is pending. Please renew under Plan & Billing to avoid service lock."
        : entitlements.isReadOnlyLocked
        ? "Your distributor account is currently restricted. Visit Plan & Billing or contact support."
        : null,
    });
  } catch (error: any) {
    console.error("GET /api/supplier/notifications error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load notifications" },
      { status: 500 }
    );
  }
}
