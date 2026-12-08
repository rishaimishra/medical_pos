import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { escapeHtml, sendEmail } from "@/lib/email";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";

/**
 * Supplier Two-Way Messaging Channel across all linked pharmacies
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const storeIdParam = searchParams.get("storeId");

  try {
    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );
    let scopedSupplierIds = linkedCtx.supplierIds;
    if (storeIdParam && storeIdParam !== "all") {
      const targetStoreId = parseInt(storeIdParam, 10);
      if (!isNaN(targetStoreId)) {
        scopedSupplierIds = linkedCtx.linkedSuppliers
          .filter((s) => s.storeId === targetStoreId)
          .map((s) => s.id);
      }
    }

    if (scopedSupplierIds.length === 0) {
      return NextResponse.json({ success: true, messages: [], unreadFromAdminCount: 0 });
    }

    const messages = await prisma.supplierMessage.findMany({
      where: { supplierId: { in: scopedSupplierIds } },
      include: { store: { select: { id: true, storeName: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    const unreadFromAdminCount = messages.filter(
      (m) => m.direction === "out" && m.status === "unread"
    ).length;

    return NextResponse.json({
      success: true,
      messages,
      unreadFromAdminCount,
    });
  } catch (error: any) {
    console.error("GET /api/supplier/messages error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Failed to load messages" },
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
    const subject = String(body.subject || "").trim().slice(0, 255);
    const message = String(body.message || "").trim();
    const requestedSupplierId = body.supplierId ? parseInt(String(body.supplierId), 10) : null;
    const requestedStoreId = body.storeId ? parseInt(String(body.storeId), 10) : null;

    if (!subject || !message) {
      return NextResponse.json(
        { success: false, message: "Subject and message body are required." },
        { status: 400 }
      );
    }

    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );
    const targetSupplier =
      (requestedSupplierId
        ? linkedCtx.linkedSuppliers.find((s) => s.id === requestedSupplierId)
        : requestedStoreId
        ? linkedCtx.linkedSuppliers.find((s) => s.storeId === requestedStoreId)
        : linkedCtx.linkedSuppliers[0]) || null;

    if (!targetSupplier) {
      return NextResponse.json(
        { success: false, message: "Please connect to a pharmacy store first before sending a message." },
        { status: 400 }
      );
    }

    const targetStoreId = targetSupplier.storeId ?? null;
    const created = await prisma.supplierMessage.create({
      data: {
        storeId: targetStoreId,
        supplierId: targetSupplier.id,
        supplierName: auth.session.companyName || auth.session.name,
        senderEmail: auth.session.email,
        subject,
        message,
        direction: "in",
        status: "unread",
      },
    });

    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      storeId: targetStoreId,
      action: "SUPPLIER_MESSAGE_SENT",
      entity: "supplier_messages",
      entityId: created.id,
      details: { subject, storeId: targetStoreId },
      ipAddress: getClientIp(req),
    });

    const storeSettings = targetStoreId
      ? await prisma.settings.findUnique({
          where: { id: targetStoreId },
          select: { id: true, storeEmail: true, storeName: true },
        })
      : null;

    if (storeSettings?.storeEmail) {
      sendEmail({
        to: storeSettings.storeEmail,
        subject: `[Supplier Message] ${subject} — ${auth.session.companyName}`,
        html: `<p><strong>From Distributor:</strong> ${escapeHtml(auth.session.companyName)} (${escapeHtml(
          auth.session.email
        )})</p><p><strong>Subject:</strong> ${escapeHtml(subject)}</p><p>${escapeHtml(message).replace(
          /\n/g,
          "<br/>"
        )}</p>`,
        text: `Message from ${auth.session.companyName}\nSubject: ${subject}\n\n${message}`,
        storeId: storeSettings.id,
      }).catch(() => {});
    }

    return NextResponse.json(
      {
        success: true,
        message: "Message sent to pharmacy administration.",
        data: created,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/supplier/messages error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Failed to send message" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );
    const body = await req.json();
    const id = body.id ? parseInt(String(body.id), 10) : null;

    if (id && !isNaN(id)) {
      const existing = await prisma.supplierMessage.findUnique({ where: { id } });
      if (!existing || !existing.supplierId || !linkedCtx.supplierIds.includes(existing.supplierId)) {
        return NextResponse.json({ success: false, message: "Message not found" }, { status: 404 });
      }
      if (existing.direction === "out" && existing.status === "unread") {
        await prisma.supplierMessage.update({
          where: { id },
          data: { status: "read" },
        });
      }
    } else if ((body.markAllRead || body.action === "mark_all_read") && linkedCtx.supplierIds.length > 0) {
      await prisma.supplierMessage.updateMany({
        where: {
          supplierId: { in: linkedCtx.supplierIds },
          direction: "out",
          status: "unread",
        },
        data: { status: "read" },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("PATCH /api/supplier/messages error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Failed to update message status" },
      { status: 500 }
    );
  }
}
