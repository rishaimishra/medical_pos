"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Users,
} from "lucide-react";
import { useSupplierSubscriptionStore } from "@/stores/useSupplierSubscriptionStore";
import {
  SupplierFeatureGate,
  promptSupplierUpgradeFromApiResponse,
} from "@/components/saas/SupplierFeatureGate";

export function SupplierReturnsTab({
  selectedStoreFilter,
  canManageReturns,
}: {
  selectedStoreFilter: string;
  canManageReturns: boolean;
}) {
  const { hasFeature } = useSupplierSubscriptionStore();
  const [loading, setLoading] = useState(true);
  const [claims, setClaims] = useState<any[]>([]);
  const [creditNotes, setCreditNotes] = useState<any[]>([]);
  const [totalCreditedAmount, setTotalCreditedAmount] = useState(0);
  const [busyClaimId, setBusyClaimId] = useState<number | null>(null);
  const [notesByClaim, setNotesByClaim] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadReturns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/supplier/returns?storeId=${encodeURIComponent(selectedStoreFilter)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (data.success) {
        setClaims(data.claims || []);
        setCreditNotes(data.creditNotes || []);
        setTotalCreditedAmount(data.totalCreditedAmount || 0);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedStoreFilter]);

  useEffect(() => {
    if (hasFeature("supplierReturnsAndCreditNotes")) {
      loadReturns();
    }
  }, [hasFeature, loadReturns]);

  const handleDecision = async (claimId: number, action: "approve" | "reject") => {
    setBusyClaimId(claimId);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/returns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          claimId,
          action,
          supplierNotes: notesByClaim[claimId] || "",
        }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        loadReturns();
      } else {
        setNotice({ type: "err", text: data.message || "Could not update claim." });
      }
    } finally {
      setBusyClaimId(null);
    }
  };

  return (
    <SupplierFeatureGate feature="supplierReturnsAndCreditNotes" title="Damaged & Expiry Returns + Credit Notes">
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-indigo-200/80 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-[#283566]" />
              <span>Expired &amp; Damaged Stock Returns</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Accept pharmacy return claims, automatically reduce their shelf stock, and adjust the credit from their Khata due.
            </p>
          </div>
          <div className="px-4 py-2 rounded-2xl bg-purple-50 border border-purple-200 text-xs">
            <span className="text-purple-700 font-semibold">Total Credits Issued: </span>
            <strong className="text-purple-900">₹{totalCreditedAmount.toLocaleString("en-IN")}</strong>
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

        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-100">
            <h3 className="text-sm font-extrabold text-slate-900">Return Claims ({claims.length})</h3>
          </div>
          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
            </div>
          ) : claims.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No expired or damaged return requests received from pharmacies yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {claims.map((c) => (
                <div key={c.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-[#283566]">{c.claimNumber}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            c.status === "settled"
                              ? "bg-emerald-100 text-emerald-700"
                              : c.status === "rejected"
                              ? "bg-rose-100 text-rose-700"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {c.status === "settled" ? "Credit Issued" : c.status}
                        </span>
                      </div>
                      <p className="text-sm font-extrabold text-slate-900 mt-1">{c.store?.storeName}</p>
                      <p className="text-xs text-slate-500">Reason: {c.reason}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-black text-slate-900">
                        ₹{Number(c.totalAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </p>
                      {c.creditNote && (
                        <p className="text-[11px] font-mono font-bold text-purple-700">
                          {c.creditNote.creditNoteNo}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-2xl p-3 space-y-1 text-xs">
                    {c.items?.map((it: any) => (
                      <div key={it.id} className="flex justify-between gap-2">
                        <span>
                          <strong>{it.itemName}</strong>{" "}
                          {it.batchNo && <span className="font-mono text-slate-500">({it.batchNo})</span>} × {it.quantity}{" "}
                          <span className="uppercase text-[10px] text-rose-600 font-bold">[{it.condition}]</span>
                        </span>
                        <span className="font-bold">₹{Number(it.totalPrice).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>

                  {c.status === "pending" && canManageReturns && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Optional note to pharmacy..."
                        value={notesByClaim[c.id] || ""}
                        onChange={(e) =>
                          setNotesByClaim((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                        className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyClaimId === c.id}
                        onClick={() => handleDecision(c.id, "approve")}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Approve &amp; Issue Credit
                      </button>
                      <button
                        type="button"
                        disabled={busyClaimId === c.id}
                        onClick={() => handleDecision(c.id, "reject")}
                        className="px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </SupplierFeatureGate>
  );
}

export function SupplierTeamTab() {
  const { hasFeature, openUpgradeModal } = useSupplierSubscriptionStore();
  const [loading, setLoading] = useState(true);
  const [staff, setStaff] = useState<any[]>([]);
  const [builtInRoles, setBuiltInRoles] = useState<any[]>([]);
  const [customRoles, setCustomRoles] = useState<any[]>([]);
  const [permissionsRegistry, setPermissionsRegistry] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [canCustomAndAudit, setCanCustomAndAudit] = useState(false);

  const [staffForm, setStaffForm] = useState({
    name: "",
    username: "",
    email: "",
    phone: "",
    password: "",
    role: "sales",
    customRoleId: "",
  });
  const [roleForm, setRoleForm] = useState<{
    name: string;
    description: string;
    permissions: string[];
  }>({
    name: "",
    description: "",
    permissions: ["view_orders", "quote_prices"],
  });
  const [subTab, setSubTab] = useState<"staff" | "roles" | "audit">("staff");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadTeam = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/supplier/team", { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setStaff(data.staff || []);
        setBuiltInRoles(data.builtInRoles || []);
        setCustomRoles(data.customRoles || []);
        setPermissionsRegistry(data.permissionsRegistry || []);
        setAuditLogs(data.auditLogs || []);
        setCanCustomAndAudit(Boolean(data.canCustomRolesAndAudit));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hasFeature("supplierTeamRoles")) {
      loadTeam();
    }
  }, [hasFeature, loadTeam]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const payload: any = {
        action: "create_staff",
        ...staffForm,
      };
      if (staffForm.customRoleId) {
        payload.customRoleId = parseInt(staffForm.customRoleId, 10);
      } else {
        delete payload.customRoleId;
      }

      const res = await fetch("/api/supplier/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        setStaffForm({
          name: "",
          username: "",
          email: "",
          phone: "",
          password: "",
          role: "sales",
          customRoleId: "",
        });
        loadTeam();
      } else {
        setNotice({ type: "err", text: data.message || "Could not create staff login." });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStaffActive = async (member: any) => {
    const res = await fetch("/api/supplier/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: member.id, active: !member.active }),
    });
    const data = await res.json();
    if (promptSupplierUpgradeFromApiResponse(data)) return;
    if (res.ok && data.success) {
      loadTeam();
    } else {
      setNotice({ type: "err", text: data.message || "Update failed." });
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/supplier/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_role", ...roleForm }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setNotice({ type: "ok", text: data.message });
        setRoleForm({ name: "", description: "", permissions: ["view_orders"] });
        loadTeam();
      } else {
        setNotice({ type: "err", text: data.message || "Could not create custom role." });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <SupplierFeatureGate feature="supplierTeamRoles" title="Separate Staff Logins & Roles">
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-indigo-200/80 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-[#283566]" />
              <span>Staff Logins, Roles &amp; Activity History</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Give separate logins to your Salesman, Packing/Delivery staff, and Accountant so each person sees only their own work.
            </p>
          </div>
          <div className="flex items-center gap-1.5 bg-[#EEF0F8] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setSubTab("staff")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === "staff" ? "bg-white text-[#283566] shadow-xs" : "text-slate-600"
              }`}
            >
              Staff Logins
            </button>
            <button
              type="button"
              onClick={() => setSubTab("roles")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                subTab === "roles" ? "bg-white text-[#283566] shadow-xs" : "text-slate-600"
              }`}
            >
              <Shield className="w-3 h-3" />
              <span>Custom Roles</span>
              {!canCustomAndAudit && <Lock className="w-3 h-3 text-amber-600" />}
            </button>
            <button
              type="button"
              onClick={() => setSubTab("audit")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                subTab === "audit" ? "bg-white text-[#283566] shadow-xs" : "text-slate-600"
              }`}
            >
              <History className="w-3 h-3" />
              <span>Activity History</span>
              {!canCustomAndAudit && <Lock className="w-3 h-3 text-amber-600" />}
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

        {subTab === "staff" && (
          <>
            <form onSubmit={handleCreateStaff} className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900">Add a New Staff Login</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  required
                  value={staffForm.name}
                  onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                  placeholder="Staff Full Name *"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  required
                  value={staffForm.username}
                  onChange={(e) => setStaffForm({ ...staffForm, username: e.target.value })}
                  placeholder="Login Username *"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="email"
                  required
                  value={staffForm.email}
                  onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                  placeholder="Email Address *"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  value={staffForm.phone}
                  onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })}
                  placeholder="Phone Number"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={staffForm.password}
                  onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                  placeholder="Password (min 8 chars) *"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <select
                  value={staffForm.customRoleId ? `custom:${staffForm.customRoleId}` : staffForm.role}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith("custom:")) {
                      setStaffForm({ ...staffForm, role: "sales", customRoleId: val.replace("custom:", "") });
                    } else {
                      setStaffForm({ ...staffForm, role: val, customRoleId: "" });
                    }
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                >
                  {builtInRoles.map((r) => (
                    <option key={r.role} value={r.role}>
                      {r.label}
                    </option>
                  ))}
                  {customRoles.map((cr) => (
                    <option key={cr.id} value={`custom:${cr.id}`}>
                      Custom: {cr.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Create Staff Login</span>
              </button>
            </form>

            <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
              {loading ? (
                <div className="py-12 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {staff.map((m) => (
                    <div key={m.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">
                          {m.name}{" "}
                          <span className="text-xs font-mono font-normal text-slate-500">@{m.username}</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {m.email} • Role:{" "}
                          <strong className="uppercase text-[#283566]">
                            {m.customRole ? m.customRole.name : m.role}
                          </strong>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            m.active ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {m.active ? "Active" : "Paused"}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleStaffActive(m)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                        >
                          {m.active ? "Pause Login" : "Reactivate"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {subTab === "roles" && (
          <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
            {!canCustomAndAudit ? (
              <div className="text-center py-6 space-y-3">
                <Lock className="w-8 h-8 text-amber-500 mx-auto" />
                <p className="text-sm font-extrabold text-slate-900">
                  Custom Staff Roles require the Premium Plan (₹999/mo)
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Built-in Sales, Dispatch, and Accountant roles are included in Basic. Upgrade to Premium to design your own custom staff roles.
                </p>
                <button
                  type="button"
                  onClick={() => openUpgradeModal({ featureKey: "supplierCustomRolesAndAudit" })}
                  className="px-4 py-2 rounded-xl bg-[#283566] text-white text-xs font-bold cursor-pointer"
                >
                  See Premium Plan
                </button>
              </div>
            ) : (
              <form onSubmit={handleCreateCustomRole} className="space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900">Create a Custom Staff Role</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    value={roleForm.name}
                    onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                    placeholder="Role Name (e.g. Godown Supervisor)"
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                  <input
                    value={roleForm.description}
                    onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                    placeholder="Short description"
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {permissionsRegistry.map((perm) => {
                    const checked = roleForm.permissions.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        className={`p-3 rounded-xl border text-xs cursor-pointer flex items-start gap-2 ${
                          checked ? "bg-indigo-50/70 border-indigo-300" : "border-slate-200"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...roleForm.permissions, perm.key]
                              : roleForm.permissions.filter((k) => k !== perm.key);
                            setRoleForm({ ...roleForm, permissions: next });
                          }}
                        />
                        <span>
                          <strong className="block text-slate-900">{perm.label}</strong>
                          <span className="text-[11px] text-slate-500">{perm.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#283566] text-white text-xs font-bold cursor-pointer"
                >
                  Save Custom Role
                </button>
              </form>
            )}
          </div>
        )}

        {subTab === "audit" && (
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
            {!canCustomAndAudit ? (
              <div className="text-center py-10 px-6 space-y-3">
                <Lock className="w-8 h-8 text-amber-500 mx-auto" />
                <p className="text-sm font-extrabold text-slate-900">
                  Staff Activity History requires the Premium Plan (₹999/mo)
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  See exactly which staff member changed a price, marked an order shipped, sent a reminder, or accepted a return.
                </p>
                <button
                  type="button"
                  onClick={() => openUpgradeModal({ featureKey: "supplierCustomRolesAndAudit" })}
                  className="px-4 py-2 rounded-xl bg-[#283566] text-white text-xs font-bold cursor-pointer"
                >
                  See Premium Plan
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <div key={log.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-slate-900">
                        {log.action.replace(/_/g, " ")}{" "}
                        <span className="font-normal text-slate-500">
                          by {log.supplierUser?.name || "System"} ({log.supplierUser?.role || "owner"})
                        </span>
                      </p>
                      {log.details && <p className="text-[11px] text-slate-500 truncate max-w-xl">{log.details}</p>}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(log.createdAt).toLocaleString("en-IN")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </SupplierFeatureGate>
  );
}

export function SupplierAnalyticsTab({ selectedStoreFilter }: { selectedStoreFilter: string }) {
  const { hasFeature } = useSupplierSubscriptionStore();
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(180);
  const [data, setData] = useState<any>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/supplier/analytics?storeId=${encodeURIComponent(selectedStoreFilter)}&days=${days}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (json.success) setData(json);
    } finally {
      setLoading(false);
    }
  }, [days, selectedStoreFilter]);

  useEffect(() => {
    if (hasFeature("supplierAnalyticsAndTallyExports")) {
      loadAnalytics();
    }
  }, [hasFeature, loadAnalytics]);

  const maxPharmacySales = Math.max(
    1,
    ...(data?.topPharmacies || []).map((p: any) => Number(p.totalSales || 0))
  );

  return (
    <SupplierFeatureGate feature="supplierAnalyticsAndTallyExports" title="Sales Reports & Tally / GST Exports">
      <div className="space-y-5">
        <div className="bg-white rounded-3xl border border-indigo-200/80 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#283566]" />
              <span>Sales Reports &amp; GST / Tally Export</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              See which pharmacy buys the most, which medicines move fastest, and download ready-to-use Excel/CSV sheets.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={days}
              onChange={(e) => setDays(parseInt(e.target.value, 10))}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
            >
              <option value={30}>Last 30 Days</option>
              <option value={90}>Last 3 Months</option>
              <option value={180}>Last 6 Months</option>
              <option value={365}>Last 1 Year</option>
            </select>
            <a
              href={`/api/supplier/analytics?storeId=${encodeURIComponent(selectedStoreFilter)}&days=${days}&format=xlsx`}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Download Tally / GST Excel</span>
            </a>
            <a
              href={`/api/supplier/analytics?storeId=${encodeURIComponent(selectedStoreFilter)}&days=${days}&format=csv`}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </a>
          </div>
        </div>

        {loading || !data ? (
          <div className="py-12 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold uppercase text-slate-400">Total Supply Sales</p>
                <p className="text-xl font-black text-slate-900 mt-1">
                  ₹{Number(data.summary.totalSalesAmount).toLocaleString("en-IN")}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">{data.summary.totalOrdersCount} confirmed bills</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold uppercase text-slate-400">Payments Collected</p>
                <p className="text-xl font-black text-emerald-700 mt-1">
                  ₹{Number(data.summary.totalCollected).toLocaleString("en-IN")}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Credits: ₹{Number(data.summary.totalCredited).toLocaleString("en-IN")}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold uppercase text-slate-400">Units Supplied</p>
                <p className="text-xl font-black text-[#283566] mt-1">
                  {Number(data.summary.totalUnitsSupplied).toLocaleString("en-IN")}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  +{data.summary.totalBonusUnits} free bonus units
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold uppercase text-slate-400">Avg Dispatch Speed</p>
                <p className="text-xl font-black text-slate-900 mt-1">
                  {data.summary.avgDispatchHours || "—"} hrs
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">From confirmation to dispatch</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900">Top Buying Pharmacies</h3>
                {data.topPharmacies.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">No sales yet in this period.</p>
                ) : (
                  <div className="space-y-3">
                    {data.topPharmacies.slice(0, 8).map((p: any, idx: number) => (
                      <div key={idx} className="space-y-1">
                        <div className="flex justify-between text-xs font-bold">
                          <span className="text-slate-800">{p.storeName}</span>
                          <span className="text-[#283566]">
                            ₹{Number(p.totalSales).toLocaleString("en-IN")} ({p.ordersCount} bills)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#283566]"
                            style={{ width: `${Math.max(5, Math.round((p.totalSales / maxPharmacySales) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900">Fast-Moving Medicines</h3>
                {data.topMedicines.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">No medicine sales yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {data.topMedicines.slice(0, 8).map((m: any, idx: number) => (
                      <div key={idx} className="py-2.5 flex justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900">{m.medicineName}</p>
                          <p className="text-[11px] text-slate-500">{m.company}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-extrabold text-[#283566]">
                            ₹{Number(m.totalRevenue).toLocaleString("en-IN")}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {m.unitsSold} units {m.bonusUnits > 0 ? `(+${m.bonusUnits} free)` : ""}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </SupplierFeatureGate>
  );
}
