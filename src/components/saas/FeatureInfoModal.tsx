"use client";

import React, { useEffect } from "react";
import {
  CheckCircle2,
  Info,
  Lightbulb,
  MapPin,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import {
  QUOTA_RESOURCE_REGISTRY,
  SAAS_FEATURE_REGISTRY,
  type FeatureMeta,
  type QuotaMeta,
} from "@/lib/saasFeatures";
import {
  SUPPLIER_FEATURE_REGISTRY,
  SUPPLIER_QUOTA_REGISTRY,
  type SupplierFeatureMeta,
  type SupplierQuotaMeta,
} from "@/lib/supplierFeatures";

const CATEGORY_BADGE_LABELS: Record<string, string> = {
  "Core POS & Stock": "Counter Billing & Stock",
  "Portals & Messaging": "Branches, Portals & Chat",
  "Compliance & Exports": "GST, Labels & Downloads",
  "Analytics & Governance": "Profit, Accounts & Backups",
  "Basic Orders": "Basic Orders & Chat",
  "Money & Payments": "Money & Khata",
  "Fast Delivery & Offers": "Fast Delivery & Offers",
  "Expiry & Returns": "Expiry & Returns",
  "Team & Reports": "Team & Reports",
};

export interface FeatureInfoButtonProps {
  label: string;
  onClick: () => void;
  size?: "xs" | "sm";
  className?: string;
}

/**
 * Small crisp (i) button placed next to each plan feature or quota limit.
 * Prevents default & stops event bubbling so it works safely inside checkbox labels or clickable cards.
 */
export function FeatureInfoButton({
  label,
  onClick,
  size = "xs",
  className = "",
}: FeatureInfoButtonProps) {
  const dim = size === "sm" ? "w-5 h-5" : "w-4 h-4";
  const iconDim = size === "sm" ? "w-3.5 h-3.5" : "w-3 h-3";

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      title={`See simple explanation & example for ${label}`}
      aria-label={`More info about ${label}`}
      className={`${dim} rounded-full inline-flex items-center justify-center shrink-0 bg-slate-100 hover:bg-[#1F4E5B] text-slate-500 hover:text-white border border-slate-200/90 hover:border-[#1F4E5B] transition-colors cursor-pointer ${className}`}
    >
      <Info className={iconDim} />
    </button>
  );
}

export type AnyFeatureMeta = FeatureMeta | SupplierFeatureMeta;
export type AnyQuotaMeta = QuotaMeta | SupplierQuotaMeta;

export type InfoModalTarget =
  | {
      kind: "feature";
      feature: AnyFeatureMeta;
      planName?: string;
      included?: boolean;
      scope?: "store" | "supplier";
    }
  | {
      kind: "quota";
      quota: AnyQuotaMeta;
      planName?: string;
      limitValue?: number;
      scope?: "store" | "supplier";
    };

export interface FeatureInfoModalProps {
  target: InfoModalTarget | null;
  onClose: () => void;
}

export default function FeatureInfoModal({ target, onClose }: FeatureInfoModalProps) {
  useEffect(() => {
    if (!target) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [target, onClose]);

  if (!target) return null;

  const canonicalFeature =
    target.kind === "feature"
      ? SAAS_FEATURE_REGISTRY.find((f) => f.key === target.feature.key) ||
        SUPPLIER_FEATURE_REGISTRY.find((f) => f.key === target.feature.key)
      : undefined;

  const canonicalQuota =
    target.kind === "quota"
      ? QUOTA_RESOURCE_REGISTRY.find((q) => q.key === target.quota.key) ||
        SUPPLIER_QUOTA_REGISTRY.find((q) => q.key === target.quota.key)
      : undefined;

  const isSupplierScope =
    target.scope === "supplier" ||
    (target.kind === "feature" &&
      SUPPLIER_FEATURE_REGISTRY.some((f) => f.key === target.feature.key)) ||
    (target.kind === "quota" &&
      SUPPLIER_QUOTA_REGISTRY.some((q) => q.key === target.quota.key));

  const title = target.kind === "feature" ? target.feature.label : target.quota.label;
  const badgeLeft =
    target.kind === "feature"
      ? CATEGORY_BADGE_LABELS[target.feature.category] || target.feature.category
      : isSupplierScope
      ? "Distributor Usage Limit"
      : "Store Usage Limit";
  const badgeRight =
    target.kind === "feature"
      ? `Recommended: ${canonicalFeature?.recommendedTier || target.feature.recommendedTier}+`
      : target.quota.unit
      ? `Unit: ${target.quota.unit}`
      : null;

  const simpleSummary =
    target.kind === "feature"
      ? target.feature.simpleSummary || canonicalFeature?.simpleSummary || target.feature.description
      : canonicalQuota?.description || target.quota.description;

  const exampleText =
    target.kind === "feature"
      ? target.feature.example || canonicalFeature?.example
      : target.quota.example || canonicalQuota?.example;

  const whereToFind =
    target.kind === "feature"
      ? target.feature.whereToFind || canonicalFeature?.whereToFind
      : undefined;

  return (
    <div
      className="fixed inset-0 z-[9995] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full max-w-lg bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden animate-scaleUp text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#1F4E5B] via-[#175c5b] to-[#0F6E56] p-5 text-white flex items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15 text-emerald-100">
                <Sparkles className="w-3 h-3" />
                {badgeLeft}
              </span>
              {badgeRight && (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-black/20 text-white">
                  {badgeRight}
                </span>
              )}
            </div>
            <h3 className="text-base sm:text-lg font-extrabold leading-snug text-white">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feature info"
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4 text-xs sm:text-[13px]">
          {/* Plan inclusion / limit pill when opened from a specific plan card */}
          {target.kind === "feature" && target.included !== undefined && (
            <div
              className={`px-3.5 py-2 rounded-xl border flex items-center gap-2 text-xs font-bold ${
                target.included
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-slate-50 border-slate-200 text-slate-600"
              }`}
            >
              {target.included ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Included in {target.planName ? <strong>{target.planName}</strong> : "this plan"}
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>
                    Not included in {target.planName ? <strong>{target.planName}</strong> : "this plan"} — unlocks in{" "}
                    <strong>{canonicalFeature?.recommendedTier || target.feature.recommendedTier}</strong>
                  </span>
                </>
              )}
            </div>
          )}

          {target.kind === "quota" && target.limitValue !== undefined && (
            <div className="px-3.5 py-2 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-900 flex items-center justify-between gap-2 text-xs font-bold">
              <span>{target.planName ? `${target.planName} Limit` : "Configured Limit"}</span>
              <span className="font-mono text-emerald-700">
                {target.limitValue < 0
                  ? "Unlimited"
                  : `${target.limitValue.toLocaleString("en-IN")} ${target.quota.unit}`}
              </span>
            </div>
          )}

          {/* Simple Human Explanation */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              In Simple Words — What This Does
            </p>
            <p className="text-slate-700 leading-relaxed font-medium">{simpleSummary}</p>
          </div>

          {/* Practical Pharmacy Example */}
          {exampleText && (
            <div className="rounded-2xl bg-amber-50/80 border border-amber-200/90 p-4 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>{isSupplierScope ? "Real Distributor Example" : "Real Store Example"}</span>
              </div>
              <p className="text-amber-950 leading-relaxed font-medium text-xs sm:text-[13px]">
                {exampleText}
              </p>
            </div>
          )}

          {/* Where to use it */}
          {whereToFind && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600">
              <MapPin className="w-3.5 h-3.5 text-[#1F4E5B] shrink-0" />
              <span>
                <strong className="text-slate-800">Where to find it:</strong> {whereToFind}
              </span>
            </div>
          )}

          {/* Close Footer */}
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-[#1F4E5B] hover:bg-[#163a44] text-white text-xs font-extrabold transition-colors cursor-pointer"
            >
              Got It, Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
