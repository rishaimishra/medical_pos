import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { requireSupplierFeature } from "@/lib/entitlements";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { escapeHtml, sendEmail } from "@/lib/email";
import { buildCsvContent, toLocalYMD } from "@/lib/csv";

const DAY_MS = 24 * 60 * 60 * 1000;

interface LedgerPharmacyRow {
  supplierId: number;
  storeId: number | null;
  storeName: string;
  city: string | null;
  state: string | null;
  paymentTermsDays: number;
  totalBilled: number;
  totalPaid: number;
  totalCreditNotes: number;
  balanceDue: number;
  overdueAmount: number;
  oldestUnpaidDays: number;
  bucket0To15: number;
  bucket16To30: number;
  bucket31Plus: number;
  lastPaymentAt: string | null;
  lastReminderSentAt: string | null;
}

/**
 * Computes FIFO unpaid overdue aging per pharmacy keeping Store Payable == Supplier Khata.
 */
function computePharmacyKhata(sup: {
  id: number;
  storeId: number | null;
  paymentTerms: number;
  lastReminderSentAt: Date | null;
  store: {
    id: number;
    storeName: string;
    city: string | null;
    state: string | null;
    storePhone: string | null;
    storeEmail: string | null;
  } | null;
  purchaseOrders: Array<{
    id: number;
    poNumber: string;
    poDate: Date;
    total: any;
    status: string;
    invoiceNo: string | null;
  }>;
  payments: Array<{
    id: number;
    amount: any;
    paymentDate: Date;
    paymentMethod: string;
    referenceNo: string | null;
    notes: string | null;
  }>;
  creditNotes: Array<{
    id: number;
    creditNoteNo: string;
    amount: any;
    issuedAt: Date;
    notes: string | null;
  }>;
}): LedgerPharmacyRow {
  const confirmedPos = [...sup.purchaseOrders]
    .filter((po) => ["confirmed", "shipped", "received"].includes(po.status))
    .sort((a, b) => new Date(a.poDate).getTime() - new Date(b.poDate).getTime());

  const totalBilled = confirmedPos.reduce((s, po) => s + Number(po.total || 0), 0);
  const totalPaid = sup.payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalCreditNotes = sup.creditNotes.reduce((s, cn) => s + Number(cn.amount || 0), 0);
  const balanceDue = Math.max(0, Number((totalBilled - totalPaid - totalCreditNotes).toFixed(2)));

  // Allocate totalSettled (payments + credit notes) oldest-bill-first to compute accurate aging
  let settledRemaining = totalPaid + totalCreditNotes;
  const nowMs = Date.now();
  const terms = sup.paymentTerms || 30;
  let overdueAmount = 0;
  let oldestUnpaidDays = 0;
  let bucket0To15 = 0;
  let bucket16To30 = 0;
  let bucket31Plus = 0;

  for (const po of confirmedPos) {
    const billAmt = Number(po.total || 0);
    if (billAmt <= 0) continue;
    const settledHere = Math.min(billAmt, settledRemaining);
    settledRemaining = Math.max(0, settledRemaining - settledHere);
    const unpaid = Number((billAmt - settledHere).toFixed(2));
    if (unpaid <= 0.01) continue;

    const ageDays = Math.max(0, Math.floor((nowMs - new Date(po.poDate).getTime()) / DAY_MS));
    if (ageDays > oldestUnpaidDays) oldestUnpaidDays = ageDays;
    if (ageDays > terms) overdueAmount += unpaid;

    if (ageDays <= 15) bucket0To15 += unpaid;
    else if (ageDays <= 30) bucket16To30 += unpaid;
    else bucket31Plus += unpaid;
  }

  const lastPayment = sup.payments
    .slice()
    .sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime())[0];

  return {
    supplierId: sup.id,
    storeId: sup.storeId,
    storeName: sup.store?.storeName || "Connected Pharmacy",
    city: sup.store?.city || null,
    state: sup.store?.state || null,
    paymentTermsDays: terms,
    totalBilled: Number(totalBilled.toFixed(2)),
    totalPaid: Number(totalPaid.toFixed(2)),
    totalCreditNotes: Number(totalCreditNotes.toFixed(2)),
    balanceDue,
    overdueAmount: Number(overdueAmount.toFixed(2)),
    oldestUnpaidDays,
    bucket0To15: Number(bucket0To15.toFixed(2)),
    bucket16To30: Number(bucket16To30.toFixed(2)),
    bucket31Plus: Number(bucket31Plus.toFixed(2)),
    lastPaymentAt: lastPayment ? new Date(lastPayment.paymentDate).toISOString() : null,
    lastReminderSentAt: sup.lastReminderSentAt ? sup.lastReminderSentAt.toISOString() : null,
  };
}

/**
 * Money Due & Digital Khata API
 * GET: Returns receivables per pharmacy, aging buckets, transaction statement, and CSV statement export
 * POST: Sends a 1-click payment reminder to a pharmacy inbox & email (with 24h anti-spam check)
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_ledger" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierReceivablesLedger");
  if (!gate.allowed && gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const storeIdParam = searchParams.get("storeId");
  const format = (searchParams.get("format") || "json").toLowerCase();

  if (format === "csv") {
    const exportGate = await requireSupplierFeature(
      auth.session.supplierAccountId,
      "supplierStatementAndSlipExport"
    );
    if (!exportGate.allowed && exportGate.response) return exportGate.response;
  }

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
      return NextResponse.json({
        success: true,
        summary: { totalBilled: 0, totalPaid: 0, totalCreditNotes: 0, totalDue: 0, totalOverdue: 0 },
        pharmacies: [],
        entries: [],
      });
    }

    const suppliers = await prisma.supplier.findMany({
      where: { id: { in: scopedSupplierIds } },
      include: {
        store: {
          select: {
            id: true,
            storeName: true,
            city: true,
            state: true,
            storePhone: true,
            storeEmail: true,
          },
        },
        purchaseOrders: {
          where: { status: { in: ["confirmed", "shipped", "received"] } },
          select: {
            id: true,
            poNumber: true,
            poDate: true,
            total: true,
            status: true,
            invoiceNo: true,
          },
          orderBy: { poDate: "desc" },
        },
        payments: {
          orderBy: { paymentDate: "desc" },
        },
        creditNotes: {
          orderBy: { issuedAt: "desc" },
        },
      },
      orderBy: { name: "asc" },
    });

    const pharmacies = suppliers.map(computePharmacyKhata);

    const entries: Array<{
      id: string;
      date: string;
      storeId: number | null;
      storeName: string;
      type: "bill" | "payment" | "credit_note";
      reference: string;
      debit: number;
      credit: number;
      notes: string;
    }> = [];

    for (const sup of suppliers) {
      const storeName = sup.store?.storeName || sup.name;
      for (const po of sup.purchaseOrders) {
        entries.push({
          id: `po-${po.id}`,
          date: new Date(po.poDate).toISOString(),
          storeId: sup.storeId,
          storeName,
          type: "bill",
          reference: po.invoiceNo ? `${po.poNumber} (Bill ${po.invoiceNo})` : po.poNumber,
          debit: Number(po.total || 0),
          credit: 0,
          notes: `Order ${po.status}`,
        });
      }
      for (const pay of sup.payments) {
        entries.push({
          id: `pay-${pay.id}`,
          date: new Date(pay.paymentDate).toISOString(),
          storeId: sup.storeId,
          storeName,
          type: "payment",
          reference: pay.referenceNo || pay.paymentMethod.toUpperCase(),
          debit: 0,
          credit: Number(pay.amount || 0),
          notes: pay.notes || `Paid via ${pay.paymentMethod}`,
        });
      }
      for (const cn of sup.creditNotes) {
        entries.push({
          id: `cn-${cn.id}`,
          date: new Date(cn.issuedAt).toISOString(),
          storeId: sup.storeId,
          storeName,
          type: "credit_note",
          reference: cn.creditNoteNo,
          debit: 0,
          credit: Number(cn.amount || 0),
          notes: cn.notes || "Return credit adjustment",
        });
      }
    }

    entries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const summary = pharmacies.reduce(
      (acc, row) => ({
        totalBilled: Number((acc.totalBilled + row.totalBilled).toFixed(2)),
        totalPaid: Number((acc.totalPaid + row.totalPaid).toFixed(2)),
        totalCreditNotes: Number((acc.totalCreditNotes + row.totalCreditNotes).toFixed(2)),
        totalDue: Number((acc.totalDue + row.balanceDue).toFixed(2)),
        totalOverdue: Number((acc.totalOverdue + row.overdueAmount).toFixed(2)),
      }),
      { totalBilled: 0, totalPaid: 0, totalCreditNotes: 0, totalDue: 0, totalOverdue: 0 }
    );

    if (format === "csv") {
      const headers = [
        "Date",
        "Pharmacy Store",
        "Entry Type",
        "Reference / Bill No",
        "Bill Amount (INR)",
        "Paid / Credit (INR)",
        "Details",
      ];
      const rows = entries.map((e) => [
        toLocalYMD(new Date(e.date)),
        e.storeName,
        e.type === "bill" ? "Order Bill" : e.type === "payment" ? "Payment Received" : "Return Credit Note",
        e.reference,
        e.debit > 0 ? e.debit.toFixed(2) : "",
        e.credit > 0 ? e.credit.toFixed(2) : "",
        e.notes,
      ]);
      const csv = buildCsvContent(headers, rows, [
        "",
        `"Summary","Total Billed: ${summary.totalBilled.toFixed(2)}","Total Received: ${summary.totalPaid.toFixed(2)}","Return Credits: ${summary.totalCreditNotes.toFixed(2)}","Balance Due: ${summary.totalDue.toFixed(2)}"`,
      ]);
      await logSupplierAudit({
        supplierAccountId: auth.session.supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        action: "SUPPLIER_STATEMENT_CSV_EXPORTED",
        entity: "SupplierLedger",
        details: { storeIdParam: storeIdParam || "all", entryCount: entries.length },
        ipAddress: getClientIp(req),
      });
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="money-khata-statement-${toLocalYMD(new Date())}.csv"`,
        },
      });
    }

    return NextResponse.json({
      success: true,
      summary,
      pharmacies,
      entries: entries.slice(0, 200),
    });
  } catch (error: any) {
    console.error("GET /api/supplier/ledger error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load money Khata" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "send_reminders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const reminderGate = await requireSupplierFeature(
    auth.session.supplierAccountId,
    "supplierPaymentReminders"
  );
  if (!reminderGate.allowed && reminderGate.response) return reminderGate.response;

  try {
    const body = await req.json();
    const supplierRecordId = parseInt(String(body.supplierId || body.supplierRecordId || ""), 10);
    const customNote = String(body.customMessage || "").trim().slice(0, 500);

    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );

    if (isNaN(supplierRecordId) || !linkedCtx.supplierIds.includes(supplierRecordId)) {
      return NextResponse.json(
        { success: false, message: "Selected pharmacy link does not belong to your account." },
        { status: 403 }
      );
    }

    const sup = await prisma.supplier.findUnique({
      where: { id: supplierRecordId },
      include: {
        store: {
          select: { id: true, storeName: true, storeEmail: true, storePhone: true, city: true, state: true },
        },
        purchaseOrders: {
          where: { status: { in: ["confirmed", "shipped", "received"] } },
          select: { id: true, poNumber: true, poDate: true, total: true, status: true, invoiceNo: true },
        },
        payments: true,
        creditNotes: true,
      },
    });

    if (!sup || !sup.store) {
      return NextResponse.json({ success: false, message: "Pharmacy record not found." }, { status: 404 });
    }

    // 24-hour anti-spam cooldown per pharmacy
    if (sup.lastReminderSentAt && Date.now() - sup.lastReminderSentAt.getTime() < DAY_MS) {
      const hoursAgo = Math.max(1, Math.round((Date.now() - sup.lastReminderSentAt.getTime()) / (60 * 60 * 1000)));
      return NextResponse.json(
        {
          success: false,
          message: `You already sent a payment reminder to ${sup.store.storeName} ${hoursAgo}h ago. Please wait 24 hours between reminders.`,
        },
        { status: 429 }
      );
    }

    const khata = computePharmacyKhata(sup);
    if (khata.balanceDue <= 0) {
      return NextResponse.json(
        { success: false, message: `No payment is pending from ${sup.store.storeName}.` },
        { status: 400 }
      );
    }

    const senderCompany = auth.session.companyName || auth.session.name;
    const messageBody =
      `Friendly payment reminder from ${senderCompany}.\n` +
      `Total Pending Balance: ₹${khata.balanceDue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}\n` +
      (khata.overdueAmount > 0
        ? `Overdue past ${khata.paymentTermsDays} days: ₹${khata.overdueAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}\n`
        : "") +
      (customNote ? `\nNote: ${customNote}` : "\nPlease update payment details when paid.");

    await prisma.$transaction([
      prisma.supplier.update({
        where: { id: sup.id },
        data: { lastReminderSentAt: new Date() },
      }),
      prisma.supplierMessage.create({
        data: {
          storeId: sup.store.id,
          supplierId: sup.id,
          supplierName: senderCompany,
          senderEmail: auth.session.email,
          subject: `Payment Reminder: ₹${khata.balanceDue.toFixed(2)} Pending`,
          message: messageBody,
          direction: "in",
          status: "unread",
        },
      }),
    ]);

    if (sup.store.storeEmail) {
      sendEmail({
        to: sup.store.storeEmail,
        subject: `Payment Reminder from ${senderCompany} — ₹${khata.balanceDue.toFixed(2)} Pending`,
        html: `<p>Hello ${escapeHtml(sup.store.storeName)},</p><p>${escapeHtml(messageBody).replace(/\n/g, "<br/>")}</p>`,
        text: messageBody,
        storeId: sup.store.id,
      }).catch(() => {});
    }

    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      storeId: sup.store.id,
      action: "SUPPLIER_PAYMENT_REMINDER_SENT",
      entity: "Supplier",
      entityId: sup.id,
      details: { storeName: sup.store.storeName, balanceDue: khata.balanceDue },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      message: `Payment reminder sent to ${sup.store.storeName}!`,
      lastReminderSentAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error("POST /api/supplier/ledger error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to send payment reminder" },
      { status: 500 }
    );
  }
}
