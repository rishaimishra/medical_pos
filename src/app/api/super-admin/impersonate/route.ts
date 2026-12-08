import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db-transaction";
import {
  SESSION_COOKIE_NAME,
  SUPPLIER_COOKIE_NAME,
  SupplierSessionPayload,
  buildUserSessionPayload,
  createSessionToken,
  getSessionFromRequest,
  signSupplierToken,
  verifySuperAdminRequest,
  verifySupplierToken,
} from "@/lib/auth";
import { getClientIp, logAudit, logPlatformAudit, logSupplierAudit } from "@/lib/audit";
import { getEffectiveSupplierPermissions } from "@/lib/supplierRbac";

const IMPERSONATION_TTL_MS = 30 * 60 * 1000; // 30 minutes strict time limit

/**
 * MODULE 3.2.3: Guarded "Support View / Impersonate Store Admin" Mode
 * - POST: Grants a time-limited (30m) med_pos_admin_session for a target Store Tenant with mandatory reason & dual audit logging
 * - DELETE: Cleanly exits support view and logs termination
 */
export async function POST(req: NextRequest) {
  const auth = await verifySuperAdminRequest(req, ["ceo", "platform_admin"]);
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  try {
    const body = await req.json();
    const accountType = String(body.accountType || "store").toLowerCase();
    const storeId = parseInt(String(body.storeId || ""), 10);
    const supplierAccountId = parseInt(String(body.supplierAccountId || ""), 10);
    const reason = String(body.reason || "").trim();

    if (reason.length < 5) {
      return NextResponse.json(
        { success: false, message: "Support impersonation reason (min 5 chars) is mandatory." },
        { status: 400 }
      );
    }

    if (accountType === "supplier") {
      if (!supplierAccountId || isNaN(supplierAccountId)) {
        return NextResponse.json({ success: false, message: "Valid supplierAccountId is required." }, { status: 400 });
      }
      const account = await prisma.supplierAccount.findUnique({ where: { id: supplierAccountId } });
      if (!account) {
        return NextResponse.json({ success: false, message: "Distributor not found." }, { status: 404 });
      }

      const targetSupUser =
        (await prisma.supplierUser.findFirst({
          where: { supplierAccountId, active: true, role: "owner" },
          orderBy: { id: "asc" },
          include: { customRole: { select: { permissionsJson: true } } },
        })) ||
        (await prisma.supplierUser.findFirst({
          where: { supplierAccountId, active: true },
          orderBy: { id: "asc" },
          include: { customRole: { select: { permissionsJson: true } } },
        }));

      if (!targetSupUser) {
        return NextResponse.json(
          { success: false, message: "No active login users exist for this distributor." },
          { status: 404 }
        );
      }

      const ip = getClientIp(req);
      const expiresAt = Date.now() + IMPERSONATION_TTL_MS;
      const supPayload: SupplierSessionPayload = {
        supplierUserId: targetSupUser.id,
        supplierId: targetSupUser.supplierId ?? null,
        supplierAccountId: account.id,
        name: targetSupUser.name,
        companyName: account.companyName,
        username: targetSupUser.username,
        email: targetSupUser.email,
        phone: targetSupUser.phone,
        role: targetSupUser.role || "owner",
        permissions: getEffectiveSupplierPermissions(
          targetSupUser.role,
          targetSupUser.permissions,
          targetSupUser.customRole?.permissionsJson
        ),
        issuedAt: Date.now(),
        impersonatedByPlatformUserId: auth.session.platformUserId,
        impersonatorName: auth.session.name,
        impersonationReason: reason.slice(0, 200),
        impersonationExpiresAt: expiresAt,
      };
      const supToken = signSupplierToken(supPayload);

      await Promise.all([
        logPlatformAudit({
          platformUserId: auth.session.platformUserId,
          action: "SUPPLIER_SUPPORT_IMPERSONATION_STARTED",
          entity: "supplier_accounts",
          entityId: account.id,
          details: {
            supplierAccountId: account.id,
            companyName: account.companyName,
            impersonatedUsername: targetSupUser.username,
            reason,
          },
          ipAddress: ip,
        }),
        logSupplierAudit({
          supplierAccountId: account.id,
          supplierUserId: targetSupUser.id,
          action: "CEO_SUPPORT_SESSION_STARTED",
          entity: "supplier_users",
          entityId: targetSupUser.id,
          details: {
            platformUserId: auth.session.platformUserId,
            impersonatorName: auth.session.name,
            reason,
          },
          ipAddress: ip,
        }),
      ]);

      const res = NextResponse.json({
        success: true,
        redirectUrl: "/supplier/dashboard",
        companyName: account.companyName,
        impersonatedAs: targetSupUser.username,
        expiresAt: new Date(expiresAt).toISOString(),
      });
      res.cookies.set(SUPPLIER_COOKIE_NAME, supToken, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 30,
      });
      return res;
    }

    if (!storeId || isNaN(storeId)) {
      return NextResponse.json({ success: false, message: "Valid storeId is required." }, { status: 400 });
    }

    const store = await prisma.settings.findUnique({
      where: { id: storeId },
      select: { id: true, storeName: true, storeStatus: true },
    });
    if (!store) {
      return NextResponse.json({ success: false, message: "Store not found." }, { status: 404 });
    }

    // Prefer store's active primary admin; fallback to first active staff user in store
    const branchInclude = {
      branch: {
        select: { id: true, storeId: true, code: true, name: true, active: true, isMain: true },
      },
    };
    const targetUser =
      (await prisma.user.findFirst({
        where: { storeId, active: true, role: "admin" },
        orderBy: [{ id: "asc" }],
        include: branchInclude,
      })) ||
      (await prisma.user.findFirst({
        where: { storeId, active: true, role: "manager" },
        orderBy: [{ id: "asc" }],
        include: branchInclude,
      })) ||
      (await prisma.user.findFirst({
        where: { storeId, active: true },
        orderBy: [{ id: "asc" }],
        include: branchInclude,
      }));

    if (!targetUser) {
      return NextResponse.json(
        { success: false, message: "No active staff or admin users exist for this store." },
        { status: 404 }
      );
    }

    const ip = getClientIp(req);
    const expiresAt = Date.now() + IMPERSONATION_TTL_MS;
    const payload = buildUserSessionPayload(targetUser, false);
    payload.impersonatedByPlatformUserId = auth.session.platformUserId;
    payload.impersonatorName = auth.session.name;
    payload.impersonationReason = reason.slice(0, 200);
    payload.impersonationExpiresAt = expiresAt;

    const token = createSessionToken(payload);

    await Promise.all([
      logPlatformAudit({
        platformUserId: auth.session.platformUserId,
        storeId: store.id,
        action: "SUPPORT_IMPERSONATION_STARTED",
        entity: "settings",
        entityId: store.id,
        details: {
          storeName: store.storeName,
          impersonatedUserId: targetUser.id,
          impersonatedUsername: targetUser.username,
          reason,
          expiresAt: new Date(expiresAt).toISOString(),
        },
        ipAddress: ip,
      }),
      logAudit({
        storeId: store.id,
        userId: targetUser.id,
        branchId: targetUser.branchId,
        action: "CEO_SUPPORT_SESSION_STARTED",
        entity: "users",
        entityId: targetUser.id,
        details: {
          platformUserId: auth.session.platformUserId,
          impersonatorName: auth.session.name,
          reason,
        },
        ipAddress: ip,
      }),
    ]);

    const res = NextResponse.json({
      success: true,
      redirectUrl: "/admin/dashboard",
      storeName: store.storeName,
      impersonatedAs: targetUser.username,
      expiresAt: new Date(expiresAt).toISOString(),
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 30,
    });
    return res;
  } catch (err: any) {
    console.error("[POST /api/super-admin/impersonate Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to initiate support view" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const adminToken = getSessionFromRequest(req);
  const supToken = verifySupplierToken(req.cookies.get(SUPPLIER_COOKIE_NAME)?.value);
  const superCheck = await verifySuperAdminRequest(req).catch(() => null);
  const ip = getClientIp(req);

  const impStoreId = adminToken.session?.storeId ?? null;
  const impPlatformId =
    superCheck?.session?.platformUserId ??
    adminToken.session?.impersonatedByPlatformUserId ??
    supToken?.impersonatedByPlatformUserId ??
    null;

  if (impPlatformId && adminToken.session?.impersonatedByPlatformUserId) {
    await Promise.all([
      logPlatformAudit({
        platformUserId: impPlatformId,
        storeId: impStoreId,
        action: "SUPPORT_IMPERSONATION_ENDED",
        entity: "settings",
        entityId: impStoreId,
        details: { exitedBy: superCheck?.session?.name || "Platform Operator" },
        ipAddress: ip,
      }),
      impStoreId
        ? logAudit({
            storeId: impStoreId,
            userId: adminToken.session.userId,
            branchId: adminToken.session.branchId,
            action: "CEO_SUPPORT_SESSION_ENDED",
            entity: "users",
            entityId: adminToken.session.userId,
            details: { platformUserId: impPlatformId },
            ipAddress: ip,
          })
        : Promise.resolve(),
    ]);
  }

  if (impPlatformId && supToken?.impersonatedByPlatformUserId) {
    await Promise.all([
      logPlatformAudit({
        platformUserId: impPlatformId,
        action: "SUPPLIER_SUPPORT_IMPERSONATION_ENDED",
        entity: "supplier_accounts",
        entityId: supToken.supplierAccountId,
        details: { exitedBy: superCheck?.session?.name || "Platform Operator" },
        ipAddress: ip,
      }),
      logSupplierAudit({
        supplierAccountId: supToken.supplierAccountId,
        supplierUserId: supToken.supplierUserId,
        action: "CEO_SUPPORT_SESSION_ENDED",
        entity: "supplier_users",
        entityId: supToken.supplierUserId,
        details: { platformUserId: impPlatformId },
        ipAddress: ip,
      }),
    ]);
  }

  const res = NextResponse.json({
    success: true,
    message: "Exited CEO Support View.",
  });
  res.cookies.delete(SESSION_COOKIE_NAME);
  res.cookies.delete(SUPPLIER_COOKIE_NAME);
  return res;
}
