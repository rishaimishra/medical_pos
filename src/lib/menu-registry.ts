import {
  LayoutDashboard,
  ShoppingCart,
  Settings,
  GitBranch,
  Package,
  ClipboardList,
  BarChart3,
  Users,
  Pill,
  Layers,
  RotateCcw,
  Truck,
  HeartPulse,
  Receipt,
  MessageSquare,
  Building2,
  SlidersHorizontal,
  Percent,
  Wallet,
  CreditCard,
  LucideIcon,
} from "lucide-react";
import { canAccessPage, hasPermission, PermissionKey, SystemRole } from "./rbac";
import type { FeatureKey } from "./saasFeatures";

export interface MenuItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  requiredPermission?: PermissionKey;
  requiredFeature?: FeatureKey | FeatureKey[];
  adminOnly?: boolean;
  status: "ready" | "in_development" | "coming_soon";
  badge?: string;
  description?: string;
}

/**
 * System Central Menu Registry
 * Defines all current and upcoming navigation modules in the Medical POS system.
 */
export const SYSTEM_MENU_REGISTRY: MenuItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/admin/dashboard",
    icon: LayoutDashboard,
    status: "ready",
    description: "Store summary, today's sales & alerts",
  },
  {
    id: "pos",
    label: "Billing Counter (POS)",
    href: "/admin/pos",
    icon: ClipboardList,
    status: "ready",
    description: "Fast barcode & medicine billing counter",
  },
  {
    id: "users",
    label: "Users & Staff",
    href: "/admin/users",
    icon: Users,
    requiredPermission: "manage_users",
    adminOnly: true,
    status: "ready",
    description: "Staff, supplier, and customer login accounts",
  },
  {
    id: "branches",
    label: "Store Branches",
    href: "/admin/branches",
    icon: GitBranch,
    requiredPermission: "switch_branches",
    requiredFeature: "multiBranchManagement",
    adminOnly: true,
    status: "ready",
    description: "Manage multiple shop branches and counters",
  },
  {
    id: "medicines",
    label: "Medicines List",
    href: "/admin/medicines",
    icon: Pill,
    requiredPermission: "manage_medicines",
    status: "ready",
    description: "All medicines, shelf locations & medicine types",
  },
  {
    id: "batches",
    label: "Batches & Expiry",
    href: "/admin/batches",
    icon: Layers,
    requiredPermission: "manage_medicines",
    status: "ready",
    description: "Track stock batches & sell soon-expiring stock first",
  },
  {
    id: "adjustments",
    label: "Stock Adjustments",
    href: "/admin/adjustments",
    icon: SlidersHorizontal,
    requiredPermission: "manage_stock_adjustments",
    status: "ready",
    description: "Fix stock counts, damaged items & branch transfers",
  },
  {
    id: "sales",
    label: "Sales & Bills",
    href: "/admin/sales",
    icon: Receipt,
    status: "ready",
    description: "Past bills, payment methods & customer receipts",
  },
  {
    id: "returns",
    label: "Medicine Returns",
    href: "/admin/returns",
    icon: RotateCcw,
    status: "ready",
    description: "Medicine returns and customer refunds",
  },
  {
    id: "financials",
    label: "Accounts & Day Close",
    href: "/admin/financials",
    icon: Wallet,
    requiredFeature: ["expenseAndFinancialLedger", "customDiscountsAndDayEndClose"],
    status: "ready",
    description: "Daily income, shop expenses & day-end cash closing",
  },
  {
    id: "purchases",
    label: "Purchase Orders",
    href: "/admin/purchases",
    icon: ShoppingCart,
    requiredPermission: "manage_purchases",
    requiredFeature: "purchasesAndGrn",
    status: "ready",
    description: "Order stock from suppliers & receive deliveries",
  },
  {
    id: "suppliers",
    label: "Suppliers",
    href: "/admin/suppliers",
    icon: Truck,
    requiredPermission: "manage_purchases",
    requiredFeature: "purchasesAndGrn",
    adminOnly: true,
    status: "ready",
    description: "Medicine suppliers & payment balances",
  },
  {
    id: "customers",
    label: "Customers & Patients",
    href: "/admin/customers",
    icon: HeartPulse,
    requiredPermission: "manage_customers",
    status: "ready",
    description: "Customer credit (Baki), prescriptions & monthly refills",
  },
  {
    id: "messages",
    label: "Messages",
    href: "/admin/messages",
    icon: MessageSquare,
    requiredFeature: "twoWayMessagingInboxes",
    status: "ready",
    description: "Chat with patients and medicine suppliers",
  },
  {
    id: "reports",
    label: "Reports & Profit",
    href: "/admin/reports",
    icon: BarChart3,
    requiredPermission: "view_profit_reports",
    requiredFeature: ["gstAndRegulatoryReports", "advancedBiAndProfitReports"],
    status: "ready",
    description: "GST reports, profit summary & Schedule H/H1 register",
  },
  {
    id: "discounts",
    label: "Discount Rules",
    href: "/admin/discounts",
    icon: Percent,
    requiredPermission: "apply_high_discount",
    requiredFeature: "customDiscountsAndDayEndClose",
    status: "ready",
    description: "Set up shop discounts & special offers",
  },
  {
    id: "billing",
    label: "My Plan & Billing",
    href: "/admin/billing",
    icon: CreditCard,
    status: "ready",
    description: "View your plan, usage limits, payments & GST bills",
  },
  {
    id: "settings",
    label: "Store Settings",
    href: "/admin/settings",
    icon: Settings,
    requiredPermission: "manage_settings",
    adminOnly: true,
    status: "ready",
    description: "License/GST info, email setup & data backup",
  },
];

/**
 * Returns the filtered list of menu items visible for a given authenticated user.
 * Implements strict role-based & permission-based menu visibility.
 */
export function getVisibleMenuItems(
  user: {
    role: string;
    permissions?: any;
    allowedPages?: string[];
    branchId?: number | null;
  } | null | undefined,
  options?: { includeUpcoming?: boolean }
): MenuItem[] {
  if (!user) return [];

  const role = (user.role?.toLowerCase() as SystemRole) || "staff";

  return SYSTEM_MENU_REGISTRY.filter((item) => {
    // 1. In navigation, hide in_development modules until ready unless options.includeUpcoming is true
    if (!options?.includeUpcoming && item.status !== "ready") {
      return false;
    }

    // 2. Super Admin sees all modules
    if (role === "admin") {
      return true;
    }

    // 3. If marked adminOnly, require the explicitly granted requiredPermission
    if (item.adminOnly) {
      if (!item.requiredPermission || !hasPermission(user, item.requiredPermission)) {
        return false;
      }
    }

    // 4. Check granular permission if required
    if (item.requiredPermission && !hasPermission(user, item.requiredPermission)) {
      return false;
    }

    // 5. Check page allow-list via RBAC
    if (!canAccessPage(user, item.href)) {
      return false;
    }

    return true;
  });
}
