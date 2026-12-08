"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CreditCard,
  Edit3,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "@/stores/useToastStore";
import type { FeatureMeta, QuotaMeta } from "@/lib/saasFeatures";
import type { AnyFeatureMeta, AnyQuotaMeta, InfoModalTarget } from "@/components/saas/FeatureInfoModal";
import PlanDetailsCard from "@/components/saas/PlanDetailsCard";
import FeatureInfoModal, {
  FeatureInfoButton,
} from "@/components/saas/FeatureInfoModal";

const BILLING_CYCLES = [
  { value: "monthly", label: "Monthly (Every Month)" },
  { value: "quarterly", label: "Quarterly (Every 3 Months)" },
  { value: "yearly", label: "Yearly (Once a Year)" },
  { value: "lifetime", label: "One-Time / Lifetime" },
];

const FEATURE_CATEGORY_LABELS: Record<string, string> = {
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

const STORE_FEATURE_CATEGORIES = [
  "Core POS & Stock",
  "Portals & Messaging",
  "Compliance & Exports",
  "Analytics & Governance",
];

const SUPPLIER_FEATURE_CATEGORIES = [
  "Basic Orders",
  "Money & Payments",
  "Fast Delivery & Offers",
  "Expiry & Returns",
  "Team & Reports",
];

export default function SuperAdminPlansPage() {
  const [planScope, setPlanScope] = useState<"store" | "supplier">("store");
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [plans, setPlans] = useState<any[]>([]);
  const [featureRegistry, setFeatureRegistry] = useState<AnyFeatureMeta[]>([]);
  const [quotaRegistry, setQuotaRegistry] = useState<AnyQuotaMeta[]>([]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any | null>(null);
  const [form, setForm] = useState<any>(null);
  const [infoTarget, setInfoTarget] = useState<InfoModalTarget | null>(null);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/super-admin/plans?scope=${planScope}`, { cache: "no-store" });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.message || "Failed to load subscription plans");
      } else {
        setPlans(json.plans || []);
        setFeatureRegistry(json.featureRegistry || []);
        setQuotaRegistry(json.quotaRegistry || []);
      }
    } catch {
      toast.error("Could not load pricing plans");
    } finally {
      setLoading(false);
    }
  }, [planScope]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const openCreateModal = () => {
    const defaultFeatures: Record<string, boolean> = {};
    featureRegistry.forEach((f) => {
      if (planScope === "supplier") {
        defaultFeatures[f.key] = f.recommendedTier === "Free";
      } else {
        defaultFeatures[f.key] = f.key === "posBilling" || f.recommendedTier === "Starter";
      }
    });
    setEditingPlan(null);
    setForm({
      planScope,
      code: "",
      name: "",
      tagline: "",
      description: "",
      billingCycle: "monthly",
      intervalCount: 1,
      priceInr: planScope === "supplier" ? 499 : 999,
      setupFeeInr: 0,
      trialDays: planScope === "supplier" ? 0 : 14,
      sortOrder: (plans.length + 1) * 10,
      isPublic: true,
      isRecommended: false,
      isActive: true,
      maxBranches: 1,
      maxStaffUsers: 4,
      maxMedicines: 2500,
      maxMonthlyInvoices: 2500,
      maxSuppliers: 25,
      maxRxStorageMb: 500,
      maxCustomers: -1,
      maxDiscountSchemes: 5,
      maxConnectedStores: 20,
      maxSupplierStaff: 3,
      maxCatalogSkus: 1000,
      maxMonthlyOrders: 500,
      maxActiveSchemes: 5,
      features: defaultFeatures,
    });
    setModalOpen(true);
  };

  const openEditModal = (plan: any) => {
    setEditingPlan(plan);
    setForm({
      planScope: plan.planScope || planScope,
      code: plan.code,
      name: plan.name,
      tagline: plan.tagline || "",
      description: plan.description || "",
      billingCycle: plan.billingCycle,
      intervalCount: plan.intervalCount,
      priceInr: Number(plan.priceInr),
      setupFeeInr: Number(plan.setupFeeInr),
      trialDays: plan.trialDays,
      sortOrder: plan.sortOrder,
      isPublic: Boolean(plan.isPublic),
      isRecommended: Boolean(plan.isRecommended),
      isActive: Boolean(plan.isActive),
      maxBranches: plan.maxBranches,
      maxStaffUsers: plan.maxStaffUsers,
      maxMedicines: plan.maxMedicines,
      maxMonthlyInvoices: plan.maxMonthlyInvoices,
      maxSuppliers: plan.maxSuppliers,
      maxRxStorageMb: plan.maxRxStorageMb,
      maxCustomers: plan.maxCustomers,
      maxDiscountSchemes: plan.maxDiscountSchemes,
      maxConnectedStores: plan.maxConnectedStores ?? 2,
      maxSupplierStaff: plan.maxSupplierStaff ?? 1,
      maxCatalogSkus: plan.maxCatalogSkus ?? 0,
      maxMonthlyOrders: plan.maxMonthlyOrders ?? 50,
      maxActiveSchemes: plan.maxActiveSchemes ?? 0,
      features:
        plan.planScope === "supplier" || planScope === "supplier"
          ? {
              ...(plan.features || {}),
              supplierPoFulfillment: true,
              supplierDispatchTracking: true,
              supplierStoreChat: true,
              supplierSuppliedBatchesBasic: true,
            }
          : { ...(plan.features || {}), posBilling: true },
    });
    setModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const url = editingPlan
        ? `/api/super-admin/plans/${editingPlan.id}`
        : "/api/super-admin/plans";
      const method = editingPlan ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.message || "Failed to save subscription plan");
      } else {
        const syncState = json.plan?.razorpaySyncStatus;
        toast.success(
          editingPlan
            ? syncState === "synced" && json.billingChanged
              ? "Plan updated & new version synced to Razorpay"
              : syncState === "pending" || syncState === "failed"
              ? "Plan updated (Razorpay sync pending — click Check & Sync with Razorpay)"
              : "Plan updated successfully"
            : `Plan '${json.plan?.code}' created`
        );
        setModalOpen(false);
        await loadPlans();
      }
    } catch {
      toast.error("Network error saving plan");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOrArchive = async (plan: any) => {
    const hasHistory = (plan.totalSubscriptions || 0) > 0 || (plan.totalPayments || 0) > 0;
    const msg = hasHistory
      ? `Plan "${plan.name}" has ${plan.totalSubscriptions} subscription record(s). It will be safely ARCHIVED (hidden from public signups without impacting existing stores). Continue?`
      : `Delete unused plan "${plan.name}" (${plan.code}) permanently?`;
    if (!window.confirm(msg)) return;

    setDeletingId(plan.id);
    try {
      const res = await fetch(`/api/super-admin/plans/${plan.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.message || "Action failed");
      } else {
        toast.success(json.message || (json.archived ? "Plan archived" : "Plan deleted"));
        await loadPlans();
      }
    } catch {
      toast.error("Failed to remove or archive plan");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSyncOne = async (plan: any) => {
    setSyncingId(plan.id);
    try {
      const res = await fetch("/api/super-admin/plans/sync-razorpay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync_one", planId: plan.id }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.message || "Razorpay sync failed");
      } else {
        toast.success(json.message || "Synced to Razorpay");
      }
      await loadPlans();
    } catch {
      toast.error("Failed to sync plan with Razorpay");
    } finally {
      setSyncingId(null);
    }
  };

  const handleReconcileAll = async () => {
    setReconciling(true);
    try {
      const res = await fetch("/api/super-admin/plans/sync-razorpay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reconcile_all" }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || "Checked and synced all plans with Razorpay");
      } else {
        toast.error(json.message || "Some plans could not sync with Razorpay");
      }
      await loadPlans();
    } catch {
      toast.error("Failed to sync plans with Razorpay");
    } finally {
      setReconciling(false);
    }
  };

  const billingChangedWarning =
    editingPlan &&
    editingPlan.razorpayPlanId &&
    form &&
    (Number(form.priceInr) !== Number(editingPlan.priceInr) ||
      form.billingCycle !== editingPlan.billingCycle ||
      Number(form.intervalCount) !== Number(editingPlan.intervalCount));

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-teal-700" />
            <span>Pricing Plans &amp; Features</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Set plan prices, 8 usage limits, and choose which pharmacy features are included in each plan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1">
            <button
              type="button"
              onClick={() => setPlanScope("store")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                planScope === "store"
                  ? "bg-teal-700 text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Pharmacy Plans
            </button>
            <button
              type="button"
              onClick={() => setPlanScope("supplier")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                planScope === "supplier"
                  ? "bg-[#283566] text-white"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              Distributor Plans
            </button>
          </div>
          <button
            onClick={handleReconcileAll}
            disabled={reconciling || plans.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-teal-700 ${reconciling ? "animate-spin" : ""}`} />
            Check &amp; Sync with Razorpay
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Create Custom Plan
          </button>
        </div>
      </div>

      {/* Plans Grid */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-16 text-center text-slate-400 text-xs">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-teal-700" />
          Loading pricing plans...
        </div>
      ) : plans.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-14 text-center space-y-3">
          <CreditCard className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">No Pricing Plans Created Yet</h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Create your first pharmacy plan with custom price, usage limits, and included features.
          </p>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
          >
            <Plus className="w-4 h-4" />
            Create Custom Plan
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {plans.map((p) => (
            <PlanDetailsCard
              key={p.id}
              plan={p}
              featureRegistry={featureRegistry}
              quotaRegistry={quotaRegistry}
              isMuted={!p.isActive}
              topRightBadges={
                !p.isActive ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                    Archived
                  </span>
                ) : !p.isPublic ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                    Auto Trial Only
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Public
                  </span>
                )
              }
              metaSlot={
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-[11px] font-semibold">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700">
                      <Users className="w-3 h-3" /> {p.activeSubscribers} active ({p.totalSubscriptions} total)
                    </span>
                    <span
                      title={p.razorpaySyncError || p.razorpayPlanId || "Sync status"}
                      className={`px-2.5 py-0.5 rounded-lg uppercase ${
                        p.razorpaySyncStatus === "synced"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : p.razorpaySyncStatus === "failed"
                          ? "bg-rose-50 text-rose-700 border border-rose-200"
                          : p.razorpaySyncStatus === "pending"
                          ? "bg-amber-50 text-amber-700 border border-amber-200"
                          : "bg-slate-100 text-slate-500 border border-slate-200"
                      }`}
                    >
                      RZP: {p.razorpaySyncStatus}
                    </span>
                    {Number(p.priceInr) > 0 && p.billingCycle !== "lifetime" && (
                      <button
                        type="button"
                        onClick={() => handleSyncOne(p)}
                        disabled={syncingId === p.id}
                        title="Sync or create fresh version on Razorpay"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${syncingId === p.id ? "animate-spin" : ""}`} />
                        {p.razorpaySyncStatus === "failed" ? "Retry Sync" : "Sync RZP"}
                      </button>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400">Sort Order #{p.sortOrder}</span>
                </div>
              }
              footerSlot={
                <div className="flex items-center gap-2.5">
                  <button
                    onClick={() => openEditModal(p)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Plan, Price &amp; Features
                  </button>
                  <button
                    onClick={() => handleDeleteOrArchive(p)}
                    disabled={deletingId === p.id}
                    title={
                      p.totalSubscriptions > 0 || p.totalPayments > 0
                        ? "Archive plan (preserves existing subscriptions)"
                        : "Delete unused plan"
                    }
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                  >
                    {deletingId === p.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : p.totalSubscriptions > 0 || p.totalPayments > 0 ? (
                      <>
                        <Archive className="w-3.5 h-3.5" />
                        <span>Archive</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </>
                    )}
                  </button>
                </div>
              }
            />
          ))}
        </div>
      )}

      {/* Full Create / Edit Plan Modal */}
      {modalOpen && form && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  {editingPlan ? `Edit Plan — ${editingPlan.name} (${editingPlan.code})` : "Create Custom Plan"}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Set the plan price, store limits, and choose which features are included.
                </p>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePlan} className="overflow-y-auto p-6 space-y-6 text-xs">
              {editingPlan && (
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 flex items-start gap-2">
                  <Users className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600" />
                  <div>
                    <strong>Active Stores Impact:</strong>{" "}
                    <span className="font-extrabold">
                      {editingPlan.activeSubscribers ?? 0} active store(s)
                    </span>{" "}
                    using <code className="font-mono">{editingPlan.code}</code> will get the updated features and limits as soon as you save.
                  </div>
                </div>
              )}

              {billingChangedWarning && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <div>
                    <strong>New Razorpay Price Version:</strong> Changing the price or payment period creates a new Razorpay plan ID for new buyers. Existing stores keep their current price.
                  </div>
                </div>
              )}

              {/* Section 1: Pricing & Identity */}
              <div className="space-y-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  1. Plan Name &amp; Pricing
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Plan ID Code *</label>
                    <input
                      type="text"
                      required
                      disabled={Boolean(editingPlan)}
                      value={form.code}
                      onChange={(e) =>
                        setForm((s: any) => ({
                          ...s,
                          code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
                        }))
                      }
                      placeholder="e.g. GROWTH_YEARLY"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono uppercase disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Unique code in capital letters (cannot change after creating)
                    </p>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Plan Name *</label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm((s: any) => ({ ...s, name: e.target.value }))}
                      placeholder="e.g. Growth Pharmacy"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Shown on Home Page and Store Billing
                    </p>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Short Subtitle</label>
                    <input
                      type="text"
                      value={form.tagline}
                      onChange={(e) => setForm((s: any) => ({ ...s, tagline: e.target.value }))}
                      placeholder="e.g. Best for 2-3 branch pharmacies"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Short 1-line highlight shown below plan name
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block font-semibold text-slate-700 mb-1">Payment Repeat</label>
                    <select
                      value={form.billingCycle}
                      onChange={(e) => setForm((s: any) => ({ ...s, billingCycle: e.target.value }))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white"
                    >
                      {BILLING_CYCLES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Every (Count)</label>
                    <input
                      type="number"
                      min={1}
                      value={form.intervalCount}
                      onChange={(e) =>
                        setForm((s: any) => ({ ...s, intervalCount: Math.max(1, Number(e.target.value)) }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                    <p className="text-[10px] text-slate-400 mt-0.5">Usually 1</p>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Plan Price (₹) *</label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={form.priceInr}
                      onChange={(e) =>
                        setForm((s: any) => ({ ...s, priceInr: Math.max(0, Number(e.target.value)) }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 font-bold"
                    />
                    <p className="text-[10px] text-slate-400 mt-0.5">0 = Free (+18% GST)</p>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Joining Fee (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={form.setupFeeInr}
                      onChange={(e) =>
                        setForm((s: any) => ({ ...s, setupFeeInr: Math.max(0, Number(e.target.value)) }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                    <p className="text-[10px] text-slate-400 mt-0.5">One-time (0 = None)</p>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Free Trial Days</label>
                    <input
                      type="number"
                      min={0}
                      value={form.trialDays}
                      onChange={(e) =>
                        setForm((s: any) => ({ ...s, trialDays: Math.max(0, Number(e.target.value)) }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                    <p className="text-[10px] text-slate-400 mt-0.5">0 = No free trial</p>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Display Order</label>
                    <input
                      type="number"
                      value={form.sortOrder}
                      onChange={(e) => setForm((s: any) => ({ ...s, sortOrder: Number(e.target.value) }))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200"
                    />
                    <p className="text-[10px] text-slate-400 mt-0.5">Small number first</p>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Plan Description</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm((s: any) => ({ ...s, description: e.target.value }))}
                    placeholder="Explain in simple words who this plan is best for (shown on Home Page & Billing)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>

                <div className="flex flex-wrap gap-5 pt-1">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isPublic}
                      onChange={(e) => setForm((s: any) => ({ ...s, isPublic: e.target.checked }))}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Show on Home Page &amp; Store Billing (Public)
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isRecommended}
                      onChange={(e) => setForm((s: any) => ({ ...s, isRecommended: e.target.checked }))}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Show &quot;Recommended&quot; Badge
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) => setForm((s: any) => ({ ...s, isActive: e.target.checked }))}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Plan is Active (Uncheck to Hide)
                  </label>
                </div>
              </div>

              {/* Section 2: 8 Quota Limits */}
              <div className="border-t border-slate-100 pt-5 space-y-3">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    2. Store Usage Limits (8 Items)
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Set maximum counts for stores on this plan, or tick Unlimited for no limit.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {quotaRegistry.map((q) => {
                    const val = Number(form[q.key] ?? 1);
                    const isUnlimited = val === -1;
                    return (
                      <div key={q.key} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-bold text-slate-800 truncate">{q.label}</span>
                            <FeatureInfoButton
                              label={q.label}
                              onClick={() =>
                                setInfoTarget({
                                  kind: "quota",
                                  quota: q,
                                  planName: form.name || undefined,
                                  limitValue: val,
                                })
                              }
                            />
                          </div>
                          <label className="inline-flex items-center gap-1 text-[10px] font-bold text-teal-700 cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={isUnlimited}
                              onChange={(e) =>
                                setForm((s: any) => ({
                                  ...s,
                                  [q.key]: e.target.checked ? -1 : 10,
                                }))
                              }
                              className="rounded border-slate-300 text-teal-700"
                            />
                            Unlimited
                          </label>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            disabled={isUnlimited}
                            min={0}
                            value={isUnlimited ? "" : val}
                            placeholder={isUnlimited ? "∞ Unlimited" : "Limit"}
                            onChange={(e) =>
                              setForm((s: any) => ({
                                ...s,
                                [q.key]: Math.max(0, parseInt(e.target.value || "0", 10)),
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold disabled:bg-slate-100 disabled:text-slate-400"
                          />
                          <span className="text-[10px] font-semibold text-slate-500 shrink-0">{q.unit}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: 16-Feature Matrix Grouped by 4 Categories */}
              <div className="border-t border-slate-100 pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    3. Included Features ({featureRegistry.length} Options)
                  </h3>
                  <span className="text-[11px] font-medium text-slate-500">
                    Click any <strong>(i)</strong> button for a simple explanation &amp; store example
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(planScope === "supplier" ? SUPPLIER_FEATURE_CATEGORIES : STORE_FEATURE_CATEGORIES).map((category) => {
                    const items = featureRegistry.filter((f) => f.category === category);
                    if (items.length === 0) return null;
                    return (
                      <div key={category} className="border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                        <div className="text-[11px] font-extrabold text-teal-800 uppercase tracking-wide border-b border-slate-100 pb-1.5">
                          {FEATURE_CATEGORY_LABELS[category] || category}
                        </div>
                        <div className="space-y-2">
                          {items.map((feat) => {
                            const lockedCore =
                              feat.key === "posBilling" ||
                              feat.key === "supplierPoFulfillment" ||
                              feat.key === "supplierDispatchTracking" ||
                              feat.key === "supplierStoreChat" ||
                              feat.key === "supplierSuppliedBatchesBasic";
                            const checked = lockedCore ? true : Boolean(form.features?.[feat.key]);
                            return (
                              <label
                                key={feat.key}
                                className={`flex items-start gap-2.5 p-2 rounded-lg border transition-colors ${
                                  checked
                                    ? "bg-teal-50/40 border-teal-200"
                                    : "bg-white border-slate-100 hover:border-slate-200"
                                } ${lockedCore ? "opacity-80 cursor-not-allowed" : "cursor-pointer"}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={lockedCore}
                                  onChange={(e) =>
                                    setForm((s: any) => ({
                                      ...s,
                                      features: {
                                        ...s.features,
                                        [feat.key]: e.target.checked,
                                      },
                                    }))
                                  }
                                  className="mt-0.5 rounded border-slate-300 text-teal-700"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900">{feat.label}</span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-600">
                                        {feat.recommendedTier}
                                      </span>
                                      <FeatureInfoButton
                                        label={feat.label}
                                        size="sm"
                                        onClick={() =>
                                          setInfoTarget({
                                            kind: "feature",
                                            feature: feat,
                                            planName: form.name || undefined,
                                            included: checked,
                                          })
                                        }
                                      />
                                    </div>
                                  </div>
                                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                    {feat.description}
                                  </p>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Footer Buttons */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2 sticky bottom-0 bg-white py-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingPlan ? "Save Plan Changes" : "Create Custom Plan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <FeatureInfoModal target={infoTarget} onClose={() => setInfoTarget(null)} />
    </div>
  );
}
