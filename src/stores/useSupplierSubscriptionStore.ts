"use client";

import { create } from "zustand";
import type { ResolvedSupplierEntitlements } from "@/lib/entitlements";
import type {
  SupplierFeatureKey,
  SupplierFeatureMeta,
  SupplierQuotaMeta,
  SupplierQuotaResourceKey,
} from "@/lib/supplierFeatures";

export interface SupplierUsageMeterItem {
  key: SupplierQuotaResourceKey;
  label: string;
  unit: string;
  description?: string;
  used: number;
  limit: number;
  percent: number;
}

export interface SupplierUpgradeModalPayload {
  open: boolean;
  featureKey?: SupplierFeatureKey | string;
  resource?: SupplierQuotaResourceKey | string;
  reason?: string;
  customMessage?: string;
  used?: number;
  limit?: number;
}

interface SupplierSubscriptionState {
  loading: boolean;
  loaded: boolean;
  entitlements: ResolvedSupplierEntitlements | null;
  subscriptionDetails: any | null;
  accountInfo: any | null;
  platformCompany: any | null;
  usageMeters: SupplierUsageMeterItem[];
  plans: any[];
  payments: any[];
  featureRegistry: SupplierFeatureMeta[];
  quotaRegistry: SupplierQuotaMeta[];
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
  upgradeModal: SupplierUpgradeModalPayload;
  fetchBillingStatus: () => Promise<void>;
  hasFeature: (feature: SupplierFeatureKey | SupplierFeatureKey[]) => boolean;
  openUpgradeModal: (opts: Omit<SupplierUpgradeModalPayload, "open">) => void;
  closeUpgradeModal: () => void;
  clearSubscription: () => void;
}

export const useSupplierSubscriptionStore = create<SupplierSubscriptionState>((set, get) => ({
  loading: false,
  loaded: false,
  entitlements: null,
  subscriptionDetails: null,
  accountInfo: null,
  platformCompany: null,
  usageMeters: [],
  plans: [],
  payments: [],
  featureRegistry: [],
  quotaRegistry: [],
  razorpayConfigured: false,
  razorpayKeyId: null,
  upgradeModal: { open: false },

  fetchBillingStatus: async () => {
    set({ loading: true });
    try {
      const res = await fetch("/api/supplier/billing/status", { cache: "no-store" });
      if (!res.ok) {
        set({ loading: false });
        return;
      }
      const json = await res.json();
      if (json.success) {
        set({
          loaded: true,
          loading: false,
          entitlements: json.entitlements || null,
          subscriptionDetails: json.subscriptionDetails || null,
          accountInfo: json.accountInfo || null,
          platformCompany: json.platformCompany || null,
          usageMeters: json.usageMeters || [],
          plans: json.plans || [],
          payments: json.payments || [],
          featureRegistry: json.featureRegistry || [],
          quotaRegistry: json.quotaRegistry || [],
          razorpayConfigured: Boolean(json.razorpayConfigured),
          razorpayKeyId: json.razorpayKeyId || null,
        });
      } else {
        set({ loading: false });
      }
    } catch {
      set({ loading: false });
    }
  },

  hasFeature: (feature) => {
    const { entitlements, loaded } = get();
    if (!loaded || !entitlements) return true;
    const keys = Array.isArray(feature) ? feature : [feature];
    return keys.some((k) => Boolean(entitlements.features?.[k]));
  },

  openUpgradeModal: (opts) => set({ upgradeModal: { open: true, ...opts } }),
  closeUpgradeModal: () => set({ upgradeModal: { open: false } }),

  clearSubscription: () =>
    set({
      loaded: false,
      loading: false,
      entitlements: null,
      subscriptionDetails: null,
      accountInfo: null,
      usageMeters: [],
      plans: [],
      payments: [],
      upgradeModal: { open: false },
    }),
}));
