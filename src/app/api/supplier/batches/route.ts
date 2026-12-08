import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import { requireSupplierFeature } from "@/lib/entitlements";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";

/**
 * GET /api/supplier/batches
 * Returns supplied batches across all connected pharmacies + near-expiry alerts (Premium).
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const search = (searchParams.get("search") || "").trim();
  const storeIdParam = searchParams.get("storeId");
  const mode = (searchParams.get("mode") || "all").toLowerCase();

  if (mode === "expiry_alerts") {
    const expGate = await requireSupplierFeature(
      auth.session.supplierAccountId,
      "supplierNearExpiryAlerts"
    );
    if (!expGate.allowed) return expGate.response!;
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
        batches: [],
        expiryAlerts: [],
        summary: {
          totalBatches: 0,
          totalStockUnits: 0,
          totalStockValue: 0,
          topSuppliedMedicines: [],
          expiredCount: 0,
          expiring30Count: 0,
          expiring90Count: 0,
        },
      });
    }

    const where: any = {
      supplierId: { in: scopedSupplierIds },
    };
    if (mode === "expiry_alerts") {
      const ninetyDaysAhead = new Date(Date.now() + 90 * 86_400_000);
      where.quantity = { gt: 0 };
      where.expiryDate = { lte: ninetyDaysAhead };
    }
    if (search) {
      where.OR = [
        { batchNo: { contains: search, mode: "insensitive" } },
        { medicine: { name: { contains: search, mode: "insensitive" } } },
        { medicine: { genericName: { contains: search, mode: "insensitive" } } },
      ];
    }

    const batches = await prisma.batch.findMany({
      where,
      orderBy: mode === "expiry_alerts" ? [{ expiryDate: "asc" }] : [{ createdAt: "desc" }],
      take: 150,
      include: {
        medicine: {
          select: { id: true, name: true, genericName: true, company: true, category: true, hsnCode: true },
        },
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
            storeId: true,
            store: { select: { id: true, storeName: true } },
          },
        },
        supplier: {
          select: { id: true, storeId: true, store: { select: { id: true, storeName: true } } },
        },
      },
    });

    const medAgg = new Map<
      number,
      { medicineId: number; name: string; company: string; totalUnits: number; batchesCount: number; stockValue: number }
    >();
    let totalStockUnits = 0;
    let totalStockValue = 0;
    const now = new Date();
    const d30 = new Date(now.getTime() + 30 * 86_400_000);
    const d90 = new Date(now.getTime() + 90 * 86_400_000);
    let expiredCount = 0;
    let expiring30Count = 0;
    let expiring90Count = 0;

    for (const b of batches) {
      totalStockUnits += b.quantity;
      const val = Number(b.purchasePrice || 0) * b.quantity;
      totalStockValue += val;
      if (b.quantity > 0) {
        if (b.expiryDate <= now) expiredCount++;
        else if (b.expiryDate <= d30) expiring30Count++;
        else if (b.expiryDate <= d90) expiring90Count++;
      }

      if (b.medicine) {
        const entry = medAgg.get(b.medicine.id) || {
          medicineId: b.medicine.id,
          name: b.medicine.name,
          company: b.medicine.company || "",
          totalUnits: 0,
          batchesCount: 0,
          stockValue: 0,
        };
        entry.totalUnits += b.quantity;
        entry.batchesCount += 1;
        entry.stockValue += val;
        medAgg.set(b.medicine.id, entry);
      }
    }

    const topSuppliedMedicines = Array.from(medAgg.values())
      .sort((a, b) => b.totalUnits - a.totalUnits || b.stockValue - a.stockValue)
      .slice(0, 8);

    return NextResponse.json({
      success: true,
      batches: batches.map((b) => ({
        id: b.id,
        supplierId: b.supplierId,
        storeId: b.branch?.storeId || b.supplier?.storeId || null,
        storeName: b.branch?.store?.storeName || b.supplier?.store?.storeName || "Main Pharmacy",
        batchNo: b.batchNo,
        expiryDate: b.expiryDate.toISOString(),
        quantity: b.quantity,
        purchasePrice: Number(b.purchasePrice),
        mrp: Number(b.mrp),
        stockValue: Math.round(Number(b.purchasePrice) * b.quantity * 100) / 100,
        daysToExpiry: Math.ceil((b.expiryDate.getTime() - now.getTime()) / 86_400_000),
        medicine: b.medicine,
        branch: b.branch ? { id: b.branch.id, code: b.branch.code, name: b.branch.name } : null,
        createdAt: b.createdAt.toISOString(),
      })),
      summary: {
        totalBatches: batches.length,
        totalStockUnits,
        totalStockValue: Number(totalStockValue.toFixed(2)),
        topSuppliedMedicines,
        expiredCount,
        expiring30Count,
        expiring90Count,
      },
    });
  } catch (error: any) {
    console.error("GET /api/supplier/batches error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Failed to fetch supplied batches" },
      { status: 500 }
    );
  }
}
