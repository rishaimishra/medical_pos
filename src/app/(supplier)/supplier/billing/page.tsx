"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import PlanDetailsCard from "@/components/saas/PlanDetailsCard";
import { useSupplierSubscriptionStore } from "@/stores/useSupplierSubscriptionStore";

declare global {
  interface Window {
    Razorpay: any;
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.getElementById("razorpay-checkout-js");
    if (existing) {
      existing.addEventListener("load", () => resolve(true));
      existing.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.id = "razorpay-checkout-js";
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function SupplierBillingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const highlightFeature = searchParams?.get("highlight") || "";

  const [authLoading, setAuthLoading] = useState(true);
  const [supplier, setSupplier] = useState<any>(null);
  const [payingPlanId, setPayingPlanId] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [invoiceModal, setInvoiceModal] = useState<any | null>(null);

  const {
    loading,
    loaded,
    entitlements,
    subscriptionDetails,
    accountInfo,
    platformCompany,
    usageMeters,
    plans,
    payments,
    featureRegistry,
    quotaRegistry,
    razorpayConfigured,
    fetchBillingStatus,
  } = useSupplierSubscriptionStore();

  useEffect(() => {
    fetch("/api/auth/supplier", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (!json?.authenticated || !json?.supplier) {
          router.replace("/supplier/login");
          return;
        }
        setSupplier(json.supplier);
        setAuthLoading(false);
        fetchBillingStatus();
      })
      .catch(() => router.replace("/supplier/login"));
  }, [router, fetchBillingStatus]);

  const canManageBilling =
    supplier?.role === "owner" ||
    (Array.isArray(supplier?.permissions) && supplier.permissions.includes("manage_billing"));

  const handleCheckout = useCallback(
    async (plan: any, preferredMode: "order" | "subscription" = "order") => {
      if (!canManageBilling) {
        setBannerMsg({
          type: "err",
          text: "Only your company owner can change or pay for distributor plans.",
        });
        return;
      }

      setPayingPlanId(plan.id);
      setBannerMsg(null);
      try {
        const res = await fetch("/api/supplier/billing/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planId: plan.id, mode: preferredMode }),
        });
        const init = await res.json();
        if (!res.ok || !init.success) {
          setBannerMsg({ type: "err", text: init.message || "Could not start payment." });
          return;
        }

        const scriptReady = await loadRazorpayScript();
        if (!scriptReady || !window.Razorpay) {
          setBannerMsg({
            type: "err",
            text: "Payment popup failed to load. Please check internet connection.",
          });
          return;
        }

        const rzp = new window.Razorpay({
          key: init.razorpayKeyId,
          name: platformCompany?.platformName || "Medical POS Distributor Suite",
          description: `${plan.name} (${plan.billingCycle})`,
          ...(init.mode === "subscription"
            ? { subscription_id: init.subscriptionId }
            : {
                order_id: init.orderId,
                amount: init.amountPaise,
                currency: init.currency || "INR",
              }),
          prefill: init.prefill,
          theme: { color: "#283566" },
          handler: async (response: any) => {
            try {
              const vRes = await fetch("/api/supplier/billing/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  planId: plan.id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_order_id: response.razorpay_order_id || null,
                  razorpay_subscription_id: response.razorpay_subscription_id || null,
                  razorpay_signature: response.razorpay_signature,
                  razorpay_customer_id: init.customerId || null,
                }),
              });
              const vJson = await vRes.json();
              if (vRes.ok && vJson.success) {
                setBannerMsg({
                  type: "ok",
                  text: vJson.message || `${plan.name} is now active!`,
                });
                await fetchBillingStatus();
              } else {
                setBannerMsg({
                  type: "err",
                  text: vJson.message || "Payment verification failed.",
                });
              }
            } catch {
              setBannerMsg({ type: "err", text: "Network error verifying payment." });
            }
          },
        });
        rzp.open();
      } catch {
        setBannerMsg({ type: "err", text: "Network error starting checkout." });
      } finally {
        setPayingPlanId(null);
      }
    },
    [canManageBilling, fetchBillingStatus, platformCompany]
  );

  const handleCancelRenewal = async () => {
    setCancelling(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/supplier/billing/status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel_subscription" }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setBannerMsg({ type: "ok", text: json.message });
        await fetchBillingStatus();
      } else {
        setBannerMsg({ type: "err", text: json.message || "Could not turn off auto-renew." });
      }
    } finally {
      setCancelling(false);
    }
  };

  if (authLoading || (loading && !loaded)) {
    return (
      <div className="min-h-screen bg-[#EEF0F8] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-[#283566]" />
        <p className="text-xs font-bold text-[#283566]">Loading your distributor plan &amp; billing...</p>
      </div>
    );
  }

  const highlightMeta = highlightFeature
    ? featureRegistry.find((f) => f.key === highlightFeature)
    : undefined;

  return (
    <div className="min-h-screen bg-[#EEF0F8] text-slate-900 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-indigo-200/80 p-5 shadow-xs">
          <div className="flex items-center gap-3">
            <Link
              href="/supplier/dashboard"
              className="p-2 rounded-xl bg-[#EEF0F8] hover:bg-indigo-100 text-[#283566] transition-colors"
              title="Back to Supplier Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-[#283566]" />
                <span>Distributor Plan &amp; Billing</span>
              </h1>
              <p className="text-xs text-slate-500">
                {accountInfo?.companyName || supplier?.companyName} • Invite Code:{" "}
                <span className="font-mono font-bold text-[#283566]">
                  {accountInfo?.inviteCode || supplier?.inviteCode}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchBillingStatus()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {bannerMsg && (
          <div
            className={`p-4 rounded-2xl border text-xs font-bold flex items-center gap-2.5 ${
              bannerMsg.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : "bg-rose-50 border-rose-200 text-rose-800"
            }`}
          >
            {bannerMsg.type === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{bannerMsg.text}</span>
          </div>
        )}

        {/* Current Plan & Usage Meters */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-gradient-to-br from-[#283566] to-[#394b8c] text-white rounded-3xl p-6 shadow-md flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-indigo-100 text-[10px] font-extrabold uppercase tracking-wider">
                <Sparkles className="w-3 h-3 text-amber-300" />
                Current Plan
              </span>
              <h2 className="text-2xl font-black tracking-tight">
                {entitlements?.planName || "Free Distributor"}
              </h2>
              <p className="text-xs text-indigo-100/90">
                Status:{" "}
                <strong className="uppercase text-white">
                  {entitlements?.subscriptionStatus || "active"}
                </strong>
                {subscriptionDetails?.currentPeriodEnd &&
                  Number(subscriptionDetails.currentPlanPriceInr || 0) > 0 && (
                    <>
                      {" "}
                      • Valid until{" "}
                      <strong>
                        {new Date(subscriptionDetails.currentPeriodEnd).toLocaleDateString("en-IN")}
                      </strong>
                    </>
                  )}
              </p>
              {subscriptionDetails?.prorationCreditInr > 0 && (
                <p className="text-[11px] bg-emerald-400/20 border border-emerald-300/30 rounded-xl px-3 py-2 text-emerald-100 font-semibold">
                  Upgrading now gives you{" "}
                  <strong>{formatInr(subscriptionDetails.prorationCreditInr)}</strong> discount from
                  your unused days!
                </p>
              )}
            </div>

            {subscriptionDetails &&
              Number(subscriptionDetails.currentPlanPriceInr || 0) > 0 &&
              subscriptionDetails.autoRenew &&
              !subscriptionDetails.cancelAtPeriodEnd &&
              canManageBilling && (
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancelRenewal}
                  className="w-fit px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white border border-white/20 cursor-pointer disabled:opacity-50"
                >
                  {cancelling ? "Turning off..." : "Turn Off Auto-Renew"}
                </button>
              )}
          </div>

          <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">Your Monthly Usage</h3>
              <span className="text-[11px] text-slate-500">Live limits for your current plan</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {usageMeters.map((m) => (
                <div key={m.key} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">{m.label}</span>
                    <span className="font-extrabold text-[#283566]">
                      {m.used} / {m.limit === -1 ? "Unlimited" : m.limit}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        m.limit !== -1 && m.percent >= 85 ? "bg-amber-500" : "bg-[#283566]"
                      }`}
                      style={{ width: `${m.limit === -1 ? 15 : Math.max(4, m.percent)}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-slate-500">{m.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 3-Tier Plans Grid (Free / Basic / Premium) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Choose Your Distributor Plan (Free, Basic &amp; Premium)
              </h2>
              <p className="text-xs text-slate-500">
                Tap any <strong>(i)</strong> icon to read a plain explanation and real distributor example.
              </p>
            </div>
            {!razorpayConfigured && (
              <span className="text-[11px] px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                Online checkout ready once Razorpay keys are configured
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
            {plans.map((plan) => {
              const isCurrent = entitlements?.planCode === plan.code;
              const price = Number(plan.priceInr || 0);
              const prorationCredit =
                !isCurrent &&
                price > Number(subscriptionDetails?.currentPlanPriceInr || 0)
                  ? Number(subscriptionDetails?.prorationCreditInr || 0)
                  : 0;
              const effectivePrice =
                prorationCredit > 0 ? Math.max(1, price - prorationCredit) : price;
              const isHighlighted = Boolean(highlightFeature && plan.features?.[highlightFeature]);

              return (
                <PlanDetailsCard
                  key={plan.id}
                  plan={plan}
                  featureRegistry={featureRegistry}
                  quotaRegistry={quotaRegistry}
                  isCurrent={isCurrent}
                  isHighlighted={isHighlighted}
                  highlightFeatureLabel={highlightMeta?.label}
                  effectivePriceInr={effectivePrice}
                  prorationCreditInr={prorationCredit}
                  showGstNote={price > 0}
                  footerSlot={
                    isCurrent ? (
                      <div className="w-full py-2.5 px-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold text-center flex items-center justify-center gap-1.5">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Active Plan</span>
                      </div>
                    ) : price <= 0 ? (
                      <div className="w-full py-2.5 px-4 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold text-center">
                        Always Free Starter Tier
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <button
                          type="button"
                          disabled={payingPlanId === plan.id || !canManageBilling || !razorpayConfigured}
                          onClick={() => handleCheckout(plan, "order")}
                          className="w-full py-2.5 px-4 rounded-xl bg-[#283566] hover:bg-[#1c264a] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer transition-colors"
                        >
                          {payingPlanId === plan.id
                            ? "Opening Payment..."
                            : `Pay ${formatInr(effectivePrice)} (+18% GST)`}
                        </button>
                        {plan.razorpayReady && (
                          <button
                            type="button"
                            disabled={payingPlanId === plan.id || !canManageBilling}
                            onClick={() => handleCheckout(plan, "subscription")}
                            className="w-full py-2 px-4 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[#283566] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            Start Monthly Auto-Pay
                          </button>
                        )}
                      </div>
                    )
                  }
                />
              );
            })}
          </div>
        </div>

        {/* Billing Invoices */}
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#283566]" />
              <span>Your Plan Payment Receipts &amp; GST Bills ({payments.length})</span>
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                  <th className="py-3 px-4">Invoice No</th>
                  <th className="py-3 px-4">Plan</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Total (incl. GST)</th>
                  <th className="py-3 px-4 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No paid plan bills yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((pay) => (
                    <tr key={pay.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-bold text-[#283566]">{pay.invoiceNo}</td>
                      <td className="py-3 px-4 font-bold text-slate-800">{pay.planName}</td>
                      <td className="py-3 px-4 text-slate-500">
                        {new Date(pay.paidAt || pay.createdAt).toLocaleDateString("en-IN")}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            pay.status === "captured"
                              ? "bg-emerald-100 text-emerald-800"
                              : pay.status === "refunded"
                              ? "bg-slate-100 text-slate-700"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {pay.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                        {formatInr(pay.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setInvoiceModal(pay)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" /> View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Printable Invoice Modal */}
      {invoiceModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => setInvoiceModal(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Tax Invoice {invoiceModal.invoiceNo}
                </h3>
                <p className="text-xs text-slate-500">{platformCompany?.platformName}</p>
              </div>
              <button
                type="button"
                onClick={() => setInvoiceModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Billed To:</span>
                <span className="font-bold text-slate-900">{accountInfo?.companyName}</span>
              </div>
              {accountInfo?.gstNo && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Buyer GSTIN:</span>
                  <span className="font-mono font-bold">{accountInfo.gstNo}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Plan:</span>
                <span className="font-bold">{invoiceModal.planName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Plan Amount:</span>
                <span>{formatInr(invoiceModal.amountSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">GST ({invoiceModal.gstPercent}%):</span>
                <span>{formatInr(invoiceModal.gstAmount)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-extrabold text-sm">
                <span>Total Paid:</span>
                <span>{formatInr(invoiceModal.totalAmount)}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#283566] text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SupplierBillingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#EEF0F8] flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-[#283566]" />
        </div>
      }
    >
      <SupplierBillingContent />
    </Suspense>
  );
}
