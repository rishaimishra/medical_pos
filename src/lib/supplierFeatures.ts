import { prisma } from "./prisma";

/**
 * Supplier Panel 3-Tier SaaS Feature Registry, Quota Limits & Plan Blueprint
 * Uses simple, everyday wording and real distributor examples matching FeatureInfoModal.
 */

export type SupplierFeatureKey =
  | "supplierPoFulfillment"
  | "supplierDispatchTracking"
  | "supplierStoreChat"
  | "supplierSuppliedBatchesBasic"
  | "supplierMultiStoreHub"
  | "supplierReceivablesLedger"
  | "supplierPaymentReminders"
  | "supplierStatementAndSlipExport"
  | "supplierPreDispatchBatchEntry"
  | "supplierCatalogAndSchemes"
  | "supplierTeamRoles"
  | "supplierDirectoryAndRfqs"
  | "supplierNearExpiryAlerts"
  | "supplierReturnsAndCreditNotes"
  | "supplierCustomRolesAndAudit"
  | "supplierAnalyticsAndTallyExports";

export type SupplierQuotaResourceKey =
  | "maxConnectedStores"
  | "maxSupplierStaff"
  | "maxCatalogSkus"
  | "maxMonthlyOrders"
  | "maxActiveSchemes";

export type SupplierPlanFeatureFlags = Record<SupplierFeatureKey, boolean>;
export type SupplierPlanQuotaLimits = Record<SupplierQuotaResourceKey, number>;

export type SupplierFeatureCategory =
  | "Basic Orders"
  | "Money & Payments"
  | "Fast Delivery & Offers"
  | "Expiry & Returns"
  | "Team & Reports";

export interface SupplierFeatureMeta {
  key: SupplierFeatureKey;
  label: string;
  description: string;
  simpleSummary: string;
  example: string;
  whereToFind: string;
  category: SupplierFeatureCategory;
  recommendedTier: "Free" | "Basic" | "Premium";
}

export interface SupplierQuotaMeta {
  key: SupplierQuotaResourceKey;
  label: string;
  shortLabel?: string;
  unit: string;
  description: string;
  example?: string;
}

export const SUPPLIER_FEATURE_REGISTRY: SupplierFeatureMeta[] = [
  {
    key: "supplierPoFulfillment",
    label: "See New Orders & Send Your Prices",
    description: "View medicine orders from pharmacy stores and send your rate and MRP before confirmation.",
    simpleSummary:
      "See new medicine orders sent by pharmacy shops right away, and enter your wholesale rate and MRP before the shop confirms the order.",
    example:
      "Modern Pharmacy sends an order at night for 50 strips of Paracetamol and 20 syrups. Next morning you open Purchase Orders, enter your prices, and send your quote back in seconds.",
    whereToFind: "Supplier Panel -> Purchase Orders",
    category: "Basic Orders",
    recommendedTier: "Free",
  },
  {
    key: "supplierDispatchTracking",
    label: "Update Delivery Status",
    description: "Mark confirmed orders as shipped and attach your bill or challan number.",
    simpleSummary:
      "Let pharmacy shops know as soon as their medicines leave your godown. Mark the order as Shipped and add your challan or bill number.",
    example:
      "You pack the boxes and hand them to your delivery van. Enter challan number CHL-882 and click Mark Shipped so the pharmacy knows stock is on the way.",
    whereToFind: "Supplier Panel -> Dispatches",
    category: "Basic Orders",
    recommendedTier: "Free",
  },
  {
    key: "supplierStoreChat",
    label: "Direct Chat with Pharmacy",
    description: "Message connected pharmacy shops directly inside the portal.",
    simpleSummary:
      "Talk directly with the pharmacy buyer inside the app about stock availability, substitute brands, or delivery timing—without losing orders in personal WhatsApp chats.",
    example:
      "If one brand is out of stock today, message the store right inside the app to ask if they want an alternate brand with the same salt.",
    whereToFind: "Supplier Panel -> Messages",
    category: "Basic Orders",
    recommendedTier: "Free",
  },
  {
    key: "supplierSuppliedBatchesBasic",
    label: "View Supplied Batches",
    description: "Check batches you supplied and remaining stock at connected shops.",
    simpleSummary:
      "See the medicine batches you already supplied to pharmacies, including batch numbers, expiry dates, and how much stock is left.",
    example:
      "Check how many strips of Amoxicillin Batch AMX-204 are still sitting at City Medical Store before calling them for a repeat order.",
    whereToFind: "Supplier Panel -> Supplied Batches",
    category: "Basic Orders",
    recommendedTier: "Free",
  },
  {
    key: "supplierMultiStoreHub",
    label: "All Pharmacies in One Login",
    description: "Manage orders, dispatches, and accounts across multiple pharmacy shops together.",
    simpleSummary:
      "Use one single login to handle orders, deliveries, and payment tracking for 20 or unlimited pharmacy stores together instead of separate logins.",
    example:
      "You supply 18 pharmacies using Medical POS. Switch between any pharmacy or view all their orders in one screen right from your dashboard.",
    whereToFind: "Supplier Panel -> Dashboard & Store Switcher",
    category: "Fast Delivery & Offers",
    recommendedTier: "Basic",
  },
  {
    key: "supplierReceivablesLedger",
    label: "Money Due Tracker (Digital Khata)",
    description: "See pending balances, received payments, and overdue bills per pharmacy.",
    simpleSummary:
      "Keep a clear digital Khata of every pharmacy you supply. Instantly see total bills, payments received, balance still due, and how many days a bill has been pending.",
    example:
      "Green Pharmacy bought ₹45,000 of stock and paid ₹30,000. Your Digital Khata clearly shows ₹15,000 pending and flags any bill older than your 30-day credit period.",
    whereToFind: "Supplier Panel -> Money & Khata",
    category: "Money & Payments",
    recommendedTier: "Basic",
  },
  {
    key: "supplierPaymentReminders",
    label: "1-Click Payment Reminders",
    description: "Send polite payment due reminders to pharmacy inbox and email.",
    simpleSummary:
      "Remind pharmacies about overdue bills in one click. The app sends a neat reminder message and email with the unpaid amount so you spend less time making follow-up phone calls.",
    example:
      "City Pharmacy has ₹12,000 pending past 30 days. Click Send Reminder once to notify the store owner cleanly in their inbox and email.",
    whereToFind: "Supplier Panel -> Money & Khata -> Send Reminder",
    category: "Money & Payments",
    recommendedTier: "Basic",
  },
  {
    key: "supplierStatementAndSlipExport",
    label: "Account Statements & Delivery Slips",
    description: "Print delivery packing slips and download CSV/Excel/PDF statements.",
    simpleSummary:
      "Download a clean account statement (CSV or printable PDF) for any pharmacy anytime, and print neat delivery packing slips to send with your delivery staff.",
    example:
      "At month-end, a pharmacy asks for their bill and payment summary. Download their clean statement in one click and share it immediately.",
    whereToFind: "Supplier Panel -> Money & Khata & Dispatches",
    category: "Money & Payments",
    recommendedTier: "Basic",
  },
  {
    key: "supplierPreDispatchBatchEntry",
    label: "Send Batch, Expiry & Bonus Early",
    description: "Enter batch numbers, expiry dates, and free bonus quantities when shipping.",
    simpleSummary:
      "Enter each medicine's batch number, expiry date, manufacturing date, and free bonus strips (like 10+1 free) when packing—so the pharmacy receives stock in 1 click without re-typing.",
    example:
      "You dispatch 100 strips of Azithromycin plus 10 free bonus strips. Fill in Batch AZ-99, Exp 08/2028, Bonus 10 once; the pharmacy's Receive Stock (GRN) screen fills in automatically.",
    whereToFind: "Supplier Panel -> Purchase Orders / Dispatches -> Dispatch Screen",
    category: "Fast Delivery & Offers",
    recommendedTier: "Basic",
  },
  {
    key: "supplierCatalogAndSchemes",
    label: "Your Medicine Price List & Offer Deals",
    description: "Upload your medicine rate list and highlight bonus schemes like 10+1 free.",
    simpleSummary:
      "Save your full list of medicines with wholesale rates and MRP, and turn on special offer deals (like Buy 10, Get 1 Free) so connected pharmacies see your offers while ordering.",
    example:
      "Turn on a 'Buy 10, Get 1 Free' offer on Dolo 650 in your Price List. Pharmacies creating a Purchase Order see your deal right away and order larger quantities.",
    whereToFind: "Supplier Panel -> My Price List & Offers",
    category: "Fast Delivery & Offers",
    recommendedTier: "Basic",
  },
  {
    key: "supplierTeamRoles",
    label: "Separate Logins for Your Staff",
    description: "Give separate logins to salesmen, packing staff, and accountants.",
    simpleSummary:
      "Create separate staff logins with ready-made roles—Owner, Sales Staff, Packing/Delivery Staff, and Accountant—so each worker only sees what they need for their job.",
    example:
      "Your delivery boy logs in only to check packing lists and mark orders Shipped, while your accountant checks Money & Khata without changing medicine rates.",
    whereToFind: "Supplier Panel -> Team & Roles",
    category: "Team & Reports",
    recommendedTier: "Basic",
  },
  {
    key: "supplierDirectoryAndRfqs",
    label: "Get Found by New Pharmacies (Verified Badge)",
    description: "Appear in pharmacy supplier search with a Verified badge and receive price requests.",
    simpleSummary:
      "Show your company in the Verified Supplier Directory when pharmacies search by city or medicine, and receive direct Price Requests from shops looking for stock.",
    example:
      "A newly opened pharmacy in your city searches for cardiac medicine distributors. They see your Verified badge, send a Price Request for 200 units, and convert your quote into a PO.",
    whereToFind: "Supplier Panel -> New Pharmacy Leads",
    category: "Fast Delivery & Offers",
    recommendedTier: "Premium",
  },
  {
    key: "supplierNearExpiryAlerts",
    label: "Early Expiry Warnings",
    description: "Spot supplied batches expiring within 30, 60, or 90 days at pharmacies.",
    simpleSummary:
      "Get an early warning showing which batches you supplied are going to expire at pharmacy shops in the next 30, 60, or 90 days—so you can swap or settle them before disputes happen.",
    example:
      "See ₹18,000 worth of cough syrup expiring in 60 days at one slow-moving pharmacy and arrange an early stock swap or clearance deal.",
    whereToFind: "Supplier Panel -> Expiry Alerts",
    category: "Expiry & Returns",
    recommendedTier: "Premium",
  },
  {
    key: "supplierReturnsAndCreditNotes",
    label: "Return Requests & Auto Khata Adjustment",
    description: "Approve damaged or expired medicine returns and issue credit notes to balance dues.",
    simpleSummary:
      "Review expired or damaged stock return requests sent by pharmacies. When you approve a return, the system issues a Return Credit Note and automatically lowers the pharmacy's due balance.",
    example:
      "A pharmacy sends a return request for ₹2,400 of damaged strips. Approve the claim once—their stock updates and ₹2,400 is deducted from both your Khata and their Payable ledger automatically.",
    whereToFind: "Supplier Panel -> Returns & Credits",
    category: "Expiry & Returns",
    recommendedTier: "Premium",
  },
  {
    key: "supplierCustomRolesAndAudit",
    label: "Custom Staff Roles & Activity History",
    description: "Create your own custom role names and view a full log of all staff actions.",
    simpleSummary:
      "Build your own custom role names with exact permissions and check a complete Activity History showing which staff member changed a price, sent a dispatch, or edited a catalog item.",
    example:
      "Create a custom role named 'Senior Sales Manager' with access to Quotes and Offers only, and check the Activity History anytime to verify who updated an order.",
    whereToFind: "Supplier Panel -> Team & Roles -> Custom Roles & Activity History",
    category: "Team & Reports",
    recommendedTier: "Premium",
  },
  {
    key: "supplierAnalyticsAndTallyExports",
    label: "Top Buyers Report & GST / Excel Downloads",
    description: "See top-buying pharmacies, fastest-moving medicines, and GST/Tally-ready downloads.",
    simpleSummary:
      "See clear charts of your top-buying pharmacies, best-selling medicines, and average dispatch speed, plus download clean Excel and GST/Tally-ready sheets for your accountant.",
    example:
      "At month-end, check which 5 medicines brought 60% of your sales and download a ready B2B GST sales Excel sheet for your CA in one click.",
    whereToFind: "Supplier Panel -> Sales Reports",
    category: "Team & Reports",
    recommendedTier: "Premium",
  },
];

export const SUPPLIER_QUOTA_REGISTRY: SupplierQuotaMeta[] = [
  {
    key: "maxConnectedStores",
    label: "Connected Pharmacies",
    shortLabel: "Pharmacies",
    unit: "stores",
    description: "Maximum pharmacy shops linked to your distributor login (-1 = Unlimited)",
    example: "Limit 20 lets you receive orders and manage Khata for 20 different pharmacy stores from one login.",
  },
  {
    key: "maxSupplierStaff",
    label: "Staff Logins",
    shortLabel: "Staff",
    unit: "users",
    description: "Maximum active team logins (Owner, Sales, Delivery, Accountant)",
    example: "Limit 3 lets 1 owner + 2 staff members log in separately at the same time.",
  },
  {
    key: "maxCatalogSkus",
    label: "Medicines in Price List",
    shortLabel: "Price List",
    unit: "items",
    description: "Maximum medicines saved in your wholesale rate card (-1 = Unlimited)",
    example: "Limit 1,000 lets you publish rates and stock status for 1,000 different medicines to connected pharmacies.",
  },
  {
    key: "maxMonthlyOrders",
    label: "Monthly Orders Handled",
    shortLabel: "Orders / Mo",
    unit: "orders/mo",
    description: "Maximum Purchase Orders handled per calendar month (-1 = Unlimited)",
    example: "500 orders/mo comfortably covers 15–18 pharmacy orders every single day.",
  },
  {
    key: "maxActiveSchemes",
    label: "Active Offer Deals",
    shortLabel: "Offers",
    unit: "offers",
    description: "Maximum bonus schemes (like 10+1 free) active at the same time",
    example: "Limit 5 lets you run 5 active bonus deals simultaneously across your price list.",
  },
];

export function buildEmptySupplierFeatureFlags(defaultVal = false): SupplierPlanFeatureFlags {
  return {
    supplierPoFulfillment: true, // Always included so basic order work never stalls
    supplierDispatchTracking: true,
    supplierStoreChat: true,
    supplierSuppliedBatchesBasic: true,
    supplierMultiStoreHub: defaultVal,
    supplierReceivablesLedger: defaultVal,
    supplierPaymentReminders: defaultVal,
    supplierStatementAndSlipExport: defaultVal,
    supplierPreDispatchBatchEntry: defaultVal,
    supplierCatalogAndSchemes: defaultVal,
    supplierTeamRoles: defaultVal,
    supplierDirectoryAndRfqs: defaultVal,
    supplierNearExpiryAlerts: defaultVal,
    supplierReturnsAndCreditNotes: defaultVal,
    supplierCustomRolesAndAudit: defaultVal,
    supplierAnalyticsAndTallyExports: defaultVal,
  };
}

export function parseSupplierFeaturesJson(raw?: string | null): SupplierPlanFeatureFlags {
  const base = buildEmptySupplierFeatureFlags(false);
  if (!raw) return base;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") return base;
    for (const meta of SUPPLIER_FEATURE_REGISTRY) {
      if (typeof parsed[meta.key] === "boolean") {
        base[meta.key] = parsed[meta.key];
      }
    }
    return base;
  } catch {
    return base;
  }
}

export function parseSupplierCustomLimitsJson(raw?: string | null): Partial<SupplierPlanQuotaLimits> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Partial<SupplierPlanQuotaLimits> = {};
    for (const q of SUPPLIER_QUOTA_REGISTRY) {
      if (typeof parsed[q.key] === "number" && Number.isFinite(parsed[q.key])) {
        out[q.key] = Math.trunc(parsed[q.key]);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function parseSupplierCustomFeaturesJson(raw?: string | null): Partial<SupplierPlanFeatureFlags> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Partial<SupplierPlanFeatureFlags> = {};
    for (const meta of SUPPLIER_FEATURE_REGISTRY) {
      if (typeof parsed[meta.key] === "boolean") {
        out[meta.key] = parsed[meta.key];
      }
    }
    return out;
  } catch {
    return {};
  }
}

const SUPPLIER_FREE_FEATURES: SupplierPlanFeatureFlags = buildEmptySupplierFeatureFlags(false);

const SUPPLIER_BASIC_FEATURES: SupplierPlanFeatureFlags = {
  ...buildEmptySupplierFeatureFlags(false),
  supplierMultiStoreHub: true,
  supplierReceivablesLedger: true,
  supplierPaymentReminders: true,
  supplierStatementAndSlipExport: true,
  supplierPreDispatchBatchEntry: true,
  supplierCatalogAndSchemes: true,
  supplierTeamRoles: true,
};

const SUPPLIER_PREMIUM_FEATURES: SupplierPlanFeatureFlags = buildEmptySupplierFeatureFlags(true);

export interface SeedSupplierPlanDefinition {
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
  maxConnectedStores: number;
  maxSupplierStaff: number;
  maxCatalogSkus: number;
  maxMonthlyOrders: number;
  maxActiveSchemes: number;
  features: SupplierPlanFeatureFlags;
}

export const DEFAULT_SUPPLIER_PLANS: SeedSupplierPlanDefinition[] = [
  {
    code: "SUPPLIER_FREE",
    name: "Free Distributor",
    tagline: "Receive orders, quote rates & update shipping for invited pharmacies",
    description:
      "Start receiving Purchase Orders, sending prices, marking dispatches, and chatting with up to 2 pharmacies at ₹0.",
    billingCycle: "monthly",
    intervalCount: 1,
    priceInr: 0,
    setupFeeInr: 0,
    trialDays: 0,
    isPublic: true,
    isRecommended: false,
    isActive: true,
    sortOrder: 110,
    maxConnectedStores: 2,
    maxSupplierStaff: 1,
    maxCatalogSkus: 0,
    maxMonthlyOrders: 50,
    maxActiveSchemes: 0,
    features: SUPPLIER_FREE_FEATURES,
  },
  {
    code: "SUPPLIER_BASIC",
    name: "Basic Distributor",
    tagline: "Multi-pharmacy hub, Digital Khata, Batch dispatch & Price List",
    description:
      "Manage up to 20 pharmacies in one login, track pending dues & reminders, send Batch/Expiry before delivery, publish 10+1 offers & add 3 staff.",
    billingCycle: "monthly",
    intervalCount: 1,
    priceInr: 499,
    setupFeeInr: 0,
    trialDays: 0,
    isPublic: true,
    isRecommended: true,
    isActive: true,
    sortOrder: 120,
    maxConnectedStores: 20,
    maxSupplierStaff: 3,
    maxCatalogSkus: 1000,
    maxMonthlyOrders: 500,
    maxActiveSchemes: 5,
    features: SUPPLIER_BASIC_FEATURES,
  },
  {
    code: "SUPPLIER_PREMIUM",
    name: "Premium Stockist",
    tagline: "Unlimited pharmacies, Verified Leads, Expiry Alerts, Return Credits & Reports",
    description:
      "Unlimited pharmacies, staff & custom roles, Verified Distributor listing for new pharmacy leads, early expiry alerts, return credits & GST/Excel reports.",
    billingCycle: "monthly",
    intervalCount: 1,
    priceInr: 999,
    setupFeeInr: 0,
    trialDays: 0,
    isPublic: true,
    isRecommended: false,
    isActive: true,
    sortOrder: 130,
    maxConnectedStores: -1,
    maxSupplierStaff: -1,
    maxCatalogSkus: -1,
    maxMonthlyOrders: -1,
    maxActiveSchemes: -1,
    features: SUPPLIER_PREMIUM_FEATURES,
  },
];

/**
 * Idempotently creates missing default 3-tier Supplier SaaS plans (`SUPPLIER_FREE`, `SUPPLIER_BASIC`, `SUPPLIER_PREMIUM`)
 * without overwriting custom prices or limits edited by Super Admin.
 */
export async function ensureDefaultSupplierPlansSeeded(): Promise<{
  createdCodes: string[];
  totalSupplierPlans: number;
}> {
  const createdCodes: string[] = [];
  for (const def of DEFAULT_SUPPLIER_PLANS) {
    const existing = await prisma.subscriptionPlan.findUnique({ where: { code: def.code } });
    if (!existing) {
      await prisma.subscriptionPlan.create({
        data: {
          planScope: "supplier",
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
          maxConnectedStores: def.maxConnectedStores,
          maxSupplierStaff: def.maxSupplierStaff,
          maxCatalogSkus: def.maxCatalogSkus,
          maxMonthlyOrders: def.maxMonthlyOrders,
          maxActiveSchemes: def.maxActiveSchemes,
          featuresJson: JSON.stringify(def.features),
        },
      });
      createdCodes.push(def.code);
    }
  }
  const totalSupplierPlans = await prisma.subscriptionPlan.count({ where: { planScope: "supplier" } });
  return { createdCodes, totalSupplierPlans };
}
