"use client";

import React from "react";
import Link from "next/link";
import { ArrowUpRight, Lock, Sparkles, X } from "lucide-react";
import { useSupplierSubscriptionStore } from "@/stores/useSupplierSubscriptionStore";
import {
  SUPPLIER_FEATURE_REGISTRY,
  SUPPLIER_QUOTA_REGISTRY,
  type SupplierFeatureKey,
  type SupplierQuotaResourceKey,
} from "@/lib/supplierFeatures";

export function promptSupplierUpgradeFromApiResponse(resJson: any): boolean {
  if (!resJson || !resJson.upgradeRequired) return false;
  useSupplierSubscriptionStore.getState().openUpgradeModal({
    featureKey: resJson.featureKey,
    resource: resJson.resource,
    reason: resJson.reason,
    customMessage: resJson.message || resJson.error,
    used: resJson.used,
    limit: resJson.limit,
  });
  return true;
}

interface SupplierFeatureGateProps {
  feature?: SupplierFeatureKey | SupplierFeatureKey[];
  quotaResource?: SupplierQuotaResourceKey;
  mode?: "replace" | "disable" | "hide";
  title?: string;
  children: React.ReactNode;
}

export function SupplierFeatureGate({
  feature,
  quotaResource,
  mode = "replace",
  title,
  children,
}: SupplierFeatureGateProps) {
  const { loaded, entitlements, hasFeature, usageMeters, openUpgradeModal } =
    useSupplierSubscriptionStore();

  if (!loaded || !entitlements) {
    return <>{children}</>;
  }

  const featureAllowed = feature ? hasFeature(feature) : true;
  const meter = quotaResource ? usageMeters.find((m) => m.key === quotaResource) : undefined;
  const quotaAllowed = !meter || meter.limit === -1 ? true : meter.used < meter.limit;
  const locked = entitlements.isReadOnlyLocked || !featureAllowed || !quotaAllowed;

  if (!locked) {
    return <>{children}</>;
  }

  if (mode === "hide") return null;

  const firstKey = Array.isArray(feature) ? feature[0] : feature;
  const featMeta = firstKey
    ? SUPPLIER_FEATURE_REGISTRY.find((f) => f.key === firstKey)
    : undefined;

  if (mode === "disable") {
    return (
      <div
        className="inline-flex items-center gap-1.5 relative group cursor-pointer"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openUpgradeModal({
            featureKey: firstKey,
            resource: quotaResource,
            used: meter?.used,
            limit: meter?.limit,
          });
        }}
      >
        <div className="opacity-50 pointer-events-none select-none">{children}</div>
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
          <Lock className="w-2.5 h-2.5" /> {featMeta?.recommendedTier || "PAID"}
        </span>
      </div>
    );
  }

  const targetHref = firstKey
    ? `/supplier/billing?highlight=${encodeURIComponent(firstKey)}`
    : "/supplier/billing";

  return (
    <div className="bg-white border border-indigo-200 rounded-3xl p-8 text-center max-w-xl mx-auto my-6 shadow-xs space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center mx-auto">
        <Lock className="w-6 h-6 text-[#283566]" />
      </div>
      <div className="space-y-1.5">
        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-50 text-[#283566] border border-indigo-200">
          {featMeta ? `${featMeta.recommendedTier} Plan Feature` : "Plan Upgrade Needed"}
        </span>
        <h3 className="text-lg font-extrabold text-slate-900">
          {title || featMeta?.label || "Upgrade Your Distributor Plan"}
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed max-w-md mx-auto">
          {!quotaAllowed && meter
            ? `You reached your limit of ${meter.limit} ${meter.unit} (${meter.used}/${meter.limit}) on ${entitlements.planName}.`
            : entitlements.isReadOnlyLocked
            ? "Your distributor account is currently paused. Contact support or check Plan & Billing."
            : featMeta?.simpleSummary ||
              `Upgrade from ${entitlements.planName} to unlock this tool.`}
        </p>
        {featMeta?.example && (
          <div className="mt-2 p-3 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-950 text-[11px] text-left leading-relaxed">
            <strong className="text-amber-800">Real Example:</strong> {featMeta.example}
          </div>
        )}
      </div>
      <div className="pt-1 flex justify-center">
        <Link
          href={targetHref}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#283566] hover:bg-[#1c264a] text-white text-xs font-bold transition-colors"
        >
          <span>See Plans &amp; Upgrade</span>
          <ArrowUpRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}

export function SupplierUpgradeRequiredModal({
  canManageBilling = true,
}: {
  canManageBilling?: boolean;
}) {
  const { upgradeModal, entitlements, closeUpgradeModal } = useSupplierSubscriptionStore();

  if (!upgradeModal.open) return null;

  const featureMeta = upgradeModal.featureKey
    ? SUPPLIER_FEATURE_REGISTRY.find((f) => f.key === upgradeModal.featureKey)
    : undefined;

  const quotaMeta = upgradeModal.resource
    ? SUPPLIER_QUOTA_REGISTRY.find((q) => q.key === upgradeModal.resource)
    : undefined;

  const title = featureMeta
    ? `${featureMeta.label}`
    : quotaMeta
    ? `${quotaMeta.label} Limit Reached`
    : "Upgrade Distributor Plan";

  const description =
    upgradeModal.customMessage ||
    (featureMeta
      ? `${featureMeta.simpleSummary} Available on ${featureMeta.recommendedTier} plan and above.`
      : quotaMeta && upgradeModal.used !== undefined && upgradeModal.limit !== undefined
      ? `You used ${upgradeModal.used} of ${upgradeModal.limit} ${quotaMeta.unit} on ${
          entitlements?.planName || "Free Distributor"
        }. Upgrade to increase this limit.`
      : "This feature needs a Basic or Premium Distributor plan.");

  const targetHref = upgradeModal.featureKey
    ? `/supplier/billing?highlight=${encodeURIComponent(String(upgradeModal.featureKey))}`
    : "/supplier/billing";

  return (
    <div
      className="fixed inset-0 z-[9990] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={closeUpgradeModal}
    >
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden animate-scaleUp"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-[#283566] to-[#394b8c] p-5 text-white flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/15 text-amber-200">
                <Sparkles className="w-3 h-3" />
                {featureMeta ? `${featureMeta.recommendedTier} Plan` : "Upgrade Needed"}
              </span>
              <h3 className="text-base font-extrabold mt-1 leading-tight">{title}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={closeUpgradeModal}
            className="p-1.5 rounded-xl hover:bg-white/15 text-white/80 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-slate-600 leading-relaxed">{description}</p>

          {featureMeta?.example && (
            <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-950 text-[11px] leading-relaxed">
              <strong className="text-amber-800">Real Example:</strong> {featureMeta.example}
            </div>
          )}

          <div className="p-3 rounded-2xl bg-[#EEF0F8] border border-indigo-200 flex items-center justify-between">
            <div>
              <p className="text-[10px] uppercase font-bold text-slate-500">Your Current Plan</p>
              <p className="font-extrabold text-[#283566] text-sm">
                {entitlements?.planName || "Free Distributor"}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-white border border-indigo-200 font-bold uppercase text-[10px] text-[#283566]">
              {entitlements?.subscriptionStatus || "active"}
            </span>
          </div>

          {!canManageBilling ? (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
              <strong>Owner Needed:</strong> Please ask your company owner to upgrade the plan in{" "}
              <code className="font-mono">/supplier/billing</code>.
            </div>
          ) : (
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={closeUpgradeModal}
                className="px-4 py-2.5 rounded-xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Maybe Later
              </button>
              <Link
                href={targetHref}
                onClick={closeUpgradeModal}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#283566] hover:bg-[#1c264a] text-white font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>See Plans &amp; Upgrade</span>
                <ArrowUpRight className="w-4 h-4" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
