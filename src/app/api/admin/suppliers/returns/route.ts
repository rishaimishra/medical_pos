import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { verifyAdminRequest } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { getClientIp, logAudit } from "@/lib/audit";
import { escapeHtml, sendEmail } from "@/lib/email";

/**
 * Store Admin API for sending Expired / Damaged Return Claims to Suppliers
 */
export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const storeId = auth.session.storeId ?? null;
  if (!storeId) {
    return NextResponse.json({ success: false, message: "Store context missing" }, { status: 400 });
  }

  const { searchParams } = new URL(req.url);
  const supplierIdParam = searchParams.get("supplierId");
  const mode = searchParams.get("mode") || "claims";

  try {
    if (mode === "batches" && supplierIdParam) {
      const supplierId = parseInt(supplierIdParam, 10);
      if (isNaN(supplierId)) return NextResponse.json({ success: true, batches: [] });
      const batches = await prisma.batch.findMany({
        where: {
          supplierId,
          quantity: { gt: 0 },
          medicine: { storeId },
        },
        include: {
          medicine: { select: { id: true, name: true, company: true } },
        },
        orderBy: { expiryDate: "asc" },
        take: 100,
      });
      return NextResponse.json({ success: true, batches });
    }

    const [claims, creditNotes] = await Promise.all([
      prisma.supplierReturnClaim.findMany({
        where: {
          storeId,
          ...(supplierIdParam && !isNaN(parseInt(supplierIdParam, 10))
            ? { supplierId: parseInt(supplierIdParam, 10) }
            : {}),
        },
        include: {
          supplier: { select: { id: true, name: true } },
          items: true,
          creditNote: true,
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.supplierCreditNote.findMany({
        where: { storeId },
        include: { supplier: { select: { id: true, name: true } } },
        orderBy: { issuedAt: "desc" },
        take: 60,
      }),
    ]);

    return NextResponse.json({ success: true, claims, creditNotes });
  } catch (error: any) {
    console.error("GET /api/admin/suppliers/returns error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load supplier returns" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  if (
    auth.session.role !== "admin" &&
    auth.session.role !== "manager" &&
    !hasPermission(auth.session, "manage_purchases")
  ) {
    return NextResponse.json({ success: false, message: "Permission denied" }, { status: 403 });
  }

  const storeId = auth.session.storeId ?? null;
  if (!storeId) {
    return NextResponse.json({ success: false, message: "Store context missing" }, { status: 400 });
  }

  try {
    const body = await req.json();
    const supplierId = parseInt(String(body.supplierId || ""), 10);
    const reason = String(body.reason || "Expired / Near-Expiry / Damaged stock return").trim();
    const notes = String(body.notes || "").trim() || null;
    const rawItems: any[] = Array.isArray(body.items) ? body.items : [];

    if (isNaN(supplierId) || rawItems.length === 0) {
      return NextResponse.json(
        { success: false, message: "Please select a supplier and at least one batch/medicine to return." },
        { status: 400 }
      );
    }

    const supplier = await prisma.supplier.findUnique({
      where: { id: supplierId },
      include: { supplierAccount: { select: { id: true, email: true, companyName: true } } },
    });
    if (!supplier || supplier.storeId !== storeId) {
      return NextResponse.json({ success: false, message: "Supplier not found." }, { status: 404 });
    }

    const cleanItems: Array<{
      batchId: number | null;
      medicineId: number | null;
      batchNo: string | null;
      itemName: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      condition: string;
    }> = [];

    for (const it of rawItems) {
      const qty = Math.max(1, parseInt(String(it.quantity || 0), 10) || 0);
      const unitPrice = Math.max(0, Number(it.unitPrice || 0));
      const itemName = String(it.itemName || "").trim();
      const batchId = it.batchId ? parseInt(String(it.batchId), 10) : null;
      if (!itemName || qty <= 0 || unitPrice <= 0) continue;

      if (batchId && !isNaN(batchId)) {
        const targetBatch = await prisma.batch.findUnique({
          where: { id: batchId },
          include: { medicine: { select: { storeId: true } } },
        });
        const pendingItems = await prisma.supplierReturnClaimItem.findMany({
          where: { batchId, claim: { storeId, status: "pending" } },
          select: { quantity: true },
        });
        if (!targetBatch || (targetBatch.medicine?.storeId && targetBatch.medicine.storeId !== storeId)) {
          return NextResponse.json(
            { success: false, message: `Selected batch '${it.batchNo || batchId}' does not belong to your store.` },
            { status: 404 }
          );
        }
        const alreadyPendingQty = pendingItems.reduce((s, r) => s + (r.quantity || 0), 0);
        const availableToClaim = Math.max(0, targetBatch.quantity - alreadyPendingQty);
        if (qty > availableToClaim) {
          return NextResponse.json(
            {
              success: false,
              message: `Only ${availableToClaim} unit(s) of batch ${targetBatch.batchNo} are available to claim (${alreadyPendingQty} already in pending returns).`,
            },
            { status: 400 }
          );
        }
      }

      cleanItems.push({
        batchId,
        medicineId: it.medicineId ? parseInt(String(it.medicineId), 10) : null,
        batchNo: it.batchNo ? String(it.batchNo).trim() : null,
        itemName,
        quantity: qty,
        unitPrice,
        totalPrice: Number((qty * unitPrice).toFixed(2)),
        condition: ["expired", "near_expiry", "damaged"].includes(String(it.condition))
          ? String(it.condition)
          : "expired",
      });
    }

    if (cleanItems.length === 0) {
      return NextResponse.json(
        { success: false, message: "Each returned item must have a valid quantity and price." },
        { status: 400 }
      );
    }

    const totalAmount = cleanItems.reduce((sum, i) => sum + i.totalPrice, 0);
    const claimNumber = `RET-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;

    const created = await runInTransaction(async (tx) => {
      const claim = await tx.supplierReturnClaim.create({
        data: {
          claimNumber,
          storeId,
          branchId: auth.session!.branchId || null,
          supplierId: supplier.id,
          supplierAccountId: supplier.supplierAccountId ?? null,
          status: "pending",
          reason,
          totalAmount,
          notes,
          createdByUserId: auth.session!.userId,
          items: { create: cleanItems },
        },
        include: { items: true },
      });

      await tx.supplierMessage.create({
        data: {
          storeId,
          supplierId: supplier.id,
          supplierName: supplier.name,
          senderEmail: supplier.email || null,
          subject: `Stock Return Request ${claimNumber} (₹${totalAmount.toFixed(2)})`,
          message: `Pharmacy raised a return claim (${claimNumber}) for ${cleanItems.length} batch item(s) totalling ₹${totalAmount.toFixed(2)}. Open Returns & Credits in your Supplier Portal to approve and issue Credit Note.`,
          direction: "out",
          status: "unread",
        },
      });

      return claim;
    });

    const supEmail = supplier.supplierAccount?.email || supplier.email;
    if (supEmail) {
      sendEmail({
        to: supEmail,
        subject: `Return Claim ${claimNumber} Raised by Pharmacy (₹${totalAmount.toFixed(2)})`,
        html: `<p>Hello ${escapeHtml(supplier.name)},</p><p>A pharmacy submitted stock return claim <strong>${escapeHtml(claimNumber)}</strong> for ₹${totalAmount.toFixed(2)} (${escapeHtml(reason)}). Please review and approve it inside your Distributor Portal.</p>`,
        text: `Return claim ${claimNumber} for ₹${totalAmount.toFixed(2)} has been submitted. Review in Distributor Portal.`,
        storeId,
      }).catch(() => {});
    }

    await logAudit({
      storeId,
      userId: auth.session.userId,
      branchId: auth.session.branchId,
      action: "SUPPLIER_RETURN_CLAIM_CREATED",
      entity: "SupplierReturnClaim",
      entityId: created.id,
      details: { claimNumber, supplierId: supplier.id, totalAmount },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json(
      {
        success: true,
        message: `Return claim ${claimNumber} sent to ${supplier.name}!`,
        claim: created,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/admin/suppliers/returns error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to send return claim" },
      { status: 500 }
    );
  }
}
