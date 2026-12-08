import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db-transaction";
import { verifySupplierRequest } from "@/lib/auth";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";

/**
 * Supplier Portal Multi-Store Purchase Orders API (`GET /api/supplier/orders`)
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const statusParam = (searchParams.get("status") || "all").toLowerCase();
  const storeIdParam = searchParams.get("storeId");
  const search = (searchParams.get("search") || "").trim();
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = Math.min(100, Math.max(5, parseInt(searchParams.get("limit") || "25", 10)));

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
        orders: [],
        connectedStores: linkedCtx.linkedSuppliers.map((s) => ({
          supplierId: s.id,
          storeId: s.storeId,
          storeName: s.store?.storeName || s.name,
          city: s.store?.city,
          storeStatus: s.store?.storeStatus || "active",
        })),
        summary: {
          statusCounts: {
            all: 0,
            pending: 0,
            price_updated: 0,
            confirmed: 0,
            shipped: 0,
            received: 0,
            cancelled: 0,
          },
          totalActiveValue: 0,
        },
        pagination: { total: 0, page, limit, totalPages: 1 },
      });
    }

    const whereClause: any = {
      supplierId: { in: scopedSupplierIds },
      status: { not: "draft" },
    };

    if (statusParam && statusParam !== "all") {
      if (statusParam === "draft") {
        return NextResponse.json({
          success: true,
          orders: [],
          pagination: { total: 0, page, limit, totalPages: 0 },
        });
      }
      whereClause.status = statusParam;
    }

    if (search) {
      whereClause.OR = [
        { poNumber: { contains: search, mode: "insensitive" } },
        { invoiceNo: { contains: search, mode: "insensitive" } },
        { supplier: { store: { storeName: { contains: search, mode: "insensitive" } } } },
      ];
    }

    const [total, orders, allStatusGroups, totalValueAgg] = await Promise.all([
      prisma.purchaseOrder.count({ where: whereClause }),
      prisma.purchaseOrder.findMany({
        where: whereClause,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { id: "desc" },
        include: {
          supplier: {
            select: {
              id: true,
              storeId: true,
              name: true,
              store: {
                select: {
                  id: true,
                  storeName: true,
                  storePhone: true,
                  storeAddress: true,
                  city: true,
                  state: true,
                  storeStatus: true,
                },
              },
            },
          },
          branch: { select: { id: true, code: true, name: true, phone: true, address: true } },
          items: {
            include: {
              medicine: {
                select: {
                  id: true,
                  name: true,
                  genericName: true,
                  company: true,
                  hsnCode: true,
                  gstPercent: true,
                },
              },
            },
          },
        },
      }),
      prisma.purchaseOrder.groupBy({
        by: ["status"],
        where: { supplierId: { in: scopedSupplierIds }, status: { not: "draft" } },
        _count: { _all: true },
      }),
      prisma.purchaseOrder.aggregate({
        where: {
          supplierId: { in: scopedSupplierIds },
          status: { notIn: ["draft", "cancelled"] },
        },
        _sum: { total: true },
      }),
    ]);

    const statusCounts: Record<string, number> = {
      all: 0,
      pending: 0,
      price_updated: 0,
      confirmed: 0,
      shipped: 0,
      received: 0,
      cancelled: 0,
    };
    for (const g of allStatusGroups) {
      statusCounts.all += g._count._all;
      statusCounts[g.status] = (statusCounts[g.status] || 0) + g._count._all;
    }

    return NextResponse.json({
      success: true,
      orders,
      connectedStores: linkedCtx.linkedSuppliers.map((s) => ({
        supplierId: s.id,
        storeId: s.storeId,
        storeName: s.store?.storeName || s.name,
        city: s.store?.city,
        storeStatus: s.store?.storeStatus || "active",
      })),
      summary: {
        statusCounts,
        totalActiveValue: Number(totalValueAgg._sum.total || 0),
      },
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error: any) {
    console.error("GET /api/supplier/orders error:", error);
    return NextResponse.json(
      { success: false, message: error.message || "Failed to fetch orders" },
      { status: 500 }
    );
  }
}
