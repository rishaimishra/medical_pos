"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Link2,
  Loader2,
  Megaphone,
  RotateCcw,
  Search,
  Send,
  X,
} from "lucide-react";

export function SupplierNetworkExtrasModal({
  mode,
  suppliers,
  defaultSupplierId,
  onClose,
  onCompleted,
}: {
  mode: "link_code" | "directory" | "returns" | null;
  suppliers: Array<{ id: number; name: string; connectionStatus?: string }>;
  defaultSupplierId?: number | null;
  onClose: () => void;
  onCompleted: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  // Mode: link_code
  const [inviteCode, setInviteCode] = useState("");

  // Mode: directory & RFQs
  const [dirSearch, setDirSearch] = useState("");
  const [distributors, setDistributors] = useState<any[]>([]);
  const [rfqs, setRfqs] = useState<any[]>([]);
  const [rfqForm, setRfqForm] = useState({ medicineName: "", quantity: "50", notes: "" });

  // Mode: returns
  const [retSupplierId, setRetSupplierId] = useState<string>(
    defaultSupplierId ? String(defaultSupplierId) : suppliers[0]?.id ? String(suppliers[0].id) : ""
  );
  const [retBatches, setRetBatches] = useState<any[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [retQty, setRetQty] = useState("1");
  const [retCondition, setRetCondition] = useState<"expired" | "near_expiry" | "damaged">("expired");
  const [retReason, setRetReason] = useState("Expired / near-expiry medicine return");
  const [claims, setClaims] = useState<any[]>([]);

  const loadDirectory = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/admin/suppliers/catalog?mode=directory&q=${encodeURIComponent(dirSearch.trim())}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (data.success) {
        setDistributors(data.distributors || []);
        setRfqs(data.rfqs || []);
      }
    } finally {
      setBusy(false);
    }
  }, [dirSearch]);

  const loadReturnsData = useCallback(async () => {
    setBusy(true);
    try {
      const [claimsRes, batchesRes] = await Promise.all([
        fetch("/api/admin/suppliers/returns", { cache: "no-store" }),
        retSupplierId
          ? fetch(`/api/admin/suppliers/returns?mode=batches&supplierId=${retSupplierId}`, {
              cache: "no-store",
            })
          : Promise.resolve(null),
      ]);
      const claimsJson = await claimsRes.json();
      if (claimsJson.success) setClaims(claimsJson.claims || []);
      if (batchesRes) {
        const bJson = await batchesRes.json();
        if (bJson.success) setRetBatches(bJson.batches || []);
      }
    } finally {
      setBusy(false);
    }
  }, [retSupplierId]);

  useEffect(() => {
    setError(null);
    setOkMsg(null);
    if (mode === "directory") loadDirectory();
    if (mode === "returns") loadReturnsData();
  }, [mode, loadDirectory, loadReturnsData]);

  if (!mode) return null;

  const handleLinkByCode = async (codeOverride?: string) => {
    const code = (codeOverride || inviteCode).trim().toUpperCase();
    if (!code) {
      setError("Please enter the Distributor's Invite Code (e.g. APEX-8A4C2B).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "link_by_invite_code", inviteCode: code }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onCompleted(data.message);
        onClose();
      } else {
        setError(data.message || "Could not connect distributor.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRfq = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/suppliers/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_rfq",
          medicineName: rfqForm.medicineName.trim(),
          quantity: parseInt(rfqForm.quantity || "1", 10),
          notes: rfqForm.notes.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setOkMsg(data.message);
        setRfqForm({ medicineName: "", quantity: "50", notes: "" });
        loadDirectory();
      } else {
        setError(data.message || "Failed to post Price Request.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptQuote = async (quoteId: number) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/suppliers/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept_quote", quoteId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onCompleted(data.message);
        onClose();
      } else {
        setError(data.message || "Could not accept quote.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendReturnClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const batch = retBatches.find((b) => String(b.id) === selectedBatchId);
    if (!retSupplierId || !batch) {
      setError("Please choose a supplier and an item batch to return.");
      return;
    }
    const qty = Math.max(1, parseInt(retQty || "1", 10));
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/suppliers/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierId: parseInt(retSupplierId, 10),
          reason: retReason.trim(),
          items: [
            {
              batchId: batch.id,
              medicineId: batch.medicineId,
              batchNo: batch.batchNo,
              itemName: batch.medicine?.name || "Medicine",
              quantity: Math.min(batch.quantity, qty),
              unitPrice: Number(batch.purchasePrice || batch.mrp || 10),
              condition: retCondition,
            },
          ],
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setOkMsg(data.message);
        setSelectedBatchId("");
        loadReturnsData();
      } else {
        setError(data.message || "Failed to send return claim.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-3xl w-full p-6 space-y-5 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            {mode === "link_code" && <Link2 className="w-5 h-5 text-[#0F6E56]" />}
            {mode === "directory" && <BadgeCheck className="w-5 h-5 text-emerald-600" />}
            {mode === "returns" && <RotateCcw className="w-5 h-5 text-rose-600" />}
            <h3 className="text-base font-extrabold text-slate-900">
              {mode === "link_code"
                ? "Connect Distributor Using Invite Code"
                : mode === "directory"
                ? "Verified Suppliers & Price Requests"
                : "Return Expired / Damaged Stock to Supplier"}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {okMsg && (
          <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{okMsg}</span>
          </div>
        )}

        {mode === "link_code" && (
          <div className="space-y-4 text-xs">
            <p className="text-slate-600">
              Ask your medicine distributor for their <strong>Invite Code</strong> from their Supplier Portal, enter it below, and orders &amp; price lists will sync automatically.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="e.g. SUP-8A2F1B"
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 font-mono font-bold uppercase focus:outline-none focus:border-[#0F6E56]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => handleLinkByCode()}
                className="px-5 py-2.5 rounded-xl bg-[#0F6E56] hover:bg-[#0b5643] text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Connect Now</span>
              </button>
            </div>
          </div>
        )}

        {mode === "directory" && (
          <div className="space-y-5 text-xs">
            <form onSubmit={handleCreateRfq} className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
              <h4 className="font-extrabold text-[#0F6E56] flex items-center gap-1.5">
                <Megaphone className="w-4 h-4" />
                <span>Post a Price Request (Ask Verified Distributors for Best Rate)</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  required
                  value={rfqForm.medicineName}
                  onChange={(e) => setRfqForm({ ...rfqForm, medicineName: e.target.value })}
                  placeholder="Medicine Name *"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
                <input
                  type="number"
                  min="1"
                  required
                  value={rfqForm.quantity}
                  onChange={(e) => setRfqForm({ ...rfqForm, quantity: e.target.value })}
                  placeholder="Qty"
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[#0F6E56] hover:bg-[#0b5643] text-white font-bold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" /> Ask Quotes
                </button>
              </div>
            </form>

            {rfqs.length > 0 && (
              <div className="space-y-2">
                <h4 className="font-extrabold text-slate-900">Your Recent Price Requests &amp; Quotes</h4>
                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {rfqs.map((r) => (
                    <div key={r.id} className="p-3 rounded-2xl border border-slate-200 space-y-2">
                      <div className="flex justify-between font-bold">
                        <span>
                          {r.medicineName} × {r.quantity} ({r.rfqNumber})
                        </span>
                        <span className="uppercase text-[10px] px-2 py-0.5 rounded-full bg-slate-100">
                          {r.status}
                        </span>
                      </div>
                      {(r.quotes || []).length === 0 ? (
                        <p className="text-[11px] text-slate-400">Waiting for Verified Suppliers to quote...</p>
                      ) : (
                        <div className="space-y-1">
                          {r.quotes.map((q: any) => (
                            <div
                              key={q.id}
                              className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2 rounded-xl"
                            >
                              <span>
                                <strong>{q.supplierAccount?.companyName}</strong>: ₹{Number(q.unitPrice).toFixed(2)}{" "}
                                (MRP ₹{Number(q.mrp).toFixed(2)}) {q.bonusText ? `• Offer: ${q.bonusText}` : ""}
                              </span>
                              {r.status === "open" ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleAcceptQuote(q.id)}
                                  className="px-3 py-1 rounded-lg bg-[#0F6E56] text-white font-bold text-[11px] cursor-pointer"
                                >
                                  Accept &amp; Create PO
                                </button>
                              ) : (
                                <span className="text-[10px] font-bold uppercase text-emerald-700">{q.status}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={dirSearch}
                    onChange={(e) => setDirSearch(e.target.value)}
                    placeholder="Search Verified Distributors by company, city, or medicine..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <button
                  type="button"
                  onClick={loadDirectory}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-white font-bold cursor-pointer"
                >
                  Search
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-56 overflow-y-auto">
                {distributors.map((d) => (
                  <div key={d.id} className="p-3.5 rounded-2xl border border-slate-200 flex justify-between gap-2">
                    <div>
                      <p className="font-extrabold text-slate-900 flex items-center gap-1">
                        {d.companyName}
                        <BadgeCheck className="w-3.5 h-3.5 text-emerald-600" />
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {[d.city, d.state].filter(Boolean).join(", ")} • {d._count?.catalogItems || 0} catalog items
                      </p>
                      {d.directorySummary && <p className="text-[11px] text-slate-600 mt-1">{d.directorySummary}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleLinkByCode(d.inviteCode)}
                      className="px-3 py-1.5 h-fit rounded-xl bg-[#0F6E56] text-white font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      Connect
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === "returns" && (
          <div className="space-y-4 text-xs">
            <form onSubmit={handleSendReturnClaim} className="p-4 rounded-2xl bg-rose-50/60 border border-rose-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Supplier *</label>
                  <select
                    value={retSupplierId}
                    onChange={(e) => setRetSupplierId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Batch to Return *</label>
                  <select
                    value={selectedBatchId}
                    onChange={(e) => setSelectedBatchId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="">Choose supplied batch...</option>
                    {retBatches.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.medicine?.name} • {b.batchNo} (Qty: {b.quantity}, Exp:{" "}
                        {new Date(b.expiryDate).toLocaleDateString("en-IN")})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Return Qty</label>
                  <input
                    type="number"
                    min="1"
                    value={retQty}
                    onChange={(e) => setRetQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Condition</label>
                  <select
                    value={retCondition}
                    onChange={(e) => setRetCondition(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="expired">Expired</option>
                    <option value="near_expiry">Near Expiry</option>
                    <option value="damaged">Damaged / Broken</option>
                  </select>
                </div>
              </div>
              <input
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
                placeholder="Reason..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                Send Return Claim to Supplier
              </button>
            </form>

            {claims.length > 0 && (
              <div className="space-y-2 max-h-52 overflow-y-auto">
                <h4 className="font-extrabold text-slate-900">Sent Return Claims &amp; Credit Notes</h4>
                {claims.map((c) => (
                  <div key={c.id} className="p-3 rounded-2xl border border-slate-200 flex justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900">
                        {c.claimNumber} • {c.supplier?.name}
                      </p>
                      <p className="text-[11px] text-slate-500">{c.reason}</p>
                    </div>
                    <div className="text-right">
                      <span className="font-black">₹{Number(c.totalAmount).toFixed(2)}</span>
                      <span className="block text-[10px] uppercase font-bold text-[#0F6E56]">
                        {c.status === "settled" && c.creditNote
                          ? `Credited (${c.creditNote.creditNoteNo})`
                          : c.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
