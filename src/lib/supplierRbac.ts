/**
 * Supplier Staff Roles & Permissions (Simple Role-Based Access Control)
 */

export type SupplierSystemRole = "owner" | "sales" | "dispatch" | "accountant";


export type SupplierPermissionKey =
  | "view_orders"
  | "quote_prices"
  | "dispatch_orders"
  | "manage_catalog"
  | "view_ledger"
  | "send_reminders"
  | "manage_returns"
  | "view_analytics"
  | "manage_team"
  | "manage_billing";

export interface SupplierPermissionMeta {
  key: SupplierPermissionKey;
  label: string;
  description: string;
}

export const SUPPLIER_PERMISSION_REGISTRY: SupplierPermissionMeta[] = [
  { key: "view_orders", label: "View Orders & Stores", description: "See incoming pharmacy Purchase Orders and messages" },
  { key: "quote_prices", label: "Send & Edit Prices", description: "Enter unit rates, MRP, and reply to Price Requests" },
  { key: "dispatch_orders", label: "Pack & Mark Shipped", description: "Enter batch/expiry details, print packing slips, and mark orders shipped" },
  { key: "manage_catalog", label: "Manage Price List & Offers", description: "Add or update wholesale medicine prices and 10+1 bonus deals" },
  { key: "view_ledger", label: "View Money & Khata", description: "See pending dues, payments received, and download account statements" },
  { key: "send_reminders", label: "Send Payment Reminders", description: "Send overdue payment reminder alerts to pharmacy buyers" },
  { key: "manage_returns", label: "Handle Return Claims", description: "Approve or reject pharmacy return claims and issue credit notes" },
  { key: "view_analytics", label: "View Sales Reports", description: "See top pharmacies, top medicines, expiry monitor, and Excel downloads" },
  { key: "manage_team", label: "Manage Staff & Roles", description: "Add/deactivate staff logins and create custom staff roles" },
  { key: "manage_billing", label: "Manage Plan & Billing", description: "Upgrade subscription plan and view GST billing invoices" },
];

export interface SupplierRoleDefinition {
  role: SupplierSystemRole;
  label: string;
  description: string;
  defaultPermissions: SupplierPermissionKey[];
}

export const SUPPLIER_ROLE_MATRIX: Record<SupplierSystemRole, SupplierRoleDefinition> = {
  owner: {
    role: "owner",
    label: "Business Owner",
    description: "Full access to all pharmacies, orders, Khata, staff, and subscription billing.",
    defaultPermissions: SUPPLIER_PERMISSION_REGISTRY.map((p) => p.key),
  },
  sales: {
    role: "sales",
    label: "Sales & Order Desk",
    description: "Handles incoming orders, price quotes, catalog offers, Price Requests, and pharmacy chat.",
    defaultPermissions: ["view_orders", "quote_prices", "manage_catalog"],
  },
  dispatch: {
    role: "dispatch",
    label: "Packing & Delivery Staff",
    description: "Packs confirmed orders, enters batch & expiry details, prints delivery slips, and marks shipped.",
    defaultPermissions: ["view_orders", "dispatch_orders"],
  },
  accountant: {
    role: "accountant",
    label: "Accountant",
    description: "Manages Money & Khata, sends payment reminders, settles return credits, and exports reports.",
    defaultPermissions: ["view_orders", "view_ledger", "send_reminders", "manage_returns", "view_analytics"],
  },
};

export function getEffectiveSupplierPermissions(
  role: string,
  customPermissionsJson?: string | null,
  customRolePermissionsJson?: string | null
): SupplierPermissionKey[] {
  const norm = (role || "owner").toLowerCase();
  if (norm === "owner") {
    return SUPPLIER_ROLE_MATRIX.owner.defaultPermissions;
  }

  const validSet = new Set<string>(SUPPLIER_PERMISSION_REGISTRY.map((p) => p.key));

  const tryParse = (raw?: string | null): SupplierPermissionKey[] | null => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((k): k is SupplierPermissionKey => typeof k === "string" && validSet.has(k));
      }
    } catch {
      // ignore invalid JSON
    }
    return null;
  };

  const userOverrides = tryParse(customPermissionsJson);
  if (userOverrides !== null) return userOverrides;

  const customRolePerms = tryParse(customRolePermissionsJson);
  if (customRolePerms !== null) return customRolePerms;

  const builtIn = SUPPLIER_ROLE_MATRIX[norm as SupplierSystemRole];
  return builtIn ? builtIn.defaultPermissions : SUPPLIER_ROLE_MATRIX.sales.defaultPermissions;
}

export function hasSupplierPermission(
  session: { role?: string; permissions?: string[] } | null | undefined,
  permission: SupplierPermissionKey
): boolean {
  if (!session) return false;
  if ((session.role || "").toLowerCase() === "owner") return true;
  return Array.isArray(session.permissions) && session.permissions.includes(permission);
}
