import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { verifyAdminRequest } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { getClientIp, logAudit } from "@/lib/audit";
import { checkStoreQuota, invalidateSupplierEntitlements, resolveSupplierEntitlements } from "@/lib/entitlements";

/**
 * Store Admin API to read connected Distributor Price List & Bonus Offers,
 * search the Verified Distributor Directory, post Price Requests (RFQs), and accept Quotes into a PO.
 */
export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const mode = (searchParams.get("mode") || "catalog").toLowerCase();
  const storeId = auth.session.storeId ?? null;

  try {
    if (mode === "catalog") {
      const supplierId = parseInt(searchParams.get("supplierId") || "", 10);
      if (!supplierId || isNaN(supplierId)) {
        return NextResponse.json({ success: true, items: [], linked: false });
      }

      const supplier = await prisma.supplier.findUnique({
        where: { id: supplierId },
        select: {
          id: true,
          storeId: true,
          name: true,
          supplierAccountId: true,
          connectionStatus: true,
        },
      });

      if (!supplier || (storeId && supplier.storeId !== storeId)) {
        return NextResponse.json({ success: false, message: "Supplier not found" }, { status: 404 });
      }

      if (!supplier.supplierAccountId || supplier.connectionStatus !== "linked") {
        return NextResponse.json({ success: true, items: [], linked: false });
      }

      const items = await prisma.supplierCatalogItem.findMany({
        where: {
          supplierAccountId: supplier.supplierAccountId,
          inStock: true,
        },
        orderBy: [{ schemeActive: "desc" }, { medicineName: "asc" }],
        take: 250,
      });

      return NextResponse.json({
        success: true,
        linked: true,
        distributorName: supplier.name,
        items,
      });
    }

    if (mode === "directory") {
      const q = (searchParams.get("q") || "").trim();
      const where: any = {
        accountStatus: "active",
        isVerifiedDirectory: true,
      };
      if (q) {
        where.OR = [
          { companyName: { contains: q, mode: "insensitive" } },
          { city: { contains: q, mode: "insensitive" } },
          { state: { contains: q, mode: "insensitive" } },
          { catalogItems: { some: { medicineName: { contains: q, mode: "insensitive" } } } },
        ];
      }

      const [rawDistributors, rfqs] = await Promise.all([
        prisma.supplierAccount.findMany({
          where,
          select: {
            id: true,
            companyName: true,
            contactName: true,
            phone: true,
            city: true,
            state: true,
            inviteCode: true,
            gstNo: true,
            directorySummary: true,
            _count: { select: { catalogItems: true } },
          },
          orderBy: { companyName: "asc" },
          take: 60,
        }),
        storeId
          ? prisma.supplierRfq.findMany({
              where: { storeId },
              include: {
                quotes: {
                  include: {
                    supplierAccount: {
                      select: { id: true, companyName: true, phone: true, city: true, inviteCode: true },
                    },
                  },
                  orderBy: { unitPrice: "asc" },
                },
              },
              orderBy: { createdAt: "desc" },
              take: 30,
            })
          : Promise.resolve([]),
      ]);

      const resolvedEntries = await Promise.all(
        rawDistributors.map(async (d) => ({
          d,
          ent: await resolveSupplierEntitlements(d.id),
        }))
      );
      const distributors = resolvedEntries
        .filter(({ ent }) => ent.features.supplierDirectoryAndRfqs && !ent.isReadOnlyLocked)
        .map(({ d }) => d)
        .slice(0, 40);

      return NextResponse.json({ success: true, distributors, rfqs });
    }

    return NextResponse.json({ success: false, message: "Invalid mode" }, { status: 400 });
  } catch (error: any) {
    console.error("GET /api/admin/suppliers/catalog error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load supplier catalog" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  if (
    auth.session.role !== "admin" &&
    auth.session.role !== "manager" &&
    !hasPermission(auth.session, "manage_purchases")
  ) {
    return NextResponse.json({ success: false, message: "Permission denied" }, { status: 403 });
  }

  const storeId = auth.session.storeId ?? null;
  if (!storeId) {
    return NextResponse.json({ success: false, message: "Store context missing" }, { status: 400 });
  }

  try {
    const body = await req.json();
    const action = String(body.action || "create_rfq");

    if (action === "create_rfq") {
      const medicineName = String(body.medicineName || "").trim().slice(0, 255);
      const genericName = String(body.genericName || "").trim().slice(0, 255) || null;
      const quantity = Math.max(1, parseInt(String(body.quantity || 0), 10) || 0);
      const notes = String(body.notes || "").trim().slice(0, 500) || null;

      if (!medicineName || quantity <= 0) {
        return NextResponse.json(
          { success: false, message: "Medicine name and quantity (> 0) are required." },
          { status: 400 }
        );
      }

      const store = await prisma.settings.findUnique({
        where: { id: storeId },
        select: { city: true },
      });

      const rfqNumber = `RFQ-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;

      const rfq = await prisma.supplierRfq.create({
        data: {
          rfqNumber,
          storeId,
          medicineName,
          genericName,
          quantity,
          targetCity: store?.city || null,
          notes,
          status: "open",
        },
      });

      await logAudit({
        storeId,
        userId: auth.session.userId,
        branchId: auth.session.branchId,
        action: "SUPPLIER_RFQ_POSTED",
        entity: "SupplierRfq",
        entityId: rfq.id,
        details: { rfqNumber, medicineName, quantity },
        ipAddress: getClientIp(req),
      });

      return NextResponse.json({
        success: true,
        message: `Price Request ${rfqNumber} posted to Verified Suppliers!`,
        rfq,
      });
    }

    if (action === "accept_quote") {
      const quoteId = parseInt(String(body.quoteId || ""), 10);
      if (isNaN(quoteId)) {
        return NextResponse.json({ success: false, message: "Valid quote id is required." }, { status: 400 });
      }

      const preQuote = await prisma.supplierRfqQuote.findUnique({
        where: { id: quoteId },
        include: { rfq: true },
      });
      if (!preQuote || preQuote.rfq.storeId !== storeId) {
        return NextResponse.json({ success: false, message: "Price quote not found for this pharmacy." }, { status: 404 });
      }
      if (preQuote.rfq.status !== "open") {
        return NextResponse.json({ success: false, message: "A quote has already been accepted for this Price Request." }, { status: 400 });
      }

      const [existingSupForStore, existingMed] = await Promise.all([
        prisma.supplier.findFirst({ where: { storeId, supplierAccountId: preQuote.supplierAccountId } }),
        prisma.medicine.findFirst({
          where: { storeId, name: { equals: preQuote.rfq.medicineName, mode: "insensitive" } },
        }),
      ]);

      if (!existingSupForStore) {
        const supQuota = await checkStoreQuota(storeId, "maxSuppliers");
        if (!supQuota.allowed && supQuota.response) return supQuota.response;
      }
      if (!existingMed) {
        const medQuota = await checkStoreQuota(storeId, "maxMedicines");
        if (!medQuota.allowed && medQuota.response) return medQuota.response;
      }

      const result = await runInTransaction(async (tx) => {
        const quote = await tx.supplierRfqQuote.findUnique({
          where: { id: quoteId },
          include: { rfq: true, supplierAccount: true },
        });

        if (!quote || quote.rfq.storeId !== storeId) {
          throw new Error("Price quote not found for this pharmacy.");
        }
        if (quote.rfq.status !== "open") {
          throw new Error("A quote has already been accepted for this Price Request.");
        }

        // Ensure store-level Supplier record exists and is linked to supplierAccountId
        let supplierRow = await tx.supplier.findFirst({
          where: { storeId, supplierAccountId: quote.supplierAccountId },
        });
        if (!supplierRow) {
          supplierRow = await tx.supplier.create({
            data: {
              storeId,
              supplierAccountId: quote.supplierAccountId,
              connectionStatus: "linked",
              name: quote.supplierAccount.companyName,
              contact: quote.supplierAccount.contactName || quote.supplierAccount.companyName,
              phone: quote.supplierAccount.phone,
              email: quote.supplierAccount.email,
              address: quote.supplierAccount.address,
              gstNo: quote.supplierAccount.gstNo,
              dlNo: quote.supplierAccount.dlNo,
              paymentTerms: quote.supplierAccount.defaultPaymentTerms || 30,
            },
          });
        } else if (supplierRow.connectionStatus !== "linked") {
          supplierRow = await tx.supplier.update({
            where: { id: supplierRow.id },
            data: { connectionStatus: "linked" },
          });
        }

        // Find or create Medicine in store catalog
        let med = await tx.medicine.findFirst({
          where: { storeId, name: { equals: quote.rfq.medicineName, mode: "insensitive" } },
        });
        if (!med) {
          med = await tx.medicine.create({
            data: {
              storeId,
              name: quote.rfq.medicineName,
              genericName: quote.rfq.genericName,
              company: quote.supplierAccount.companyName,
              category: "Tablet",
              gstPercent: 12,
            },
          });
        }

        const branchId =
          auth.session!.branchId ||
          (await tx.branch.findFirst({ where: { storeId }, select: { id: true } }))?.id ||
          null;

        const poNumber = `PO-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
        const lineTotal = Number(quote.unitPrice) * quote.rfq.quantity;

        const po = await tx.purchaseOrder.create({
          data: {
            poNumber,
            supplierId: supplierRow.id,
            branchId,
            poDate: new Date(),
            status: "confirmed",
            confirmedAt: new Date(),
            total: lineTotal,
            notes: `Created from Price Request ${quote.rfq.rfqNumber}${quote.bonusText ? ` (Offer: ${quote.bonusText})` : ""}`,
            createdBy: auth.session!.userId,
            items: {
              create: {
                medicineId: med.id,
                quantity: quote.rfq.quantity,
                price: quote.unitPrice,
                mrp: quote.mrp,
              },
            },
          },
        });

        await tx.supplierRfqQuote.update({
          where: { id: quote.id },
          data: { status: "accepted" },
        });
        await tx.supplierRfqQuote.updateMany({
          where: { rfqId: quote.rfq.id, id: { not: quote.id } },
          data: { status: "rejected" },
        });
        await tx.supplierRfq.update({
          where: { id: quote.rfq.id },
          data: { status: "accepted", acceptedQuoteId: quote.id, convertedPoId: po.id },
        });

        return { po, supplierRow };
      });

      invalidateSupplierEntitlements(preQuote.supplierAccountId);

      await logAudit({
        storeId,
        userId: auth.session.userId,
        branchId: auth.session.branchId,
        action: "SUPPLIER_RFQ_QUOTE_ACCEPTED",
        entity: "PurchaseOrder",
        entityId: result.po.id,
        details: { poNumber: result.po.poNumber, supplierId: result.supplierRow.id },
        ipAddress: getClientIp(req),
      });

      return NextResponse.json({
        success: true,
        message: `Quote accepted! Confirmed Purchase Order ${result.po.poNumber} has been sent to ${result.supplierRow.name}.`,
        po: result.po,
      });
    }

    return NextResponse.json({ success: false, message: "Unsupported action." }, { status: 400 });
  } catch (error: any) {
    console.error("POST /api/admin/suppliers/catalog error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to process supplier catalog action" },
      { status: 500 }
    );
  }
}
