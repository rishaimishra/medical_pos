import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db-transaction";
import {
  SUPPLIER_COOKIE_NAME,
  SupplierSessionPayload,
  checkBruteForceLockout,
  clearFailedLoginAttempts,
  hashPassword,
  recordFailedLoginAttempt,
  signSupplierToken,
  verifyPassword,
  verifySupplierToken,
} from "@/lib/auth";
import { getClientIp, logSupplierAudit } from "@/lib/audit";
import {
  ensureSupplierAccountForUser,
  generateSupplierInviteCode,
  getLinkedStoreSupplierContext,
} from "@/lib/supplierAccount";
import { getEffectiveSupplierPermissions } from "@/lib/supplierRbac";
import { ensureDefaultSupplierPlansSeeded } from "@/lib/supplierFeatures";
import { resolveSupplierEntitlements } from "@/lib/entitlements";

export async function GET(req: NextRequest) {
  try {
    const cookieToken = req.cookies.get(SUPPLIER_COOKIE_NAME)?.value;
    const session = verifySupplierToken(cookieToken);

    if (!session) {
      return NextResponse.json({
        success: true,
        authenticated: false,
        supplier: null,
      });
    }

    if (
      session.impersonatedByPlatformUserId &&
      session.impersonationExpiresAt &&
      Date.now() > session.impersonationExpiresAt
    ) {
      const res = NextResponse.json({
        success: true,
        authenticated: false,
        supplier: null,
      });
      res.cookies.delete(SUPPLIER_COOKIE_NAME);
      return res;
    }

    const dbUser = await prisma.supplierUser.findUnique({
      where: { id: session.supplierUserId },
      include: {
        supplier: true,
        supplierAccount: true,
        customRole: { select: { name: true, slug: true, permissionsJson: true } },
      },
    });

    if (!dbUser || !dbUser.active) {
      const res = NextResponse.json({
        success: true,
        authenticated: false,
        supplier: null,
      });
      res.cookies.delete(SUPPLIER_COOKIE_NAME);
      return res;
    }

    let supplierAccountId = dbUser.supplierAccountId;
    if (!supplierAccountId) {
      const ensured = await ensureSupplierAccountForUser(dbUser.id);
      supplierAccountId = ensured.supplierAccountId;
    }

    const [account, linkedCtx, entitlements] = await Promise.all([
      prisma.supplierAccount.findUnique({ where: { id: supplierAccountId } }),
      getLinkedStoreSupplierContext(supplierAccountId, dbUser.supplierId),
      resolveSupplierEntitlements(supplierAccountId),
    ]);

    if (!account || account.accountStatus === "suspended" || account.accountStatus === "archived") {
      const res = NextResponse.json({
        success: true,
        authenticated: false,
        suspended: true,
        message: account?.suspensionReason || "Account paused by platform support.",
        supplier: null,
      });
      res.cookies.delete(SUPPLIER_COOKIE_NAME);
      return res;
    }

    const ids = linkedCtx.supplierIds;
    const [ordersCount, batchesCount] = ids.length
      ? await Promise.all([
          prisma.purchaseOrder.count({
            where: { supplierId: { in: ids }, status: { not: "draft" } },
          }),
          prisma.batch.count({ where: { supplierId: { in: ids } } }),
        ])
      : [0, 0];

    const permissions = getEffectiveSupplierPermissions(
      dbUser.role,
      dbUser.permissions,
      dbUser.customRole?.permissionsJson
    );

    return NextResponse.json({
      success: true,
      authenticated: true,
      supplier: {
        id: dbUser.id,
        supplierId: dbUser.supplierId,
        supplierAccountId: account.id,
        name: dbUser.name,
        companyName: account.companyName,
        username: dbUser.username,
        email: dbUser.email,
        phone: dbUser.phone || account.phone,
        city: account.city,
        state: account.state,
        gstNo: account.gstNo,
        dlNo: account.dlNo,
        inviteCode: account.inviteCode,
        isVerifiedDirectory: account.isVerifiedDirectory,
        role: dbUser.role || "owner",
        customRoleName: dbUser.customRole?.name || null,
        permissions,
        connectedStoresCount: linkedCtx.linkedSuppliers.length,
        ordersCount,
        batchesCount,
        planCode: entitlements.planCode,
        planName: entitlements.planName,
        impersonatedByPlatformUserId: session.impersonatedByPlatformUserId || null,
        impersonatorName: session.impersonatorName || null,
        impersonationReason: session.impersonationReason || null,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, authenticated: false, message: err?.message || "Session check failed" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  try {
    const body = await req.json();
    const action = (body.action || "login") as "login" | "register";

    if (action === "register") {
      const companyName = String(body.companyName || "").trim();
      const name = String(body.name || "").trim();
      const username = String(body.username || "").trim().toLowerCase();
      const email = String(body.email || "").trim().toLowerCase();
      const phone = String(body.phone || "").trim();
      const gstNo = body.gstNo ? String(body.gstNo).trim().toUpperCase() : null;
      const city = body.city ? String(body.city).trim() : null;
      const state = body.state ? String(body.state).trim() : null;
      const password = String(body.password || "");

      if (!companyName || !name || !username || !email || !phone || !password) {
        return NextResponse.json(
          { success: false, message: "All required supplier fields must be filled." },
          { status: 400 }
        );
      }

      if (password.length < 6) {
        return NextResponse.json(
          { success: false, message: "Password must be at least 6 characters long." },
          { status: 400 }
        );
      }

      const [existingUser, existingAccount] = await Promise.all([
        prisma.supplierUser.findFirst({
          where: {
            OR: [
              { username: { equals: username, mode: "insensitive" } },
              { email: { equals: email, mode: "insensitive" } },
            ],
          },
        }),
        prisma.supplierAccount.findUnique({ where: { email } }),
      ]);

      if (existingUser || existingAccount) {
        return NextResponse.json(
          { success: false, message: "Username or Email is already registered." },
          { status: 409 }
        );
      }

      await ensureDefaultSupplierPlansSeeded().catch(() => {});
      const passwordHash = await hashPassword(password);
      let inviteCode = generateSupplierInviteCode(companyName);
      for (let i = 0; i < 4; i++) {
        const collision = await prisma.supplierAccount.findUnique({ where: { inviteCode } });
        if (!collision) break;
        inviteCode = generateSupplierInviteCode(companyName);
      }

      const account = await prisma.supplierAccount.create({
        data: {
          companyName,
          contactName: name,
          phone,
          email,
          gstNo,
          city,
          state,
          inviteCode,
          accountStatus: "active",
        },
      });

      const supplierUser = await prisma.supplierUser.create({
        data: {
          supplierAccountId: account.id,
          name,
          username,
          email,
          phone,
          password: passwordHash,
          role: "owner",
          active: true,
          verified: true,
          lastLogin: new Date(),
        },
      });

      const freePlan = await prisma.subscriptionPlan.findUnique({
        where: { code: "SUPPLIER_FREE" },
      });
      if (freePlan) {
        const now = new Date();
        const periodEnd = new Date(now.getTime());
        periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 50);
        await prisma.supplierSubscription.create({
          data: {
            supplierAccountId: account.id,
            planId: freePlan.id,
            status: "active",
            billingMode: "manual_grant",
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            autoRenew: false,
            notes: "Default Free Distributor plan on signup",
          },
        });
      }

      const permissions = getEffectiveSupplierPermissions("owner");
      const payload: SupplierSessionPayload = {
        supplierUserId: supplierUser.id,
        supplierId: null,
        supplierAccountId: account.id,
        name: supplierUser.name,
        companyName: account.companyName,
        username: supplierUser.username,
        email: supplierUser.email,
        phone: supplierUser.phone,
        role: "owner",
        permissions,
        issuedAt: Date.now(),
      };
      const token = signSupplierToken(payload);

      await logSupplierAudit({
        supplierAccountId: account.id,
        supplierUserId: supplierUser.id,
        action: "SUPPLIER_ACCOUNT_REGISTERED",
        entity: "supplier_accounts",
        entityId: account.id,
        details: { companyName: account.companyName, email: account.email, inviteCode },
        ipAddress: ip,
      });

      const res = NextResponse.json({
        success: true,
        authenticated: true,
        supplier: payload,
        message: "Distributor account created successfully!",
      });
      res.cookies.set(SUPPLIER_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      return res;
    }

    // Login Flow
    const identifier = String(body.identifier || body.username || body.email || "").trim();
    const password = String(body.password || "");

    if (!identifier || !password) {
      return NextResponse.json(
        { success: false, message: "Username/Email and Password are required." },
        { status: 400 }
      );
    }

    const lockCheck = await checkBruteForceLockout(ip, "supplier", identifier);
    if (lockCheck.locked) {
      return NextResponse.json(
        {
          success: false,
          lockedOut: true,
          remainingSeconds: lockCheck.remainingSeconds,
          message: `Too many wrong password attempts. Please wait ${Math.ceil(
            lockCheck.remainingSeconds / 60
          )} minute(s).`,
        },
        { status: 429 }
      );
    }

    const supplierUser = await prisma.supplierUser.findFirst({
      where: {
        OR: [
          { username: { equals: identifier, mode: "insensitive" } },
          { email: { equals: identifier, mode: "insensitive" } },
        ],
      },
      include: {
        supplier: true,
        supplierAccount: true,
        customRole: { select: { permissionsJson: true } },
      },
    });

    if (!supplierUser) {
      const fail = await recordFailedLoginAttempt(ip, "supplier", identifier);
      return NextResponse.json(
        {
          success: false,
          remainingAttempts: fail.remainingAttempts,
          message: "Supplier account not found.",
        },
        { status: 401 }
      );
    }

    if (!supplierUser.active) {
      return NextResponse.json(
        {
          success: false,
          message: "Your supplier portal login is inactive. Please contact your distributor owner or support.",
        },
        { status: 403 }
      );
    }

    const valid = await verifyPassword(password, supplierUser.password);
    if (!valid) {
      const fail = await recordFailedLoginAttempt(
        ip,
        "supplier",
        supplierUser.username,
        supplierUser.email
      );
      return NextResponse.json(
        {
          success: false,
          remainingAttempts: fail.remainingAttempts,
          message: `Wrong password. ${fail.remainingAttempts} try(s) left.`,
        },
        { status: 401 }
      );
    }

    let supplierAccountId = supplierUser.supplierAccountId;
    if (!supplierAccountId) {
      const ensured = await ensureSupplierAccountForUser(supplierUser.id);
      supplierAccountId = ensured.supplierAccountId;
    }

    const account = await prisma.supplierAccount.findUnique({ where: { id: supplierAccountId } });
    if (account && (account.accountStatus === "suspended" || account.accountStatus === "archived")) {
      return NextResponse.json(
        {
          success: false,
          message: `This distributor company account is paused${
            account.suspensionReason ? `: ${account.suspensionReason}` : ""
          }. Please contact platform support.`,
        },
        { status: 403 }
      );
    }

    await clearFailedLoginAttempts(
      ip,
      "supplier",
      supplierUser.username,
      supplierUser.email
    );

    await prisma.supplierUser.update({
      where: { id: supplierUser.id },
      data: { lastLogin: new Date() },
    });

    const permissions = getEffectiveSupplierPermissions(
      supplierUser.role,
      supplierUser.permissions,
      supplierUser.customRole?.permissionsJson
    );

    const payload: SupplierSessionPayload = {
      supplierUserId: supplierUser.id,
      supplierId: supplierUser.supplierId ?? null,
      supplierAccountId,
      name: supplierUser.name,
      companyName: account?.companyName || supplierUser.supplier?.name || supplierUser.name,
      username: supplierUser.username,
      email: supplierUser.email,
      phone: supplierUser.phone,
      role: supplierUser.role || "owner",
      permissions,
      issuedAt: Date.now(),
    };
    const token = signSupplierToken(payload);

    await logSupplierAudit({
      supplierAccountId,
      supplierUserId: supplierUser.id,
      action: "SUPPLIER_LOGIN_SUCCESS",
      entity: "supplier_users",
      entityId: supplierUser.id,
      details: { username: supplierUser.username, role: payload.role },
      ipAddress: ip,
    });

    const res = NextResponse.json({
      success: true,
      authenticated: true,
      supplier: payload,
      message: "Signed in successfully!",
    });
    res.cookies.set(SUPPLIER_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err: any) {
    console.error("[POST /api/auth/supplier Error]:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Supplier authentication failed." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({
    success: true,
    authenticated: false,
    message: "Signed out successfully.",
  });
  res.cookies.delete(SUPPLIER_COOKIE_NAME);
  return res;
}
