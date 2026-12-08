/**
 * CLI Script to sync both Pharmacy Store & Distributor (Supplier) Plans with Razorpay.
 * Loads `.env` before dynamically importing app modules so encryption keys match the Next.js server.
 * Usage:
 *   npm run sync:razorpay
 *   npx tsx --env-file=.env scripts/sync-razorpay-plans.ts [--force-resync] [--keep-db-keys]
 */

import fs from "fs";
import path from "path";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath) && typeof (process as any).loadEnvFile === "function") {
  (process as any).loadEnvFile(envPath);
}

async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { encryptPlatformSecret, maskSecretLast4 } = await import("../src/lib/platformConfig");
  const { ensureDefaultPlansSeeded } = await import("../src/lib/saasFeatures");
  const { ensureDefaultSupplierPlansSeeded } = await import("../src/lib/supplierFeatures");
  const {
    getRazorpayCredentials,
    reconcileAllPlansWithRazorpay,
    resolveEffectiveRazorpayCredentials,
  } = await import("../src/lib/razorpay");
  const { invalidateStoreEntitlements, invalidateSupplierEntitlements } = await import(
    "../src/lib/entitlements"
  );

  try {
    const args = new Set(process.argv.slice(2));
    const forceResync = args.has("--force-resync");
    const keepDbKeys = args.has("--keep-db-keys");

    console.log("================================================================================");
    console.log("RAZORPAY PLAN SYNC: PHARMACY STORE PANEL + SUPPLIER / DISTRIBUTOR PANEL");
    console.log("================================================================================");

    // 1. Align PlatformConfig with new `.env` Razorpay keys unless `--keep-db-keys` is passed
    const envCreds = getRazorpayCredentials();
    if (!keepDbKeys && envCreds.keyId && envCreds.keySecret) {
      const existingCfg = await prisma.platformConfig.findFirst({ orderBy: { id: "asc" } });
      if (!existingCfg) {
        await prisma.platformConfig.create({
          data: {
            razorpayMode: envCreds.mode,
            razorpayKeyId: envCreds.keyId,
            razorpayKeySecretEnc: encryptPlatformSecret(envCreds.keySecret),
            razorpayWebhookSecretEnc: envCreds.webhookSecret
              ? encryptPlatformSecret(envCreds.webhookSecret)
              : null,
          },
        });
        console.log(
          `✔ Initialized PlatformConfig Razorpay keys from .env (${envCreds.mode.toUpperCase()}, ${maskSecretLast4(
            envCreds.keyId
          )}).`
        );
      } else if (existingCfg.razorpayKeyId !== envCreds.keyId || forceResync) {
        await prisma.platformConfig.update({
          where: { id: existingCfg.id },
          data: {
            razorpayMode: envCreds.mode,
            razorpayKeyId: envCreds.keyId,
            razorpayKeySecretEnc: encryptPlatformSecret(envCreds.keySecret),
            ...(envCreds.webhookSecret
              ? { razorpayWebhookSecretEnc: encryptPlatformSecret(envCreds.webhookSecret) }
              : {}),
          },
        });
        console.log(
          `✔ Updated PlatformConfig Razorpay keys from .env (${envCreds.mode.toUpperCase()}, ${maskSecretLast4(
            envCreds.keyId
          )}).`
        );
      }
    }

    const effective = await resolveEffectiveRazorpayCredentials();
    if (!effective.keyId || !effective.keySecret) {
      throw new Error(
        "Razorpay keys missing! Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env or Super Admin -> Settings."
      );
    }
    console.log(
      `Active Razorpay Account: mode=${effective.mode.toUpperCase()} | key=${maskSecretLast4(
        effective.keyId
      )} | webhookSecret=${effective.webhookSecret ? "CONFIGURED" : "MISSING"}`
    );

    // 2. Ensure default plans exist for BOTH Pharmacy Stores and Suppliers
    const [storeSeed, supSeed] = await Promise.all([
      ensureDefaultPlansSeeded(),
      ensureDefaultSupplierPlansSeeded(),
    ]);
    console.log(
      `Plans seeded/verified -> Store: ${storeSeed.totalPlans} plan(s) (new: ${storeSeed.createdCodes.length}) | Supplier: ${supSeed.totalSupplierPlans} plan(s) (new: ${supSeed.createdCodes.length}).`
    );

    if (forceResync) {
      await prisma.subscriptionPlan.updateMany({
        where: { priceInr: { gt: 0 }, billingCycle: { not: "lifetime" } },
        data: { razorpayPlanId: null, razorpaySyncStatus: "pending", razorpaySyncError: null },
      });
    }

    // 3. Reconcile ALL paid Store & Supplier plans against active Razorpay account
    const report = await reconcileAllPlansWithRazorpay();
    invalidateStoreEntitlements();
    invalidateSupplierEntitlements();

    const allPlans = await prisma.subscriptionPlan.findMany({
      orderBy: [{ planScope: "asc" }, { sortOrder: "asc" }, { priceInr: "asc" }],
      select: {
        id: true,
        planScope: true,
        code: true,
        name: true,
        priceInr: true,
        billingCycle: true,
        razorpayPlanId: true,
        razorpaySyncStatus: true,
        razorpaySyncError: true,
      },
    });

    console.log("\n--- Synced Plans Summary ---");
    for (const scope of ["store", "supplier"] as const) {
      console.log(`\n[${scope.toUpperCase()} PANEL PLANS]`);
      for (const p of allPlans.filter((row) => row.planScope === scope)) {
        const priceLabel = `₹${Number(p.priceInr)}/${p.billingCycle}`;
        console.log(
          `  • ${p.code.padEnd(20)} | ${p.name.padEnd(22)} | ${priceLabel.padEnd(
            14
          )} | ${p.razorpaySyncStatus.padEnd(14)} | ${p.razorpayPlanId || "-"}${
            p.razorpaySyncError ? ` | Err: ${p.razorpaySyncError}` : ""
          }`
        );
      }
    }

    console.log(
      `\n✔ Reconciliation finished: synced=${report.syncedCount}, failed=${report.failedCount}, remotePlans=${report.totalRemotePlans}`
    );
    if (report.failedCount > 0) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("❌ Razorpay sync failed:", err?.message || err);
  process.exit(1);
});
