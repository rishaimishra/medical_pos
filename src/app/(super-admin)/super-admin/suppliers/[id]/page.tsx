"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Building2,
  CheckCircle2,
  CreditCard,
  KeyRound,
  Loader2,
  ShieldAlert,
  Sliders,
  Truck,
  Users,
  X,
} from "lucide-react";
import { toast } from "@/stores/useToastStore";

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export default function SuperAdminSupplierDetailPage() {
  const params = useParams();
  const router = useRouter();
  const supplierAccountId = String(params?.id || "");

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<"overview" | "stores" | "staff" | "billing" | "audit">("overview");

  const [impOpen, setImpOpen] = useState(false);
  const [impReason, setImpReason] = useState("");
  const [grantOpen, setGrantOpen] = useState(false);
  const [grantPlanId, setGrantPlanId] = useState("");
  const [grantDays, setGrantDays] = useState("30");
  const [grantNotes, setGrantNotes] = useState("");
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [offPlanId, setOffPlanId] = useState("");
  const [offAmount, setOffAmount] = useState("");
  const [offDays, setOffDays] = useState("30");
  const [offMethod, setOffMethod] = useState("bank_neft");
  const [offNotes, setOffNotes] = useState("");
  const [pwUser, setPwUser] = useState<any>(null);
  const [newUserPw, setNewUserPw] = useState("");
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideLimits, setOverrideLimits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/super-admin/suppliers/${supplierAccountId}`, { cache: "no-store" });
      const json = await res.json();
      if (json.success) {
        setData(json);
        if (json.plans?.length && !grantPlanId) {
          setGrantPlanId(String(json.plans[0].id));
          setOffPlanId(String(json.plans[0].id));
        }
      } else {
        toast.error(json.message || "Failed to load distributor");
      }
    } catch {
      toast.error("Network error loading distributor profile");
    } finally {
      setLoading(false);
    }
  }, [supplierAccountId, grantPlanId]);

  useEffect(() => {
    if (supplierAccountId) loadWorkspace();
  }, [supplierAccountId, loadWorkspace]);

  const handlePatch = async (payload: any, okMsg: string) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/super-admin/suppliers/${supplierAccountId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || okMsg);
        await loadWorkspace();
        return true;
      } else {
        toast.error(json.message || "Action failed");
        return false;
      }
    } finally {
      setSaving(false);
    }
  };

  const handleImpersonate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/super-admin/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountType: "supplier",
          supplierAccountId: Number(supplierAccountId),
          reason: impReason,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success("Entered audited Distributor Support View (30m limit)");
        router.push(json.redirectUrl || "/supplier/dashboard");
      } else {
        toast.error(json.message || "Failed to launch Support View");
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="p-16 text-center text-slate-400 text-xs">
        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#283566]" />
        Loading distributor 360° workspace...
      </div>
    );
  }

  const acc = data.account;
  const ent = data.entitlements;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Top Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/super-admin/suppliers"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold text-slate-900">{acc.companyName}</h1>
              {acc.isVerifiedDirectory && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-[#283566] border border-indigo-200 text-[10px] font-extrabold">
                  <BadgeCheck className="w-3 h-3" /> Verified Supplier
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  acc.accountStatus === "suspended"
                    ? "bg-rose-100 text-rose-700"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {acc.accountStatus === "suspended" ? "Paused" : acc.accountStatus}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {acc.email} • {acc.phone} • Invite Code:{" "}
              <span className="font-mono font-bold text-[#283566]">{acc.inviteCode}</span>
              {acc.gstNo ? ` • GST: ${acc.gstNo}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              handlePatch(
                { action: "toggle_verified_directory", isVerifiedDirectory: !acc.isVerifiedDirectory },
                "Updated directory verification"
              )
            }
            className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[#283566] text-xs font-bold cursor-pointer"
          >
            {acc.isVerifiedDirectory ? "Remove Verified Badge" : "Mark Verified"}
          </button>
          <button
            type="button"
            onClick={() => setImpOpen(true)}
            className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold cursor-pointer"
          >
            Open Support View
          </button>
          <button
            type="button"
            onClick={() =>
              handlePatch(
                {
                  action: "toggle_account_status",
                  accountStatus: acc.accountStatus === "suspended" ? "active" : "suspended",
                  reason: acc.accountStatus === "suspended" ? null : "Paused by CEO / Super Admin",
                },
                "Account status updated"
              )
            }
            className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              acc.accountStatus === "suspended"
                ? "bg-emerald-600 text-white"
                : "bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100"
            }`}
          >
            {acc.accountStatus === "suspended" ? "Reactivate Account" : "Pause Account"}
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: "overview", label: "Overview & Usage", icon: Truck },
          { key: "stores", label: `Pharmacies (${data.linkedStores.length})`, icon: Building2 },
          { key: "staff", label: `Staff & Roles (${data.staffUsers.length})`, icon: Users },
          { key: "billing", label: `Plan & Bills (${data.payments.length})`, icon: CreditCard },
          { key: "audit", label: `Activity History (${data.supplierAuditLogs.length})`, icon: Activity },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key as any)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                tab === t.key
                  ? "bg-[#283566] text-white"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB: OVERVIEW */}
      {tab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900">Active Plan &amp; Controls</h3>
            <div className="p-4 rounded-2xl bg-[#EEF0F8] border border-indigo-200 flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase font-bold text-slate-500">Current Plan</p>
                <p className="text-lg font-black text-[#283566]">{ent.planName}</p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Status: <strong className="uppercase">{ent.subscriptionStatus}</strong>
                  {ent.currentPeriodEnd && ` • Ends ${new Date(ent.currentPeriodEnd).toLocaleDateString("en-IN")}`}
                </p>
              </div>
              <span className="font-mono text-[10px] px-2 py-1 rounded-lg bg-white border border-indigo-200 font-bold text-[#283566]">
                {ent.planCode}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setGrantOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-[#283566] text-white text-xs font-bold cursor-pointer"
              >
                Assign / Change Plan
              </button>
              <button
                type="button"
                onClick={() => {
                  const initMap: Record<string, string> = {};
                  data.quotaRegistry.forEach((q: any) => {
                    initMap[q.key] = String(data.customLimits?.[q.key] ?? ent.limits[q.key]);
                  });
                  setOverrideLimits(initMap);
                  setOverrideOpen(true);
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" /> Custom Limits
              </button>
              <button
                type="button"
                onClick={() => setOfflineOpen(true)}
                className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
              >
                Record Offline Payment
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">Live Usage vs Plan Limits</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.quotaRegistry.map((q: any) => {
                const used = data.usage[q.key] ?? 0;
                const limit = ent.limits[q.key];
                return (
                  <div key={q.key} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-slate-700">{q.label}</span>
                      <span className="text-[#283566]">
                        {used} / {limit === -1 ? "Unlimited" : limit}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">{q.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB: LINKED STORES */}
      {tab === "stores" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                <th className="py-3 px-4">Pharmacy Store</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Connection</th>
                <th className="py-3 px-4">Credit Terms</th>
                <th className="py-3 px-4">Orders / Batches</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.linkedStores.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    Not linked to any pharmacy store yet.
                  </td>
                </tr>
              ) : (
                data.linkedStores.map((s: any) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {s.storeId ? (
                        <Link href={`/super-admin/stores/${s.storeId}`} className="text-[#283566] hover:underline">
                          {s.storeName}
                        </Link>
                      ) : (
                        s.storeName
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {[s.city, s.state].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[10px] font-bold uppercase">
                        {s.connectionStatus.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="py-3 px-4">{s.paymentTerms} days</td>
                    <td className="py-3 px-4 font-semibold">
                      {s.ordersCount} POs • {s.batchesCount} batches
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: STAFF & ROLES */}
      {tab === "staff" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                <th className="py-3 px-4">Staff Member</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Login</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.staffUsers.map((u: any) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-bold text-slate-900">{u.name}</div>
                    <div className="text-[11px] text-slate-500">
                      @{u.username} • {u.email}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-[#283566] font-bold text-[10px] uppercase">
                      {u.customRoleName || u.role}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        u.active ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      {u.active ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-500">
                    {u.lastLogin ? new Date(u.lastLogin).toLocaleString("en-IN") : "Never"}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => setPwUser(u)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-bold cursor-pointer"
                    >
                      <KeyRound className="w-3 h-3 inline mr-1" /> Reset Password
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handlePatch(
                          { action: "toggle_user_active", userId: u.id, active: !u.active },
                          "Staff status updated"
                        )
                      }
                      className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-bold cursor-pointer"
                    >
                      {u.active ? "Disable" : "Enable"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: BILLING & INVOICES */}
      {tab === "billing" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                <th className="py-3 px-4">Invoice No</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Method / Type</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Total (incl. GST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.payments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    No subscription bills recorded yet.
                  </td>
                </tr>
              ) : (
                data.payments.map((p: any) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono font-bold text-[#283566]">{p.invoiceNo}</td>
                    <td className="py-3 px-4 font-bold">{p.plan?.name}</td>
                    <td className="py-3 px-4 text-slate-600">{p.paymentMethod || p.paymentType}</td>
                    <td className="py-3 px-4 uppercase font-bold text-[10px]">{p.status}</td>
                    <td className="py-3 px-4 text-right font-extrabold">{formatInr(p.totalAmount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: AUDIT LOGS */}
      {tab === "audit" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4">Staff</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">IP</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.supplierAuditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    No activity history recorded yet.
                  </td>
                </tr>
              ) : (
                data.supplierAuditLogs.map((l: any) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 text-slate-500">
                      {new Date(l.createdAt).toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 px-4 font-bold">
                      {l.supplierUser?.name || "System"} ({l.supplierUser?.role || "system"})
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] font-bold text-[#283566]">
                      {l.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{l.ipAddress}</td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-sm truncate">{l.details || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Support View Modal */}
      {impOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleImpersonate} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-extrabold">Open Distributor Support View</h3>
              <button type="button" onClick={() => setImpOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Logs you into <strong>{acc.companyName}</strong> for 30 minutes to help troubleshoot. Every action is recorded.
            </p>
            <input
              type="text"
              required
              minLength={5}
              value={impReason}
              onChange={(e) => setImpReason(e.target.value)}
              placeholder="Reason (e.g. Helping check dispatch or Khata issue)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setImpOpen(false)} className="px-4 py-2 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold cursor-pointer">
                Launch Support View
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Grant Plan Modal */}
      {grantOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await handlePatch(
                { action: "grant_plan", planId: Number(grantPlanId), periodDays: Number(grantDays), notes: grantNotes },
                "Plan assigned"
              );
              if (ok) setGrantOpen(false);
            }}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-extrabold">Assign Plan to {acc.companyName}</h3>
              <button type="button" onClick={() => setGrantOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="font-bold block mb-1">Select Distributor Plan</label>
              <select
                value={grantPlanId}
                onChange={(e) => setGrantPlanId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              >
                {data.plans.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatInr(p.priceInr)}/{p.billingCycle})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold block mb-1">Valid Days</label>
              <input
                type="number"
                min={1}
                value={grantDays}
                onChange={(e) => setGrantDays(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">Notes</label>
              <input
                type="text"
                value={grantNotes}
                onChange={(e) => setGrantNotes(e.target.value)}
                placeholder="Optional note"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGrantOpen(false)} className="px-4 py-2 font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#283566] text-white font-bold cursor-pointer">
                Assign Plan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Custom Limits Modal */}
      {overrideOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const parsed: Record<string, number> = {};
              for (const [k, v] of Object.entries(overrideLimits)) {
                parsed[k] = parseInt(v, 10);
              }
              const ok = await handlePatch(
                { action: "set_custom_overrides", customLimits: parsed },
                "Custom limits saved"
              );
              if (ok) setOverrideOpen(false);
            }}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-extrabold">Custom Limits (-1 = Unlimited)</h3>
              <button type="button" onClick={() => setOverrideOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5">
              {data.quotaRegistry.map((q: any) => (
                <div key={q.key} className="flex items-center justify-between gap-3">
                  <label className="font-bold text-slate-700">{q.label}</label>
                  <input
                    type="number"
                    min={-1}
                    value={overrideLimits[q.key] ?? ""}
                    onChange={(e) => setOverrideLimits((s) => ({ ...s, [q.key]: e.target.value }))}
                    className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 text-right font-bold"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOverrideOpen(false)} className="px-4 py-2 font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#283566] text-white font-bold cursor-pointer">
                Save Limits
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Offline Payment Modal */}
      {offlineOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await handlePatch(
                {
                  action: "record_offline_payment",
                  planId: Number(offPlanId),
                  amountSubtotal: offAmount ? Number(offAmount) : undefined,
                  periodDays: Number(offDays),
                  paymentMethod: offMethod,
                  referenceNotes: offNotes,
                },
                "Offline payment recorded"
              );
              if (ok) setOfflineOpen(false);
            }}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 text-xs"
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-extrabold">Record Offline Payment</h3>
              <button type="button" onClick={() => setOfflineOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="font-bold block mb-1">Plan</label>
              <select
                value={offPlanId}
                onChange={(e) => setOffPlanId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              >
                {data.plans.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatInr(p.priceInr)})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold block mb-1">Subtotal (₹, blank = plan price)</label>
                <input
                  type="number"
                  min={0}
                  value={offAmount}
                  onChange={(e) => setOffAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Valid Days</label>
                <input
                  type="number"
                  min={1}
                  value={offDays}
                  onChange={(e) => setOffDays(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="font-bold block mb-1">Method &amp; Reference</label>
              <input
                type="text"
                value={offNotes}
                onChange={(e) => setOffNotes(e.target.value)}
                placeholder="e.g. UPI UTR / NEFT Ref"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOfflineOpen(false)} className="px-4 py-2 font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
                Save Payment &amp; Activate
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Staff Password Modal */}
      {pwUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await handlePatch(
                { action: "reset_user_password", userId: pwUser.id, newPassword: newUserPw },
                "Password reset"
              );
              if (ok) {
                setPwUser(null);
                setNewUserPw("");
              }
            }}
            className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-3 text-xs"
          >
            <h3 className="text-base font-extrabold">Reset Password for {pwUser.username}</h3>
            <input
              type="password"
              required
              minLength={6}
              value={newUserPw}
              onChange={(e) => setNewUserPw(e.target.value)}
              placeholder="New password (min 6 chars)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPwUser(null)} className="px-4 py-2 font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#283566] text-white font-bold cursor-pointer">
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
