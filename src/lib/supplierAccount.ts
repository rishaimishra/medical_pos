import crypto from "crypto";
import { prisma } from "./prisma";

export function generateSupplierInviteCode(prefix = "SUP"): string {
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 4) || "SUP";
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${cleanPrefix}-${rand}`;
}

/**
 * Ensures any legacy or newly created SupplierUser is linked to a SupplierAccount
 * so multi-store links, billing, team roles, and CEO tracking always work seamlessly.
 */
export async function ensureSupplierAccountForUser(supplierUserId: number): Promise<{
  supplierAccountId: number;
  supplierId: number | null;
}> {
  const supUser = await prisma.supplierUser.findUnique({
    where: { id: supplierUserId },
    include: {
      supplier: true,
    },
  });

  if (!supUser) {
    throw new Error("Supplier user not found");
  }

  if (supUser.supplierAccountId) {
    return {
      supplierAccountId: supUser.supplierAccountId,
      supplierId: supUser.supplierId,
    };
  }

  // If linked store supplier already points to a SupplierAccount, adopt it
  if (supUser.supplier?.supplierAccountId) {
    await prisma.supplierUser.update({
      where: { id: supUser.id },
      data: { supplierAccountId: supUser.supplier.supplierAccountId },
    });
    return {
      supplierAccountId: supUser.supplier.supplierAccountId,
      supplierId: supUser.supplierId,
    };
  }

  const candidateEmail = (supUser.supplier?.email || supUser.email).trim().toLowerCase();
  let account = await prisma.supplierAccount.findUnique({
    where: { email: candidateEmail },
  });

  if (!account) {
    let inviteCode = generateSupplierInviteCode(supUser.supplier?.name || supUser.name);
    for (let i = 0; i < 4; i++) {
      const collision = await prisma.supplierAccount.findUnique({ where: { inviteCode } });
      if (!collision) break;
      inviteCode = generateSupplierInviteCode(supUser.supplier?.name || supUser.name);
    }

    account = await prisma.supplierAccount.create({
      data: {
        companyName: supUser.supplier?.name || `${supUser.name} Distributors`,
        contactName: supUser.supplier?.contact || supUser.name,
        phone: supUser.supplier?.phone || supUser.phone || "0000000000",
        email: candidateEmail,
        address: supUser.supplier?.address || null,
        gstNo: supUser.supplier?.gstNo || null,
        dlNo: supUser.supplier?.dlNo || null,
        defaultPaymentTerms: supUser.supplier?.paymentTerms || 30,
        inviteCode,
        accountStatus: "active",
      },
    });
  }

  await prisma.supplierUser.update({
    where: { id: supUser.id },
    data: { supplierAccountId: account.id },
  });

  if (supUser.supplier) {
    // Only keep store-linked Supplier rows attached; orphan storeId=null rows stay clean
    if (supUser.supplier.storeId !== null) {
      await prisma.supplier.update({
        where: { id: supUser.supplier.id },
        data: {
          supplierAccountId: account.id,
          connectionStatus: "linked",
        },
      });
    }
  }

  return {
    supplierAccountId: account.id,
    supplierId: supUser.supplierId,
  };
}

/**
 * Returns all linked store-level Supplier IDs and Store IDs belonging to a SupplierAccount.
 */
export async function getLinkedStoreSupplierContext(
  supplierAccountId: number,
  fallbackSupplierId?: number | null
) {
  const rows = await prisma.supplier.findMany({
    where: {
      OR: [
        { supplierAccountId, connectionStatus: "linked" },
        ...(fallbackSupplierId ? [{ id: fallbackSupplierId, storeId: { not: null } }] : []),
      ],
    },
    include: {
      store: {
        select: {
          id: true,
          storeName: true,
          storeStatus: true,
          city: true,
          state: true,
          storePhone: true,
          storeEmail: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });

  const uniqueById = new Map<number, (typeof rows)[number]>();
  for (const r of rows) {
    uniqueById.set(r.id, r);
  }
  const linkedSuppliers = Array.from(uniqueById.values());
  const supplierIds = linkedSuppliers.map((s) => s.id);
  const storeIds = Array.from(
    new Set(linkedSuppliers.map((s) => s.storeId).filter((id): id is number => id !== null))
  );

  return { linkedSuppliers, supplierIds, storeIds };
}
