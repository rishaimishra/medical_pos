"use client";

import React, { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Sparkles, XCircle } from "lucide-react";
import {
  SAAS_FEATURE_REGISTRY,
  QUOTA_RESOURCE_REGISTRY,
  type FeatureMeta,
  type QuotaMeta,
} from "@/lib/saasFeatures";

const CATEGORY_DISPLAY_LABELS: Record<string, string> = {
  "Core POS & Stock": "Counter Billing & Stock",
  "Portals & Messaging": "Branches, Portals & Chat",
  "Compliance & Exports": "GST, Labels & Downloads",
  "Analytics & Governance": "Profit, Accounts & Backups",
};

const CATEGORY_ORDER: FeatureMeta["category"][] = [
  "Core POS & Stock",
  "Portals & Messaging",
  "Compliance & Exports",
  "Analytics & Governance",
];

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export interface PlanCardData {
  id?: number | string;
  code?: string;
  name?: string;
  tagline?: string | null;
  description?: string | null;
  billingCycle?: string;
  intervalCount?: number;
  priceInr?: number | string;
  setupFeeInr?: number | string;
  trialDays?: number;
  isPublic?: boolean;
  isRecommended?: boolean;
  isActive?: boolean;
  razorpayPlanId?: string | null;
  razorpaySyncStatus?: string | null;
  razorpaySyncError?: string | null;
  activeSubscribers?: number;
  totalSubscriptions?: number;
  limits?: Record<string, number | undefined>;
  features?: Record<string, boolean | undefined>;
  [key: string]: unknown;
}

function getLimitValue(plan: PlanCardData | null | undefined, key: string): number {
  if (plan?.limits && plan.limits[key] !== undefined) {
    return Number(plan.limits[key]);
  }
  return Number(plan?.[key] ?? 0);
}

function formatQuotaValue(limit: number, unit: string): string {
  if (limit === -1) return "Unlimited";
  return `${limit.toLocaleString("en-IN")} ${unit}`;
}

function formatBillingPeriod(cycle?: string, intervalCount = 1): string {
  const c = (cycle || "monthly").toLowerCase();
  const n = Math.max(1, Number(intervalCount || 1));
  if (c === "lifetime") return "one-time / lifetime";
  if (c === "yearly") return n === 1 ? "per year" : `every ${n} years`;
  if (c === "quarterly") {
    const months = n >= 3 ? n : n * 3;
    return `every ${months} months`;
  }
  return n === 1 ? "per month" : `every ${n} months`;
}

export interface PlanDetailsCardProps {
  plan: PlanCardData;
  featureRegistry?: FeatureMeta[];
  quotaRegistry?: QuotaMeta[];
  isCurrent?: boolean;
  isHighlighted?: boolean;
  isMuted?: boolean;
  highlightFeatureLabel?: string;
  effectivePriceInr?: number;
  prorationCreditInr?: number;
  showGstNote?: boolean;
  defaultShowDescriptions?: boolean;
  topRightBadges?: React.ReactNode;
  metaSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
}

export default function PlanDetailsCard({
  plan,
  featureRegistry,
  quotaRegistry,
  isCurrent = false,
  isHighlighted = false,
  isMuted = false,
  highlightFeatureLabel,
  effectivePriceInr,
  prorationCreditInr = 0,
  showGstNote = false,
  defaultShowDescriptions = true,
  topRightBadges,
  metaSlot,
  footerSlot,
}: PlanDetailsCardProps) {
  const [showDescriptions, setShowDescriptions] = useState(defaultShowDescriptions);

  const featuresMeta = featureRegistry && featureRegistry.length > 0 ? featureRegistry : SAAS_FEATURE_REGISTRY;
  const quotasMeta = quotaRegistry && quotaRegistry.length > 0 ? quotaRegistry : QUOTA_RESOURCE_REGISTRY;

  const rawPrice = Number(plan?.priceInr ?? 0);
  const displayPrice = effectivePriceInr !== undefined ? effectivePriceInr : rawPrice;
  const isFreeTrial = plan?.code === "FREE_TRIAL" || (rawPrice <= 0 && Number(plan?.trialDays || 0) > 0);
  const enabledCount = featuresMeta.filter((f) => Boolean(plan?.features?.[f.key])).length;

  const groupedFeatures = CATEGORY_ORDER.map((category) => ({
    category,
    displayTitle: CATEGORY_DISPLAY_LABELS[category] || category,
    items: featuresMeta.filter((f) => f.category === category),
  })).filter((g) => g.items.length > 0);

  return (
    <div
      className={`bg-white rounded-3xl border p-6 sm:p-7 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-6 ${
        isMuted
          ? "border-slate-200 opacity-75 bg-slate-50/40"
          : isHighlighted
          ? "border-teal-600 ring-2 ring-teal-500/25"
          : isCurrent
          ? "border-emerald-500 ring-2 ring-emerald-500/20"
          : plan?.isRecommended
          ? "border-[#1F4E5B] ring-1 ring-[#1F4E5B]/25"
          : isFreeTrial
          ? "border-indigo-300 ring-1 ring-indigo-200/70"
          : "border-slate-200"
      }`}
    >
      <div className="space-y-5">
        {/* Top Code & Status Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200/80">
              {plan?.code}
            </span>
            {Number(plan?.trialDays || 0) > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                <Sparkles className="w-3 h-3" />
                {plan.trialDays}-Day Free Trial
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isHighlighted && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                <Sparkles className="w-3 h-3" />
                {highlightFeatureLabel ? `Includes ${highlightFeatureLabel}` : "Unlocks Needed Feature"}
              </span>
            )}
            {plan?.isRecommended && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#1F4E5B] text-white text-[11px] font-bold">
                Recommended
              </span>
            )}
            {isCurrent && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-bold">
                Your Active Plan
              </span>
            )}
            {topRightBadges}
          </div>
        </div>

        {/* Plan Name, Tagline & Full Description */}
        <div className="space-y-1.5">
          <h3 className="text-xl font-extrabold text-slate-900 tracking-tight">{plan?.name}</h3>
          {plan?.tagline && (
            <p className="text-xs font-bold text-[#0F6E56]">{plan.tagline}</p>
          )}
          {plan?.description && (
            <p className="text-xs text-slate-600 leading-relaxed pt-0.5">{plan.description}</p>
          )}
        </div>

        {/* Pricing Card */}
        <div
          className={`rounded-2xl border p-4 space-y-2 ${
            isFreeTrial
              ? "bg-gradient-to-r from-indigo-50/80 to-emerald-50/70 border-indigo-200/80"
              : "bg-slate-50/80 border-slate-200/80"
          }`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-slate-900 tracking-tight">
                {isFreeTrial ? "Free (₹0)" : formatInr(displayPrice)}
              </span>
              <span className="text-xs font-semibold text-slate-600">
                {isFreeTrial
                  ? `for ${plan?.trialDays || 14} days (New Store Setup)`
                  : `${formatBillingPeriod(plan?.billingCycle, plan?.intervalCount)}${
                      showGstNote ? " (+18% GST)" : ""
                    }`}
              </span>
            </div>

            <span className="text-xs font-extrabold px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-[#1F4E5B]">
              {enabledCount} / {featuresMeta.length} Features Included
            </span>
          </div>

          {!isFreeTrial && Number(plan?.setupFeeInr || 0) > 0 && (
            <p className="text-xs font-bold text-slate-700">
              + {formatInr(Number(plan.setupFeeInr))} one-time joining fee
            </p>
          )}

          {effectivePriceInr !== undefined && effectivePriceInr < rawPrice && prorationCreditInr > 0 && (
            <p className="text-xs text-emerald-700 font-bold">
              Regular price {formatInr(rawPrice)} — saving {formatInr(prorationCreditInr)} from unused days!
            </p>
          )}

          {isFreeTrial && (
            <p className="text-xs text-indigo-900 font-medium leading-relaxed">
              Automatically starts when you complete the 4-step pharmacy setup — zero card needed, and your data stays safe when you pick a paid plan later.
            </p>
          )}

          {metaSlot}
        </div>

        {/* All 8 Usage Limits */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Usage Limits ({quotasMeta.length} Items)
            </h4>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {quotasMeta.map((q) => {
              const cleanLabel = q.label.replace(/^Max\s+/i, "");
              const limitVal = getLimitValue(plan, q.key);
              const isUnlimited = limitVal === -1;
              return (
                <div
                  key={q.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70 text-xs"
                >
                  <span className="font-semibold text-slate-700">{cleanLabel}</span>
                  <span
                    className={`font-extrabold shrink-0 ${
                      isUnlimited ? "text-emerald-700" : "text-slate-900"
                    }`}
                  >
                    {formatQuotaValue(limitVal, q.unit)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Full Feature Breakdown (Grouped by Category) */}
        <div className="space-y-3 pt-1 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              What&apos;s Included ({enabledCount} of {featuresMeta.length} Features)
            </h4>
            <button
              type="button"
              onClick={() => setShowDescriptions((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1F4E5B] hover:underline cursor-pointer"
            >
              <span>{showDescriptions ? "Compact View" : "Show Full Details"}</span>
              {showDescriptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {groupedFeatures.map((group) => (
              <div
                key={group.category}
                className="rounded-2xl border border-slate-200/70 bg-slate-50/40 p-3 space-y-2"
              >
                <div className="text-[11px] font-extrabold text-[#1F4E5B] border-b border-slate-200/70 pb-1">
                  {group.displayTitle}
                </div>
                <div className="space-y-2">
                  {group.items.map((feat) => {
                    const included = Boolean(plan?.features?.[feat.key]);
                    return (
                      <div key={feat.key} className="flex items-start gap-2">
                        {included ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p
                            className={`text-xs leading-snug ${
                              included ? "font-bold text-slate-800" : "font-medium text-slate-400 line-through decoration-slate-300"
                            }`}
                          >
                            {feat.label}
                          </p>
                          {showDescriptions && included && (
                            <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                              {feat.description}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      {footerSlot && (
        <div className="pt-4 border-t border-slate-100 space-y-2">{footerSlot}</div>
      )}
    </div>
  );
}
