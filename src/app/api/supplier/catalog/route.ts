import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import {
  checkSupplierQuota,
  invalidateSupplierEntitlements,
  requireSupplierFeature,
} from "@/lib/entitlements";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import { buildCsvContent } from "@/lib/csv";

/**
 * Supplier Price List & Bonus Offers API (SupplierCatalogItem)
 * GET: List items + offer counts, or download sample CSV template
 * POST: Add a single item or bulk-import medicines with 10+1 offers
 * PATCH: Update prices, stock status, or toggle special offer
 * DELETE: Remove an item from Price List
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierCatalogAndSchemes");
  if (!gate.allowed && gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  if (searchParams.get("template") === "csv") {
    const sample = buildCsvContent(
      ["Medicine Name", "Generic Name", "Company", "Category", "HSN Code", "GST %", "Your Rate", "MRP", "Buy Qty", "Free Qty", "Offer Label"],
      [
        ["Dolo 650mg Tablet", "Paracetamol 650mg", "Micro Labs", "Tablet", "3004", "12", "22.50", "33.00", "10", "1", "10+1 Free"],
        ["Augmentin 625 Duo", "Amoxycillin + Clavulanate", "GSK", "Tablet", "3004", "12", "158.00", "223.00", "0", "0", ""],
      ]
    );
    return new NextResponse(sample, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="price-list-template.csv"`,
      },
    });
  }

  const q = (searchParams.get("q") || "").trim();
  const schemeOnly = searchParams.get("schemeOnly") === "true";

  try {
    const where: any = { supplierAccountId: auth.session.supplierAccountId };
    if (schemeOnly) where.schemeActive = true;
    if (q) {
      where.OR = [
        { medicineName: { contains: q, mode: "insensitive" } },
        { genericName: { contains: q, mode: "insensitive" } },
        { company: { contains: q, mode: "insensitive" } },
      ];
    }

    const [items, totalCount, activeSchemeCount] = await Promise.all([
      prisma.supplierCatalogItem.findMany({
        where,
        orderBy: [{ schemeActive: "desc" }, { medicineName: "asc" }],
        take: 500,
      }),
      prisma.supplierCatalogItem.count({ where: { supplierAccountId: auth.session.supplierAccountId } }),
      prisma.supplierCatalogItem.count({
        where: { supplierAccountId: auth.session.supplierAccountId, schemeActive: true },
      }),
    ]);

    return NextResponse.json({
      success: true,
      items,
      counts: {
        total: totalCount,
        activeSchemes: activeSchemeCount,
      },
    });
  } catch (error: any) {
    console.error("GET /api/supplier/catalog error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load price list" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_catalog" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierCatalogAndSchemes");
  if (!gate.allowed && gate.response) return gate.response;

  try {
    const body = await req.json();
    const rawRows: any[] = Array.isArray(body.rows) ? body.rows : [body];
    if (rawRows.length === 0) {
      return NextResponse.json({ success: false, message: "No medicine rows provided." }, { status: 400 });
    }

    const cleanedRows = rawRows
      .map((r) => {
        const medicineName = String(r.medicineName || "").trim().slice(0, 255);
        const wholesaleRate = Number(r.wholesaleRate);
        const mrp = Number(r.mrp);
        const bonusBuyQty = Math.max(0, parseInt(String(r.bonusBuyQty || 0), 10) || 0);
        const bonusFreeQty = Math.max(0, parseInt(String(r.bonusFreeQty || 0), 10) || 0);
        const schemeActive = Boolean(r.schemeActive && bonusBuyQty > 0 && bonusFreeQty > 0);
        const schemeLabel =
          String(r.schemeLabel || "").trim().slice(0, 120) ||
          (schemeActive ? `${bonusBuyQty}+${bonusFreeQty} Free` : "");

        return {
          supplierAccountId: auth.session!.supplierAccountId,
          medicineName,
          genericName: String(r.genericName || "").trim().slice(0, 255) || null,
          company: String(r.company || "").trim().slice(0, 255),
          category: String(r.category || "Tablet").trim().slice(0, 100) || "Tablet",
          hsnCode: String(r.hsnCode || "").trim().slice(0, 50) || null,
          gstPercent: Number.isFinite(Number(r.gstPercent)) ? Number(r.gstPercent) : 12,
          wholesaleRate,
          mrp,
          bonusBuyQty,
          bonusFreeQty,
          schemeLabel: schemeLabel || null,
          schemeActive,
          inStock: r.inStock !== false,
        };
      })
      .filter(
        (r) =>
          r.medicineName.length > 0 &&
          Number.isFinite(r.wholesaleRate) &&
          r.wholesaleRate > 0 &&
          Number.isFinite(r.mrp) &&
          r.mrp > 0
      );

    if (cleanedRows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Please provide valid Medicine Name, Your Rate, and MRP (> 0)." },
        { status: 400 }
      );
    }

    const skuQuota = await checkSupplierQuota(auth.session.supplierAccountId, "maxCatalogSkus", {
      incrementBy: cleanedRows.length,
    });
    if (!skuQuota.allowed && skuQuota.response) return skuQuota.response;

    const newSchemesCount = cleanedRows.filter((r) => r.schemeActive).length;
    if (newSchemesCount > 0) {
      const schemeQuota = await checkSupplierQuota(auth.session.supplierAccountId, "maxActiveSchemes", {
        incrementBy: newSchemesCount,
      });
      if (!schemeQuota.allowed && schemeQuota.response) return schemeQuota.response;
    }

    await prisma.supplierCatalogItem.createMany({ data: cleanedRows });
    invalidateSupplierEntitlements(auth.session.supplierAccountId);

    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      action: cleanedRows.length > 1 ? "SUPPLIER_CATALOG_BULK_IMPORTED" : "SUPPLIER_CATALOG_ITEM_ADDED",
      entity: "SupplierCatalogItem",
      details: { addedCount: cleanedRows.length, schemesAdded: newSchemesCount },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json(
      {
        success: true,
        message:
          cleanedRows.length > 1
            ? `Added ${cleanedRows.length} medicines to your Price List!`
            : `Added "${cleanedRows[0].medicineName}" to your Price List.`,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/supplier/catalog error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to save price list item" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_catalog" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierCatalogAndSchemes");
  if (!gate.allowed && gate.response) return gate.response;

  try {
    const body = await req.json();
    const id = parseInt(String(body.id || ""), 10);
    if (isNaN(id)) {
      return NextResponse.json({ success: false, message: "Valid medicine item id is required." }, { status: 400 });
    }

    const existing = await prisma.supplierCatalogItem.findFirst({
      where: { id, supplierAccountId: auth.session.supplierAccountId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Medicine item not found." }, { status: 404 });
    }

    const nextBuy =
      body.bonusBuyQty !== undefined ? Math.max(0, parseInt(String(body.bonusBuyQty), 10) || 0) : existing.bonusBuyQty;
    const nextFree =
      body.bonusFreeQty !== undefined ? Math.max(0, parseInt(String(body.bonusFreeQty), 10) || 0) : existing.bonusFreeQty;
    const nextSchemeActive =
      body.schemeActive !== undefined
        ? Boolean(body.schemeActive && nextBuy > 0 && nextFree > 0)
        : existing.schemeActive;

    if (!existing.schemeActive && nextSchemeActive) {
      const schemeQuota = await checkSupplierQuota(auth.session.supplierAccountId, "maxActiveSchemes");
      if (!schemeQuota.allowed && schemeQuota.response) return schemeQuota.response;
    }

    const updated = await prisma.supplierCatalogItem.update({
      where: { id },
      data: {
        medicineName: body.medicineName !== undefined ? String(body.medicineName).trim().slice(0, 255) : undefined,
        genericName: body.genericName !== undefined ? String(body.genericName).trim().slice(0, 255) || null : undefined,
        company: body.company !== undefined ? String(body.company).trim().slice(0, 255) : undefined,
        category: body.category !== undefined ? String(body.category).trim().slice(0, 100) : undefined,
        wholesaleRate:
          body.wholesaleRate !== undefined && Number(body.wholesaleRate) > 0 ? Number(body.wholesaleRate) : undefined,
        mrp: body.mrp !== undefined && Number(body.mrp) > 0 ? Number(body.mrp) : undefined,
        bonusBuyQty: nextBuy,
        bonusFreeQty: nextFree,
        schemeLabel:
          body.schemeLabel !== undefined
            ? String(body.schemeLabel).trim().slice(0, 120) || (nextSchemeActive ? `${nextBuy}+${nextFree} Free` : null)
            : nextSchemeActive && !existing.schemeLabel
            ? `${nextBuy}+${nextFree} Free`
            : undefined,
        schemeActive: nextSchemeActive,
        inStock: body.inStock !== undefined ? Boolean(body.inStock) : undefined,
      },
    });

    invalidateSupplierEntitlements(auth.session.supplierAccountId);
    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      action: "SUPPLIER_CATALOG_ITEM_UPDATED",
      entity: "SupplierCatalogItem",
      entityId: updated.id,
      details: { medicineName: updated.medicineName, schemeActive: updated.schemeActive },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({ success: true, message: "Medicine updated.", item: updated });
  } catch (error: any) {
    console.error("PATCH /api/supplier/catalog error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update price list item" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_catalog" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierCatalogAndSchemes");
  if (!gate.allowed && gate.response) return gate.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = parseInt(searchParams.get("id") || "", 10);
    if (isNaN(id)) {
      return NextResponse.json({ success: false, message: "Valid item id is required." }, { status: 400 });
    }

    const existing = await prisma.supplierCatalogItem.findFirst({
      where: { id, supplierAccountId: auth.session.supplierAccountId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Medicine not found in your Price List." }, { status: 404 });
    }

    await prisma.supplierCatalogItem.delete({ where: { id } });
    invalidateSupplierEntitlements(auth.session.supplierAccountId);

    await logSupplierAudit({
      supplierAccountId: auth.session.supplierAccountId,
      supplierUserId: auth.session.supplierUserId,
      action: "SUPPLIER_CATALOG_ITEM_DELETED",
      entity: "SupplierCatalogItem",
      entityId: id,
      details: { medicineName: existing.medicineName },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({ success: true, message: `Removed "${existing.medicineName}" from your Price List.` });
  } catch (error: any) {
    console.error("DELETE /api/supplier/catalog error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to remove item" },
      { status: 500 }
    );
  }
}
