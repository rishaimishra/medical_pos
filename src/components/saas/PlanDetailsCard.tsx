"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  SAAS_FEATURE_REGISTRY,
  QUOTA_RESOURCE_REGISTRY,
} from "@/lib/saasFeatures";
import FeatureInfoModal, {
  FeatureInfoButton,
  type AnyFeatureMeta,
  type AnyQuotaMeta,
  type InfoModalTarget,
} from "@/components/saas/FeatureInfoModal";

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export interface PlanCardData {
  id?: number | string;
  planScope?: "store" | "supplier" | string;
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

function formatQuotaValue(limit: number, unit: string, compact = false): string {
  if (limit === -1) return "Unlimited";
  if (compact && unit === "bills/mo") return `${limit.toLocaleString("en-IN")}/mo`;
  if (compact && unit === "medicines") return limit.toLocaleString("en-IN");
  if (compact && unit === "customers") return limit.toLocaleString("en-IN");
  if (compact && unit === "suppliers") return limit.toLocaleString("en-IN");
  if (compact && unit === "branches") return limit.toLocaleString("en-IN");
  if (compact && unit === "users") return limit.toLocaleString("en-IN");
  if (compact && unit === "offers") return limit.toLocaleString("en-IN");
  if (compact && (unit === "stores" || unit === "items" || unit === "orders/mo")) {
    return unit === "orders/mo"
      ? `${limit.toLocaleString("en-IN")}/mo`
      : limit.toLocaleString("en-IN");
  }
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
  featureRegistry?: AnyFeatureMeta[];
  quotaRegistry?: AnyQuotaMeta[];
  isCurrent?: boolean;
  isHighlighted?: boolean;
  isMuted?: boolean;
  compact?: boolean;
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
  compact = false,
  highlightFeatureLabel,
  effectivePriceInr,
  prorationCreditInr = 0,
  showGstNote = false,
  topRightBadges,
  metaSlot,
  footerSlot,
}: PlanDetailsCardProps) {
  const [infoTarget, setInfoTarget] = useState<InfoModalTarget | null>(null);
  const [expandedAll, setExpandedAll] = useState(false);
  const featureScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollState, setScrollState] = useState<{ hasOverflow: boolean; canDown: boolean }>({
    hasOverflow: false,
    canDown: false,
  });

  const featuresMeta = useMemo(
    () => (featureRegistry && featureRegistry.length > 0 ? featureRegistry : SAAS_FEATURE_REGISTRY),
    [featureRegistry]
  );
  const quotasMeta = useMemo(
    () => (quotaRegistry && quotaRegistry.length > 0 ? quotaRegistry : QUOTA_RESOURCE_REGISTRY),
    [quotaRegistry]
  );

  const rawPrice = Number(plan?.priceInr ?? 0);
  const displayPrice = effectivePriceInr !== undefined ? effectivePriceInr : rawPrice;
  const isSupplierPlan = plan?.planScope === "supplier" || String(plan?.code || "").startsWith("SUPPLIER_");
  const isFreeTrial = plan?.code === "FREE_TRIAL" || (rawPrice <= 0 && Number(plan?.trialDays || 0) > 0);
  const isForeverFree = rawPrice <= 0 && !isFreeTrial;

  const includedFeatures = useMemo(
    () => featuresMeta.filter((f) => Boolean(plan?.features?.[f.key])),
    [featuresMeta, plan]
  );
  const excludedFeatures = useMemo(
    () => featuresMeta.filter((f) => !plan?.features?.[f.key]),
    [featuresMeta, plan]
  );
  const enabledCount = includedFeatures.length;

  const measureScroll = useCallback(() => {
    const el = featureScrollRef.current;
    if (!el) return;
    const hasOverflow = el.scrollHeight > el.clientHeight + 4;
    const canDown = el.scrollTop + el.clientHeight < el.scrollHeight - 8;
    setScrollState((prev) =>
      prev.hasOverflow === hasOverflow && prev.canDown === canDown
        ? prev
        : { hasOverflow, canDown }
    );
  }, []);

  useEffect(() => {
    const rafId = requestAnimationFrame(measureScroll);
    const el = featureScrollRef.current;
    const ro =
      el && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measureScroll) : null;
    if (el && ro) ro.observe(el);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [measureScroll, featuresMeta.length, plan?.code, compact, expandedAll]);

  const handleScrollDown = () => {
    const el = featureScrollRef.current;
    if (!el) return;
    const remaining = el.scrollHeight - (el.scrollTop + el.clientHeight);
    if (remaining <= 60) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      el.scrollBy({ top: compact ? 135 : 165, behavior: "smooth" });
    }
  };

  const handleScrollTop = () => {
    const el = featureScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: "smooth" });
  };

  const topAccentClass = isMuted
    ? "bg-slate-300"
    : isHighlighted
    ? "bg-teal-500"
    : isCurrent
    ? "bg-emerald-500"
    : plan?.isRecommended
    ? "bg-gradient-to-r from-[#1F4E5B] to-[#0F6E56]"
    : isFreeTrial
    ? "bg-gradient-to-r from-indigo-500 to-emerald-500"
    : "bg-slate-200";

  return (
    <>
      <div
        className={`bg-white rounded-2xl border shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden ${
          isMuted
            ? "border-slate-200 opacity-75 bg-slate-50/40"
            : isHighlighted
            ? "border-teal-600 ring-2 ring-teal-500/20"
            : isCurrent
            ? "border-emerald-500 ring-2 ring-emerald-500/20"
            : plan?.isRecommended
            ? "border-[#1F4E5B] ring-1 ring-[#1F4E5B]/25"
            : isFreeTrial
            ? "border-indigo-300 ring-1 ring-indigo-200/70"
            : "border-slate-200"
        }`}
      >
        {/* Top Visual Accent Strip */}
        <div className={`h-1.5 w-full shrink-0 ${topAccentClass}`} />

        <div className={`${compact ? "p-4 space-y-3" : "p-5 sm:p-6 space-y-4"} flex-1 flex flex-col`}>
          {/* Top Code & Status Badges */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/80">
                {plan?.code}
              </span>
              {Number(plan?.trialDays || 0) > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                  <Sparkles className="w-2.5 h-2.5" />
                  {plan.trialDays}-Day Free
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {isHighlighted && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                  <Sparkles className="w-2.5 h-2.5" />
                  {highlightFeatureLabel ? `Has ${highlightFeatureLabel}` : "Needed"}
                </span>
              )}
              {plan?.isRecommended && (
                <span className="px-2 py-0.5 rounded-full bg-[#1F4E5B] text-white text-[10px] font-bold">
                  Recommended
                </span>
              )}
              {isCurrent && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                  Active Plan
                </span>
              )}
              {topRightBadges}
            </div>
          </div>

          {/* Plan Name, Tagline & Concise Description */}
          <div className="space-y-1">
            <h3
              className={`${
                compact ? "text-base sm:text-lg" : "text-lg sm:text-xl"
              } font-extrabold text-slate-900 tracking-tight leading-snug`}
            >
              {plan?.name}
            </h3>
            {plan?.tagline && (
              <p className="text-[11px] font-bold text-[#0F6E56] leading-snug line-clamp-1">
                {plan.tagline}
              </p>
            )}
            {plan?.description && (
              <p
                className={`text-[11px] text-slate-500 leading-snug ${
                  compact ? "line-clamp-2 min-h-[2rem]" : "leading-relaxed"
                }`}
                title={String(plan.description)}
              >
                {plan.description}
              </p>
            )}
          </div>

          {/* Compact Pricing Card */}
          <div
            className={`rounded-xl border ${compact ? "p-3 space-y-1.5" : "p-3.5 space-y-2"} ${
              isFreeTrial
                ? "bg-gradient-to-r from-indigo-50/80 to-emerald-50/70 border-indigo-200/80"
                : "bg-slate-50/85 border-slate-200/80"
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-1.5">
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`${
                    compact ? "text-2xl" : "text-2xl sm:text-3xl"
                  } font-black text-slate-900 tracking-tight`}
                >
                  {isFreeTrial || isForeverFree ? "Free (₹0)" : formatInr(displayPrice)}
                </span>
                <span className="text-[11px] font-semibold text-slate-600">
                  {isFreeTrial
                    ? `for ${plan?.trialDays || 14} days`
                    : isForeverFree
                    ? "forever free"
                    : `${formatBillingPeriod(plan?.billingCycle, plan?.intervalCount)}${
                        showGstNote ? " +18% GST" : ""
                      }`}
                </span>
              </div>

              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-[#1F4E5B]">
                {enabledCount} / {featuresMeta.length} Features
              </span>
            </div>

            {!isFreeTrial && Number(plan?.setupFeeInr || 0) > 0 && (
              <p className="text-[11px] font-bold text-slate-700">
                + {formatInr(Number(plan.setupFeeInr))} one-time joining fee
              </p>
            )}

            {effectivePriceInr !== undefined && effectivePriceInr < rawPrice && prorationCreditInr > 0 && (
              <p className="text-[11px] text-emerald-700 font-bold">
                Regular {formatInr(rawPrice)} — saving {formatInr(prorationCreditInr)} from unused days!
              </p>
            )}

            {isFreeTrial && (
              <p className="text-[11px] text-indigo-900 font-medium leading-snug">
                Starts automatically on store setup — zero card needed &amp; data stays safe.
              </p>
            )}

            {metaSlot}
          </div>

          {/* Compact Store Limits Micro-Grid */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h4 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                {isSupplierPlan ? "Distributor Limits" : "Store Limits"}
              </h4>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {quotasMeta.map((q) => {
                const cleanLabel = q.shortLabel || q.label.replace(/^Max\s+/i, "");
                const limitVal = getLimitValue(plan, q.key);
                const isUnlimited = limitVal === -1;
                return (
                  <div
                    key={q.key}
                    title={q.description}
                    className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px]"
                  >
                    <span className="font-semibold text-slate-600 truncate">{cleanLabel}</span>
                    <span
                      className={`font-extrabold shrink-0 ${
                        isUnlimited ? "text-emerald-700" : "text-slate-900"
                      }`}
                    >
                      {formatQuotaValue(limitVal, q.unit, compact)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Features List with Scroll Box, Attractive Scroll-Down Button & (i) Info Modals */}
          <div className="space-y-2 pt-2 border-t border-slate-100 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Included Features ({enabledCount}/{featuresMeta.length})
              </h4>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-semibold text-slate-400 hidden sm:inline">
                  Tap (i) for info
                </span>
                {!compact && (
                  <button
                    type="button"
                    onClick={() => setExpandedAll((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1F4E5B] hover:underline cursor-pointer"
                  >
                    {expandedAll ? (
                      <>
                        <Minimize2 className="w-3 h-3" />
                        <span>Compact</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3 h-3" />
                        <span>Show All</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="relative rounded-xl border border-slate-200/90 bg-slate-50/70 p-2 flex flex-col gap-2">
              <div className="relative">
                <div
                  ref={featureScrollRef}
                  onScroll={measureScroll}
                  className={`${
                    expandedAll && !compact
                      ? "max-h-none"
                      : compact
                      ? "h-[192px] overflow-y-auto"
                      : "h-[230px] overflow-y-auto"
                  } pr-1 space-y-1.5 scroll-smooth [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 hover:[&::-webkit-scrollbar-thumb]:bg-slate-400 [&::-webkit-scrollbar-track]:bg-transparent`}
                >
                  {includedFeatures.map((feat) => (
                    <div
                      key={feat.key}
                      className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200/75 shadow-2xs"
                    >
                      <div className="flex items-start gap-1.5 min-w-0 flex-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span className="text-[11px] font-bold text-slate-800 leading-snug">
                          {feat.label}
                        </span>
                      </div>
                      <FeatureInfoButton
                        label={feat.label}
                        onClick={() =>
                          setInfoTarget({
                            kind: "feature",
                            feature: feat,
                            planName: String(plan?.name || ""),
                            included: true,
                            scope: isSupplierPlan ? "supplier" : "store",
                          })
                        }
                      />
                    </div>
                  ))}

                  {excludedFeatures.length > 0 && (
                    <div className="pt-1 pb-0.5 flex items-center gap-2">
                      <span className="h-px flex-1 bg-slate-200/80" />
                      <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
                        Not in this plan ({excludedFeatures.length})
                      </span>
                      <span className="h-px flex-1 bg-slate-200/80" />
                    </div>
                  )}

                  {excludedFeatures.map((feat) => (
                    <div
                      key={feat.key}
                      className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100/70 border border-slate-200/40"
                    >
                      <div className="flex items-start gap-1.5 min-w-0 flex-1">
                        <XCircle className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />
                        <span className="text-[11px] font-medium text-slate-400 line-through decoration-slate-300 leading-snug">
                          {feat.label}
                        </span>
                      </div>
                      <FeatureInfoButton
                        label={feat.label}
                        onClick={() =>
                          setInfoTarget({
                            kind: "feature",
                            feature: feat,
                            planName: String(plan?.name || ""),
                            included: false,
                            scope: isSupplierPlan ? "supplier" : "store",
                          })
                        }
                      />
                    </div>
                  ))}
                </div>

                {/* Soft fade hint at bottom when more features lie below */}
                {scrollState.hasOverflow && scrollState.canDown && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-slate-50 via-slate-50/85 to-transparent rounded-b-lg" />
                )}
              </div>

              {/* Sleek Scroll Down / Back to Top Action Button */}
              {scrollState.hasOverflow && !(expandedAll && !compact) && (
                scrollState.canDown ? (
                  <button
                    type="button"
                    onClick={handleScrollDown}
                    className="w-full py-1.5 px-3 rounded-xl bg-gradient-to-r from-[#EAF2F4] via-white to-[#EAF5F0] hover:from-[#dbe9ed] hover:to-[#d7eee4] border border-slate-200 text-[#1F4E5B] text-[11px] font-extrabold flex items-center justify-center gap-2 shadow-2xs transition-all cursor-pointer group"
                  >
                    <span>Scroll down to see all features</span>
                    <span className="w-4 h-4 rounded-full bg-[#1F4E5B] text-white flex items-center justify-center group-hover:translate-y-0.5 transition-transform">
                      <ChevronDown className="w-3 h-3" />
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleScrollTop}
                    className="w-full py-1.5 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <span>All features shown — Back to top</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        {footerSlot && (
          <div className={`${compact ? "px-4 pb-4 pt-2" : "px-5 sm:px-6 pb-5 pt-3"} border-t border-slate-100 space-y-2 bg-white`}>
            {footerSlot}
          </div>
        )}
      </div>

      <FeatureInfoModal target={infoTarget} onClose={() => setInfoTarget(null)} />
    </>
  );
}
