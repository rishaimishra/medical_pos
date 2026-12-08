import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { requireSupplierFeature } from "@/lib/entitlements";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";
import { runInTransaction } from "@/lib/db-transaction";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { escapeHtml, sendEmail } from "@/lib/email";

/**
 * Supplier Returns & Credit Notes API
 * GET: Return claims & issued Credit Notes from linked pharmacies
 * PATCH: Approve return (atomically deducts pharmacy batch stock + issues Credit Note) or Reject
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_returns" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(
    auth.session.supplierAccountId,
    "supplierReturnsAndCreditNotes"
  );
  if (!gate.allowed && gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const storeIdParam = searchParams.get("storeId");

  try {
    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );

    const storeFilterId =
      storeIdParam && storeIdParam !== "all" && !isNaN(parseInt(storeIdParam, 10))
        ? parseInt(storeIdParam, 10)
        : null;

    const claims = await prisma.supplierReturnClaim.findMany({
      where: {
        OR: [
          { supplierAccountId: auth.session.supplierAccountId },
          ...(linkedCtx.supplierIds.length > 0 ? [{ supplierId: { in: linkedCtx.supplierIds } }] : []),
        ],
        ...(storeFilterId ? { storeId: storeFilterId } : {}),
      },
      include: {
        store: { select: { id: true, storeName: true, city: true, state: true } },
        items: true,
        creditNote: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    const creditNotes = await prisma.supplierCreditNote.findMany({
      where: {
        OR: [
          { supplierAccountId: auth.session.supplierAccountId },
          ...(linkedCtx.supplierIds.length > 0 ? [{ supplierId: { in: linkedCtx.supplierIds } }] : []),
        ],
        ...(storeFilterId ? { storeId: storeFilterId } : {}),
      },
      include: {
        store: { select: { id: true, storeName: true } },
      },
      orderBy: { issuedAt: "desc" },
      take: 100,
    });

    const totalCreditedAmount = creditNotes.reduce((sum, c) => sum + Number(c.amount || 0), 0);

    return NextResponse.json({
      success: true,
      claims,
      creditNotes,
      totalCreditedAmount: Number(totalCreditedAmount.toFixed(2)),
    });
  } catch (error: any) {
    console.error("GET /api/supplier/returns error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load return claims" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_returns" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(
    auth.session.supplierAccountId,
    "supplierReturnsAndCreditNotes"
  );
  if (!gate.allowed && gate.response) return gate.response;

  try {
    const body = await req.json();
    const claimId = parseInt(String(body.claimId || ""), 10);
    const action = String(body.action || "").trim().toLowerCase(); // approve | reject
    const supplierNotes = String(body.supplierNotes || "").trim().slice(0, 500) || null;

    if (isNaN(claimId) || !["approve", "reject"].includes(action)) {
      return NextResponse.json(
        { success: false, message: "Valid claim id and action ('approve' or 'reject') are required." },
        { status: 400 }
      );
    }

    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );

    const existingClaim = await prisma.supplierReturnClaim.findFirst({
      where: {
        id: claimId,
        OR: [
          { supplierAccountId: auth.session.supplierAccountId },
          ...(linkedCtx.supplierIds.length > 0 ? [{ supplierId: { in: linkedCtx.supplierIds } }] : []),
        ],
      },
      include: {
        store: { select: { id: true, storeName: true, storeEmail: true } },
        items: true,
      },
    });

    if (!existingClaim) {
      return NextResponse.json({ success: false, message: "Return claim not found." }, { status: 404 });
    }

    if (existingClaim.status !== "pending") {
      return NextResponse.json(
        { success: false, message: `This return claim is already marked '${existingClaim.status}'.` },
        { status: 400 }
      );
    }

    const companyName = auth.session.companyName || auth.session.name;

    const result = await runInTransaction(async (tx) => {
      if (action === "reject") {
        const updated = await tx.supplierReturnClaim.update({
          where: { id: existingClaim.id },
          data: {
            status: "rejected",
            supplierNotes: supplierNotes || "Return claim declined by distributor.",
            resolvedAt: new Date(),
          },
        });

        await tx.supplierMessage.create({
          data: {
            storeId: existingClaim.storeId,
            supplierId: existingClaim.supplierId,
            supplierName: companyName,
            senderEmail: auth.session!.email,
            subject: `Return Claim ${existingClaim.claimNumber} Declined`,
            message: supplierNotes || `Your return claim ${existingClaim.claimNumber} could not be approved.`,
            direction: "in",
            status: "unread",
          },
        });

        return { claim: updated, creditNote: null };
      }

      // Approve return claim: deduct store batch quantities atomically & issue Credit Note matching actual stock settled
      let actualSettledTotal = 0;
      for (const item of existingClaim.items) {
        let settledQty = Math.max(0, item.quantity);
        if (item.batchId && !existingClaim.stockDeducted) {
          const batch = await tx.batch.findUnique({ where: { id: item.batchId } });
          if (!batch) {
            settledQty = 0;
          } else {
            const deductQty = Math.min(batch.quantity, settledQty);
            settledQty = deductQty;
            if (deductQty > 0) {
              const newQty = batch.quantity - deductQty;
              await tx.batch.update({
                where: { id: batch.id },
                data: { quantity: newQty },
              });

              await tx.stockAdjustment.create({
                data: {
                  batchId: batch.id,
                  medicineId: batch.medicineId,
                  branchId: batch.branchId,
                  type: "remove",
                  quantity: deductQty,
                  reason: `Returned to Distributor (${existingClaim.claimNumber})`,
                  oldQty: batch.quantity,
                  newQty,
                },
              });
            }
          }
        }
        const lineSettledAmount = Number((settledQty * Number(item.unitPrice || 0)).toFixed(2));
        if (settledQty !== item.quantity) {
          await tx.supplierReturnClaimItem.update({
            where: { id: item.id },
            data: { quantity: settledQty, totalPrice: lineSettledAmount },
          });
        }
        actualSettledTotal += lineSettledAmount;
      }

      actualSettledTotal = Number(actualSettledTotal.toFixed(2));
      if (actualSettledTotal <= 0) {
        throw new Error("No available batch stock remains at the pharmacy to settle this return claim.");
      }

      const creditNoteNo = `CN-${existingClaim.claimNumber}`;
      const creditNote = await tx.supplierCreditNote.create({
        data: {
          creditNoteNo,
          claimId: existingClaim.id,
          storeId: existingClaim.storeId,
          supplierId: existingClaim.supplierId,
          supplierAccountId: auth.session!.supplierAccountId,
          amount: actualSettledTotal,
          notes: supplierNotes || `Credit Note for approved return (${existingClaim.claimNumber})`,
        },
      });

      const updatedClaim = await tx.supplierReturnClaim.update({
        where: { id: existingClaim.id },
        data: {
          status: "settled",
          stockDeducted: true,
          totalAmount: actualSettledTotal,
          supplierNotes,
          resolvedAt: new Date(),
        },
      });

      await tx.supplierMessage.create({
        data: {
          storeId: existingClaim.storeId,
          supplierId: existingClaim.supplierId,
          supplierName: companyName,
          senderEmail: auth.session!.email,
          subject: `Return Approved & Credit Note ${creditNoteNo} Issued`,
          message: `Approved your return claim ${existingClaim.claimNumber} and credited ₹${actualSettledTotal.toFixed(2)} against your account balance.${supplierNotes ? `\nNote: ${supplierNotes}` : ""}`,
          direction: "in",
          status: "unread",
        },
      });

      return { claim: updatedClaim, creditNote, settledAmount: actualSettledTotal };
    });

    const resolvedAmount = Number(result.settledAmount ?? existingClaim.totalAmount);

    if (existingClaim.store?.storeEmail) {
      const subject =
        action === "approve"
          ? `Return ${existingClaim.claimNumber} Approved — Credit Note ₹${resolvedAmount.toFixed(2)}`
          : `Return ${existingClaim.claimNumber} Declined`;
      sendEmail({
        to: existingClaim.store.storeEmail,
        subject,
        html: `<p><strong>${escapeHtml(companyName)}</strong> marked your return claim <strong>${escapeHtml(existingClaim.claimNumber)}</strong> as <strong>${action === "approve" ? "Settled (Credit Issued)" : "Declined"}</strong>.</p>${supplierNotes ? `<p>Note: ${escapeHtml(supplierNotes)}</p>` : ""}`,
        text: `${companyName} marked return ${existingClaim.claimNumber} as ${action}.`,
        storeId: existingClaim.storeId,
      }).catch(() => {});
    }

    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      storeId: existingClaim.storeId,
      action: action === "approve" ? "SUPPLIER_RETURN_APPROVED" : "SUPPLIER_RETURN_REJECTED",
      entity: "SupplierReturnClaim",
      entityId: existingClaim.id,
      details: {
        claimNumber: existingClaim.claimNumber,
        amount: resolvedAmount,
        creditNoteNo: result.creditNote?.creditNoteNo || null,
      },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      message:
        action === "approve"
          ? `Return approved! Credit Note ${result.creditNote?.creditNoteNo} for ₹${resolvedAmount.toFixed(2)} reduced from pharmacy balance.`
          : "Return claim declined and pharmacy notified.",
      ...result,
    });
  } catch (error: any) {
    console.error("PATCH /api/supplier/returns error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update return claim" },
      { status: 500 }
    );
  }
}
