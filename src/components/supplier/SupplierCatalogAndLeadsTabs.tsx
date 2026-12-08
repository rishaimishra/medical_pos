"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Download,
  Loader2,
  Megaphone,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import { useSupplierSubscriptionStore } from "@/stores/useSupplierSubscriptionStore";
import {
  SupplierFeatureGate,
  promptSupplierUpgradeFromApiResponse,
} from "@/components/saas/SupplierFeatureGate";

export function SupplierCatalogTab({ canManageCatalog }: { canManageCatalog: boolean }) {
  const { hasFeature } = useSupplierSubscriptionStore();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [counts, setCounts] = useState({ total: 0, activeSchemes: 0 });
  const [q, setQ] = useState("");
  const [schemeOnly, setSchemeOnly] = useState(false);

  const [form, setForm] = useState({
    medicineName: "",
    genericName: "",
    company: "",
    category: "Tablet",
    wholesaleRate: "",
    mrp: "",
    bonusBuyQty: "10",
    bonusFreeQty: "1",
    schemeActive: false,
    schemeLabel: "",
  });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (schemeOnly) params.set("schemeOnly", "true");
      const res = await fetch(`/api/supplier/catalog?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setItems(data.items || []);
        setCounts(data.counts || { total: 0, activeSchemes: 0 });
      }
    } finally {
      setLoading(false);
    }
  }, [q, schemeOnly]);

  useEffect(() => {
    if (hasFeature("supplierCatalogAndSchemes")) {
      loadCatalog();
    }
  }, [hasFeature, loadCatalog]);

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          wholesaleRate: parseFloat(form.wholesaleRate),
          mrp: parseFloat(form.mrp),
          bonusBuyQty: form.schemeActive ? parseInt(form.bonusBuyQty || "0", 10) : 0,
          bonusFreeQty: form.schemeActive ? parseInt(form.bonusFreeQty || "0", 10) : 0,
        }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        setForm({
          medicineName: "",
          genericName: "",
          company: "",
          category: "Tablet",
          wholesaleRate: "",
          mrp: "",
          bonusBuyQty: "10",
          bonusFreeQty: "1",
          schemeActive: false,
          schemeLabel: "",
        });
        loadCatalog();
      } else {
        setNotice({ type: "err", text: data.message || "Could not add medicine." });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setNotice(null);
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        setNotice({ type: "err", text: "CSV file looks empty. Download the sample file first." });
        return;
      }

      const splitCsvLine = (line: string) => {
        const out: string[] = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') inQuotes = !inQuotes;
          else if (ch === "," && !inQuotes) {
            out.push(cur.trim());
            cur = "";
          } else {
            cur += ch;
          }
        }
        out.push(cur.trim());
        return out;
      };

      const rows = lines.slice(1).map((line) => {
        const cols = splitCsvLine(line);
        const buy = parseInt(cols[8] || "0", 10) || 0;
        const free = parseInt(cols[9] || "0", 10) || 0;
        return {
          medicineName: cols[0] || "",
          genericName: cols[1] || "",
          company: cols[2] || "",
          category: cols[3] || "Tablet",
          hsnCode: cols[4] || "",
          gstPercent: parseFloat(cols[5] || "12") || 12,
          wholesaleRate: parseFloat(cols[6] || "0") || 0,
          mrp: parseFloat(cols[7] || "0") || 0,
          bonusBuyQty: buy,
          bonusFreeQty: free,
          schemeLabel: cols[10] || "",
          schemeActive: buy > 0 && free > 0,
        };
      });

      const res = await fetch("/api/supplier/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        loadCatalog();
      } else {
        setNotice({ type: "err", text: data.message || "CSV import failed." });
      }
    } catch {
      setNotice({ type: "err", text: "Could not read CSV file." });
    }
  };

  const handleToggleItem = async (id: number, patch: Record<string, any>) => {
    const res = await fetch("/api/supplier/catalog", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    const data = await res.json();
    if (promptSupplierUpgradeFromApiResponse(data)) return;
    if (res.ok && data.success) {
      loadCatalog();
    } else {
      setNotice({ type: "err", text: data.message || "Update failed." });
    }
  };

  const handleDeleteItem = async (id: number) => {
    const res = await fetch(`/api/supplier/catalog?id=${id}`, { method: "DELETE" });
    const data = await res.json();
    if (res.ok && data.success) {
      setNotice({ type: "ok", text: data.message });
      loadCatalog();
    }
  };

  return (
    <SupplierFeatureGate feature="supplierCatalogAndSchemes" title="Your Medicine Price List & Offer Deals">
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-indigo-200/80 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Tag className="w-5 h-5 text-[#283566]" />
              <span>My Price List &amp; Special Offers</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connected pharmacies see these rates and bonus offers (like 10+1 Free) directly while ordering from you.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/supplier/catalog?template=csv"
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Sample CSV</span>
            </a>
            {canManageCatalog && (
              <label className="px-3.5 py-2 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Price CSV</span>
                <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
              </label>
            )}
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

        {canManageCatalog && (
          <form onSubmit={handleAddItem} className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900">Add Medicine or Bonus Deal</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Medicine Name *</label>
                <input
                  required
                  value={form.medicineName}
                  onChange={(e) => setForm({ ...form, medicineName: e.target.value })}
                  placeholder="e.g. Dolo 650mg"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Company</label>
                <input
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                  placeholder="e.g. Micro Labs"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Your Rate (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={form.wholesaleRate}
                  onChange={(e) => setForm({ ...form, wholesaleRate: e.target.value })}
                  placeholder="22.50"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">MRP (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={form.mrp}
                  onChange={(e) => setForm({ ...form, mrp: e.target.value })}
                  placeholder="33.00"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#283566] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.schemeActive}
                  onChange={(e) => setForm({ ...form, schemeActive: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <span>Include Special Offer (e.g. 10+1 Free)</span>
              </label>

              {form.schemeActive && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span>Buy</span>
                  <input
                    type="number"
                    min="1"
                    value={form.bonusBuyQty}
                    onChange={(e) => setForm({ ...form, bonusBuyQty: e.target.value })}
                    className="w-16 px-2.5 py-1.5 rounded-lg border border-indigo-200 font-bold text-center"
                  />
                  <span>Get</span>
                  <input
                    type="number"
                    min="1"
                    value={form.bonusFreeQty}
                    onChange={(e) => setForm({ ...form, bonusFreeQty: e.target.value })}
                    className="w-16 px-2.5 py-1.5 rounded-lg border border-indigo-200 font-bold text-center"
                  />
                  <span>Free</span>
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="ml-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Add to Price List</span>
              </button>
            </div>
          </form>
        )}

        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
              <span>{counts.total} Medicines</span>
              <span>•</span>
              <span className="text-emerald-700">{counts.activeSchemes} Active Deals</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSchemeOnly((p) => !p)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  schemeOnly
                    ? "bg-amber-100 text-amber-900 border-amber-300"
                    : "bg-slate-50 text-slate-600 border-slate-200"
                }`}
              >
                {schemeOnly ? "Showing Offers Only" : "Show Offers Only"}
              </button>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search medicine..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No medicines added to your Price List yet. Add one above or upload a CSV file!
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                    <th className="py-3 px-4 font-bold">Medicine</th>
                    <th className="py-3 px-4 font-bold">Company</th>
                    <th className="py-3 px-4 font-bold text-right">Your Rate</th>
                    <th className="py-3 px-4 font-bold text-right">MRP</th>
                    <th className="py-3 px-4 font-bold">Special Offer</th>
                    <th className="py-3 px-4 font-bold text-center">Stock</th>
                    {canManageCatalog && <th className="py-3 px-4 font-bold text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it) => (
                    <tr key={it.id} className="hover:bg-indigo-50/20">
                      <td className="py-3 px-4">
                        <p className="font-extrabold text-slate-900">{it.medicineName}</p>
                        {it.genericName && <p className="text-[11px] text-slate-500">{it.genericName}</p>}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{it.company || "—"}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-[#283566]">
                        ₹{Number(it.wholesaleRate).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500">
                        ₹{Number(it.mrp).toFixed(2)}
                      </td>
                      <td className="py-3 px-4">
                        {it.schemeActive ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                            <Sparkles className="w-3 h-3" />
                            {it.schemeLabel || `${it.bonusBuyQty}+${it.bonusFreeQty} Free`}
                          </span>
                        ) : (
                          <span className="text-slate-400">No active offer</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          disabled={!canManageCatalog}
                          onClick={() => handleToggleItem(it.id, { inStock: !it.inStock })}
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                            it.inStock
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {it.inStock ? "In Stock" : "Out of Stock"}
                        </button>
                      </td>
                      {canManageCatalog && (
                        <td className="py-3 px-4 text-right space-x-1.5">
                          {it.bonusBuyQty > 0 && it.bonusFreeQty > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleItem(it.id, { schemeActive: !it.schemeActive })
                              }
                              className="px-2 py-1 rounded-lg border border-indigo-200 text-[10px] font-bold text-[#283566] hover:bg-indigo-50 cursor-pointer"
                            >
                              {it.schemeActive ? "Pause Deal" : "Start Deal"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(it.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </SupplierFeatureGate>
  );
}

export function SupplierLeadsTab({
  canManageDirectory,
  canQuoteRfqs,
}: {
  canManageDirectory: boolean;
  canQuoteRfqs: boolean;
}) {
  const { hasFeature } = useSupplierSubscriptionStore();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [rfqs, setRfqs] = useState<any[]>([]);
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [directorySummary, setDirectorySummary] = useState("");
  const [isVerifiedDirectory, setIsVerifiedDirectory] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  const [activeRfqId, setActiveRfqId] = useState<number | null>(null);
  const [quoteForm, setQuoteForm] = useState({
    unitPrice: "",
    mrp: "",
    deliveryDays: "1",
    bonusText: "",
    notes: "",
  });
  const [quoting, setQuoting] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/supplier/leads", { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setProfile(data.profile);
        setCity(data.profile?.city || "");
        setStateName(data.profile?.state || "");
        setDirectorySummary(data.profile?.directorySummary || "");
        setIsVerifiedDirectory(Boolean(data.profile?.isVerifiedDirectory));
        setRfqs(data.rfqs || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hasFeature("supplierDirectoryAndRfqs")) {
      loadLeads();
    }
  }, [hasFeature, loadLeads]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city,
          state: stateName,
          directorySummary,
          isVerifiedDirectory,
        }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        loadLeads();
      } else {
        setNotice({ type: "err", text: data.message || "Failed to update directory profile." });
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRfqId) return;
    setQuoting(true);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rfqId: activeRfqId,
          unitPrice: parseFloat(quoteForm.unitPrice),
          mrp: parseFloat(quoteForm.mrp),
          deliveryDays: parseInt(quoteForm.deliveryDays || "1", 10),
          bonusText: quoteForm.bonusText,
          notes: quoteForm.notes,
        }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        setActiveRfqId(null);
        loadLeads();
      } else {
        setNotice({ type: "err", text: data.message || "Could not send quote." });
      }
    } finally {
      setQuoting(false);
    }
  };

  return (
    <SupplierFeatureGate feature="supplierDirectoryAndRfqs" title="Verified Supplier Directory & New Pharmacy Leads">
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-indigo-200/80 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <BadgeCheck className="w-5 h-5 text-emerald-600" />
              <span>New Pharmacy Leads &amp; Verified Profile</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Appear as a Verified Supplier to pharmacies nearby and send quotes for open Price Requests.
            </p>
          </div>
          {profile?.isVerifiedDirectory && (
            <span className="px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold inline-flex items-center gap-1.5">
              <BadgeCheck className="w-4 h-4" /> Listed in Verified Directory
            </span>
          )}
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

        {canManageDirectory && (
          <form onSubmit={handleSaveProfile} className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-extrabold text-slate-900">Your Public Distributor Listing</h3>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#283566] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isVerifiedDirectory}
                  onChange={(e) => setIsVerifiedDirectory(e.target.checked)}
                />
                <span>Show me in Pharmacy Supplier Search (Verified Badge)</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">City</label>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Kolkata"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">State</label>
                <input
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  placeholder="e.g. West Bengal"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                What you supply (short note for pharmacy buyers)
              </label>
              <textarea
                rows={2}
                value={directorySummary}
                onChange={(e) => setDirectorySummary(e.target.value)}
                placeholder="e.g. Same-day delivery across Kolkata, all leading ethical brands, generics & cold-chain items."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingProfile ? "Saving..." : "Save Public Profile"}
            </button>
          </form>
        )}

        {/* Open Price Requests (RFQs) from Pharmacies */}
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#283566]" />
            <h3 className="text-sm font-extrabold text-slate-900">
              Open Price Requests from Pharmacies ({rfqs.length})
            </h3>
          </div>
          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
            </div>
          ) : rfqs.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No pharmacies have posted a Price Request yet. Keep your Price List ready!
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {rfqs.map((r) => {
                const myQuote = r.quotes?.[0];
                return (
                  <div key={r.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#283566]">{r.rfqNumber}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              r.status === "open"
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-slate-200 text-slate-700"
                            }`}
                          >
                            {r.status}
                          </span>
                        </div>
                        <p className="text-sm font-extrabold text-slate-900 mt-1">
                          {r.medicineName} × {r.quantity} units
                        </p>
                        <p className="text-xs text-slate-500">
                          Requested by <strong>{r.store?.storeName}</strong>
                          {r.store?.city ? ` (${r.store.city})` : ""}
                          {r.notes ? ` • "${r.notes}"` : ""}
                        </p>
                      </div>

                      {myQuote ? (
                        <div className="text-right">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                              myQuote.status === "accepted"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-indigo-100 text-[#283566]"
                            }`}
                          >
                            Your Quote: ₹{Number(myQuote.unitPrice).toFixed(2)} ({myQuote.status})
                          </span>
                        </div>
                      ) : (
                        r.status === "open" &&
                        canQuoteRfqs && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveRfqId(activeRfqId === r.id ? null : r.id);
                              setQuoteForm({
                                unitPrice: "",
                                mrp: "",
                                deliveryDays: "1",
                                bonusText: "",
                                notes: "",
                              });
                            }}
                            className="px-3.5 py-2 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold cursor-pointer"
                          >
                            Send Your Quote
                          </button>
                        )
                      )}
                    </div>

                    {activeRfqId === r.id && (
                      <form
                        onSubmit={handleSendQuote}
                        className="p-4 rounded-2xl bg-indigo-50/50 border border-indigo-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
                      >
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">Your Rate (₹) *</label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={quoteForm.unitPrice}
                            onChange={(e) => setQuoteForm({ ...quoteForm, unitPrice: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">MRP (₹) *</label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={quoteForm.mrp}
                            onChange={(e) => setQuoteForm({ ...quoteForm, mrp: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">Bonus / Offer</label>
                          <input
                            value={quoteForm.bonusText}
                            onChange={(e) => setQuoteForm({ ...quoteForm, bonusText: e.target.value })}
                            placeholder="e.g. 10+1 Free"
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">Delivery Days</label>
                          <input
                            type="number"
                            min="0"
                            value={quoteForm.deliveryDays}
                            onChange={(e) => setQuoteForm({ ...quoteForm, deliveryDays: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={quoting}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {quoting ? "Sending..." : "Submit Quote"}
                        </button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </SupplierFeatureGate>
  );
}
