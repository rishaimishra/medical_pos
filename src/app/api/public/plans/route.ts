import { NextResponse, connection } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  QUOTA_RESOURCE_REGISTRY,
  SAAS_FEATURE_REGISTRY,
  parseFeaturesJson,
} from "@/lib/saasFeatures";

/**
 * Public, read-only SaaS Plan & Free Trial catalog for the Home Page (`/api/public/plans`).
 * Returns only non-sensitive marketing/pricing info: active public plans plus active FREE_TRIAL.
 */
export async function GET() {
  await connection();
  try {
    const [platformCfg, dbPlans] = await Promise.all([
      prisma.platformConfig.findFirst({
        orderBy: { id: "asc" },
        select: {
          platformName: true,
          defaultTrialDays: true,
        },
      }),
      prisma.subscriptionPlan.findMany({
        where: {
          planScope: "store",
          isActive: true,
          OR: [{ isPublic: true }, { code: "FREE_TRIAL" }],
        },
        orderBy: [{ sortOrder: "asc" }, { priceInr: "asc" }, { id: "asc" }],
      }),
    ]);

    const defaultTrialDays = Math.max(1, Number(platformCfg?.defaultTrialDays ?? 14));

    const plans = dbPlans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      tagline: p.tagline,
      description: p.description,
      billingCycle: p.billingCycle,
      intervalCount: p.intervalCount,
      priceInr: Number(p.priceInr),
      setupFeeInr: Number(p.setupFeeInr),
      trialDays:
        p.code === "FREE_TRIAL"
          ? Math.max(1, Number(p.trialDays || defaultTrialDays))
          : Number(p.trialDays || 0),
      isPublic: Boolean(p.isPublic),
      isRecommended: Boolean(p.isRecommended),
      isActive: Boolean(p.isActive),
      sortOrder: p.sortOrder,
      limits: {
        maxBranches: p.maxBranches,
        maxStaffUsers: p.maxStaffUsers,
        maxMedicines: p.maxMedicines,
        maxMonthlyInvoices: p.maxMonthlyInvoices,
        maxSuppliers: p.maxSuppliers,
        maxRxStorageMb: p.maxRxStorageMb,
        maxCustomers: p.maxCustomers,
        maxDiscountSchemes: p.maxDiscountSchemes,
      },
      features: parseFeaturesJson(p.featuresJson),
    }));

    return NextResponse.json({
      success: true,
      platformName: platformCfg?.platformName || "Medical POS & Pharmacy Suite",
      defaultTrialDays,
      plans,
      featureRegistry: SAAS_FEATURE_REGISTRY,
      quotaRegistry: QUOTA_RESOURCE_REGISTRY,
    });
  } catch (err: unknown) {
    console.error("[GET /api/public/plans Error]:", err);
    const message = err instanceof Error ? err.message : "Failed to load public plans";
    return NextResponse.json(
      { success: false, message },
      { status: 500 }
    );
  }
}
