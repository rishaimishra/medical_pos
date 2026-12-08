import crypto from "crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { prisma } from "./db-transaction";
import { APP_CONFIG } from "./config";
import {
  getEffectiveSupplierPermissions,
  hasSupplierPermission,
  SupplierPermissionKey,
} from "./supplierRbac";
import { ensureSupplierAccountForUser } from "./supplierAccount";
import {
  canAccessBranch,
  getEffectiveAllowedPages,
  getEffectiveMaxDiscount,
  getEffectivePermissions,
  hasPermission,
  PermissionKey,
  SystemRole,
} from "./rbac";

/**
 * MODULE 1.4.1 & 1.4.2: Secure User Authentication Engine & Brute-Force Protection
 * - BCrypt password hashing (cost 12)
 * - 2-hour inactivity session timeout & auto-lock support
 * - 5-attempt / 15-minute IP & account brute-force rate limiter (with username + email canonicalization)
 */

export const SESSION_COOKIE_NAME = "med_pos_admin_session";
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  process.env.DATABASE_URL ||
  "med_pos_default_hmac_secret_2026_pharmacy";

export interface SessionPayload {
  userId: number;
  storeId?: number | null;
  username: string;
  name: string;
  email: string;
  role: SystemRole;
  branchId: number | null;
  branchCode?: string | null;
  branchName?: string | null;
  permissions: PermissionKey[];
  allowedPages: string[];
  maxDiscountPercent: number;
  issuedAt: number;
  lastActive: number;
  isLocked?: boolean;
  impersonatedByPlatformUserId?: number;
  impersonatorName?: string;
  impersonationReason?: string;
  impersonationExpiresAt?: number;
}

export interface RateLimitStatus {
  locked: boolean;
  attemptsCount: number;
  remainingAttempts: number;
  remainingSeconds: number;
  unlockAt?: string;
}

/**
 * Hashes a plaintext password using BCrypt (cost factor 12).
 */
export async function hashPassword(plainText: string): Promise<string> {
  return bcrypt.hash(plainText, 12);
}

/**
 * Verifies a plaintext password against a BCrypt hash.
 */
export async function verifyPassword(plainText: string, hash: string): Promise<boolean> {
  if (!plainText || !hash) return false;
  return bcrypt.compare(plainText, hash);
}

/**
 * Signs a session payload using HMAC-SHA256.
 */
export function createSessionToken(payload: SessionPayload): string {
  const fullPayload = {
    ...payload,
    issuedAt: payload.issuedAt || Date.now(),
    lastActive: payload.lastActive || Date.now(),
  };
  const dataB64 = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(dataB64)
    .digest("base64url");
  return `${dataB64}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 session token and enforces the 2-hour (120 min) inactivity timeout.
 * Note: If `payload.isLocked === true`, `valid` is returned as `false` and `locked` as `true`
 * so locked sessions cannot execute privileged API mutations until unlocked.
 */
export function verifySessionToken(
  token?: string | null,
  customTimeoutMinutes: number = APP_CONFIG.sessionTimeoutMinutes
): {
  valid: boolean;
  expired: boolean;
  locked: boolean;
  session: SessionPayload | null;
  inactiveSeconds?: number;
} {
  if (!token || !token.includes(".")) {
    return { valid: false, expired: false, locked: false, session: null };
  }

  const [dataB64, sig] = token.split(".");
  if (!dataB64 || !sig) {
    return { valid: false, expired: false, locked: false, session: null };
  }

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(dataB64)
    .digest("base64url");

  // Timing-safe signature comparison
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, expired: false, locked: false, session: null };
  }

  try {
    const payload = JSON.parse(
      Buffer.from(dataB64, "base64url").toString("utf8")
    ) as SessionPayload;

    const now = Date.now();
    const timeoutMs = customTimeoutMinutes * 60 * 1000;
    const elapsedMs = now - (payload.lastActive || payload.issuedAt || 0);
    const inactiveSeconds = Math.floor(elapsedMs / 1000);

    if (payload.impersonationExpiresAt && now > payload.impersonationExpiresAt) {
      return {
        valid: false,
        expired: true,
        locked: true,
        session: { ...payload, isLocked: true },
        inactiveSeconds,
      };
    }

    if (elapsedMs > timeoutMs) {
      return {
        valid: false,
        expired: true,
        locked: true,
        session: { ...payload, isLocked: true },
        inactiveSeconds,
      };
    }

    if (payload.isLocked) {
      return {
        valid: false,
        expired: false,
        locked: true,
        session: payload,
        inactiveSeconds,
      };
    }

    return {
      valid: true,
      expired: false,
      locked: false,
      session: payload,
      inactiveSeconds,
    };
  } catch {
    return { valid: false, expired: false, locked: false, session: null };
  }
}

/**
 * Extracts and verifies the admin session from a NextRequest cookie or Authorization header.
 */
export function getSessionFromRequest(req: NextRequest): {
  valid: boolean;
  expired: boolean;
  locked: boolean;
  session: SessionPayload | null;
} {
  const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const token = cookieToken || bearerToken;
  return verifySessionToken(token);
}

/**
 * MODULE 1.4.2: Brute-Force Attack Protection System
 * Checks whether an IP or account context is locked out (5 failed attempts within 15 minutes).
 * Supports both primary identifier (username) and secondary identifier (email) to prevent
 * splitting 4 attempts on username + 4 attempts on email.
 */
export async function checkBruteForceLockout(
  ip: string,
  context: "admin" | "supplier" | "customer" | "super_admin" = "admin",
  identifier?: string,
  secondaryIdentifier?: string
): Promise<RateLimitStatus> {
  const maxAttempts = APP_CONFIG.maxLoginAttempts; // 5
  const lockoutMinutes = APP_CONFIG.lockoutDurationMinutes; // 15
  const windowStart = new Date(Date.now() - lockoutMinutes * 60 * 1000);

  const normalizedIp = (ip || "127.0.0.1").slice(0, 45);
  const acctContexts: string[] = [];

  if (identifier && identifier.trim()) {
    acctContexts.push(`${context}:${identifier.trim().toLowerCase()}`.slice(0, 50));
  }
  if (
    secondaryIdentifier &&
    secondaryIdentifier.trim() &&
    secondaryIdentifier.trim().toLowerCase() !== identifier?.trim().toLowerCase()
  ) {
    acctContexts.push(`${context}:${secondaryIdentifier.trim().toLowerCase()}`.slice(0, 50));
  }

  // Prune expired attempts older than 15 minutes
  await prisma.loginAttempt.deleteMany({
    where: {
      ts: { lt: windowStart },
    },
  });

  // Query recent attempts for IP
  const ipAttempts = await prisma.loginAttempt.findMany({
    where: {
      ip: normalizedIp,
      context,
      ts: { gte: windowStart },
    },
    orderBy: { ts: "asc" },
  });

  let maxAcctAttempts = ipAttempts;

  for (const ctx of acctContexts) {
    const attempts = await prisma.loginAttempt.findMany({
      where: {
        context: ctx,
        ts: { gte: windowStart },
      },
      orderBy: { ts: "asc" },
    });
    if (attempts.length > maxAcctAttempts.length) {
      maxAcctAttempts = attempts;
    }
  }

  const attemptsCount = maxAcctAttempts.length;

  if (attemptsCount >= maxAttempts) {
    const oldestInWindow = maxAcctAttempts[maxAcctAttempts.length - maxAttempts];
    const unlockTimeMs =
      (oldestInWindow?.ts.getTime() || Date.now()) + lockoutMinutes * 60 * 1000;
    const remainingSeconds = Math.max(1, Math.ceil((unlockTimeMs - Date.now()) / 1000));

    return {
      locked: true,
      attemptsCount,
      remainingAttempts: 0,
      remainingSeconds,
      unlockAt: new Date(unlockTimeMs).toISOString(),
    };
  }

  return {
    locked: false,
    attemptsCount,
    remainingAttempts: Math.max(0, maxAttempts - attemptsCount),
    remainingSeconds: 0,
  };
}

/**
 * Records a failed login attempt for IP, primary identifier (e.g. username), and optional secondary identifier (e.g. email).
 */
export async function recordFailedLoginAttempt(
  ip: string,
  context: "admin" | "supplier" | "customer" | "super_admin" = "admin",
  identifier?: string,
  secondaryIdentifier?: string
): Promise<RateLimitStatus> {
  const normalizedIp = (ip || "127.0.0.1").slice(0, 45);
  const now = new Date();

  const rowsToInsert: { ip: string; context: string; ts: Date }[] = [
    {
      ip: normalizedIp,
      context,
      ts: now,
    },
  ];

  const primaryClean = identifier?.trim().toLowerCase();
  const secondaryClean = secondaryIdentifier?.trim().toLowerCase();

  if (primaryClean) {
    rowsToInsert.push({
      ip: normalizedIp,
      context: `${context}:${primaryClean}`.slice(0, 50),
      ts: now,
    });
  }

  if (secondaryClean && secondaryClean !== primaryClean) {
    rowsToInsert.push({
      ip: normalizedIp,
      context: `${context}:${secondaryClean}`.slice(0, 50),
      ts: now,
    });
  }

  await prisma.loginAttempt.createMany({
    data: rowsToInsert,
  });

  return checkBruteForceLockout(normalizedIp, context, identifier, secondaryIdentifier);
}

/**
 * Clears failed login attempts upon successful authentication.
 */
export async function clearFailedLoginAttempts(
  ip: string,
  context: "admin" | "supplier" | "customer" | "super_admin" = "admin",
  identifier?: string,
  secondaryIdentifier?: string
): Promise<void> {
  const normalizedIp = (ip || "127.0.0.1").slice(0, 45);
  const orConditions: { ip?: string; context: string }[] = [];

  const primaryClean = identifier?.trim().toLowerCase();
  const secondaryClean = secondaryIdentifier?.trim().toLowerCase();

  if (primaryClean) {
    orConditions.push({
      context: `${context}:${primaryClean}`.slice(0, 50),
    });
  }

  if (secondaryClean && secondaryClean !== primaryClean) {
    orConditions.push({
      context: `${context}:${secondaryClean}`.slice(0, 50),
    });
  }

  if (orConditions.length === 0) {
    orConditions.push({ ip: normalizedIp, context });
  }

  await prisma.loginAttempt.deleteMany({
    where: {
      OR: orConditions,
    },
  });
}

/**
 * Builds a complete SessionPayload from a database User record.
 */
export function buildUserSessionPayload(
  user: {
    id: number;
    storeId?: number | null;
    username: string;
    name: string;
    email: string;
    role: string;
    permissions?: string | null;
    branchId?: number | null;
    branch?: { code: string; name: string; storeId?: number | null } | null;
  },
  isLocked: boolean = false
): SessionPayload {
  const now = Date.now();
  const normalizedRole = (user.role?.toLowerCase() as SystemRole) || "staff";
  return {
    userId: user.id,
    storeId: user.storeId ?? user.branch?.storeId ?? null,
    username: user.username,
    name: user.name,
    email: user.email,
    role: normalizedRole,
    branchId: user.branchId ?? null,
    branchCode: user.branch?.code ?? null,
    branchName: user.branch?.name ?? null,
    permissions: getEffectivePermissions(normalizedRole, user.permissions, user.branchId),
    allowedPages: getEffectiveAllowedPages(normalizedRole, user.permissions, user.branchId),
    maxDiscountPercent: getEffectiveMaxDiscount(normalizedRole, user.permissions),
    issuedAt: now,
    lastActive: now,
    isLocked,
  };
}

/**
 * Server-side RBAC & Session Verification Guard for Admin APIs.
 * Validates token, ensures screen is not locked/expired, verifies live DB user & branch status,
 * and checks optional role, granular permission, and target branch access.
 */
export async function verifyAdminRequest(
  req: NextRequest,
  options?: {
    requiredRole?: SystemRole;
    requiredPermission?: PermissionKey;
    targetBranchId?: number | null;
  }
): Promise<{
  authorized: boolean;
  status: number;
  message?: string;
  session: SessionPayload | null;
}> {
  const tokenResult = getSessionFromRequest(req);

  if (!tokenResult.session) {
    return {
      authorized: false,
      status: 401,
      message: "Authentication required. Please sign in.",
      session: null,
    };
  }

  if (tokenResult.expired || tokenResult.locked) {
    return {
      authorized: false,
      status: 423,
      message: tokenResult.expired
        ? "Session locked due to 2 hours of inactivity. Please unlock your screen."
        : "POS counter screen is currently locked. Please unlock to continue.",
      session: tokenResult.session,
    };
  }

  let dbUser: any = null;
  try {
    dbUser = await prisma.user.findUnique({
      where: { id: tokenResult.session.userId },
      include: {
        branch: {
          select: { id: true, storeId: true, code: true, name: true, active: true, isMain: true },
        },
      },
    });
  } catch (err: any) {
    if (err?.code === "P1017" || err?.message?.includes("closed the connection")) {
      await prisma.$connect().catch(() => {});
      dbUser = await prisma.user.findUnique({
        where: { id: tokenResult.session.userId },
        include: {
          branch: {
            select: { id: true, storeId: true, code: true, name: true, active: true, isMain: true },
          },
        },
      });
    } else {
      throw err;
    }
  }

  if (!dbUser || !dbUser.active) {
    return {
      authorized: false,
      status: 403,
      message: "User account has been deactivated or removed.",
      session: null,
    };
  }

  // Edge Case: Assigned store branch was deactivated by Super Admin
  if (
    dbUser.role.toLowerCase() !== "admin" &&
    dbUser.branchId !== null &&
    dbUser.branch &&
    !dbUser.branch.active &&
    !dbUser.branch.isMain
  ) {
    return {
      authorized: false,
      status: 403,
      message: `Your assigned store branch [${dbUser.branch.code}] is currently deactivated.`,
      session: null,
    };
  }

  if (
    tokenResult.session.impersonatedByPlatformUserId &&
    tokenResult.session.impersonationExpiresAt &&
    Date.now() > tokenResult.session.impersonationExpiresAt
  ) {
    return {
      authorized: false,
      status: 401,
      message: "CEO Support Session expired (30-minute limit). Please re-launch from Super Admin.",
      session: null,
    };
  }

  const freshSession = buildUserSessionPayload(dbUser, false);
  if (tokenResult.session.impersonatedByPlatformUserId) {
    freshSession.impersonatedByPlatformUserId = tokenResult.session.impersonatedByPlatformUserId;
    freshSession.impersonatorName = tokenResult.session.impersonatorName;
    freshSession.impersonationReason = tokenResult.session.impersonationReason;
    freshSession.impersonationExpiresAt = tokenResult.session.impersonationExpiresAt;
  }

  if (options?.requiredRole && freshSession.role !== options.requiredRole && freshSession.role !== "admin") {
    return {
      authorized: false,
      status: 403,
      message: `Insufficient role privileges. Required role: ${options.requiredRole}.`,
      session: freshSession,
    };
  }

  if (
    options?.requiredPermission &&
    !hasPermission(
      {
        role: freshSession.role,
        permissions: freshSession.permissions,
        branchId: freshSession.branchId,
      },
      options.requiredPermission
    )
  ) {
    return {
      authorized: false,
      status: 403,
      message: `Missing required permission: '${options.requiredPermission}'.`,
      session: freshSession,
    };
  }

  if (
    options?.targetBranchId !== undefined &&
    !canAccessBranch(
      { role: freshSession.role, branchId: freshSession.branchId },
      options.targetBranchId
    )
  ) {
    return {
      authorized: false,
      status: 403,
      message: `Cross-Branch Access Denied: Your account is restricted to branch [${freshSession.branchCode || freshSession.branchId
        }].`,
      session: freshSession,
    };
  }

  return {
    authorized: true,
    status: 200,
    session: freshSession,
  };
}

export const SUPPLIER_COOKIE_NAME = "med_pos_supplier_session";
export const CUSTOMER_COOKIE_NAME = "med_pos_customer_session";

export interface SupplierSessionPayload {
  supplierUserId: number;
  supplierId: number | null;
  supplierAccountId: number;
  name: string;
  companyName: string;
  username: string;
  email: string;
  phone: string | null;
  role: string;
  permissions: SupplierPermissionKey[];
  issuedAt: number;
  impersonatedByPlatformUserId?: number;
  impersonatorName?: string;
  impersonationReason?: string;
  impersonationExpiresAt?: number;
}

export interface CustomerSessionPayload {
  customerId: number;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  issuedAt: number;
  linkedCustomerIds?: number[];
}

export function normalizePhoneValue(phone?: string | null): string {
  return (phone || "").replace(/\s+/g, "").trim();
}

export async function getLinkedCustomerIds(
  customerId: number,
  phone?: string | null
): Promise<number[]> {
  let rawPhone = (phone || "").trim();
  if (!rawPhone) {
    const row = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { phone: true },
    });
    rawPhone = (row?.phone || "").trim();
  }
  const cleanPhone = normalizePhoneValue(rawPhone);
  const variants = Array.from(new Set([rawPhone, cleanPhone].filter(Boolean)));
  if (variants.length === 0) return [customerId];

  const linkedRows = await prisma.customer.findMany({
    where: { phone: { in: variants }, active: true },
    select: { id: true },
  });
  return Array.from(new Set([customerId, ...linkedRows.map((r) => r.id)]));
}

/**
 * Resolves the target pharmacy Store & Customer row for cross-store customers submitting Rx uploads or messages.
 */
export async function resolveCustomerTargetStore(
  customerId: number,
  linkedIds: number[],
  requestedStoreId?: number | null
): Promise<{
  storeId: number | null;
  targetCustomerId: number;
  storeName: string | null;
  storeEmail: string | null;
}> {
  const allProfiles = await prisma.customer.findMany({
    where: { id: { in: linkedIds } },
    select: { id: true, storeId: true },
    orderBy: { id: "asc" },
  });

  let chosenStoreId: number | null = null;
  if (requestedStoreId && Number.isFinite(requestedStoreId)) {
    const ownsProfile = allProfiles.some((p) => p.storeId === requestedStoreId);
    const hasSaleAtStore = ownsProfile
      ? true
      : Boolean(
          await prisma.sale.findFirst({
            where: { customerId: { in: linkedIds }, branch: { storeId: requestedStoreId } },
            select: { id: true },
          })
        );
    if (hasSaleAtStore) {
      chosenStoreId = requestedStoreId;
    }
  }

  if (!chosenStoreId) {
    const latestSale = await prisma.sale.findFirst({
      where: { customerId: { in: linkedIds }, branch: { storeId: { not: null } } },
      orderBy: [{ saleDate: "desc" }, { id: "desc" }],
      select: { customerId: true, branch: { select: { storeId: true } } },
    });
    chosenStoreId =
      latestSale?.branch?.storeId ??
      allProfiles.find((p) => p.storeId !== null)?.storeId ??
      null;
  }

  const matchingProfile =
    allProfiles.find((p) => p.storeId === chosenStoreId) ??
    allProfiles.find((p) => p.id === customerId) ??
    allProfiles[0];

  const storeSettings = chosenStoreId
    ? await prisma.settings.findUnique({
        where: { id: chosenStoreId },
        select: { id: true, storeName: true, storeEmail: true },
      })
    : await prisma.settings.findFirst({
        orderBy: { id: "asc" },
        select: { id: true, storeName: true, storeEmail: true },
      });

  return {
    storeId: chosenStoreId ?? storeSettings?.id ?? null,
    targetCustomerId: matchingProfile?.id ?? customerId,
    storeName: storeSettings?.storeName ?? null,
    storeEmail: storeSettings?.storeEmail ?? null,
  };
}

export function signSupplierToken(payload: SupplierSessionPayload): string {
  const dataB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(dataB64).digest("base64url");
  return `${dataB64}.${sig}`;
}

export function verifySupplierToken(token?: string | null): SupplierSessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [dataB64, sig] = token.split(".");
  if (!dataB64 || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(dataB64).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    return JSON.parse(Buffer.from(dataB64, "base64url").toString("utf8")) as SupplierSessionPayload;
  } catch {
    return null;
  }
}

export async function verifySupplierRequest(
  req: NextRequest,
  options?: {
    requiredPermission?: SupplierPermissionKey;
    requireOwner?: boolean;
  }
): Promise<{
  authorized: boolean;
  status: number;
  message?: string;
  session: SupplierSessionPayload | null;
}> {
  const token = req.cookies.get(SUPPLIER_COOKIE_NAME)?.value;
  const session = verifySupplierToken(token);
  if (!session) {
    return {
      authorized: false,
      status: 401,
      message: "Unauthorized: Please log in to supplier portal",
      session: null,
    };
  }

  if (
    session.impersonatedByPlatformUserId &&
    session.impersonationExpiresAt &&
    Date.now() > session.impersonationExpiresAt
  ) {
    return {
      authorized: false,
      status: 401,
      message: "CEO Support Session expired (30-minute limit). Please re-launch from Super Admin.",
      session: null,
    };
  }

  const dbSupUser = await prisma.supplierUser.findUnique({
    where: { id: session.supplierUserId },
    include: {
      supplier: { select: { id: true, name: true, storeId: true } },
      supplierAccount: {
        select: {
          id: true,
          companyName: true,
          accountStatus: true,
          suspensionReason: true,
        },
      },
      customRole: { select: { slug: true, permissionsJson: true } },
    },
  });

  if (!dbSupUser || !dbSupUser.active) {
    return {
      authorized: false,
      status: 401,
      message: "Unauthorized: Supplier portal account is inactive",
      session: null,
    };
  }

  let supplierAccountId = dbSupUser.supplierAccountId;
  let companyName =
    dbSupUser.supplierAccount?.companyName || dbSupUser.supplier?.name || session.companyName;

  if (!supplierAccountId) {
    const ensured = await ensureSupplierAccountForUser(dbSupUser.id);
    supplierAccountId = ensured.supplierAccountId;
    const acc = await prisma.supplierAccount.findUnique({
      where: { id: supplierAccountId },
      select: { companyName: true, accountStatus: true, suspensionReason: true },
    });
    if (acc?.companyName) companyName = acc.companyName;
    if (acc?.accountStatus === "suspended" || acc?.accountStatus === "archived") {
      return {
        authorized: false,
        status: 403,
        message: `Your distributor account is paused${
          acc.suspensionReason ? `: ${acc.suspensionReason}` : ""
        }. Please contact platform support.`,
        session: null,
      };
    }
  } else if (
    dbSupUser.supplierAccount?.accountStatus === "suspended" ||
    dbSupUser.supplierAccount?.accountStatus === "archived"
  ) {
    return {
      authorized: false,
      status: 403,
      message: `Your distributor account is paused${
        dbSupUser.supplierAccount.suspensionReason
          ? `: ${dbSupUser.supplierAccount.suspensionReason}`
          : ""
      }. Please contact platform support.`,
      session: null,
    };
  }

  const permissions = getEffectiveSupplierPermissions(
    dbSupUser.role,
    dbSupUser.permissions,
    dbSupUser.customRole?.permissionsJson
  );

  const freshSession: SupplierSessionPayload = {
    supplierUserId: dbSupUser.id,
    supplierId: dbSupUser.supplierId ?? null,
    supplierAccountId,
    name: dbSupUser.name,
    companyName,
    username: dbSupUser.username,
    email: dbSupUser.email,
    phone: dbSupUser.phone ?? null,
    role: dbSupUser.role || "owner",
    permissions,
    issuedAt: session.issuedAt,
    ...(session.impersonatedByPlatformUserId
      ? {
          impersonatedByPlatformUserId: session.impersonatedByPlatformUserId,
          impersonatorName: session.impersonatorName,
          impersonationReason: session.impersonationReason,
          impersonationExpiresAt: session.impersonationExpiresAt,
        }
      : {}),
  };

  if (options?.requireOwner && freshSession.role.toLowerCase() !== "owner") {
    return {
      authorized: false,
      status: 403,
      message: "Only the Distributor Business Owner can perform this action.",
      session: freshSession,
    };
  }

  if (options?.requiredPermission && !hasSupplierPermission(freshSession, options.requiredPermission)) {
    return {
      authorized: false,
      status: 403,
      message: "You do not have permission for this action. Ask your company owner to update your staff role.",
      session: freshSession,
    };
  }

  return { authorized: true, status: 200, session: freshSession };
}

export function signCustomerToken(payload: CustomerSessionPayload): string {
  const dataB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(dataB64).digest("base64url");
  return `${dataB64}.${sig}`;
}

export function verifyCustomerToken(token?: string | null): CustomerSessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [dataB64, sig] = token.split(".");
  if (!dataB64 || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(dataB64).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    return JSON.parse(Buffer.from(dataB64, "base64url").toString("utf8")) as CustomerSessionPayload;
  } catch {
    return null;
  }
}

export async function verifyCustomerRequest(req: NextRequest): Promise<{
  authorized: boolean;
  status: number;
  message?: string;
  session: CustomerSessionPayload | null;
}> {
  const token = req.cookies.get(CUSTOMER_COOKIE_NAME)?.value;
  const session = verifyCustomerToken(token);
  if (!session) {
    return {
      authorized: false,
      status: 401,
      message: "Unauthorized: Please log in to patient portal",
      session: null,
    };
  }

  const dbCustomer = await prisma.customer.findUnique({
    where: { id: session.customerId },
    select: { active: true, verified: true, name: true, phone: true, email: true, address: true },
  });
  if (!dbCustomer || !dbCustomer.active || !dbCustomer.verified) {
    return {
      authorized: false,
      status: 401,
      message: "Unauthorized: Customer account inactive or unverified",
      session: null,
    };
  }

  const linkedCustomerIds = await getLinkedCustomerIds(session.customerId, dbCustomer.phone);

  return {
    authorized: true,
    status: 200,
    session: {
      ...session,
      name: dbCustomer.name,
      phone: dbCustomer.phone,
      email: dbCustomer.email,
      address: dbCustomer.address,
      linkedCustomerIds,
    },
  };
}

export interface DiscountOverrideTokenPayload {
  managerId: number;
  managerName: string;
  managerRole: string;
  maxApprovedPercent: number;
  storeId: number | null;
  cashierId: number;
  exp: number;
}

export function createDiscountOverrideToken(payload: Omit<DiscountOverrideTokenPayload, "exp">): string {
  const full: DiscountOverrideTokenPayload = {
    ...payload,
    exp: Date.now() + 15 * 60 * 1000, // 15 minutes validity
  };
  const dataB64 = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`override:${dataB64}`)
    .digest("base64url");
  return `${dataB64}.${signature}`;
}

export function verifyDiscountOverrideToken(
  token?: string | null
): DiscountOverrideTokenPayload | null {
  if (!token || !token.includes(".")) return null;
  const [dataB64, sig] = token.split(".");
  if (!dataB64 || !sig) return null;

  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`override:${dataB64}`)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(dataB64, "base64url").toString("utf8")
    ) as DiscountOverrideTokenPayload;
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export const SUPER_ADMIN_COOKIE_NAME = "med_pos_super_admin_session";

export type PlatformRole = "ceo" | "platform_admin" | "finance_ops" | "support_viewer";

export interface SuperAdminSessionPayload {
  platformUserId: number;
  name: string;
  username: string;
  email: string;
  role: PlatformRole;
  issuedAt: number;
  lastActive: number;
}

export function hasPlatformRole(
  session: Pick<SuperAdminSessionPayload, "role"> | null | undefined,
  allowedRoles: PlatformRole[]
): boolean {
  if (!session) return false;
  if (session.role === "ceo") return true;
  return allowedRoles.includes(session.role);
}

export function signSuperAdminToken(payload: SuperAdminSessionPayload): string {
  const fullPayload: SuperAdminSessionPayload = {
    ...payload,
    issuedAt: payload.issuedAt || Date.now(),
    lastActive: payload.lastActive || Date.now(),
  };
  const dataB64 = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`super_admin:${dataB64}`)
    .digest("base64url");
  return `${dataB64}.${sig}`;
}

export function verifySuperAdminToken(
  token?: string | null,
  customTimeoutMinutes: number = APP_CONFIG.sessionTimeoutMinutes
): {
  valid: boolean;
  expired: boolean;
  session: SuperAdminSessionPayload | null;
} {
  if (!token || !token.includes(".")) {
    return { valid: false, expired: false, session: null };
  }
  const [dataB64, sig] = token.split(".");
  if (!dataB64 || !sig) {
    return { valid: false, expired: false, session: null };
  }
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`super_admin:${dataB64}`)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, expired: false, session: null };
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(dataB64, "base64url").toString("utf8")
    ) as SuperAdminSessionPayload;
    const elapsedMs = Date.now() - (parsed.lastActive || parsed.issuedAt || 0);
    if (elapsedMs > customTimeoutMinutes * 60 * 1000) {
      return { valid: false, expired: true, session: parsed };
    }
    return { valid: true, expired: false, session: parsed };
  } catch {
    return { valid: false, expired: false, session: null };
  }
}

export async function verifySuperAdminRequest(
  req: NextRequest,
  allowedRoles?: PlatformRole[]
): Promise<{
  authorized: boolean;
  status: number;
  message?: string;
  session: SuperAdminSessionPayload | null;
}> {
  const token = req.cookies.get(SUPER_ADMIN_COOKIE_NAME)?.value;
  const check = verifySuperAdminToken(token);
  if (!check.valid || !check.session) {
    return {
      authorized: false,
      status: 401,
      message: check.expired
        ? "Super Admin session expired. Please sign in again."
        : "Unauthorized: Super Admin authentication required.",
      session: null,
    };
  }

  const dbUser = await prisma.platformUser.findUnique({
    where: { id: check.session.platformUserId },
    select: { id: true, name: true, username: true, email: true, role: true, active: true },
  });

  if (!dbUser || !dbUser.active) {
    return {
      authorized: false,
      status: 401,
      message: "Unauthorized: Platform operator account is inactive or missing.",
      session: null,
    };
  }

  const normalizedRole = (dbUser.role || "support_viewer") as PlatformRole;
  const session: SuperAdminSessionPayload = {
    ...check.session,
    name: dbUser.name,
    username: dbUser.username,
    email: dbUser.email,
    role: normalizedRole,
  };

  if (allowedRoles && allowedRoles.length > 0 && !hasPlatformRole(session, allowedRoles)) {
    return {
      authorized: false,
      status: 403,
      message: `Forbidden: Requires platform role (${allowedRoles.join(", ")}).`,
      session: null,
    };
  }

  return { authorized: true, status: 200, session };
}

