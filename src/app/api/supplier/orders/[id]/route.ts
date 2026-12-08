import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { verifySupplierRequest } from "@/lib/auth";
import { logAudit, logSupplierAudit, getClientIp } from "@/lib/audit";
import { sendSupplierPoEmail } from "@/lib/email";
import { checkSupplierQuota, requireSupplierFeature } from "@/lib/entitlements";
import { getLinkedStoreSupplierContext } from "@/lib/supplierAccount";

/**
 * Supplier Order View, Price Quote (PUT) & Dispatch + Pre-Dispatch Batch/Expiry Entry (PATCH)
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "view_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { id: rawId } = await params;
  const id = parseInt(rawId, 10);
  if (!id || isNaN(id)) {
    return NextResponse.json({ success: false, message: "Invalid PO ID" }, { status: 400 });
  }

  try {
    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );
    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        supplier: {
          include: {
            store: {
              select: { id: true, storeName: true, storePhone: true, storeAddress: true, storeGst: true, storeDl: true },
            },
          },
        },
        branch: { select: { id: true, code: true, name: true, phone: true, address: true, gstNo: true, dlNo: true } },
        items: {
          include: {
            medicine: {
              select: { id: true, name: true, genericName: true, company: true, hsnCode: true, gstPercent: true },
            },
          },
        },
      },
    });

    if (!po || !linkedCtx.supplierIds.includes(po.supplierId) || po.status === "draft") {
      return NextResponse.json({ success: false, message: "Purchase Order not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, purchaseOrder: po });
  } catch (error: any) {
    console.error("GET /api/supplier/orders/[id] error:", error);
    return NextResponse.json({ success: false, message: error.message || "Failed to fetch order" }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "quote_prices" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { id: rawId } = await params;
  const id = parseInt(rawId, 10);
  if (!id || isNaN(id)) {
    return NextResponse.json({ success: false, message: "Invalid PO ID" }, { status: 400 });
  }

  try {
    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );
    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        items: true,
        supplier: { include: { store: { select: { storeStatus: true, storeName: true } } } },
        branch: true,
      },
    });

    if (!po || !linkedCtx.supplierIds.includes(po.supplierId) || po.status === "draft") {
      return NextResponse.json({ success: false, message: "Purchase Order not found" }, { status: 404 });
    }

    if (po.supplier?.store?.storeStatus === "suspended" || po.supplier?.store?.storeStatus === "archived") {
      return NextResponse.json(
        { success: false, message: `${po.supplier.store.storeName} is currently paused and cannot accept new quotes.` },
        { status: 403 }
      );
    }

    if (po.status === "confirmed") {
      return NextResponse.json(
        {
          success: false,
          message: "Cannot modify prices: This order is already confirmed by the pharmacy and prices are locked.",
        },
        { status: 400 }
      );
    }

    if (po.status === "shipped" || po.status === "received" || po.status === "cancelled") {
      return NextResponse.json(
        { success: false, message: `Cannot modify prices for order with status '${po.status}'.` },
        { status: 400 }
      );
    }

    if (po.status === "pending") {
      const orderQuota = await checkSupplierQuota(auth.session.supplierAccountId, "maxMonthlyOrders", {
        incrementBy: 0,
      });
      if (!orderQuota.allowed && orderQuota.response) return orderQuota.response;
    }

    const body = await req.json();
    const itemPrices: Array<{ itemId: number; price: number; mrp?: number }> = Array.isArray(body.items)
      ? body.items
      : [];

    if (itemPrices.length === 0) {
      return NextResponse.json({ success: false, message: "No price updates submitted" }, { status: 400 });
    }

    for (const entry of itemPrices) {
      const itemId = parseInt(String(entry.itemId), 10);
      const price = parseFloat(String(entry.price));
      if (!itemId || isNaN(itemId)) {
        return NextResponse.json({ success: false, message: "Invalid line item ID in price update" }, { status: 400 });
      }
      if (isNaN(price) || price <= 0) {
        return NextResponse.json({ success: false, message: `Invalid unit price for item ID ${itemId}: must be greater than 0` }, { status: 400 });
      }
      const existingLine = po.items.find((it) => it.id === itemId);
      if (!existingLine) {
        return NextResponse.json({ success: false, message: `Item ID ${itemId} does not belong to this PO` }, { status: 400 });
      }
      if (entry.mrp !== undefined && (isNaN(parseFloat(String(entry.mrp))) || parseFloat(String(entry.mrp)) <= 0)) {
        return NextResponse.json({ success: false, message: `Invalid MRP for item ID ${itemId}` }, { status: 400 });
      }
      const effectiveMrp = entry.mrp !== undefined ? parseFloat(String(entry.mrp)) : Number(existingLine.mrp);
      if (effectiveMrp < price) {
        return NextResponse.json(
          {
            success: false,
            message: `Item ID ${itemId}: MRP (₹${effectiveMrp.toFixed(2)}) cannot be less than wholesale rate (₹${price.toFixed(2)})`,
          },
          { status: 400 }
        );
      }
    }

    const updatedPO = await runInTransaction(async (tx) => {
      let recalculatedTotal = 0;

      for (const line of po.items) {
        const updateEntry = itemPrices.find((it) => parseInt(String(it.itemId), 10) === line.id);
        const effectivePrice = updateEntry ? parseFloat(String(updateEntry.price)) : Number(line.price);
        const effectiveMrp =
          updateEntry && updateEntry.mrp !== undefined ? parseFloat(String(updateEntry.mrp)) : Number(line.mrp);

        if (updateEntry) {
          await tx.pOItem.update({
            where: { id: line.id },
            data: { price: effectivePrice, mrp: effectiveMrp },
          });
        }

        recalculatedTotal += effectivePrice * line.quantity;
      }

      return tx.purchaseOrder.update({
        where: { id },
        data: {
          status: "price_updated",
          total: recalculatedTotal,
        },
        include: {
          supplier: { include: { store: { select: { id: true, storeName: true } } } },
          branch: true,
          items: { include: { medicine: true } },
        },
      });
    });

    const poStoreId = updatedPO.supplier?.storeId ?? updatedPO.branch?.storeId ?? null;
    const ip = getClientIp(req);
    await Promise.all([
      logAudit({
        storeId: poStoreId,
        userId: null,
        branchId: updatedPO.branchId,
        action: "SUPPLIER_PRICE_UPDATED",
        entity: "purchase_order",
        entityId: id,
        details: {
          poNumber: updatedPO.poNumber,
          supplierName: updatedPO.supplier.name,
          newTotal: updatedPO.total,
          status: "price_updated",
        },
        ipAddress: ip,
      }),
      logSupplierAudit({
        supplierAccountId: auth.session.supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        storeId: poStoreId,
        action: "SUPPLIER_PRICE_UPDATED",
        entity: "purchase_order",
        entityId: id,
        details: { poNumber: updatedPO.poNumber, newTotal: Number(updatedPO.total) },
        ipAddress: ip,
      }),
    ]);

    if (updatedPO.supplier.email) {
      sendSupplierPoEmail({
        type: "price_updated",
        poNumber: updatedPO.poNumber,
        supplierName: updatedPO.supplier.name,
        supplierEmail: updatedPO.supplier.email,
        totalAmount: Number(updatedPO.total),
        itemsCount: updatedPO.items.length,
        branchName: updatedPO.branch?.name,
        storeId: poStoreId,
      }).catch((err) => console.error("Supplier price updated email error:", err));
    }

    return NextResponse.json({
      success: true,
      message: `Prices updated for ${updatedPO.poNumber}. Waiting for pharmacy confirmation.`,
      purchaseOrder: updatedPO,
    });
  } catch (error: any) {
    console.error("PUT /api/supplier/orders/[id] error:", error);
    return NextResponse.json({ success: false, message: error.message || "Failed to update prices" }, { status: 500 });
  }
}

/**
 * Mark Order Shipped + Optional Pre-Dispatch Batch, Expiry & Bonus Entry (Basic/Premium feature)
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "dispatch_orders" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { id: rawId } = await params;
  const id = parseInt(rawId, 10);
  if (!id || isNaN(id)) {
    return NextResponse.json({ success: false, message: "Invalid PO ID" }, { status: 400 });
  }

  try {
    const linkedCtx = await getLinkedStoreSupplierContext(
      auth.session.supplierAccountId,
      auth.session.supplierId
    );
    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        supplier: { include: { store: { select: { storeStatus: true, storeName: true } } } },
        branch: true,
        items: true,
      },
    });

    if (!po || !linkedCtx.supplierIds.includes(po.supplierId) || po.status === "draft") {
      return NextResponse.json({ success: false, message: "Purchase Order not found" }, { status: 404 });
    }

    if (po.supplier?.store?.storeStatus === "suspended" || po.supplier?.store?.storeStatus === "archived") {
      return NextResponse.json(
        { success: false, message: `${po.supplier.store.storeName} is currently paused.` },
        { status: 403 }
      );
    }

    const body = await req.json();
    const requestedStatus = body.status ? String(body.status).trim().toLowerCase() : "shipped";
    const invoiceNo = body.invoiceNo !== undefined ? String(body.invoiceNo).trim().slice(0, 100) : undefined;
    const notes = body.notes !== undefined ? String(body.notes).trim() : undefined;
    const dispatchItems = Array.isArray(body.items) ? body.items : [];

    if (requestedStatus !== "shipped") {
      return NextResponse.json(
        { success: false, message: "Suppliers can only mark confirmed orders as 'shipped'." },
        { status: 400 }
      );
    }

    if (po.status !== "confirmed" && po.status !== "shipped") {
      return NextResponse.json(
        {
          success: false,
          message: `Cannot mark order shipped while status is '${po.status}'. Pharmacy must confirm it first.`,
        },
        { status: 400 }
      );
    }

    if (po.status === "confirmed") {
      const orderQuota = await checkSupplierQuota(auth.session.supplierAccountId, "maxMonthlyOrders", {
        incrementBy: 0,
      });
      if (!orderQuota.allowed && orderQuota.response) return orderQuota.response;
    }

    const hasPreDispatchBatchData = dispatchItems.some(
      (it: any) =>
        (it.batchNo && String(it.batchNo).trim()) ||
        it.expiryDate ||
        it.mfgDate ||
        (it.bonusQty !== undefined && Number(it.bonusQty) > 0) ||
        (it.dispatchedQty !== undefined && Number(it.dispatchedQty) > 0)
    );

    if (hasPreDispatchBatchData) {
      const batchGate = await requireSupplierFeature(
        auth.session.supplierAccountId,
        "supplierPreDispatchBatchEntry"
      );
      if (!batchGate.allowed) return batchGate.response!;
    }

    // Validate pre-dispatch batch lines
    for (const entry of dispatchItems) {
      const itemId = parseInt(String(entry.itemId || ""), 10);
      const poLine = po.items.find((it) => it.id === itemId);
      if (!poLine) continue;
      if (entry.bonusQty !== undefined && Number(entry.bonusQty) < 0) {
        return NextResponse.json({ success: false, message: "Bonus quantity cannot be negative." }, { status: 400 });
      }
      if (entry.dispatchedQty !== undefined && Number(entry.dispatchedQty) < 0) {
        return NextResponse.json({ success: false, message: "Dispatched quantity cannot be negative." }, { status: 400 });
      }
      if (entry.mfgDate && entry.expiryDate) {
        const mfg = new Date(entry.mfgDate);
        const exp = new Date(entry.expiryDate);
        if (!isNaN(mfg.getTime()) && !isNaN(exp.getTime()) && mfg > exp) {
          return NextResponse.json(
            { success: false, message: "Manufacturing date cannot be later than expiry date." },
            { status: 400 }
          );
        }
      }
    }

    const updateData: any = {
      status: "shipped",
      shippedAt: po.shippedAt || new Date(),
    };
    if (invoiceNo !== undefined) updateData.invoiceNo = invoiceNo || null;
    if (notes !== undefined && notes.length > 0) {
      const dispatchLine = `[Supplier Dispatch]: ${notes}`;
      updateData.notes = po.notes ? `${po.notes}\n${dispatchLine}` : dispatchLine;
    }

    const updatedPO = await runInTransaction(async (tx) => {
      for (const entry of dispatchItems) {
        const itemId = parseInt(String(entry.itemId || ""), 10);
        const poLine = po.items.find((it) => it.id === itemId);
        if (!poLine) continue;

        const itemUpdate: any = {};
        if (entry.batchNo !== undefined) {
          itemUpdate.batchNo = String(entry.batchNo || "").trim().toUpperCase() || null;
        }
        if (entry.expiryDate !== undefined) {
          itemUpdate.expiryDate = entry.expiryDate ? new Date(entry.expiryDate) : null;
        }
        if (entry.mfgDate !== undefined) {
          itemUpdate.mfgDate = entry.mfgDate ? new Date(entry.mfgDate) : null;
        }
        if (entry.bonusQty !== undefined && !isNaN(Number(entry.bonusQty))) {
          itemUpdate.bonusQty = Math.max(0, parseInt(String(entry.bonusQty), 10));
        }
        if (entry.dispatchedQty !== undefined && !isNaN(Number(entry.dispatchedQty))) {
          itemUpdate.dispatchedQty = Math.max(0, parseInt(String(entry.dispatchedQty), 10));
        }
        if (Object.keys(itemUpdate).length > 0) {
          await tx.pOItem.update({ where: { id: poLine.id }, data: itemUpdate });
        }
      }

      return tx.purchaseOrder.update({
        where: { id },
        data: updateData,
        include: {
          supplier: { include: { store: { select: { id: true, storeName: true } } } },
          branch: { select: { id: true, storeId: true, code: true, name: true, phone: true, address: true } },
          items: {
            include: {
              medicine: {
                select: { id: true, name: true, genericName: true, company: true, hsnCode: true, gstPercent: true },
              },
            },
          },
        },
      });
    });

    const poStoreId = updatedPO.supplier?.storeId ?? updatedPO.branch?.storeId ?? null;
    const ip = getClientIp(req);
    await Promise.all([
      logAudit({
        storeId: poStoreId,
        userId: null,
        branchId: updatedPO.branchId,
        action: "SUPPLIER_ORDER_DISPATCHED",
        entity: "purchase_order",
        entityId: id,
        details: {
          poNumber: updatedPO.poNumber,
          supplierName: updatedPO.supplier.name,
          invoiceNo: updatedPO.invoiceNo,
          hasPreDispatchBatchData,
          status: updatedPO.status,
        },
        ipAddress: ip,
      }),
      logSupplierAudit({
        supplierAccountId: auth.session.supplierAccountId,
        supplierUserId: auth.session.supplierUserId,
        storeId: poStoreId,
        action: "SUPPLIER_ORDER_DISPATCHED",
        entity: "purchase_order",
        entityId: id,
        details: {
          poNumber: updatedPO.poNumber,
          invoiceNo: updatedPO.invoiceNo,
          hasPreDispatchBatchData,
        },
        ipAddress: ip,
      }),
    ]);

    if (updatedPO.supplier.email) {
      sendSupplierPoEmail({
        type: "shipped",
        poNumber: updatedPO.poNumber,
        supplierName: updatedPO.supplier.name,
        supplierEmail: updatedPO.supplier.email,
        totalAmount: Number(updatedPO.total),
        itemsCount: updatedPO.items.length,
        branchName: updatedPO.branch?.name,
        notes: updatedPO.invoiceNo ? `Challan/Invoice: ${updatedPO.invoiceNo}` : undefined,
        storeId: poStoreId,
      }).catch((err) => console.error("Supplier shipped email error:", err));
    }

    return NextResponse.json({
      success: true,
      message: `Order ${updatedPO.poNumber} marked as shipped.`,
      purchaseOrder: updatedPO,
    });
  } catch (error: any) {
    console.error("PATCH /api/supplier/orders/[id] error:", error);
    return NextResponse.json({ success: false, message: error.message || "Failed to update shipment status" }, { status: 500 });
  }
}
