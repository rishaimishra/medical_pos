import { prisma } from "./prisma";

/**
 * MODULE 3.4.1 & 3.4.2: SaaS Feature Entitlement Registry, Quota Resources & 4-Tier Blueprint
 * Maps 16 canonical feature flags covering every capability across Parts 1 & 2,
 * plus 8 quantified count/storage limits (-1 = Unlimited).
 */

export type FeatureKey =
  | "posBilling"
  | "salesAndReturnsCore"
  | "bakiKhataCreditLedger"
  | "purchasesAndGrn"
  | "multiBranchManagement"
  | "supplierPortalAndGrn"
  | "patientPortalAndRxQueue"
  | "twoWayMessagingInboxes"
  | "gstAndRegulatoryReports"
  | "advancedBiAndProfitReports"
  | "excelAndCsvExports"
  | "customDiscountsAndDayEndClose"
  | "bulkMedicineImport"
  | "barcodeAndThermalLabels"
  | "expenseAndFinancialLedger"
  | "auditAndBackupCompliance";

export type QuotaResourceKey =
  | "maxBranches"
  | "maxStaffUsers"
  | "maxMedicines"
  | "maxMonthlyInvoices"
  | "maxSuppliers"
  | "maxRxStorageMb"
  | "maxCustomers"
  | "maxDiscountSchemes";

export type PlanFeatureFlags = Record<FeatureKey, boolean>;
export type PlanQuotaLimits = Record<QuotaResourceKey, number>;

export interface FeatureMeta {
  key: FeatureKey;
  label: string;
  description: string;
  category: "Core POS & Stock" | "Portals & Messaging" | "Compliance & Exports" | "Analytics & Governance";
  recommendedTier: "Starter" | "Growth" | "Enterprise";
}

export interface QuotaMeta {
  key: QuotaResourceKey;
  label: string;
  unit: string;
  description: string;
}

export const SAAS_FEATURE_REGISTRY: FeatureMeta[] = [
  {
    key: "posBilling",
    label: "Counter Billing & Expiry-First Stock",
    description: "Fast counter billing, sell soon-expiring batches first, and print thermal or A4 bills.",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "salesAndReturnsCore",
    label: "Sales History & Easy Returns",
    description: "Find past bills and process partial or full medicine returns.",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "purchasesAndGrn",
    label: "Purchase Orders & Receive Stock (GRN)",
    description: "Order stock from suppliers and add received batches with expiry dates.",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "bakiKhataCreditLedger",
    label: "Customer Credit (Baki Khata)",
    description: "Set customer credit limits, track unpaid balances, and record part payments.",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "multiBranchManagement",
    label: "Multiple Store Branches",
    description: "Create and switch between branches with separate Drug License & GST details.",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "supplierPortalAndGrn",
    label: "Online Supplier Portal",
    description: "Let suppliers view POs, update prices, mark shipments, and track batches online.",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "patientPortalAndRxQueue",
    label: "Customer Portal & Prescription Upload",
    description: "Let customers download bills, upload prescriptions to POS, get refill reminders & request returns.",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "twoWayMessagingInboxes",
    label: "Patient & Supplier Chat Inbox",
    description: "Direct messages between your store, customers, and medicine suppliers.",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "gstAndRegulatoryReports",
    label: "GST Tax Reports (GSTR-1/3B) & Schedule H/H1",
    description: "GST tax breakup by HSN code and Schedule H/H1 controlled medicine register.",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "excelAndCsvExports",
    label: "Excel (.xlsx) & CSV Downloads",
    description: "One-click download of reports in multi-sheet Excel and CSV format.",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "bulkMedicineImport",
    label: "Bulk Medicine Upload (CSV / Excel)",
    description: "Upload many medicines at once with preview and duplicate checks.",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "barcodeAndThermalLabels",
    label: "Barcode Scanner & Sticker Labels",
    description: "USB/Bluetooth barcode scanning and custom sticker label printing.",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "advancedBiAndProfitReports",
    label: "Sales Summary, Net Profit & Unsold Stock",
    description: "12-month sales trends, real profit (after purchase cost) & unsold stock reports.",
    category: "Analytics & Governance",
    recommendedTier: "Growth",
  },
  {
    key: "customDiscountsAndDayEndClose",
    label: "Discount Rules & Day-End Cash Close",
    description: "Special discount offers, manager PIN approval & daily cash box counting.",
    category: "Analytics & Governance",
    recommendedTier: "Growth",
  },
  {
    key: "expenseAndFinancialLedger",
    label: "Shop Expenses & Party Accounts",
    description: "Record shop rent/salary/bills and track customer & supplier account balances.",
    category: "Analytics & Governance",
    recommendedTier: "Growth",
  },
  {
    key: "auditAndBackupCompliance",
    label: "Activity History, Email Alerts & Backups",
    description: "Track who did what, auto low-stock/expiry emails & 1-click database backups.",
    category: "Analytics & Governance",
    recommendedTier: "Enterprise",
  },
];

export const QUOTA_RESOURCE_REGISTRY: QuotaMeta[] = [
  { key: "maxBranches", label: "Store Branches", unit: "branches", description: "Max branches allowed under one store (-1 = Unlimited)" },
  { key: "maxStaffUsers", label: "Staff Accounts", unit: "users", description: "Max active admins, managers, pharmacists & cashiers" },
  { key: "maxMedicines", label: "Medicines in List", unit: "medicines", description: "Max medicines added by the store" },
  { key: "maxMonthlyInvoices", label: "Monthly Bills", unit: "bills/mo", description: "Monthly billing invoice limit" },
  { key: "maxSuppliers", label: "Saved Suppliers", unit: "suppliers", description: "Max suppliers saved in your directory" },
  { key: "maxRxStorageMb", label: "Prescription Files Space", unit: "MB", description: "Total space for uploaded patient prescriptions" },
  { key: "maxCustomers", label: "Saved Customers", unit: "customers", description: "Max saved customer/patient records (-1 = Unlimited)" },
  { key: "maxDiscountSchemes", label: "Discount Offers", unit: "offers", description: "Max active discount rules" },
];

export function buildEmptyFeatureFlags(defaultVal = false): PlanFeatureFlags {
  return {
    posBilling: true, // Core billing always enabled on valid plans
    salesAndReturnsCore: defaultVal,
    bakiKhataCreditLedger: defaultVal,
    purchasesAndGrn: defaultVal,
    multiBranchManagement: defaultVal,
    supplierPortalAndGrn: defaultVal,
    patientPortalAndRxQueue: defaultVal,
    twoWayMessagingInboxes: defaultVal,
    gstAndRegulatoryReports: defaultVal,
    advancedBiAndProfitReports: defaultVal,
    excelAndCsvExports: defaultVal,
    customDiscountsAndDayEndClose: defaultVal,
    bulkMedicineImport: defaultVal,
    barcodeAndThermalLabels: defaultVal,
    expenseAndFinancialLedger: defaultVal,
    auditAndBackupCompliance: defaultVal,
  };
}

export function parseFeaturesJson(raw?: string | null): PlanFeatureFlags {
  const base = buildEmptyFeatureFlags(false);
  if (!raw) return base;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") return base;
    for (const meta of SAAS_FEATURE_REGISTRY) {
      if (typeof parsed[meta.key] === "boolean") {
        base[meta.key] = parsed[meta.key];
      }
    }
    return base;
  } catch {
    return base;
  }
}

export function parseCustomLimitsJson(raw?: string | null): Partial<PlanQuotaLimits> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Partial<PlanQuotaLimits> = {};
    for (const q of QUOTA_RESOURCE_REGISTRY) {
      if (typeof parsed[q.key] === "number" && Number.isFinite(parsed[q.key])) {
        out[q.key] = Math.trunc(parsed[q.key]);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function parseCustomFeaturesJson(raw?: string | null): Partial<PlanFeatureFlags> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Partial<PlanFeatureFlags> = {};
    for (const meta of SAAS_FEATURE_REGISTRY) {
      if (typeof parsed[meta.key] === "boolean") {
        out[meta.key] = parsed[meta.key];
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function formatLimit(val: number): string {
  return val < 0 ? "Unlimited" : val.toLocaleString("en-IN");
}

const GROWTH_FEATURES: PlanFeatureFlags = {
  posBilling: true,
  salesAndReturnsCore: true,
  bakiKhataCreditLedger: true,
  purchasesAndGrn: true,
  multiBranchManagement: true,
  supplierPortalAndGrn: true,
  patientPortalAndRxQueue: true,
  twoWayMessagingInboxes: true,
  gstAndRegulatoryReports: true,
  advancedBiAndProfitReports: true,
  excelAndCsvExports: true,
  customDiscountsAndDayEndClose: true,
  bulkMedicineImport: true,
  barcodeAndThermalLabels: true,
  expenseAndFinancialLedger: true,
  auditAndBackupCompliance: false,
};

const STARTER_FEATURES: PlanFeatureFlags = {
  ...buildEmptyFeatureFlags(false),
  posBilling: true,
  salesAndReturnsCore: true,
  purchasesAndGrn: true,
  bakiKhataCreditLedger: true,
  barcodeAndThermalLabels: false,
};

const ENTERPRISE_FEATURES: PlanFeatureFlags = buildEmptyFeatureFlags(true);

export interface SeedPlanDefinition {
  code: string;
  name: string;
  tagline: string;
  description: string;
  billingCycle: "monthly" | "quarterly" | "yearly" | "lifetime";
  intervalCount: number;
  priceInr: number;
  setupFeeInr: number;
  trialDays: number;
  isPublic: boolean;
  isRecommended: boolean;
  isActive: boolean;
  sortOrder: number;
  maxBranches: number;
  maxStaffUsers: number;
  maxMedicines: number;
  maxMonthlyInvoices: number;
  maxSuppliers: number;
  maxRxStorageMb: number;
  maxCustomers: number;
  maxDiscountSchemes: number;
  features: PlanFeatureFlags;
}

export const DEFAULT_SAAS_PLANS: SeedPlanDefinition[] = [
  {
    code: "FREE_TRIAL",
    name: "14-Day Growth Trial",
    tagline: "Full Growth pharmacy preview for newly onboarded stores",
    description:
      "Auto-activated 14-day trial with Growth features enabled so clinics can test POS, portals, GST, and BI analytics.",
    billingCycle: "monthly",
    intervalCount: 1,
    priceInr: 0,
    setupFeeInr: 0,
    trialDays: 14,
    isPublic: false,
    isRecommended: false,
    isActive: true,
    sortOrder: 0,
    maxBranches: 1,
    maxStaffUsers: 5,
    maxMedicines: 2500,
    maxMonthlyInvoices: 1000,
    maxSuppliers: 50,
    maxRxStorageMb: 250,
    maxCustomers: 1000,
    maxDiscountSchemes: 10,
    features: GROWTH_FEATURES,
  },
  {
    code: "STARTER",
    name: "Starter Clinic",
    tagline: "Single-counter medical stores & neighborhood clinics",
    description:
      "Fast FEFO POS billing, inventory batches, vendor POs/GRN, and customer Baki Khata ledger for single-outlet stores.",
    billingCycle: "monthly",
    intervalCount: 1,
    priceInr: 799,
    setupFeeInr: 0,
    trialDays: 0,
    isPublic: true,
    isRecommended: false,
    isActive: true,
    sortOrder: 10,
    maxBranches: 1,
    maxStaffUsers: 3,
    maxMedicines: 2000,
    maxMonthlyInvoices: 1000,
    maxSuppliers: 25,
    maxRxStorageMb: 250,
    maxCustomers: 2000,
    maxDiscountSchemes: 5,
    features: STARTER_FEATURES,
  },
  {
    code: "GROWTH",
    name: "Growth Pharmacy",
    tagline: "Multi-branch pharmacies with Portals, GST & COGS BI",
    description:
      "Recommended plan unlocking Multi-Branch operations, Customer & Supplier Portals, GSTR-1/3B, Schedule H1, COGS P&L & Excel exports.",
    billingCycle: "monthly",
    intervalCount: 1,
    priceInr: 1999,
    setupFeeInr: 0,
    trialDays: 0,
    isPublic: true,
    isRecommended: true,
    isActive: true,
    sortOrder: 20,
    maxBranches: 3,
    maxStaffUsers: 15,
    maxMedicines: 15000,
    maxMonthlyInvoices: 10000,
    maxSuppliers: 150,
    maxRxStorageMb: 2048,
    maxCustomers: 25000,
    maxDiscountSchemes: 30,
    features: GROWTH_FEATURES,
  },
  {
    code: "ENTERPRISE",
    name: "Enterprise Chain",
    tagline: "Unlimited pharmacy chains with audit & automated backups",
    description:
      "Unlimited branches, staff, medicines & monthly bills with 25 GB prescription storage, full activity logs, auto alerts, and backups.",
    billingCycle: "monthly",
    intervalCount: 1,
    priceInr: 4999,
    setupFeeInr: 0,
    trialDays: 0,
    isPublic: true,
    isRecommended: false,
    isActive: true,
    sortOrder: 30,
    maxBranches: -1,
    maxStaffUsers: -1,
    maxMedicines: -1,
    maxMonthlyInvoices: -1,
    maxSuppliers: -1,
    maxRxStorageMb: 25600,
    maxCustomers: -1,
    maxDiscountSchemes: -1,
    features: ENTERPRISE_FEATURES,
  },
];

/**
 * Idempotently creates any missing default SaaS plans (`FREE_TRIAL`, `STARTER`, `GROWTH`, `ENTERPRISE`)
 * without overwriting custom price/quota edits made by Super Admin.
 */
export async function ensureDefaultPlansSeeded(): Promise<{ createdCodes: string[]; totalPlans: number }> {
  const createdCodes: string[] = [];
  for (const def of DEFAULT_SAAS_PLANS) {
    const existing = await prisma.subscriptionPlan.findUnique({ where: { code: def.code } });
    if (!existing) {
      await prisma.subscriptionPlan.create({
        data: {
          code: def.code,
          name: def.name,
          tagline: def.tagline,
          description: def.description,
          billingCycle: def.billingCycle,
          intervalCount: def.intervalCount,
          priceInr: def.priceInr,
          setupFeeInr: def.setupFeeInr,
          trialDays: def.trialDays,
          isPublic: def.isPublic,
          isRecommended: def.isRecommended,
          isActive: def.isActive,
          sortOrder: def.sortOrder,
          razorpaySyncStatus: def.priceInr > 0 ? "pending" : "not_applicable",
          maxBranches: def.maxBranches,
          maxStaffUsers: def.maxStaffUsers,
          maxMedicines: def.maxMedicines,
          maxMonthlyInvoices: def.maxMonthlyInvoices,
          maxSuppliers: def.maxSuppliers,
          maxRxStorageMb: def.maxRxStorageMb,
          maxCustomers: def.maxCustomers,
          maxDiscountSchemes: def.maxDiscountSchemes,
          featuresJson: JSON.stringify(def.features),
        },
      });
      createdCodes.push(def.code);
    }
  }
  const totalPlans = await prisma.subscriptionPlan.count();
  return { createdCodes, totalPlans };
}

/**
 * Normalizes Monthly, Quarterly, Yearly, or Lifetime plan price into Monthly Recurring Revenue (MRR).
 */
export function normalizeMonthlyMrr(
  priceInr: number,
  billingCycle: string,
  intervalCount = 1
): number {
  const cycle = (billingCycle || "monthly").toLowerCase();
  if (priceInr <= 0 || cycle === "lifetime") return 0;
  if (cycle === "yearly") return priceInr / (12 * Math.max(1, intervalCount));
  if (cycle === "quarterly") {
    const months = intervalCount >= 3 ? intervalCount : Math.max(1, intervalCount) * 3;
    return priceInr / months;
  }
  return priceInr / Math.max(1, intervalCount);
}
