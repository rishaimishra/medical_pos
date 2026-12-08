import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { requireSupplierFeature } from "@/lib/entitlements";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { escapeHtml, sendEmail } from "@/lib/email";

/**
 * New Pharmacy Leads, Verified Supplier Directory Profile & Price Requests (RFQs) API
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierDirectoryAndRfqs");
  if (!gate.allowed && gate.response) return gate.response;

  const accountId = auth.session.supplierAccountId;

  try {
    const [account, catalogCount, rfqs] = await Promise.all([
      prisma.supplierAccount.findUnique({
        where: { id: accountId },
        select: {
          id: true,
          companyName: true,
          contactName: true,
          phone: true,
          email: true,
          city: true,
          state: true,
          gstNo: true,
          dlNo: true,
          inviteCode: true,
          isVerifiedDirectory: true,
          directorySummary: true,
        },
      }),
      prisma.supplierCatalogItem.count({ where: { supplierAccountId: accountId } }),
      prisma.supplierRfq.findMany({
        where: {
          OR: [
            { status: "open" },
            { quotes: { some: { supplierAccountId: accountId } } },
          ],
        },
        include: {
          store: {
            select: {
              id: true,
              storeName: true,
              city: true,
              state: true,
            },
          },
          quotes: {
            where: { supplierAccountId: accountId },
          },
          _count: {
            select: { quotes: true },
          },
        },
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 60,
      }),
    ]);

    return NextResponse.json({
      success: true,
      profile: account,
      catalogCount,
      rfqs,
    });
  } catch (error: any) {
    console.error("GET /api/supplier/leads error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load pharmacy leads" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_catalog" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierDirectoryAndRfqs");
  if (!gate.allowed && gate.response) return gate.response;

  try {
    const body = await req.json();
    const updated = await prisma.supplierAccount.update({
      where: { id: auth.session.supplierAccountId },
      data: {
        city: body.city !== undefined ? String(body.city).trim().slice(0, 100) || null : undefined,
        state: body.state !== undefined ? String(body.state).trim().slice(0, 100) || null : undefined,
        directorySummary:
          body.directorySummary !== undefined ? String(body.directorySummary).trim().slice(0, 1000) || null : undefined,
        isVerifiedDirectory:
          body.isVerifiedDirectory !== undefined ? Boolean(body.isVerifiedDirectory) : undefined,
      },
      select: {
        id: true,
        companyName: true,
        city: true,
        state: true,
        isVerifiedDirectory: true,
        directorySummary: true,
      },
    });

    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      action: "SUPPLIER_DIRECTORY_PROFILE_UPDATED",
      entity: "SupplierAccount",
      entityId: updated.id,
      details: {
        city: updated.city,
        state: updated.state,
        isVerifiedDirectory: updated.isVerifiedDirectory,
      },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      message: "Your Verified Supplier Directory profile has been saved.",
      profile: updated,
    });
  } catch (error: any) {
    console.error("PATCH /api/supplier/leads error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update directory profile" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "quote_prices" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierDirectoryAndRfqs");
  if (!gate.allowed && gate.response) return gate.response;

  try {
    const body = await req.json();
    const rfqId = parseInt(String(body.rfqId || ""), 10);
    const unitPrice = Number(body.unitPrice);
    const mrp = Number(body.mrp);
    const deliveryDays = Math.max(0, parseInt(String(body.deliveryDays || 1), 10) || 1);
    const bonusText = String(body.bonusText || "").trim().slice(0, 120) || null;
    const notes = String(body.notes || "").trim().slice(0, 500) || null;

    if (isNaN(rfqId) || !Number.isFinite(unitPrice) || unitPrice <= 0 || !Number.isFinite(mrp) || mrp <= 0) {
      return NextResponse.json(
        { success: false, message: "Please enter valid Unit Price and MRP (> 0)." },
        { status: 400 }
      );
    }

    const rfq = await prisma.supplierRfq.findUnique({
      where: { id: rfqId },
      include: { store: { select: { id: true, storeName: true, storeEmail: true } } },
    });

    if (!rfq) {
      return NextResponse.json({ success: false, message: "Price Request not found." }, { status: 404 });
    }
    if (rfq.status !== "open") {
      return NextResponse.json(
        { success: false, message: "This pharmacy has already closed or accepted a quote for this request." },
        { status: 400 }
      );
    }

    const quote = await prisma.supplierRfqQuote.upsert({
      where: {
        uk_rfq_supplier_quote: {
          rfqId: rfq.id,
          supplierAccountId: auth.session.supplierAccountId,
        },
      },
      update: {
        unitPrice,
        mrp,
        bonusText,
        deliveryDays,
        notes,
        status: "pending",
      },
      create: {
        rfqId: rfq.id,
        supplierAccountId: auth.session.supplierAccountId,
        unitPrice,
        mrp,
        bonusText,
        deliveryDays,
        notes,
        status: "pending",
      },
    });

    // Notify pharmacy owner by email if configured
    if (rfq.store?.storeEmail) {
      const senderCompany = auth.session.companyName || auth.session.name;
      sendEmail({
        to: rfq.store.storeEmail,
        subject: `New Price Quote for ${rfq.medicineName} from ${senderCompany}`,
        html: `<p><strong>${escapeHtml(senderCompany)}</strong> submitted a quote for your Price Request (${escapeHtml(rfq.rfqNumber)}): ${escapeHtml(rfq.medicineName)} × ${rfq.quantity} at ₹${unitPrice.toFixed(2)} (MRP ₹${mrp.toFixed(2)}).</p>`,
        text: `${senderCompany} quoted ₹${unitPrice.toFixed(2)} (MRP ₹${mrp.toFixed(2)}) for ${rfq.medicineName} (${rfq.rfqNumber}).`,
        storeId: rfq.store.id,
      }).catch(() => {});
    }

    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      storeId: rfq.storeId,
      action: "SUPPLIER_RFQ_QUOTED",
      entity: "SupplierRfqQuote",
      entityId: quote.id,
      details: { rfqNumber: rfq.rfqNumber, medicineName: rfq.medicineName, unitPrice, mrp },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      message: `Your price quote has been sent to ${rfq.store?.storeName || "the pharmacy"}!`,
      quote,
    });
  } catch (error: any) {
    console.error("POST /api/supplier/leads error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to send price quote" },
      { status: 500 }
    );
  }
}
