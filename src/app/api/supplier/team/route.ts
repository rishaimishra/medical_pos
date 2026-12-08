import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { verifySupplierRequest } from "@/lib/auth";
import {
  checkSupplierQuota,
  invalidateSupplierEntitlements,
  requireSupplierFeature,
} from "@/lib/entitlements";
import {
  SUPPLIER_PERMISSION_REGISTRY,
  SUPPLIER_ROLE_MATRIX,
  type SupplierPermissionKey,
} from "@/lib/supplierRbac";
import { getClientIp, logSupplierAudit } from "@/lib/audit";

const VALID_PERMISSIONS = new Set<string>(SUPPLIER_PERMISSION_REGISTRY.map((p) => p.key));

function sanitizePermissions(raw: unknown): SupplierPermissionKey[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is SupplierPermissionKey => typeof p === "string" && VALID_PERMISSIONS.has(p));
}

/**
 * Supplier Staff Logins, Custom Roles & Activity History API
 */
export async function GET(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_team" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierTeamRoles");
  if (!gate.allowed && gate.response) return gate.response;

  const accountId = auth.session.supplierAccountId;
  const canCustomAndAudit = gate.entitlements.features.supplierCustomRolesAndAudit;

  try {
    const [staff, customRoles, auditLogs] = await Promise.all([
      prisma.supplierUser.findMany({
        where: { supplierAccountId: accountId },
        select: {
          id: true,
          name: true,
          username: true,
          email: true,
          phone: true,
          role: true,
          permissions: true,
          customRoleId: true,
          customRole: { select: { id: true, name: true, slug: true } },
          active: true,
          lastLogin: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.supplierRole.findMany({
        where: { supplierAccountId: accountId },
        include: { _count: { select: { users: true } } },
        orderBy: { createdAt: "asc" },
      }),
      canCustomAndAudit
        ? prisma.supplierAuditLog.findMany({
            where: { supplierAccountId: accountId },
            include: { supplierUser: { select: { id: true, name: true, role: true } } },
            orderBy: { createdAt: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      success: true,
      staff,
      builtInRoles: Object.values(SUPPLIER_ROLE_MATRIX),
      customRoles,
      permissionsRegistry: SUPPLIER_PERMISSION_REGISTRY,
      auditLogs,
      canCustomRolesAndAudit: canCustomAndAudit,
    });
  } catch (error: any) {
    console.error("GET /api/supplier/team error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load team details" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_team" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierTeamRoles");
  if (!gate.allowed && gate.response) return gate.response;

  const accountId = auth.session.supplierAccountId;
  const ip = getClientIp(req);

  try {
    const body = await req.json();
    const action = String(body.action || "create_staff").trim();

    if (action === "create_role") {
      const premGate = await requireSupplierFeature(accountId, "supplierCustomRolesAndAudit");
      if (!premGate.allowed && premGate.response) return premGate.response;

      const name = String(body.name || "").trim().slice(0, 100);
      const description = String(body.description || "").trim().slice(0, 255) || null;
      const perms = sanitizePermissions(body.permissions);

      if (!name || perms.length === 0) {
        return NextResponse.json(
          { success: false, message: "Role name and at least one permission are required." },
          { status: 400 }
        );
      }

      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 48) || `role_${Date.now()}`;

      if (["owner", "sales", "dispatch", "accountant"].includes(slug)) {
        return NextResponse.json(
          { success: false, message: `"${name}" matches a built-in role name. Choose a different name.` },
          { status: 409 }
        );
      }

      const exists = await prisma.supplierRole.findUnique({
        where: { uk_supplier_role_slug: { supplierAccountId: accountId, slug } },
      });
      if (exists) {
        return NextResponse.json(
          { success: false, message: `A custom role named "${name}" already exists.` },
          { status: 409 }
        );
      }

      const createdRole = await prisma.supplierRole.create({
        data: {
          supplierAccountId: accountId,
          name,
          slug,
          description,
          permissionsJson: JSON.stringify(perms),
        },
      });

      await logSupplierAudit({
        supplierAccountId: accountId,
        supplierUserId: auth.session.supplierUserId,
        action: "SUPPLIER_CUSTOM_ROLE_CREATED",
        entity: "SupplierRole",
        entityId: createdRole.id,
        details: { name, permissions: perms },
        ipAddress: ip,
      });

      return NextResponse.json(
        { success: true, message: `Custom role "${name}" created!`, role: createdRole },
        { status: 201 }
      );
    }

    // Create Staff Login
    const staffQuota = await checkSupplierQuota(accountId, "maxSupplierStaff");
    if (!staffQuota.allowed && staffQuota.response) return staffQuota.response;

    const name = String(body.name || "").trim().slice(0, 255);
    const username = String(body.username || "").trim().toLowerCase().slice(0, 100);
    const email = String(body.email || "").trim().toLowerCase().slice(0, 255);
    const phone = String(body.phone || "").trim().slice(0, 50) || null;
    const password = String(body.password || "");
    const role = String(body.role || "sales").trim().toLowerCase();
    const customRoleId = body.customRoleId ? parseInt(String(body.customRoleId), 10) : null;

    if (!name || !username || !email || password.length < 8) {
      return NextResponse.json(
        { success: false, message: "Name, username, email, and an 8+ character password are required." },
        { status: 400 }
      );
    }

    let resolvedRole = role;
    let resolvedCustomRoleId: number | null = null;
    if (customRoleId && !isNaN(customRoleId)) {
      const premGate = await requireSupplierFeature(accountId, "supplierCustomRolesAndAudit");
      if (!premGate.allowed && premGate.response) return premGate.response;
      const customRole = await prisma.supplierRole.findFirst({
        where: { id: customRoleId, supplierAccountId: accountId },
      });
      if (!customRole) {
        return NextResponse.json({ success: false, message: "Selected custom role not found." }, { status: 404 });
      }
      resolvedRole = customRole.slug;
      resolvedCustomRoleId = customRole.id;
    } else if (!["owner", "sales", "dispatch", "accountant"].includes(role)) {
      return NextResponse.json({ success: false, message: "Invalid staff role selected." }, { status: 400 });
    }

    const conflict = await prisma.supplierUser.findFirst({
      where: { OR: [{ username }, { email }] },
      select: { id: true, username: true, email: true },
    });
    if (conflict) {
      return NextResponse.json(
        {
          success: false,
          message:
            conflict.username === username
              ? `Username "${username}" is already taken.`
              : `Email "${email}" is already registered.`,
        },
        { status: 409 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const customPerms = sanitizePermissions(body.permissions);

    const newUser = await prisma.supplierUser.create({
      data: {
        supplierAccountId: accountId,
        supplierId: auth.session.supplierId,
        name,
        username,
        email,
        phone,
        password: hashedPassword,
        role: resolvedRole,
        customRoleId: resolvedCustomRoleId,
        permissions: customPerms.length > 0 ? JSON.stringify(customPerms) : null,
        active: true,
        verified: true,
      },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        phone: true,
        role: true,
        customRoleId: true,
        active: true,
        createdAt: true,
      },
    });

    invalidateSupplierEntitlements(accountId);
    await logSupplierAudit({
      supplierAccountId: accountId,
      supplierUserId: auth.session.supplierUserId,
      action: "SUPPLIER_STAFF_CREATED",
      entity: "SupplierUser",
      entityId: newUser.id,
      details: { username: newUser.username, role: newUser.role },
      ipAddress: ip,
    });

    return NextResponse.json(
      { success: true, message: `Staff login created for ${name}!`, user: newUser },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/supplier/team error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to create team record" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_team" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierTeamRoles");
  if (!gate.allowed && gate.response) return gate.response;

  const accountId = auth.session.supplierAccountId;
  const ip = getClientIp(req);

  try {
    const body = await req.json();
    const staffId = parseInt(String(body.id || ""), 10);
    if (isNaN(staffId)) {
      return NextResponse.json({ success: false, message: "Valid staff id is required." }, { status: 400 });
    }

    const target = await prisma.supplierUser.findFirst({
      where: { id: staffId, supplierAccountId: accountId },
    });
    if (!target) {
      return NextResponse.json({ success: false, message: "Staff user not found." }, { status: 404 });
    }

    const nextActive = body.active !== undefined ? Boolean(body.active) : target.active;
    const requestedRole = body.role !== undefined ? String(body.role).trim().toLowerCase() : target.role;
    const hasCustomRolePayload = body.customRoleId !== undefined;
    const parsedCustomRoleId =
      hasCustomRolePayload && body.customRoleId
        ? parseInt(String(body.customRoleId), 10)
        : null;

    let nextRole = requestedRole;
    let nextCustomRoleId: number | null | undefined = undefined;

    if (hasCustomRolePayload) {
      if (parsedCustomRoleId && !isNaN(parsedCustomRoleId)) {
        const premGate = await requireSupplierFeature(accountId, "supplierCustomRolesAndAudit");
        if (!premGate.allowed && premGate.response) return premGate.response;
        const customRole = await prisma.supplierRole.findFirst({
          where: { id: parsedCustomRoleId, supplierAccountId: accountId },
        });
        if (!customRole) {
          return NextResponse.json({ success: false, message: "Selected custom role not found for your company." }, { status: 404 });
        }
        nextRole = customRole.slug;
        nextCustomRoleId = customRole.id;
      } else {
        nextCustomRoleId = null;
        if (!["owner", "sales", "dispatch", "accountant"].includes(nextRole)) {
          return NextResponse.json({ success: false, message: "Invalid built-in role selected." }, { status: 400 });
        }
      }
    } else if (body.role !== undefined) {
      if (!["owner", "sales", "dispatch", "accountant"].includes(nextRole)) {
        const matchingCustom = await prisma.supplierRole.findFirst({
          where: { supplierAccountId: accountId, slug: nextRole },
        });
        if (!matchingCustom) {
          return NextResponse.json({ success: false, message: "Invalid staff role selected." }, { status: 400 });
        }
        const premGate = await requireSupplierFeature(accountId, "supplierCustomRolesAndAudit");
        if (!premGate.allowed && premGate.response) return premGate.response;
        nextCustomRoleId = matchingCustom.id;
      } else {
        nextCustomRoleId = null;
      }
    }

    // Never allow deactivating or demoting the last active owner
    if (target.role === "owner" && (!nextActive || nextRole !== "owner")) {
      const activeOwners = await prisma.supplierUser.count({
        where: { supplierAccountId: accountId, role: "owner", active: true },
      });
      if (activeOwners <= 1) {
        return NextResponse.json(
          { success: false, message: "At least one active Business Owner must remain on your account." },
          { status: 400 }
        );
      }
    }

    if (!target.active && nextActive) {
      const quota = await checkSupplierQuota(accountId, "maxSupplierStaff");
      if (!quota.allowed && quota.response) return quota.response;
    }

    let nextPasswordHash: string | undefined;
    if (typeof body.newPassword === "string" && body.newPassword.length > 0) {
      if (body.newPassword.length < 8) {
        return NextResponse.json({ success: false, message: "New password must be at least 8 characters." }, { status: 400 });
      }
      nextPasswordHash = await bcrypt.hash(body.newPassword, 10);
    }

    const updatedPermissions =
      body.permissions !== undefined
        ? body.permissions === null
          ? null
          : JSON.stringify(sanitizePermissions(body.permissions))
        : undefined;

    const updated = await prisma.supplierUser.update({
      where: { id: target.id },
      data: {
        active: nextActive,
        role: nextRole,
        ...(nextCustomRoleId !== undefined ? { customRoleId: nextCustomRoleId } : {}),
        ...(updatedPermissions !== undefined ? { permissions: updatedPermissions } : {}),
        name: body.name !== undefined ? String(body.name).trim() : undefined,
        phone: body.phone !== undefined ? String(body.phone).trim() || null : undefined,
        ...(nextPasswordHash ? { password: nextPasswordHash } : {}),
      },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        phone: true,
        role: true,
        active: true,
      },
    });

    invalidateSupplierEntitlements(accountId);
    await logSupplierAudit({
      supplierAccountId: accountId,
      supplierUserId: auth.session.supplierUserId,
      action: "SUPPLIER_STAFF_UPDATED",
      entity: "SupplierUser",
      entityId: updated.id,
      details: { username: updated.username, role: updated.role, active: updated.active },
      ipAddress: ip,
    });

    return NextResponse.json({ success: true, message: "Staff access updated.", user: updated });
  } catch (error: any) {
    console.error("PATCH /api/supplier/team error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update staff user" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await verifySupplierRequest(req, { requiredPermission: "manage_team" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const gate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierTeamRoles");
  if (!gate.allowed && gate.response) return gate.response;

  try {
    const { searchParams } = new URL(req.url);
    const kind = searchParams.get("kind") || "staff";
    const id = parseInt(searchParams.get("id") || "", 10);
    if (isNaN(id)) {
      return NextResponse.json({ success: false, message: "Valid id required." }, { status: 400 });
    }

    if (kind === "role") {
      const premGate = await requireSupplierFeature(auth.session.supplierAccountId, "supplierCustomRolesAndAudit");
      if (!premGate.allowed && premGate.response) return premGate.response;

      const role = await prisma.supplierRole.findFirst({
        where: { id, supplierAccountId: auth.session.supplierAccountId },
      });
      if (!role) {
        return NextResponse.json({ success: false, message: "Custom role not found." }, { status: 404 });
      }

      await prisma.$transaction([
        prisma.supplierUser.updateMany({
          where: { customRoleId: role.id, supplierAccountId: auth.session.supplierAccountId },
          data: { customRoleId: null, role: "sales" },
        }),
        prisma.supplierRole.delete({ where: { id: role.id } }),
      ]);

      return NextResponse.json({ success: true, message: `Custom role "${role.name}" deleted.` });
    }

    return NextResponse.json(
      { success: false, message: "Please use Deactivate on a staff member instead of deleting audit history." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("DELETE /api/supplier/team error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to delete item" },
      { status: 500 }
    );
  }
}
