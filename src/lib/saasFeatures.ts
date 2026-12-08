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
  simpleSummary: string;
  example: string;
  whereToFind: string;
  category: "Core POS & Stock" | "Portals & Messaging" | "Compliance & Exports" | "Analytics & Governance";
  recommendedTier: "Starter" | "Growth" | "Enterprise";
}

export interface QuotaMeta {
  key: QuotaResourceKey;
  label: string;
  shortLabel?: string;
  unit: string;
  description: string;
  example?: string;
}

export const SAAS_FEATURE_REGISTRY: FeatureMeta[] = [
  {
    key: "posBilling",
    label: "Counter Billing & Expiry-First Stock",
    description: "Fast counter billing, sell soon-expiring batches first, and print 58mm/80mm thermal or A4 bills.",
    simpleSummary:
      "Helps your billing counter work super fast. When you pick a medicine (by full packs or loose tablets), the software automatically sells the batch expiring soonest first so old stock doesn't waste, and lets you print A4, 80mm, or 58mm thermal bills.",
    example:
      "Suppose you have 2 boxes of Paracetamol 500mg — Batch A expires in May and Batch B expires in December. At checkout, the billing screen automatically picks Batch A first so it finishes before expiring.",
    whereToFind: "Store Panel -> Billing Counter (POS)",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "salesAndReturnsCore",
    label: "Sales History & Easy Returns",
    description: "Find past bills and process partial or full medicine returns.",
    simpleSummary:
      "Keeps a full searchable history of past customer bills. If a patient brings back unopened medicines, you can quickly find their invoice, refund just the returned quantity (or whole bill), and choose whether to put good items back into shelf stock or mark them damaged.",
    example:
      "A patient bought 3 items two days ago and returns 1 unopened syrup bottle worth ₹140. Search their invoice in Sales & Bills, process a partial return for that 1 syrup, and choose 'Restock' to add it back to inventory.",
    whereToFind: "Store Panel -> Sales & Bills, and Medicine Returns",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "purchasesAndGrn",
    label: "Purchase Orders & Receive Stock (GRN)",
    description: "Order stock from suppliers and record delivered batches, expiry dates & free bonus qty.",
    simpleSummary:
      "Lets you create purchase orders for medicine distributors and record incoming stock deliveries (GRN = Goods Received Note). Enter each medicine's batch number, expiry date, MRP, purchase rate, and free bonus quantity so stock counts stay accurate.",
    example:
      "Your wholesaler delivers 50 strips of Amoxicillin plus 5 free bonus strips. Record the delivery once in Purchase Orders / Receive Stock (GRN)—your stock goes up by 55 strips with exact batch expiry tracking.",
    whereToFind: "Store Panel -> Purchase Orders -> Receive Stock (GRN), and Suppliers",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "bakiKhataCreditLedger",
    label: "Customer Credit (Baki Khata)",
    description: "Set customer credit limits, track unpaid balances, and record part payments.",
    simpleSummary:
      "Digital credit notebook ('Udhaar / Baki Khata') for regular trusted patients. Allow full or split credit billing at the counter, set a maximum credit limit per customer, see running unpaid balances, and record partial payments anytime.",
    example:
      "A regular patient buys ₹1,200 of monthly medicines, pays ₹500 cash today, and keeps ₹700 on credit. Their Baki Khata shows ₹700 due until they settle it next visit.",
    whereToFind: "Store Panel -> Customers & Patients (and Credit pay mode in Billing Counter)",
    category: "Core POS & Stock",
    recommendedTier: "Starter",
  },
  {
    key: "multiBranchManagement",
    label: "Multiple Store Branches",
    description: "Create and switch between branches with separate Drug License & GST details.",
    simpleSummary:
      "Manage two or more pharmacy branches under one owner account. Each branch can keep its own Drug License number, GST number, address printed on bills, separate stock batches, and assigned branch staff.",
    example:
      "You operate both 'City Main Pharmacy' and 'Hospital Gate Branch'. Switch between shops from one account, keep stock separate per branch, and print each branch's own GST & Drug License on its bills.",
    whereToFind: "Store Panel -> Store Branches (or Store Settings -> Store Branches)",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "supplierPortalAndGrn",
    label: "Online Supplier Portal",
    description: "Let suppliers view POs, quote rates, mark dispatches, and check supplied batches online.",
    simpleSummary:
      "Gives your medicine distributors their own separate login portal. Suppliers can view purchase orders you send them, submit updated item rates & MRP, mark orders as dispatched with invoice numbers, and view batches they supplied.",
    example:
      "You create a purchase order at night for 40 medicines. Next morning your wholesaler opens their Supplier Portal, confirms rates, and marks the shipment 'Dispatched' with the invoice number.",
    whereToFind: "Home Page -> Supplier Portal, and Store Panel -> Purchase Orders / Suppliers",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "patientPortalAndRxQueue",
    label: "Customer Portal & Prescription Upload",
    description: "Let customers upload prescriptions to POS, download bills, get refill reminders & request returns.",
    simpleSummary:
      "Gives patients their own online dashboard where they can upload doctor prescriptions directly to your POS counter, view and print past order invoices, track monthly medicine refills, and submit return requests.",
    example:
      "A customer clicks a photo of a doctor's prescription from home and uploads it. Your staff sees it directly inside the POS Billing Counter prescriptions queue and prepares the bill in minutes.",
    whereToFind: "Home Page -> Patient Portal, and Store Panel -> Billing Counter (POS) -> Prescriptions",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "twoWayMessagingInboxes",
    label: "Patient & Supplier Chat Inbox",
    description: "Direct messages inside your store panel with registered customers and suppliers.",
    simpleSummary:
      "A built-in chat inbox inside your store panel so your pharmacy staff can reply to customer medicine questions and supplier order messages in one organized place—without mixing shop chats into personal phones.",
    example:
      "A patient sends a message asking if their prescribed medicine is available, or a supplier writes about a delayed delivery. Your team replies directly from Messages in the Store Panel.",
    whereToFind: "Store Panel -> Messages (plus Patient & Supplier Portals)",
    category: "Portals & Messaging",
    recommendedTier: "Growth",
  },
  {
    key: "gstAndRegulatoryReports",
    label: "GST Tax Reports (GSTR-1/3B) & Schedule H/H1",
    description: "GST tax summary by slab & HSN code, plus Schedule H/H1 controlled medicine register.",
    simpleSummary:
      "Automatically prepares tax and drug-safety registers from your daily bills. Shows CGST/SGST totals grouped by tax percentage & HSN medicine code for GSTR-1/3B tax filing, plus keeps the Schedule H, H1, and X register with doctor & patient details.",
    example:
      "At month-end, open Reports & Profit to hand ready 5%/12%/18% GST tax summaries to your CA, or check/export the Schedule H1 antibiotic log if a Drug Inspector visits.",
    whereToFind: "Store Panel -> Reports & Profit (GST & Schedule Drugs Tabs)",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "excelAndCsvExports",
    label: "Excel (.xlsx) & CSV Downloads",
    description: "One-click download of reports in Excel (.xlsx) & CSV, plus CSV exports of lists & ledgers.",
    simpleSummary:
      "Export key reports (Sales Summary, GST Reports, Schedule Drugs, and Unsold Stock) as multi-sheet Excel (.xlsx) or CSV files, and download your Medicines list (with pack & loose stock), Sales, Customers, Suppliers, Adjustments, and Accounts Ledger as CSV in one click.",
    example:
      "Need to send last month's GST summary or full medicines stock sheet to your accountant? Click Export Excel or Export CSV once and share the ready file immediately.",
    whereToFind: "Export buttons in Reports & Profit, Medicines List, Sales & Bills, Customers, Suppliers & Accounts",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "bulkMedicineImport",
    label: "Bulk Medicine Upload (CSV)",
    description: "Upload many medicines at once using a CSV file with preview, stock counts & duplicate checks.",
    simpleSummary:
      "Instead of typing medicines one by one, prepare your list in Excel (or use our Sample CSV template), save it as a .csv file, and upload hundreds of medicines—including packs & loose tablet stock—in one go with live preview and duplicate checks.",
    example:
      "Starting with 1,500 medicines? Enter brand name, pack unit (10 tabs/strip), and opening stock like '10 packs + 5 loose tablets' in the Sample CSV, preview for mistakes, and import all at once.",
    whereToFind: "Store Panel -> Medicines List -> Import CSV (with Sample CSV template)",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "barcodeAndThermalLabels",
    label: "Barcode Scanner & Sticker Labels",
    description: "Hardware barcode lookup in POS and custom barcode sticker printing for bottles & strips.",
    simpleSummary:
      "Speed up checkout with a USB/Bluetooth barcode scanner, and print adhesive Code 128 barcode stickers (showing Medicine Name, Batch No, Expiry Date, MRP & Store Name in 50x25mm, 38x25mm, or 24-sheet sizes) for boxes or bottles without barcodes.",
    example:
      "Print custom MRP & expiry barcode labels from the POS screen for loose syrup bottles or repackaged strips; at billing time, just scan the sticker to pull up that exact batch immediately.",
    whereToFind: "Store Panel -> Billing Counter (POS) -> Barcode Scan & Print Barcode Labels",
    category: "Compliance & Exports",
    recommendedTier: "Growth",
  },
  {
    key: "advancedBiAndProfitReports",
    label: "Sales Summary, Net Profit & Unsold Stock",
    description: "12-month sales trends, real net profit (after purchase cost) & unsold slow-moving stock reports.",
    simpleSummary:
      "Shows clear business health numbers: your real net profit (subtracting medicine purchase costs, returns, discounts, and expenses), 12-month sales & growth charts, and a list of slow or dead stock sitting unsold.",
    example:
      "Your counter collected ₹2,50,000 this month—this report shows how much real net profit remained after medicine purchase costs & shop expenses, and highlights batches unsold for 90+ days before they expire.",
    whereToFind: "Store Panel -> Reports & Profit",
    category: "Analytics & Governance",
    recommendedTier: "Growth",
  },
  {
    key: "customDiscountsAndDayEndClose",
    label: "Discount Rules & Day-End Cash Close",
    description: "Special discount offers, manager password approval & daily cash box closing.",
    simpleSummary:
      "Create reusable shop discount offers (like Senior Citizen % off or festival deals), protect custom high cashier discounts with a Manager Username & Password check, and tally cash box notes against expected Cash/UPI/Card sales each night.",
    example:
      "Create a 10% Senior Citizen discount offer, require a Manager login password if a cashier tries giving more than their 10% limit on a custom bill, and close the daily cash register every night.",
    whereToFind: "Store Panel -> Discount Rules, and Accounts & Day Close -> Day Close Tab",
    category: "Analytics & Governance",
    recommendedTier: "Growth",
  },
  {
    key: "expenseAndFinancialLedger",
    label: "Shop Expenses & Party Accounts",
    description: "Record shop rent/salary/bills and track customer & supplier account balances.",
    simpleSummary:
      "Keep all shop money in one place: log everyday expenses (rent, staff salary, electricity, misc bills) alongside a complete debit/credit ledger tracking payments received and balances owed to suppliers.",
    example:
      "Record ₹15,000 shop rent and ₹4,500 electricity bill under Expenses, then filter the financial ledger by supplier or payment type to see net cash flow anytime.",
    whereToFind: "Store Panel -> Accounts & Day Close (Ledger & Expenses Tabs)",
    category: "Analytics & Governance",
    recommendedTier: "Growth",
  },
  {
    key: "auditAndBackupCompliance",
    label: "Activity History, Email Alerts & Backups",
    description: "Staff activity log, daily low-stock/expiry alert emails & 1-click backup/restore.",
    simpleSummary:
      "Protects your store data and staff accountability: keeps an Activity History log of staff actions (stock edits, manager discount overrides, backups, logins), sends daily low-stock & near-expiry alert emails to your store email, and lets you download or restore database backups.",
    example:
      "Want to check who changed a stock count yesterday or gave an override discount? Open Activity History in Store Settings—and export a 1-click JSON backup before closing for safety.",
    whereToFind: "Store Panel -> Store Settings (Staff Access & Activity History, and Backup & Restore Tabs)",
    category: "Analytics & Governance",
    recommendedTier: "Enterprise",
  },
];

export const QUOTA_RESOURCE_REGISTRY: QuotaMeta[] = [
  {
    key: "maxBranches",
    label: "Store Branches",
    shortLabel: "Branches",
    unit: "branches",
    description: "Max shop branches allowed under one store account (-1 = Unlimited)",
    example: "Limit 3 lets you run 1 main pharmacy plus 2 additional branch outlets from one owner login.",
  },
  {
    key: "maxStaffUsers",
    label: "Staff Accounts",
    shortLabel: "Staff Users",
    unit: "users",
    description: "Max active staff accounts (Admins, Pharmacists, Cashiers & Accountants)",
    example: "Limit 5 lets 5 active staff logins work at once (e.g., 1 Owner, 2 Pharmacists, 2 Counter Cashiers). Inactive users don't count.",
  },
  {
    key: "maxMedicines",
    label: "Medicines in List",
    shortLabel: "Medicines",
    unit: "medicines",
    description: "Max unique medicine items in your catalog (stock batches & packs are unlimited)",
    example: "2,000 medicines lets you add 2,000 different medicine names/brands; each medicine can hold unlimited expiry batches and tablets.",
  },
  {
    key: "maxMonthlyInvoices",
    label: "Monthly Bills",
    shortLabel: "Bills / Mo",
    unit: "bills/mo",
    description: "Maximum customer sales bills created per calendar month",
    example: "1,000 bills/mo comfortably handles around 30–35 billed customers every single day of the month.",
  },
  {
    key: "maxSuppliers",
    label: "Saved Suppliers",
    shortLabel: "Suppliers",
    unit: "suppliers",
    description: "Max medicine wholesalers / suppliers saved in your directory",
    example: "25 suppliers lets you track 25 different distributors for Purchase Orders and payments.",
  },
  {
    key: "maxRxStorageMb",
    label: "Prescription Files Space",
    shortLabel: "Rx Storage",
    unit: "MB",
    description: "Cloud storage space for uploaded customer prescriptions & attachment files",
    example: "2,048 MB (2 GB) holds thousands of customer prescription photos and PDF files safely.",
  },
  {
    key: "maxCustomers",
    label: "Saved Customers",
    shortLabel: "Customers",
    unit: "customers",
    description: "Max saved patient profiles (-1 = Unlimited; quick walk-in cash bills don't use slots)",
    example: "2,000 customers lets you save phone numbers, Baki Khata & refill reminders for 2,000 regular patients.",
  },
  {
    key: "maxDiscountSchemes",
    label: "Discount Offers",
    shortLabel: "Discounts",
    unit: "offers",
    description: "Max active discount offers running in your store at the same time",
    example: "5 offers lets you keep 5 active offers live at once (such as Senior Citizen 10%, Chronic Care 5%, etc.). Inactive offers don't count.",
  },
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
          planScope: "store",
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
