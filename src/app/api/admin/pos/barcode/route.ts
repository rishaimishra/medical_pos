import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db-transaction";
import { verifyAdminRequest } from "@/lib/auth";
import { canAccessBranch, canAccessPage } from "@/lib/rbac";
import { getTodayMidnightUtc } from "@/lib/config";
import { requireStoreFeature } from "@/lib/entitlements";
import {
  parsePackMetadata,
  decomposeStock,
  computeUnitPrices,
  normalizeUnitsPerPack,
  getBatchExactPackPrices,
} from "@/lib/packaging";

/**
 * MODULE 2.3.1: Hardware Barcode Scanner Lookup Endpoint
 * Quickly resolves a scanned physical barcode string (Batch No, Medicine HSN, or Item Code)
 * into a dispensable, in-stock, unexpired medicine batch prioritizing FEFO.
 */
export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, error: auth.message || "Unauthorized" }, { status: auth.status });
  }
  if (!canAccessPage(auth.session, "/admin/pos")) {
    return NextResponse.json({ success: false, error: "Forbidden: POS access denied" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const featureToCheck =
    searchParams.get("mode") === "label_print" ? "barcodeAndThermalLabels" : "posBilling";
  const barcodeGate = await requireStoreFeature(auth.session.storeId, featureToCheck);
  if (!barcodeGate.allowed) return barcodeGate.response!;
  const rawCode = (searchParams.get("code") || "").trim();
  const branchParam = searchParams.get("branchId");

  if (!rawCode) {
    return NextResponse.json(
      { success: false, error: "Barcode string parameter 'code' is required" },
      { status: 400 }
    );
  }

  const requestedBranchId = branchParam ? parseInt(branchParam, 10) : null;
  if (requestedBranchId !== null && !canAccessBranch(auth.session, requestedBranchId)) {
    return NextResponse.json(
      { success: false, error: "Forbidden: No access to requested branch" },
      { status: 403 }
    );
  }

  const effectiveBranchId = auth.session.branchId ? auth.session.branchId : requestedBranchId;
  const userStoreId = auth.session.storeId;
  const branchScope = {
    ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
    ...(userStoreId ? { branch: { storeId: userStoreId } } : {}),
  };
  const todayMidnight = getTodayMidnightUtc();

  try {
    // 1. Try matching directly by Batch Number first
    const batchMatch = await prisma.batch.findFirst({
      where: {
        batchNo: { equals: rawCode, mode: "insensitive" },
        expiryDate: { gt: todayMidnight },
        ...branchScope,
      },
      include: { medicine: true },
      orderBy: { expiryDate: "asc" },
    });

    if (batchMatch) {
      if (batchMatch.quantity <= 0) {
        return NextResponse.json(
          {
            success: false,
            error: `Batch ${batchMatch.batchNo} (${batchMatch.medicine.name}) is currently out of stock (0 available)`,
            medicineName: batchMatch.medicine.name,
            batchNo: batchMatch.batchNo,
            availableStock: 0,
          },
          { status: 400 }
        );
      }

      const { meta } = parsePackMetadata(batchMatch.medicine.description);
      const packUnit = meta.packUnit || "Strip";
      const looseUnit = meta.looseUnit || "Tablet";
      const unitsPerPack = normalizeUnitsPerPack(meta.unitsPerPack);
      const { exactPackMrp } = getBatchExactPackPrices(meta, batchMatch.batchNo);
      const pricing = computeUnitPrices(Number(batchMatch.mrp), null, unitsPerPack, exactPackMrp);
      const stockBreakdown = decomposeStock(batchMatch.quantity, unitsPerPack, packUnit, looseUnit);

      return NextResponse.json({
        success: true,
        matchType: "batch",
        medicine: {
          id: batchMatch.medicine.id,
          name: batchMatch.medicine.name,
          genericName: batchMatch.medicine.genericName,
          rackLocation: batchMatch.medicine.rackLocation,
          gstPercent: Number(batchMatch.medicine.gstPercent || 12),
          scheduleType: batchMatch.medicine.scheduleType,
          packaging: {
            packUnit,
            looseUnit,
            unitsPerPack,
            packPrice: pricing.packMrp,
            loosePrice: pricing.looseMrp,
          },
        },
        batch: {
          id: batchMatch.id,
          batchNo: batchMatch.batchNo,
          expiryDate: batchMatch.expiryDate.toISOString(),
          quantity: batchMatch.quantity,
          mrp: Number(batchMatch.mrp),
          packMrp: pricing.packMrp,
          purchasePrice: Number(batchMatch.purchasePrice),
          stockBreakdown,
        },
        availableStock: batchMatch.quantity,
        stockBreakdown,
      });
    }

    // Check if an expired batch matches this barcode so pharmacist gets an explicit safety warning
    const expiredBatchMatch = await prisma.batch.findFirst({
      where: {
        batchNo: { equals: rawCode, mode: "insensitive" },
        expiryDate: { lte: todayMidnight },
        ...branchScope,
      },
      include: { medicine: true },
      orderBy: { expiryDate: "desc" },
    });

    if (expiredBatchMatch) {
      return NextResponse.json(
        {
          success: false,
          expired: true,
          error: `Safety Violation: Batch '${expiredBatchMatch.batchNo}' (${expiredBatchMatch.medicine.name}) is EXPIRED (${expiredBatchMatch.expiryDate.toLocaleDateString()}) and cannot be dispensed.`,
          medicineName: expiredBatchMatch.medicine.name,
          batchNo: expiredBatchMatch.batchNo,
          availableStock: 0,
        },
        { status: 400 }
      );
    }

    // 2. Try matching by Medicine Name (exact) or HSN Code (disambiguate shared HSNs) within Store Tenant
    const medicineMatches = await prisma.medicine.findMany({
      where: {
        ...(userStoreId ? { storeId: userStoreId } : {}),
        OR: [
          { name: { equals: rawCode, mode: "insensitive" } },
          { hsnCode: { equals: rawCode, mode: "insensitive" } },
        ],
      },
      include: {
        batches: {
          where: {
            expiryDate: { gt: todayMidnight },
            quantity: { gt: 0 },
            ...branchScope,
          },
          orderBy: { expiryDate: "asc" },
        },
      },
      take: 10,
    });

    if (medicineMatches.length > 0) {
      const exactNameMatch = medicineMatches.find(
        (m) => m.name.toLowerCase() === rawCode.toLowerCase()
      );
      const inStockMatches = medicineMatches.filter((m) => m.batches.length > 0);

      if (!exactNameMatch && inStockMatches.length > 1) {
        return NextResponse.json(
          {
            success: false,
            multipleMatches: true,
            error: `Code '${rawCode}' matches multiple in-stock medicines (${inStockMatches
              .slice(0, 3)
              .map((m) => m.name)
              .join(", ")}). Please scan a batch barcode or use Medicine Search [F2].`,
          },
          { status: 409 }
        );
      }

      const medicineMatch = exactNameMatch || inStockMatches[0] || medicineMatches[0];
      const topBatch = medicineMatch.batches[0];
      if (!topBatch) {
        return NextResponse.json(
          {
            success: false,
            error: `Medicine '${medicineMatch.name}' was found, but has no active unexpired stock in this branch`,
            medicineName: medicineMatch.name,
            availableStock: 0,
          },
          { status: 400 }
        );
      }

      const totalStock = medicineMatch.batches.reduce((sum, b) => sum + b.quantity, 0);
      const { meta } = parsePackMetadata(medicineMatch.description);
      const packUnit = meta.packUnit || "Strip";
      const looseUnit = meta.looseUnit || "Tablet";
      const unitsPerPack = normalizeUnitsPerPack(meta.unitsPerPack);
      const { exactPackMrp } = getBatchExactPackPrices(meta, topBatch.batchNo);
      const pricing = computeUnitPrices(Number(topBatch.mrp), null, unitsPerPack, exactPackMrp);
      const stockBreakdown = decomposeStock(topBatch.quantity, unitsPerPack, packUnit, looseUnit);

      return NextResponse.json({
        success: true,
        matchType: "medicine",
        medicine: {
          id: medicineMatch.id,
          name: medicineMatch.name,
          genericName: medicineMatch.genericName,
          rackLocation: medicineMatch.rackLocation,
          gstPercent: Number(medicineMatch.gstPercent || 12),
          scheduleType: medicineMatch.scheduleType,
          packaging: {
            packUnit,
            looseUnit,
            unitsPerPack,
            packPrice: pricing.packMrp,
            loosePrice: pricing.looseMrp,
          },
        },
        batch: {
          id: topBatch.id,
          batchNo: topBatch.batchNo,
          expiryDate: topBatch.expiryDate.toISOString(),
          quantity: topBatch.quantity,
          mrp: Number(topBatch.mrp),
          packMrp: pricing.packMrp,
          purchasePrice: Number(topBatch.purchasePrice),
          stockBreakdown,
        },
        availableStock: totalStock,
        batchStock: topBatch.quantity,
        totalBranchStock: totalStock,
        stockBreakdown: decomposeStock(totalStock, unitsPerPack, packUnit, looseUnit),
      });
    }

    return NextResponse.json(
      {
        success: false,
        error: `No unexpired medicine or batch found matching barcode: "${rawCode}"`,
      },
      { status: 404 }
    );
  } catch (error: unknown) {
    console.error("Barcode lookup failed:", error);
    return NextResponse.json(
      { success: false, error: "Failed to resolve barcode" },
      { status: 500 }
    );
  }
}
