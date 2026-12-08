import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { checkSupplierQuota, invalidateSupplierEntitlements, resolveSupplierEntitlements } from "@/lib/entitlements";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { escapeHtml, sendEmail } from "@/lib/email";

/**
 * Supplier Connected Pharmacies & Store Switcher API
 * GET: Connected pharmacies, pending invites/requests, invite code, and searchable pharmacy list
 * POST: Request to connect with a pharmacy, or approve/decline a store invite
 * DELETE: Disconnect from a pharmacy (keeps bill and Khata history intact)
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").trim();

  try {
    const account = await prisma.supplierAccount.findUnique({
      where: { id: auth.session.supplierAccountId },
    });

    if (!account) {
      return NextResponse.json({ success: false, message: "Distributor account not found." }, { status: 404 });
    }

    const entitlements = await resolveSupplierEntitlements(account.id);

    const links = await prisma.supplier.findMany({
      where: {
        OR: [
          { supplierAccountId: account.id },
          ...(auth.session.supplierId ? [{ id: auth.session.supplierId, storeId: { not: null } }] : []),
        ],
      },
      include: {
        store: {
          select: {
            id: true,
            storeName: true,
            city: true,
            state: true,
            storePhone: true,
            storeEmail: true,
            storeStatus: true,
          },
        },
        _count: {
          select: { purchaseOrders: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const connectedStores = links.filter((l) => l.connectionStatus === "linked" && l.store);
    const pendingFromStores = links.filter((l) => l.connectionStatus === "pending_supplier_approval" && l.store);
    const pendingToStores = links.filter((l) => l.connectionStatus === "pending_store_approval" && l.store);

    let searchableStores: Array<{
      id: number;
      storeName: string;
      city: string | null;
      state: string | null;
      connectionStatus: string | null;
    }> = [];

    if (query.length >= 2) {
      const found = await prisma.settings.findMany({
        where: {
          setupDone: true,
          storeStatus: { in: ["active", "trialing"] },
          OR: [
            { storeName: { contains: query, mode: "insensitive" } },
            { city: { contains: query, mode: "insensitive" } },
            { state: { contains: query, mode: "insensitive" } },
          ],
        },
        select: {
          id: true,
          storeName: true,
          city: true,
          state: true,
        },
        take: 15,
        orderBy: { storeName: "asc" },
      });

      const statusByStoreId = new Map<number, string>();
      for (const l of links) {
        if (l.storeId) statusByStoreId.set(l.storeId, l.connectionStatus);
      }

      searchableStores = found.map((st) => ({
        ...st,
        connectionStatus: statusByStoreId.get(st.id) || null,
      }));
    }

    return NextResponse.json({
      success: true,
      account: {
        id: account.id,
        companyName: account.companyName,
        inviteCode: account.inviteCode,
        city: account.city,
        state: account.state,
        isVerifiedDirectory: account.isVerifiedDirectory,
        defaultPaymentTerms: account.defaultPaymentTerms,
      },
      connectedStores,
      pendingFromStores,
      pendingToStores,
      searchableStores,
      maxConnectedStores: entitlements.limits.maxConnectedStores,
      connectedCount: connectedStores.length,
    });
  } catch (error: any) {
    console.error("GET /api/supplier/stores error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load connected pharmacies" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const action = String(body.action || "request_join").trim();
    const accountId = auth.session.supplierAccountId;
    const ip = getClientIp(req);

    if (action === "approve_store_invite") {
      const supplierRecordId = parseInt(String(body.supplierRecordId || ""), 10);
      if (isNaN(supplierRecordId)) {
        return NextResponse.json({ success: false, message: "Invalid pharmacy request selected." }, { status: 400 });
      }

      const existing = await prisma.supplier.findFirst({
        where: { id: supplierRecordId, supplierAccountId: accountId },
        include: { store: { select: { id: true, storeName: true } } },
      });
      if (!existing) {
        return NextResponse.json({ success: false, message: "Connection request not found." }, { status: 404 });
      }

      if (existing.connectionStatus !== "linked") {
        const quota = await checkSupplierQuota(accountId, "maxConnectedStores");
        if (!quota.allowed && quota.response) return quota.response;
      }

      const updated = await prisma.supplier.update({
        where: { id: existing.id },
        data: { connectionStatus: "linked" },
      });

      invalidateSupplierEntitlements(accountId);
      await logSupplierAudit({
        supplierAccountId: accountId,
        supplierUserId: auth.session.supplierUserId,
        storeId: existing.storeId,
        action: "SUPPLIER_STORE_INVITE_APPROVED",
        entity: "Supplier",
        entityId: existing.id,
        details: { storeName: existing.store?.storeName },
        ipAddress: ip,
      });

      return NextResponse.json({
        success: true,
        message: `Connected with ${existing.store?.storeName || "pharmacy"}! You can now handle their orders together.`,
        supplier: updated,
      });
    }

    if (action === "decline_store_invite") {
      const supplierRecordId = parseInt(String(body.supplierRecordId || ""), 10);
      if (isNaN(supplierRecordId)) {
        return NextResponse.json({ success: false, message: "Invalid request selected." }, { status: 400 });
      }

      const existing = await prisma.supplier.findFirst({
        where: { id: supplierRecordId, supplierAccountId: accountId },
      });
      if (!existing) {
        return NextResponse.json({ success: false, message: "Request not found." }, { status: 404 });
      }

      await prisma.supplier.update({
        where: { id: existing.id },
        data: { connectionStatus: "unlinked" },
      });

      invalidateSupplierEntitlements(accountId);
      await logSupplierAudit({
        supplierAccountId: accountId,
        supplierUserId: auth.session.supplierUserId,
        storeId: existing.storeId,
        action: "SUPPLIER_STORE_INVITE_DECLINED",
        entity: "Supplier",
        entityId: existing.id,
        ipAddress: ip,
      });

      return NextResponse.json({ success: true, message: "Connection request declined." });
    }

    if (action === "request_join") {
      const storeId = parseInt(String(body.storeId || ""), 10);
      if (isNaN(storeId)) {
        return NextResponse.json({ success: false, message: "Please select a pharmacy store." }, { status: 400 });
      }

      const quota = await checkSupplierQuota(accountId, "maxConnectedStores");
      if (!quota.allowed && quota.response) return quota.response;

      const [account, targetStore] = await Promise.all([
        prisma.supplierAccount.findUnique({ where: { id: accountId } }),
        prisma.settings.findUnique({
          where: { id: storeId },
          select: { id: true, storeName: true, storeEmail: true, storeStatus: true },
        }),
      ]);

      if (!account || !targetStore) {
        return NextResponse.json({ success: false, message: "Pharmacy store not found." }, { status: 404 });
      }

      const existing = await prisma.supplier.findFirst({
        where: { storeId, supplierAccountId: accountId },
      });

      if (existing && existing.connectionStatus === "linked") {
        return NextResponse.json({
          success: true,
          message: `You are already connected with ${targetStore.storeName}.`,
        });
      }

      let linkRecord;
      if (existing) {
        linkRecord = await prisma.supplier.update({
          where: { id: existing.id },
          data: {
            connectionStatus:
              existing.connectionStatus === "pending_supplier_approval"
                ? "linked"
                : "pending_store_approval",
          },
        });
      } else {
        linkRecord = await prisma.supplier.create({
          data: {
            storeId,
            supplierAccountId: account.id,
            connectionStatus: "pending_store_approval",
            name: account.companyName,
            contact: account.contactName || auth.session.name,
            phone: account.phone,
            email: account.email,
            address: account.address,
            gstNo: account.gstNo,
            dlNo: account.dlNo,
            paymentTerms: account.defaultPaymentTerms || 30,
          },
        });
      }

      const noteText =
        linkRecord.connectionStatus === "linked"
          ? `Distributor ${account.companyName} accepted your store invitation and is now connected.`
          : `Distributor ${account.companyName} (${account.phone}${account.city ? `, ${account.city}` : ""}) wants to connect with your pharmacy using Code ${account.inviteCode}. Open Suppliers in Admin to approve this connection.`;

      await prisma.supplierMessage.create({
        data: {
          storeId,
          supplierId: linkRecord.id,
          supplierName: account.companyName,
          senderEmail: account.email,
          subject:
            linkRecord.connectionStatus === "linked"
              ? "Distributor Connected"
              : "New Connection Request from Distributor",
          message: noteText,
          direction: "in",
          status: "unread",
        },
      });

      if (targetStore.storeEmail) {
        sendEmail({
          to: targetStore.storeEmail,
          subject: `[Supplier Request] ${account.companyName} wants to connect with ${targetStore.storeName}`,
          html: `<p>${escapeHtml(noteText)}</p>`,
          text: noteText,
          storeId,
        }).catch(() => {});
      }

      invalidateSupplierEntitlements(accountId);
      await logSupplierAudit({
        supplierAccountId: accountId,
        supplierUserId: auth.session.supplierUserId,
        storeId,
        action: "SUPPLIER_STORE_JOIN_REQUESTED",
        entity: "Supplier",
        entityId: linkRecord.id,
        details: { storeName: targetStore.storeName, status: linkRecord.connectionStatus },
        ipAddress: ip,
      });

      return NextResponse.json({
        success: true,
        message:
          linkRecord.connectionStatus === "linked"
            ? `Connected with ${targetStore.storeName}!`
            : `Connection request sent to ${targetStore.storeName}. Once the store owner approves it, their orders will appear here.`,
        supplier: linkRecord,
      });
    }

    return NextResponse.json({ success: false, message: "Unsupported action." }, { status: 400 });
  } catch (error: any) {
    console.error("POST /api/supplier/stores error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update pharmacy connection" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requireOwner: true });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = parseInt(searchParams.get("id") || "", 10);
    if (isNaN(id)) {
      return NextResponse.json({ success: false, message: "Valid link id is required." }, { status: 400 });
    }

    const existing = await prisma.supplier.findFirst({
      where: { id, supplierAccountId: auth.session.supplierAccountId },
      include: { store: { select: { storeName: true } } },
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Connected pharmacy not found." }, { status: 404 });
    }

    await prisma.supplier.update({
      where: { id: existing.id },
      data: { connectionStatus: "unlinked" },
    });

    invalidateSupplierEntitlements(auth.session.supplierAccountId);
    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      storeId: existing.storeId,
      action: "SUPPLIER_STORE_UNLINKED",
      entity: "Supplier",
      entityId: existing.id,
      details: { storeName: existing.store?.storeName },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      message: `Disconnected from ${existing.store?.storeName || "pharmacy"}. Past bill history is safely kept.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/supplier/stores error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to disconnect pharmacy" },
      { status: 500 }
    );
  }
}
