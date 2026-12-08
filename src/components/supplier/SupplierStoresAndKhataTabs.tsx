"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  IndianRupee,
  Loader2,
  Lock,
  Plus,
  Search,
  Send,
  Store,
  Trash2,
} from "lucide-react";
import { useSupplierSubscriptionStore } from "@/stores/useSupplierSubscriptionStore";
import {
  SupplierFeatureGate,
  promptSupplierUpgradeFromApiResponse,
} from "@/components/saas/SupplierFeatureGate";

export function ConnectedPharmaciesTab({
  canManageOwner,
  onStoresChanged,
}: {
  canManageOwner: boolean;
  onStoresChanged: () => void;
}) {
  const { openUpgradeModal } = useSupplierSubscriptionStore();
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<any>(null);
  const [connectedStores, setConnectedStores] = useState<any[]>([]);
  const [pendingFromStores, setPendingFromStores] = useState<any[]>([]);
  const [pendingToStores, setPendingToStores] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [maxConnectedStores, setMaxConnectedStores] = useState<number>(1);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadStores = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/supplier/stores", { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setAccount(data.account);
        setConnectedStores(data.connectedStores || []);
        setPendingFromStores(data.pendingFromStores || []);
        setPendingToStores(data.pendingToStores || []);
        setMaxConnectedStores(data.maxConnectedStores ?? 1);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  const handleSearchPharmacies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) {
      setNotice({ type: "err", text: "Type at least 2 letters of the pharmacy name or city." });
      return;
    }
    setSearching(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/supplier/stores?q=${encodeURIComponent(searchQuery.trim())}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (data.success) {
        setSearchResults(data.searchableStores || []);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleRequestJoin = async (storeId: number) => {
    setBusyId(storeId);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_join", storeId }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        await loadStores();
        onStoresChanged();
        setSearchResults((prev) =>
          prev.map((s) => (s.id === storeId ? { ...s, connectionStatus: "pending_store_approval" } : s))
        );
      } else {
        setNotice({ type: "err", text: data.message || "Could not send connection request." });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleInviteDecision = async (supplierRecordId: number, approve: boolean) => {
    setBusyId(supplierRecordId);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: approve ? "approve_store_invite" : "decline_store_invite",
          supplierRecordId,
        }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        await loadStores();
        onStoresChanged();
      } else {
        setNotice({ type: "err", text: data.message || "Could not update request." });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (supplierRecordId: number) => {
    setBusyId(supplierRecordId);
    setNotice(null);
    try {
      const res = await fetch(`/api/supplier/stores?id=${supplierRecordId}`, { method: "DELETE" });
      const data = await res.json();
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        await loadStores();
        onStoresChanged();
      } else {
        setNotice({ type: "err", text: data.message || "Failed to disconnect pharmacy." });
      }
    } finally {
      setBusyId(null);
    }
  };

  const copyInviteCode = () => {
    if (!account?.inviteCode) return;
    navigator.clipboard?.writeText(account.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const atLimit = maxConnectedStores !== -1 && connectedStores.length >= maxConnectedStores;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-3xl border border-indigo-200/80 p-6 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Store className="w-5 h-5 text-[#283566]" />
            <span>Connected Pharmacies</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Share your Invite Code with medical shops, or search for a pharmacy to connect in one login.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-4 py-2 rounded-2xl bg-[#EEF0F8] border border-indigo-200 flex items-center gap-2.5">
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-500">Your Distributor Code</p>
              <p className="text-sm font-mono font-black text-[#283566]">
                {account?.inviteCode || "..."}
              </p>
            </div>
            <button
              type="button"
              onClick={copyInviteCode}
              className="p-2 rounded-xl bg-white hover:bg-indigo-50 text-[#283566] border border-indigo-200 cursor-pointer"
              title="Copy Invite Code"
            >
              {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>

          <div className="px-3.5 py-2 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
            <span className="text-slate-500 font-semibold">Connected: </span>
            <strong className="text-slate-900">
              {connectedStores.length} / {maxConnectedStores === -1 ? "Unlimited" : maxConnectedStores}
            </strong>
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            notice.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {notice.type === "ok" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {atLimit && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-bold text-amber-900">
            You are using all {maxConnectedStores} pharmacy connection{maxConnectedStores === 1 ? "" : "s"} in your current plan.
          </p>
          <button
            type="button"
            onClick={() =>
              openUpgradeModal({
                resource: "maxConnectedStores",
                used: connectedStores.length,
                limit: maxConnectedStores,
              })
            }
            className="px-3.5 py-2 rounded-xl bg-[#283566] text-white text-xs font-bold cursor-pointer hover:bg-[#1e284f]"
          >
            Unlock More Pharmacies
          </button>
        </div>
      )}

      {/* Pending Invites sent by Pharmacies waiting for Supplier acceptance */}
      {pendingFromStores.length > 0 && (
        <div className="bg-white rounded-3xl border border-indigo-200 p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-[#283566]">
            Pharmacy Invitations Waiting for You ({pendingFromStores.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingFromStores.map((reqRow) => (
              <div
                key={reqRow.id}
                className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-extrabold text-slate-900">{reqRow.store?.storeName}</p>
                  <p className="text-xs text-slate-500">
                    {[reqRow.store?.city, reqRow.store?.state].filter(Boolean).join(", ") || "Medical Store"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === reqRow.id}
                    onClick={() => handleInviteDecision(reqRow.id, true)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyId === reqRow.id}
                    onClick={() => handleInviteDecision(reqRow.id, false)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Find & Request New Pharmacy Connection */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900">Find &amp; Connect with a Pharmacy Store</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Search pharmacies on Medical POS by shop name or city and send them a request to connect.
          </p>
        </div>
        <form onSubmit={handleSearchPharmacies} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pharmacy shop name or city..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#283566]"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>Find Pharmacy</span>
          </button>
        </form>

        {searchResults.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
            {searchResults.map((st) => (
              <div
                key={st.id}
                className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900 truncate">{st.storeName}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {[st.city, st.state].filter(Boolean).join(", ") || "Location not added"}
                  </p>
                </div>
                {st.connectionStatus === "linked" ? (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold shrink-0">
                    Connected
                  </span>
                ) : st.connectionStatus === "pending_store_approval" ? (
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">
                    Request Sent
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === st.id}
                    onClick={() => handleRequestJoin(st.id)}
                    className="px-3 py-1.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3 h-3" /> Connect
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Connected Pharmacies Table */}
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900">Your Active Pharmacy Buyers</h3>
          {pendingToStores.length > 0 && (
            <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
              {pendingToStores.length} waiting for pharmacy approval
            </span>
          )}
        </div>

        {loading ? (
          <div className="py-12 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
          </div>
        ) : connectedStores.length === 0 ? (
          <div className="py-12 text-center px-6 space-y-2">
            <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">No pharmacy connected yet</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Give your Invite Code <strong className="font-mono text-[#283566]">{account?.inviteCode}</strong> to any pharmacy owner using Medical POS, or search for them above.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {connectedStores.map((sup) => (
              <div key={sup.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-extrabold text-slate-900">{sup.store?.storeName}</p>
                  <p className="text-xs text-slate-500">
                    {[sup.store?.city, sup.store?.state].filter(Boolean).join(", ") || "Active Pharmacy"} •{" "}
                    Credit Period: <strong>{sup.paymentTerms} days</strong> • Orders:{" "}
                    <strong>{sup._count?.purchaseOrders || 0}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                    Connected
                  </span>
                  {canManageOwner && (
                    <button
                      type="button"
                      disabled={busyId === sup.id}
                      onClick={() => handleDisconnect(sup.id)}
                      className="p-2 rounded-xl border border-slate-200 hover:bg-rose-50 hover:border-rose-200 text-slate-500 hover:text-rose-600 cursor-pointer"
                      title="Disconnect Pharmacy"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function SupplierKhataTab({
  selectedStoreFilter,
  canSendReminders,
}: {
  selectedStoreFilter: string;
  canSendReminders: boolean;
}) {
  const { hasFeature, openUpgradeModal } = useSupplierSubscriptionStore();
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState({
    totalBilled: 0,
    totalPaid: 0,
    totalCreditNotes: 0,
    totalDue: 0,
    totalOverdue: 0,
  });
  const [pharmacies, setPharmacies] = useState<any[]>([]);
  const [entries, setEntries] = useState<any[]>([]);
  const [remindingId, setRemindingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadKhata = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/supplier/ledger?storeId=${encodeURIComponent(selectedStoreFilter)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (data.success) {
        setSummary(data.summary);
        setPharmacies(data.pharmacies || []);
        setEntries(data.entries || []);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedStoreFilter]);

  useEffect(() => {
    if (hasFeature("supplierReceivablesLedger")) {
      loadKhata();
    }
  }, [hasFeature, loadKhata]);

  const handleSendReminder = async (supplierId: number) => {
    if (!hasFeature("supplierPaymentReminders")) {
      openUpgradeModal({ featureKey: "supplierPaymentReminders" });
      return;
    }
    setRemindingId(supplierId);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ supplierId }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        loadKhata();
      } else {
        setNotice({ type: "err", text: data.message || "Could not send reminder." });
      }
    } finally {
      setRemindingId(null);
    }
  };

  const handleDownloadCsv = () => {
    if (!hasFeature("supplierStatementAndSlipExport")) {
      openUpgradeModal({ featureKey: "supplierStatementAndSlipExport" });
      return;
    }
    window.location.href = `/api/supplier/ledger?storeId=${encodeURIComponent(selectedStoreFilter)}&format=csv`;
  };

  const formatMoney = (v: number) =>
    `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <SupplierFeatureGate feature="supplierReceivablesLedger" title="Money Due Tracker (Digital Khata)">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-3xl border border-indigo-200/80 p-5 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <IndianRupee className="w-5 h-5 text-[#283566]" />
              <span>Money Due &amp; Digital Khata</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track bills sent, payments received, return credits, and overdue days for every pharmacy.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Statement (CSV)</span>
              {!hasFeature("supplierStatementAndSlipExport") && <Lock className="w-3 h-3 text-amber-600" />}
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
              notice.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-700"
            }`}
          >
            {notice.type === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-indigo-200/70 p-4">
            <p className="text-[11px] font-bold uppercase text-slate-400">Total Bills</p>
            <p className="text-xl font-black text-slate-900 mt-1">{formatMoney(summary.totalBilled)}</p>
          </div>
          <div className="bg-white rounded-2xl border border-emerald-200/70 p-4">
            <p className="text-[11px] font-bold uppercase text-emerald-600">Payments Received</p>
            <p className="text-xl font-black text-emerald-700 mt-1">{formatMoney(summary.totalPaid)}</p>
          </div>
          <div className="bg-white rounded-2xl border border-purple-200/70 p-4">
            <p className="text-[11px] font-bold uppercase text-purple-600">Return Credits</p>
            <p className="text-xl font-black text-purple-700 mt-1">{formatMoney(summary.totalCreditNotes)}</p>
          </div>
          <div className="bg-white rounded-2xl border border-rose-200 p-4">
            <p className="text-[11px] font-bold uppercase text-rose-600">Balance Still Due</p>
            <p className="text-xl font-black text-rose-700 mt-1">{formatMoney(summary.totalDue)}</p>
            {summary.totalOverdue > 0 && (
              <p className="text-[11px] font-bold text-rose-600 mt-0.5">
                Overdue: {formatMoney(summary.totalOverdue)}
              </p>
            )}
          </div>
        </div>

        {/* Pharmacy-wise Khata Table */}
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-100">
            <h3 className="text-sm font-extrabold text-slate-900">Money Due by Pharmacy</h3>
          </div>
          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
            </div>
          ) : pharmacies.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No confirmed orders or Khata balances found yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                    <th className="py-3 px-4 font-bold">Pharmacy</th>
                    <th className="py-3 px-4 font-bold text-right">Total Bills</th>
                    <th className="py-3 px-4 font-bold text-right">Paid + Credits</th>
                    <th className="py-3 px-4 font-bold text-right">Balance Due</th>
                    <th className="py-3 px-4 font-bold text-right">0–15 Days</th>
                    <th className="py-3 px-4 font-bold text-right">16–30 Days</th>
                    <th className="py-3 px-4 font-bold text-right">30+ Days Late</th>
                    <th className="py-3 px-4 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pharmacies.map((p) => (
                    <tr key={p.supplierId} className="hover:bg-indigo-50/20">
                      <td className="py-3.5 px-4">
                        <p className="font-extrabold text-slate-900">{p.storeName}</p>
                        <p className="text-[11px] text-slate-500">
                          {p.city || "Pharmacy"} • {p.paymentTermsDays}-day credit
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold">{formatMoney(p.totalBilled)}</td>
                      <td className="py-3.5 px-4 text-right text-emerald-700 font-semibold">
                        {formatMoney(p.totalPaid + p.totalCreditNotes)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-black text-slate-900">
                        {formatMoney(p.balanceDue)}
                      </td>
                      <td className="py-3.5 px-4 text-right text-slate-600">{formatMoney(p.bucket0To15)}</td>
                      <td className="py-3.5 px-4 text-right text-amber-700">{formatMoney(p.bucket16To30)}</td>
                      <td className="py-3.5 px-4 text-right font-bold text-rose-600">
                        {formatMoney(p.bucket31Plus)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {p.balanceDue > 0 && canSendReminders ? (
                          <button
                            type="button"
                            disabled={remindingId === p.supplierId}
                            onClick={() => handleSendReminder(p.supplierId)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {remindingId === p.supplierId ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Send className="w-3 h-3" />
                            )}
                            <span>Send Reminder</span>
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-emerald-600">
                            {p.balanceDue <= 0 ? "Settled" : "View Only"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent Khata Entries */}
        {entries.length > 0 && (
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-slate-100">
              <h3 className="text-sm font-extrabold text-slate-900">Recent Bills, Payments &amp; Credit Notes</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                    <th className="py-2.5 px-4 font-bold">Date</th>
                    <th className="py-2.5 px-4 font-bold">Pharmacy</th>
                    <th className="py-2.5 px-4 font-bold">Type</th>
                    <th className="py-2.5 px-4 font-bold">Reference</th>
                    <th className="py-2.5 px-4 font-bold text-right">Bill (+)</th>
                    <th className="py-2.5 px-4 font-bold text-right">Received / Credit (-)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entries.slice(0, 40).map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 text-slate-500">
                        {new Date(e.date).toLocaleDateString("en-IN")}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-800">{e.storeName}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            e.type === "bill"
                              ? "bg-amber-100 text-amber-800"
                              : e.type === "payment"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-purple-100 text-purple-700"
                          }`}
                        >
                          {e.type === "bill"
                            ? "Order Bill"
                            : e.type === "payment"
                            ? "Payment Received"
                            : "Return Credit"}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700">{e.reference}</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                        {e.debit > 0 ? formatMoney(e.debit) : "—"}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-emerald-700">
                        {e.credit > 0 ? formatMoney(e.credit) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </SupplierFeatureGate>
  );
}
