import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db-transaction";
import { verifyAdminRequest } from "@/lib/auth";
import { requireStoreFeature } from "@/lib/entitlements";
import {
  parsePackMetadata,
  decomposeStock,
  computeUnitPrices,
  normalizeUnitsPerPack,
  getBatchExactPackPrices,
} from "@/lib/packaging";

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, { requiredPermission: "manage_medicines" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const exportGate = await requireStoreFeature(auth.session.storeId, "excelAndCsvExports");
  if (!exportGate.allowed) return exportGate.response!;

  const { searchParams } = new URL(req.url);
  const branchParam = searchParams.get("branchId");
  const effectiveBranchId = auth.session.branchId
    ? auth.session.branchId
    : branchParam && branchParam !== "all"
    ? parseInt(branchParam, 10)
    : null;

  try {
    const storeId = auth.session.storeId ?? null;
    const medicines = await prisma.medicine.findMany({
      where: storeId ? { storeId } : undefined,
      include: {
        batches: {
          where: {
            ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
            ...(storeId ? { branch: { storeId } } : {}),
          },
          orderBy: { expiryDate: "asc" },
          select: {
            quantity: true,
            mrp: true,
            purchasePrice: true,
            batchNo: true,
            expiryDate: true,
          },
        },
      },
      orderBy: { name: "asc" },
    });

    const headers = [
      "Medicine Name",
      "Generic Composition",
      "Manufacturer / Company",
      "Category",
      "HSN Code",
      "GST Percent",
      "Rack Location",
      "Schedule Type",
      "Pack Unit",
      "Loose Unit",
      "Units Per Pack",
      "Stock Packs",
      "Loose Stock",
      "Total Loose Units",
      "Pack & Loose Stock",
      "Pack MRP",
      "Loose Unit MRP",
      "Pack Cost",
      "Loose Unit Cost",
      "Batch No",
      "Expiry Date",
      "Description",
    ];

    const escapeCsv = (val: string | number | null | undefined) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = medicines.map((m) => {
      const { cleanDesc, meta } = parsePackMetadata(m.description);
      const packUnit = meta.packUnit || "Strip";
      const looseUnit = meta.looseUnit || "Tablet";
      const unitsPerPack = normalizeUnitsPerPack(meta.unitsPerPack);

      const totalQty = m.batches.reduce((sum, b) => sum + (b.quantity || 0), 0);
      const stockBreakdown = decomposeStock(totalQty, unitsPerPack, packUnit, looseUnit);

      const activeBatches = m.batches.filter((b) => b.quantity > 0);
      const pricingPool = activeBatches.length > 0 ? activeBatches : m.batches;
      const maxLooseMrp =
        pricingPool.length > 0 ? Math.max(...pricingPool.map((b) => Number(b.mrp))) : null;
      const primaryBatch = activeBatches[0] || m.batches[0] || null;
      const looseCost = primaryBatch ? Number(primaryBatch.purchasePrice) : null;
      const { exactPackMrp, exactPackCost } = getBatchExactPackPrices(
        meta,
        primaryBatch?.batchNo
      );
      const prices = computeUnitPrices(
        maxLooseMrp,
        looseCost,
        unitsPerPack,
        exactPackMrp,
        exactPackCost
      );
      const expiryIso = primaryBatch?.expiryDate
        ? new Date(primaryBatch.expiryDate).toISOString().split("T")[0]
        : "";

      return [
        escapeCsv(m.name),
        escapeCsv(m.genericName || ""),
        escapeCsv(m.company),
        escapeCsv(m.category),
        escapeCsv(m.hsnCode || ""),
        escapeCsv(Number(m.gstPercent)),
        escapeCsv(m.rackLocation || ""),
        escapeCsv(m.scheduleType),
        escapeCsv(packUnit),
        escapeCsv(looseUnit),
        escapeCsv(unitsPerPack),
        escapeCsv(stockBreakdown.packs),
        escapeCsv(stockBreakdown.looseUnits),
        escapeCsv(totalQty),
        escapeCsv(stockBreakdown.formatted),
        escapeCsv(prices.packMrp ?? ""),
        escapeCsv(prices.looseMrp ?? ""),
        escapeCsv(prices.packCost ?? ""),
        escapeCsv(prices.looseCost ?? ""),
        escapeCsv(primaryBatch?.batchNo || ""),
        escapeCsv(expiryIso),
        escapeCsv(cleanDesc),
      ].join(",");
    });

    // UTF-8 BOM (\uFEFF) ensures Excel reads accented characters correctly
    const csvContent = "\uFEFF" + headers.map(escapeCsv).join(",") + "\n" + rows.join("\n");

    const dateStr = new Date().toISOString().split("T")[0];
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="medicine_catalog_export_${dateStr}.csv"`,
      },
    });
  } catch (err: unknown) {
    console.error("GET /api/admin/medicines/export error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Failed to export medicine catalog.",
      },
      { status: 500 }
    );
  }
}
