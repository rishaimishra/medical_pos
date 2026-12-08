import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { requireSupplierFeature } from "@/lib/entitlements";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { buildCsvContent, toLocalYMD } from "@/lib/csv";
import { buildXlsxBuffer } from "@/lib/excel";

/**
 * Supplier Sales Reports, Top Buyers, Top Medicines & GST/Tally Export API
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_analytics" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(
    auth.session.supplierAccountId,
    "supplierAnalyticsAndTallyExports"
  );
  if (!gate.allowed && gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const storeIdParam = searchParams.get("storeId");
  const daysParam = Math.min(730, Math.max(7, parseInt(searchParams.get("days") || "180", 10) || 180));
  const format = (searchParams.get("format") || "json").toLowerCase();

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

    const cutoffDate = new Date(Date.now() - daysParam * 24 * 60 * 60 * 1000);

    const [orders, payments, creditNotes] =
      scopedSupplierIds.length === 0
        ? [[], [], []]
        : await Promise.all([
            prisma.purchaseOrder.findMany({
              where: {
                supplierId: { in: scopedSupplierIds },
                status: { in: ["confirmed", "shipped", "received"] },
                poDate: { gte: cutoffDate },
              },
              include: {
                supplier: {
                  select: {
                    id: true,
                    store: { select: { id: true, storeName: true, storeGst: true, city: true } },
                  },
                },
                items: {
                  include: {
                    medicine: {
                      select: { id: true, name: true, company: true, category: true, hsnCode: true, gstPercent: true },
                    },
                  },
                },
              },
              orderBy: { poDate: "desc" },
            }),
            prisma.supplierPayment.findMany({
              where: {
                supplierId: { in: scopedSupplierIds },
                paymentDate: { gte: cutoffDate },
              },
            }),
            prisma.supplierCreditNote.findMany({
              where: {
                supplierId: { in: scopedSupplierIds },
                issuedAt: { gte: cutoffDate },
              },
            }),
          ]);

    let totalSalesAmount = 0;
    let totalUnitsSupplied = 0;
    let totalBonusUnits = 0;
    let dispatchHoursSum = 0;
    let dispatchCount = 0;

    const pharmacyMap = new Map<
      string,
      { storeName: string; storeGst: string; city: string; ordersCount: number; totalSales: number; lastOrderDate: string }
    >();
    const medicineMap = new Map<
      string,
      { medicineName: string; company: string; hsnCode: string; unitsSold: number; bonusUnits: number; totalRevenue: number }
    >();
    const monthlyMap = new Map<string, { month: string; ordersCount: number; totalSales: number; collected: number }>();

    const billRegisterRows: Array<{
      date: string;
      poNumber: string;
      invoiceNo: string;
      pharmacyName: string;
      pharmacyGst: string;
      itemCount: number;
      taxableValue: number;
      estGst: number;
      totalAmount: number;
      status: string;
    }> = [];

    for (const po of orders) {
      const poTotal = Number(po.total || 0);
      totalSalesAmount += poTotal;

      const storeName = po.supplier?.store?.storeName || "Pharmacy";
      const storeGst = po.supplier?.store?.storeGst || "-";
      const city = po.supplier?.store?.city || "-";
      const storeKey = String(po.supplier?.store?.id || storeName);

      if (po.confirmedAt && po.shippedAt) {
        const hrs = Math.max(0, (po.shippedAt.getTime() - po.confirmedAt.getTime()) / (1000 * 60 * 60));
        dispatchHoursSum += hrs;
        dispatchCount++;
      }

      const existingPharm = pharmacyMap.get(storeKey) || {
        storeName,
        storeGst,
        city,
        ordersCount: 0,
        totalSales: 0,
        lastOrderDate: toLocalYMD(new Date(po.poDate)),
      };
      existingPharm.ordersCount += 1;
      existingPharm.totalSales += poTotal;
      const poYmd = toLocalYMD(new Date(po.poDate));
      if (poYmd > existingPharm.lastOrderDate) existingPharm.lastOrderDate = poYmd;
      pharmacyMap.set(storeKey, existingPharm);

      const ym = poYmd.slice(0, 7);
      const mEntry = monthlyMap.get(ym) || { month: ym, ordersCount: 0, totalSales: 0, collected: 0 };
      mEntry.ordersCount += 1;
      mEntry.totalSales += poTotal;
      monthlyMap.set(ym, mEntry);

      let poTaxable = 0;
      let poEstGst = 0;

      for (const item of po.items) {
        const qty = item.quantity || 0;
        const bonus = item.bonusQty || 0;
        const lineTotal = qty * Number(item.price || 0);
        const gstPct = Number(item.medicine?.gstPercent ?? 12);
        const itemTaxable = lineTotal / (1 + gstPct / 100);
        const itemGst = lineTotal - itemTaxable;
        poTaxable += itemTaxable;
        poEstGst += itemGst;

        totalUnitsSupplied += qty;
        totalBonusUnits += bonus;

        const medKey = `${item.medicine?.name || "Medicine"}__${item.medicine?.company || ""}`;
        const medEntry = medicineMap.get(medKey) || {
          medicineName: item.medicine?.name || "Medicine",
          company: item.medicine?.company || "-",
          hsnCode: item.medicine?.hsnCode || "-",
          unitsSold: 0,
          bonusUnits: 0,
          totalRevenue: 0,
        };
        medEntry.unitsSold += qty;
        medEntry.bonusUnits += bonus;
        medEntry.totalRevenue += lineTotal;
        medicineMap.set(medKey, medEntry);
      }

      billRegisterRows.push({
        date: poYmd,
        poNumber: po.poNumber,
        invoiceNo: po.invoiceNo || po.poNumber,
        pharmacyName: storeName,
        pharmacyGst: storeGst,
        itemCount: po.items.length,
        taxableValue: Number(poTaxable.toFixed(2)),
        estGst: Number(poEstGst.toFixed(2)),
        totalAmount: Number(poTotal.toFixed(2)),
        status: po.status,
      });
    }

    for (const pay of payments) {
      const ym = toLocalYMD(new Date(pay.paymentDate)).slice(0, 7);
      const mEntry = monthlyMap.get(ym) || { month: ym, ordersCount: 0, totalSales: 0, collected: 0 };
      mEntry.collected += Number(pay.amount || 0);
      monthlyMap.set(ym, mEntry);
    }

    const totalCollected = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const totalCredited = creditNotes.reduce((s, c) => s + Number(c.amount || 0), 0);

    const topPharmacies = Array.from(pharmacyMap.values())
      .map((r) => ({ ...r, totalSales: Number(r.totalSales.toFixed(2)) }))
      .sort((a, b) => b.totalSales - a.totalSales)
      .slice(0, 25);

    const topMedicines = Array.from(medicineMap.values())
      .map((r) => ({ ...r, totalRevenue: Number(r.totalRevenue.toFixed(2)) }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .slice(0, 30);

    const monthlyTrend = Array.from(monthlyMap.values())
      .map((m) => ({
        ...m,
        totalSales: Number(m.totalSales.toFixed(2)),
        collected: Number(m.collected.toFixed(2)),
      }))
      .sort((a, b) => a.month.localeCompare(b.month));

    if (format === "csv") {
      const headers = [
        "Bill Date",
        "PO Number",
        "Invoice / Challan No",
        "Pharmacy Name",
        "Pharmacy GSTIN",
        "Items Count",
        "Taxable Value (INR)",
        "GST Amount (INR)",
        "Total Bill Amount (INR)",
        "Order Status",
      ];
      const rows = billRegisterRows.map((r) => [
        r.date,
        r.poNumber,
        r.invoiceNo,
        r.pharmacyName,
        r.pharmacyGst,
        r.itemCount,
        r.taxableValue.toFixed(2),
        r.estGst.toFixed(2),
        r.totalAmount.toFixed(2),
        r.status.toUpperCase(),
      ]);
      const csv = buildCsvContent(headers, rows);
      await logSupplierAudit({
        supplierAccountId: auth.session.supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        action: "SUPPLIER_SALES_GST_CSV_EXPORTED",
        entity: "SupplierAnalytics",
        details: { daysParam, rowCount: rows.length },
        ipAddress: getClientIp(req),
      });
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="gst-tally-sales-register-${toLocalYMD(new Date())}.csv"`,
        },
      });
    }

    if (format === "xlsx") {
      const buffer = buildXlsxBuffer([
        {
          name: "Bill Register (GST-Tally)",
          headers: [
            "Bill Date",
            "PO Number",
            "Invoice / Challan No",
            "Pharmacy Name",
            "Pharmacy GSTIN",
            "Line Items",
            "Taxable Value (INR)",
            "Est GST (INR)",
            "Total Amount (INR)",
            "Status",
          ],
          rows: billRegisterRows.map((r) => [
            r.date,
            r.poNumber,
            r.invoiceNo,
            r.pharmacyName,
            r.pharmacyGst,
            r.itemCount,
            r.taxableValue,
            r.estGst,
            r.totalAmount,
            r.status.toUpperCase(),
          ]),
        },
        {
          name: "Top Pharmacies",
          headers: ["Pharmacy Name", "City", "GSTIN", "Orders", "Total Purchases (INR)", "Last Order Date"],
          rows: topPharmacies.map((p) => [
            p.storeName,
            p.city,
            p.storeGst,
            p.ordersCount,
            p.totalSales,
            p.lastOrderDate,
          ]),
        },
        {
          name: "Top Medicines",
          headers: ["Medicine Name", "Company", "HSN Code", "Units Supplied", "Free Bonus Units", "Total Value (INR)"],
          rows: topMedicines.map((m) => [
            m.medicineName,
            m.company,
            m.hsnCode,
            m.unitsSold,
            m.bonusUnits,
            m.totalRevenue,
          ]),
        },
      ]);

      await logSupplierAudit({
        supplierAccountId: auth.session.supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        action: "SUPPLIER_SALES_XLSX_EXPORTED",
        entity: "SupplierAnalytics",
        details: { daysParam, bills: billRegisterRows.length },
        ipAddress: getClientIp(req),
      });

      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="distributor-sales-tally-${toLocalYMD(new Date())}.xlsx"`,
        },
      });
    }

    return NextResponse.json({
      success: true,
      days: daysParam,
      summary: {
        totalSalesAmount: Number(totalSalesAmount.toFixed(2)),
        totalOrdersCount: orders.length,
        avgOrderValue: orders.length > 0 ? Number((totalSalesAmount / orders.length).toFixed(2)) : 0,
        totalUnitsSupplied,
        totalBonusUnits,
        totalCollected: Number(totalCollected.toFixed(2)),
        totalCredited: Number(totalCredited.toFixed(2)),
        avgDispatchHours: dispatchCount > 0 ? Number((dispatchHoursSum / dispatchCount).toFixed(1)) : 0,
      },
      topPharmacies,
      topMedicines,
      monthlyTrend,
      recentBills: billRegisterRows.slice(0, 25),
    });
  } catch (error: any) {
    console.error("GET /api/supplier/analytics error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load sales report" },
      { status: 500 }
    );
  }
}
