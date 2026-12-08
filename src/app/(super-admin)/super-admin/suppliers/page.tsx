"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Building2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Truck,
  Users,
} from "lucide-react";
import { toast } from "@/stores/useToastStore";

function formatInr(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export default function SuperAdminSuppliersPage() {
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        planCode: planFilter,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await fetch(`/api/super-admin/suppliers?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (json.success) {
        setSuppliers(json.suppliers || []);
        setPlans(json.plans || []);
        setSummary(json.summary || null);
      } else {
        toast.error(json.message || "Failed to load distributors");
      }
    } catch {
      toast.error("Could not load distributors");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, planFilter]);

  useEffect(() => {
    const t = setTimeout(() => loadSuppliers(), 150);
    return () => clearTimeout(t);
  }, [loadSuppliers]);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#283566]" />
            <span>All Distributors &amp; Suppliers</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            See every registered medicine distributor, their plan, connected pharmacies, staff logins, and activity.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSuppliers}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold text-slate-500">Total Distributors</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">
            {summary?.totalDistributors ?? 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-4">
          <div className="text-[11px] font-bold text-slate-500">Paid Plans (Basic/Premium)</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">
            {summary?.paidDistributors ?? 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold text-slate-500">Free Tier</div>
          <div className="text-2xl font-extrabold text-slate-700 mt-1">
            {summary?.freeDistributors ?? 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-indigo-200 p-4">
          <div className="text-[11px] font-bold text-slate-500">Verified in Directory</div>
          <div className="text-2xl font-extrabold text-[#283566] mt-1">
            {summary?.verifiedDirectoryCount ?? 0}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-teal-200 p-4">
          <div className="text-[11px] font-bold text-slate-500">Monthly Plan Income</div>
          <div className="text-xl font-extrabold text-teal-700 mt-1">
            {formatInr(summary?.monthlyPlanRevenue ?? 0)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, GSTIN, city, email, or invite code..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#283566]"
          />
        </div>
        <select
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
        >
          <option value="all">All Plans</option>
          {plans.map((p) => (
            <option key={p.id} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="grace_period">Payment Grace</option>
          <option value="suspended">Paused / Suspended</option>
        </select>
      </div>

      {/* Distributors Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
                <th className="py-3 px-4">Distributor Company</th>
                <th className="py-3 px-4">Plan &amp; Status</th>
                <th className="py-3 px-4">Pharmacies Linked</th>
                <th className="py-3 px-4">Staff / Catalog</th>
                <th className="py-3 px-4">Orders (Month / Total)</th>
                <th className="py-3 px-4 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#283566]" />
                    Loading distributors...
                  </td>
                </tr>
              ) : suppliers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    No distributor accounts match your filter.
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-slate-900">{s.companyName}</span>
                        {s.isVerifiedDirectory && (
                          <span
                            title="Verified in Pharmacy Search Directory"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-indigo-50 text-[#283566] border border-indigo-200 text-[9px] font-extrabold"
                          >
                            <BadgeCheck className="w-3 h-3" /> Verified
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {s.email} • {s.phone} {s.city ? `• ${s.city}` : ""}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        Invite: {s.inviteCode} {s.gstNo ? `• GST: ${s.gstNo}` : ""}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#283566]">{s.planName}</div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            s.accountStatus === "suspended"
                              ? "bg-rose-100 text-rose-700"
                              : s.accountStatus === "grace_period"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {s.accountStatus === "suspended" ? "Paused" : s.accountStatus}
                        </span>
                        {s.planPrice > 0 && (
                          <span className="text-[10px] font-semibold text-slate-500">
                            {formatInr(s.planPrice)}/mo
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="inline-flex items-center gap-1 font-bold text-slate-800">
                        <Building2 className="w-3.5 h-3.5 text-teal-700" />
                        <span>{s.connectedStoresCount} pharmacy(s)</span>
                      </div>
                      {s.connectedStoresPreview?.length > 0 && (
                        <div className="text-[10px] text-slate-500 truncate max-w-[180px] mt-0.5">
                          {s.connectedStoresPreview.join(", ")}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1 text-slate-700 font-semibold">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        <span>
                          {s.activeStaffCount}/{s.staffCount} staff
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {s.catalogCount} price list items
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700">
                      <div>{s.monthlyOrdersCount} this month</div>
                      <div className="text-[10px] text-slate-400">{s.totalOrdersCount} all-time</div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Link
                        href={`/super-admin/suppliers/${s.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#283566] hover:bg-[#1b2449] text-white text-[11px] font-bold"
                      >
                        <span>360° Details</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
