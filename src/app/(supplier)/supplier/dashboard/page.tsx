"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Bell,
  Building2,
  ClipboardList,
  CreditCard,
  Eye,
  IndianRupee,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Store,
  Tag,
  Truck,
  Users,
} from "lucide-react";
import { useSupplierSubscriptionStore } from "@/stores/useSupplierSubscriptionStore";
import {
  SupplierFeatureGate,
  SupplierUpgradeRequiredModal,
  promptSupplierUpgradeFromApiResponse,
} from "@/components/saas/SupplierFeatureGate";
import {
  ConnectedPharmaciesTab,
  SupplierKhataTab,
} from "@/components/supplier/SupplierStoresAndKhataTabs";
import {
  SupplierCatalogTab,
  SupplierLeadsTab,
} from "@/components/supplier/SupplierCatalogAndLeadsTabs";
import {
  SupplierAnalyticsTab,
  SupplierReturnsTab,
  SupplierTeamTab,
} from "@/components/supplier/SupplierReturnsAndTeamTabs";
import { SupplierPoOrderModal } from "@/components/supplier/SupplierPoOrderModal";

type NavKey =
  | "Dashboard"
  | "Connected Pharmacies"
  | "Purchase Orders"
  | "Dispatches"
  | "Money & Khata"
  | "Price List & Offers"
  | "Supplied Batches"
  | "Returns & Credits"
  | "New Leads & Quotes"
  | "Team & Roles"
  | "Sales Reports"
  | "Messages";

interface SupplierSessionInfo {
  id: number;
  supplierId: number | null;
  supplierAccountId: number;
  name: string;
  companyName: string;
  username: string;
  email: string;
  phone: string | null;
  role: string;
  permissions: string[];
  inviteCode?: string;
  planCode?: string;
  impersonatedByPlatformUserId?: number;
  impersonatorName?: string;
}

export default function SupplierPortalDashboardPage() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);
  const [supplier, setSupplier] = useState<SupplierSessionInfo | null>(null);
  const [activeNav, setActiveNav] = useState<NavKey>("Dashboard");
  const [selectedStoreFilter, setSelectedStoreFilter] = useState<string>("all");
  const [connectedStores, setConnectedStores] = useState<any[]>([]);

  const { entitlements, hasFeature, openUpgradeModal, fetchBillingStatus } =
    useSupplierSubscriptionStore();

  // Notifications & CEO Broadcasts
  const [bellOpen, setBellOpen] = useState(false);
  const [notifData, setNotifData] = useState<any>(null);

  // PO Queue & Dispatches
  const [orders, setOrders] = useState<any[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [poStatusFilter, setPoStatusFilter] = useState("all");
  const [poSearch, setPoSearch] = useState("");
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [totalActiveValue, setTotalActiveValue] = useState(0);
  const [selectedPo, setSelectedPo] = useState<any | null>(null);

  // Supplied Batches + Expiry Alerts
  const [batchesMode, setBatchesMode] = useState<"all" | "expiry_alerts">("all");
  const [batches, setBatches] = useState<any[]>([]);
  const [batchesSummary, setBatchesSummary] = useState({
    totalBatches: 0,
    totalStockUnits: 0,
    totalStockValue: 0,
    expiredCount: 0,
    expiring30Count: 0,
    expiring90Count: 0,
  });
  const [topSupplied, setTopSupplied] = useState<any[]>([]);
  const [batchSearch, setBatchSearch] = useState("");
  const [batchesLoading, setBatchesLoading] = useState(false);

  // Messages
  const [messages, setMessages] = useState<any[]>([]);
  const [unreadFromAdmin, setUnreadFromAdmin] = useState(0);
  const [msgTargetStoreId, setMsgTargetStoreId] = useState<string>("");
  const [msgSubject, setMsgSubject] = useState("");
  const [msgBody, setMsgBody] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);
  const [msgNotice, setMsgNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const hasPerm = useCallback(
    (perm: string) => {
      if (!supplier) return false;
      if (supplier.role === "owner") return true;
      return Array.isArray(supplier.permissions) && supplier.permissions.includes(perm);
    },
    [supplier]
  );

  // Check session & load subscription state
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
      .catch(() => {
        router.replace("/supplier/login");
      });
  }, [fetchBillingStatus, router]);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/supplier/notifications", { cache: "no-store" });
      const data = await res.json();
      if (data.success) setNotifData(data);
    } catch {
      // ignore network blip
    }
  }, []);

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeNav === "Dispatches") {
        params.set("status", poStatusFilter === "shipped" ? "shipped" : "confirmed");
      } else if (poStatusFilter !== "all") {
        params.set("status", poStatusFilter);
      }
      if (selectedStoreFilter !== "all") {
        params.set("storeId", selectedStoreFilter);
      }
      if (poSearch.trim()) {
        params.set("search", poSearch.trim());
      }
      const res = await fetch(`/api/supplier/orders?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setOrders(data.orders || []);
        if (Array.isArray(data.connectedStores)) {
          setConnectedStores(data.connectedStores);
          if (!msgTargetStoreId && data.connectedStores[0]?.storeId) {
            setMsgTargetStoreId(String(data.connectedStores[0].storeId));
          }
        }
        setStatusCounts(data.summary?.statusCounts || {});
        setTotalActiveValue(data.summary?.totalActiveValue || 0);
      }
    } finally {
      setOrdersLoading(false);
    }
  }, [activeNav, msgTargetStoreId, poSearch, poStatusFilter, selectedStoreFilter]);

  const loadBatches = useCallback(async () => {
    setBatchesLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("mode", batchesMode);
      if (selectedStoreFilter !== "all") params.set("storeId", selectedStoreFilter);
      if (batchSearch.trim()) params.set("search", batchSearch.trim());
      const res = await fetch(`/api/supplier/batches?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) {
        setBatchesMode("all");
        return;
      }
      if (data.success) {
        setBatches(data.batches || []);
        setBatchesSummary(
          data.summary || {
            totalBatches: 0,
            totalStockUnits: 0,
            totalStockValue: 0,
            expiredCount: 0,
            expiring30Count: 0,
            expiring90Count: 0,
          }
        );
        setTopSupplied(data.summary?.topSuppliedMedicines || []);
      }
    } finally {
      setBatchesLoading(false);
    }
  }, [batchSearch, batchesMode, selectedStoreFilter]);

  const loadMessages = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (selectedStoreFilter !== "all") params.set("storeId", selectedStoreFilter);
      const res = await fetch(`/api/supplier/messages?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setMessages(data.messages || []);
        setUnreadFromAdmin(data.unreadFromAdminCount || 0);
      }
    } catch {
      // ignore
    }
  }, [selectedStoreFilter]);

  useEffect(() => {
    if (!supplier) return;
    loadNotifications();
    loadOrders();
    loadBatches();
    loadMessages();
  }, [supplier, loadNotifications, loadOrders, loadBatches, loadMessages]);

  useEffect(() => {
    if (activeNav === "Messages" && unreadFromAdmin > 0) {
      fetch("/api/supplier/messages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_all_read" }),
      })
        .then(() => {
          setUnreadFromAdmin(0);
          loadNotifications();
        })
        .catch(() => {});
    }
  }, [activeNav, loadNotifications, unreadFromAdmin]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgSubject.trim() || !msgBody.trim()) return;
    setSendingMsg(true);
    setMsgNotice(null);
    try {
      const res = await fetch("/api/supplier/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: msgTargetStoreId ? parseInt(msgTargetStoreId, 10) : undefined,
          subject: msgSubject.trim(),
          message: msgBody.trim(),
        }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setMsgSubject("");
        setMsgBody("");
        setMsgNotice({ type: "ok", text: "Message delivered to the pharmacy inbox!" });
        loadMessages();
      } else {
        setMsgNotice({ type: "err", text: data.message || "Could not send message." });
      }
    } finally {
      setSendingMsg(false);
    }
  };

  const handleExitImpersonation = async () => {
    await fetch("/api/super-admin/impersonate", { method: "DELETE" });
    router.replace("/super-admin/suppliers");
  };

  const handleLogout = async () => {
    await fetch("/api/auth/supplier", { method: "DELETE" });
    router.replace("/supplier/login");
  };

  if (authLoading || !supplier) {
    return (
      <div className="min-h-screen bg-[#EEF0F8] flex flex-col items-center justify-center gap-3 font-sans">
        <Loader2 className="w-8 h-8 animate-spin text-[#283566]" />
        <p className="text-xs font-bold text-[#283566]">Opening Distributor Portal...</p>
      </div>
    );
  }

  const initials = supplier.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const allNavItems: Array<{
    label: NavKey;
    icon: any;
    badge?: number;
    featureKey?: any;
    visible: boolean;
  }> = [
    { label: "Dashboard", icon: LayoutDashboard, visible: true },
    {
      label: "Connected Pharmacies",
      icon: Store,
      badge: notifData?.counts?.pendingStoreInvites || 0,
      visible: hasPerm("view_orders"),
    },
    {
      label: "Purchase Orders",
      icon: ClipboardList,
      badge: statusCounts.pending || 0,
      visible: hasPerm("view_orders"),
    },
    {
      label: "Dispatches",
      icon: Truck,
      badge: statusCounts.confirmed || 0,
      visible: hasPerm("view_orders"),
    },
    {
      label: "Money & Khata",
      icon: IndianRupee,
      featureKey: "supplierReceivablesLedger",
      visible: hasPerm("view_ledger") || supplier.role === "owner",
    },
    {
      label: "Price List & Offers",
      icon: Tag,
      featureKey: "supplierCatalogAndSchemes",
      visible: hasPerm("manage_catalog") || supplier.role === "owner",
    },
    {
      label: "Supplied Batches",
      icon: Package,
      badge: notifData?.counts?.nearExpiryCount || 0,
      visible: hasPerm("view_orders"),
    },
    {
      label: "Returns & Credits",
      icon: RotateCcw,
      badge: notifData?.counts?.pendingReturns || 0,
      featureKey: "supplierReturnsAndCreditNotes",
      visible: hasPerm("manage_returns") || supplier.role === "owner",
    },
    {
      label: "New Leads & Quotes",
      icon: BadgeCheck,
      badge: notifData?.counts?.openPriceRequests || 0,
      featureKey: "supplierDirectoryAndRfqs",
      visible: hasPerm("quote_prices") || hasPerm("manage_catalog") || supplier.role === "owner",
    },
    {
      label: "Team & Roles",
      icon: Users,
      featureKey: "supplierTeamRoles",
      visible: hasPerm("manage_team") || supplier.role === "owner",
    },
    {
      label: "Sales Reports",
      icon: BarChart3,
      featureKey: "supplierAnalyticsAndTallyExports",
      visible: hasPerm("view_analytics") || supplier.role === "owner",
    },
    {
      label: "Messages",
      icon: MessageSquare,
      badge: unreadFromAdmin,
      visible: hasPerm("view_orders"),
    },
  ];
  const navItems = allNavItems.filter((n) => n.visible);

  const statusBadge = (st: string) => {
    const map: Record<string, string> = {
      pending: "bg-amber-100 text-amber-800",
      price_updated: "bg-purple-100 text-purple-800",
      confirmed: "bg-blue-100 text-blue-800",
      shipped: "bg-indigo-100 text-indigo-800",
      received: "bg-emerald-100 text-emerald-800",
      cancelled: "bg-rose-100 text-rose-700",
    };
    return map[st] || "bg-slate-100 text-slate-700";
  };

  return (
    <div className="min-h-screen bg-[#EEF0F8] text-slate-900 flex flex-col md:flex-row font-sans">
      <SupplierUpgradeRequiredModal />

      {/* Left Navigation Sidebar */}
      <aside className="w-full md:w-64 bg-[#283566] text-white flex flex-col shrink-0 md:h-screen md:sticky md:top-0 select-none z-30">
        <div className="pt-5 pb-4 px-4 flex flex-col items-center text-center shrink-0 border-b border-white/10">
          <div className="w-14 h-14 rounded-full p-1 border-2 border-indigo-200/70 shadow-md flex items-center justify-center">
            <div className="w-full h-full rounded-full bg-[#EEF0F8] text-[#283566] flex items-center justify-center text-base font-extrabold">
              {initials}
            </div>
          </div>
          <h2 className="mt-2 text-sm font-extrabold text-white tracking-tight truncate max-w-[200px]">
            {supplier.companyName}
          </h2>
          <p className="text-[11px] text-indigo-100/80 truncate max-w-[200px]">
            {supplier.name} • <span className="uppercase">{supplier.role}</span>
          </p>
          <span className="mt-1.5 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-white/15 text-amber-200 inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            {entitlements?.planName || "Free Distributor"}
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto space-y-1 px-3 py-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.label;
            const isLockedFeature = item.featureKey && entitlements && !hasFeature(item.featureKey);
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setActiveNav(item.label);
                  if (item.label === "Dispatches") setPoStatusFilter("confirmed");
                  else if (item.label === "Purchase Orders") setPoStatusFilter("all");
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isActive
                    ? "bg-[#EEF0F8] text-[#283566] shadow-xs"
                    : "text-indigo-100/90 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  {isLockedFeature && (
                    <Lock
                      className={`w-3 h-3 ${isActive ? "text-amber-600" : "text-amber-300"}`}
                    />
                  )}
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        isActive ? "bg-[#283566] text-white" : "bg-amber-400 text-slate-950"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1.5 shrink-0">
          <Link
            href="/supplier/billing"
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/30 text-amber-200 text-xs font-bold transition"
          >
            <span className="flex items-center gap-2">
              <CreditCard className="w-4 h-4" />
              <span>Plan &amp; Billing</span>
            </span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-indigo-100 hover:bg-rose-500/20 hover:text-rose-200 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="flex-1 min-w-0 flex flex-col">
        {supplier.impersonatedByPlatformUserId && (
          <div className="bg-amber-400 text-slate-950 px-5 py-2.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Eye className="w-4 h-4" />
              CEO Support View active as <strong>{supplier.companyName}</strong> (Operator:{" "}
              {supplier.impersonatorName || "Platform CEO"})
            </span>
            <button
              type="button"
              onClick={handleExitImpersonation}
              className="px-3 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
            >
              Exit Support View
            </button>
          </div>
        )}

        {notifData?.billingAlert && (
          <div className="bg-rose-600 text-white px-5 py-2.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              {notifData.billingAlert}
            </span>
            <Link
              href="/supplier/billing"
              className="px-3 py-1 rounded-lg bg-white text-rose-700 text-[11px] font-extrabold"
            >
              Fix Billing
            </Link>
          </div>
        )}

        {/* Top Bar with Multi-Store Switcher & Notification Bell */}
        <header className="bg-white/90 backdrop-blur border-b border-indigo-200/70 px-5 py-3.5 sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-extrabold text-slate-900">{activeNav}</h1>
            <p className="text-[11px] text-slate-500">
              {connectedStores.length} Connected{" "}
              {connectedStores.length === 1 ? "Pharmacy" : "Pharmacies"} • Invite Code:{" "}
              <span className="font-mono font-bold text-[#283566]">
                {supplier.inviteCode || "—"}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {connectedStores.length > 0 && (
              <select
                value={selectedStoreFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  if (
                    connectedStores.length > 1 &&
                    entitlements &&
                    !hasFeature("supplierMultiStoreHub")
                  ) {
                    openUpgradeModal({ featureKey: "supplierMultiStoreHub" });
                    return;
                  }
                  setSelectedStoreFilter(val);
                }}
                className="px-3 py-2 rounded-xl border border-indigo-200 bg-[#EEF0F8] text-xs font-bold text-[#283566]"
              >
                <option value="all">All Connected Pharmacies ({connectedStores.length})</option>
                {connectedStores.map((cs) => (
                  <option key={cs.supplierId} value={String(cs.storeId)}>
                    {cs.storeName} {cs.city ? `(${cs.city})` : ""}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setBellOpen((p) => !p)}
                className="relative p-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                title="Alerts & Updates"
              >
                <Bell className="w-4 h-4" />
                {(notifData?.counts?.totalAttention || 0) > 0 && (
                  <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-black">
                    {notifData.counts.totalAttention}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-2xl p-4 z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-extrabold text-slate-900">Alerts &amp; Platform Notices</span>
                    <button
                      type="button"
                      onClick={() => setBellOpen(false)}
                      className="text-[11px] font-bold text-[#283566] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveNav("Purchase Orders");
                        setPoStatusFilter("pending");
                        setBellOpen(false);
                      }}
                      className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-left cursor-pointer"
                    >
                      <strong className="block text-amber-900">
                        {notifData?.counts?.pendingQuotes || 0} New Orders
                      </strong>
                      <span className="text-amber-700">Need your prices</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveNav("Dispatches");
                        setPoStatusFilter("confirmed");
                        setBellOpen(false);
                      }}
                      className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-left cursor-pointer"
                    >
                      <strong className="block text-blue-900">
                        {notifData?.counts?.readyToShip || 0} Ready to Pack
                      </strong>
                      <span className="text-blue-700">Waiting dispatch</span>
                    </button>
                  </div>

                  {(notifData?.announcements || []).length > 0 && (
                    <div className="space-y-2 max-h-56 overflow-y-auto pt-1">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        Messages from Medical POS Team
                      </p>
                      {notifData.announcements.map((a: any) => (
                        <div
                          key={a.id}
                          className={`p-2.5 rounded-xl border text-xs ${
                            a.severity === "urgent"
                              ? "bg-rose-50 border-rose-200 text-rose-900"
                              : a.severity === "warning"
                              ? "bg-amber-50 border-amber-200 text-amber-900"
                              : "bg-indigo-50 border-indigo-200 text-slate-800"
                          }`}
                        >
                          <p className="font-extrabold">{a.title}</p>
                          <p className="text-[11px] opacity-90 mt-0.5">{a.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                loadOrders();
                loadBatches();
                loadMessages();
                loadNotifications();
              }}
              className="p-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="p-5 sm:p-6 space-y-6 flex-1">
          {activeNav === "Dashboard" && (
            <div className="space-y-6">
              {/* Top Stats */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-3xl border border-indigo-200/70 p-5 shadow-xs">
                  <p className="text-[11px] font-bold uppercase text-slate-400">New Price Quotes Due</p>
                  <p className="text-2xl font-black text-amber-600 mt-1">{statusCounts.pending || 0}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveNav("Purchase Orders");
                      setPoStatusFilter("pending");
                    }}
                    className="text-xs font-bold text-[#283566] hover:underline mt-2 inline-block cursor-pointer"
                  >
                    Open Orders →
                  </button>
                </div>

                <div className="bg-white rounded-3xl border border-indigo-200/70 p-5 shadow-xs">
                  <p className="text-[11px] font-bold uppercase text-slate-400">Ready to Ship Now</p>
                  <p className="text-2xl font-black text-blue-600 mt-1">{statusCounts.confirmed || 0}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveNav("Dispatches");
                      setPoStatusFilter("confirmed");
                    }}
                    className="text-xs font-bold text-[#283566] hover:underline mt-2 inline-block cursor-pointer"
                  >
                    Pack &amp; Ship →
                  </button>
                </div>

                <div className="bg-white rounded-3xl border border-indigo-200/70 p-5 shadow-xs">
                  <p className="text-[11px] font-bold uppercase text-slate-400">Active Business Value</p>
                  <p className="text-2xl font-black text-emerald-700 mt-1">
                    ₹{Number(totalActiveValue || 0).toLocaleString("en-IN")}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-2">
                    Across {connectedStores.length} {connectedStores.length === 1 ? "pharmacy" : "pharmacies"}
                  </p>
                </div>

                <div className="bg-white rounded-3xl border border-indigo-200/70 p-5 shadow-xs">
                  <p className="text-[11px] font-bold uppercase text-slate-400">Supplied Stock at Shops</p>
                  <p className="text-2xl font-black text-slate-900 mt-1">
                    {batchesSummary.totalStockUnits.toLocaleString("en-IN")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveNav("Supplied Batches")}
                    className="text-xs font-bold text-[#283566] hover:underline mt-2 inline-block cursor-pointer"
                  >
                    Check Expiry &amp; Batches →
                  </button>
                </div>
              </div>

              {/* Recent Orders & Quick Plan Shortcuts */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
                  <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-slate-900">Latest Pharmacy Orders</h3>
                    <button
                      type="button"
                      onClick={() => setActiveNav("Purchase Orders")}
                      className="text-xs font-bold text-[#283566] hover:underline cursor-pointer"
                    >
                      View All
                    </button>
                  </div>
                  {orders.length === 0 ? (
                    <div className="py-12 text-center px-6 space-y-2">
                      <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="text-sm font-bold text-slate-700">No orders yet</p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Connect with a pharmacy under{" "}
                        <button
                          type="button"
                          onClick={() => setActiveNav("Connected Pharmacies")}
                          className="font-bold text-[#283566] underline cursor-pointer"
                        >
                          Connected Pharmacies
                        </button>{" "}
                        so they can send Purchase Orders straight to your portal.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {orders.slice(0, 6).map((po) => (
                        <div
                          key={po.id}
                          className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-indigo-50/20"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-extrabold text-[#283566]">
                                {po.poNumber}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${statusBadge(
                                  po.status
                                )}`}
                              >
                                {po.status.replace("_", " ")}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {po.supplier?.store?.storeName || "Pharmacy"} • {po.items?.length || 0} medicines •{" "}
                              {new Date(po.poDate).toLocaleDateString("en-IN")}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-sm font-black text-slate-900">
                              ₹{Number(po.total || 0).toLocaleString("en-IN")}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedPo(po)}
                              className="px-3 py-1.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold cursor-pointer"
                            >
                              Open
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-4 space-y-4">
                  <div className="bg-gradient-to-br from-[#283566] to-[#394b8c] text-white rounded-3xl p-5 space-y-3 shadow-md">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-extrabold uppercase text-amber-200">
                      <Sparkles className="w-3 h-3" /> {entitlements?.planName || "Free Distributor"}
                    </span>
                    <h3 className="text-base font-extrabold">Grow Your Pharmacy Network</h3>
                    <p className="text-xs text-indigo-100/90 leading-relaxed">
                      Send Khata reminders, print packing slips, show 10+1 offers, handle returns, and track staff logins cleanly in one place.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link
                        href="/supplier/billing"
                        className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold"
                      >
                        Compare Plans (₹0 / ₹499 / ₹999)
                      </Link>
                    </div>
                  </div>

                  <div className="bg-white rounded-3xl border border-slate-200 p-5 space-y-2.5">
                    <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                      Fast-Moving Medicines You Supply
                    </h4>
                    {topSupplied.length === 0 ? (
                      <p className="text-xs text-slate-400">No supplied batches yet.</p>
                    ) : (
                      topSupplied.slice(0, 5).map((m, idx) => (
                        <div key={idx} className="flex justify-between text-xs">
                          <span className="font-bold text-slate-700 truncate">{m.medicineName}</span>
                          <span className="font-extrabold text-[#283566]">{m.totalUnits} left</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeNav === "Connected Pharmacies" && (
            <ConnectedPharmaciesTab
              canManageOwner={supplier.role === "owner"}
              onStoresChanged={() => {
                loadOrders();
                loadNotifications();
                fetchBillingStatus();
              }}
            />
          )}

          {(activeNav === "Purchase Orders" || activeNav === "Dispatches") && (
            <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {(activeNav === "Dispatches"
                    ? ["confirmed", "shipped", "received"]
                    : ["all", "pending", "price_updated", "confirmed", "shipped", "received"]
                  ).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPoStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize cursor-pointer ${
                        poStatusFilter === st
                          ? "bg-[#283566] text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {st.replace("_", " ")} {statusCounts[st] ? `(${statusCounts[st]})` : ""}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={poSearch}
                    onChange={(e) => setPoSearch(e.target.value)}
                    placeholder="Search PO # or pharmacy..."
                    className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              {ordersLoading ? (
                <div className="py-12 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
                </div>
              ) : orders.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No matching orders found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                        <th className="py-3 px-4 font-bold">PO Number</th>
                        <th className="py-3 px-4 font-bold">Pharmacy</th>
                        <th className="py-3 px-4 font-bold">Date</th>
                        <th className="py-3 px-4 font-bold">Status</th>
                        <th className="py-3 px-4 font-bold">Bill / Challan</th>
                        <th className="py-3 px-4 font-bold text-right">Amount</th>
                        <th className="py-3 px-4 font-bold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orders.map((po) => (
                        <tr key={po.id} className="hover:bg-indigo-50/20">
                          <td className="py-3 px-4 font-mono font-extrabold text-[#283566]">
                            {po.poNumber}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-bold text-slate-900">
                              {po.supplier?.store?.storeName || "Pharmacy"}
                            </p>
                            <p className="text-[11px] text-slate-500">{po.items?.length || 0} items</p>
                          </td>
                          <td className="py-3 px-4 text-slate-500">
                            {new Date(po.poDate).toLocaleDateString("en-IN")}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${statusBadge(
                                po.status
                              )}`}
                            >
                              {po.status.replace("_", " ")}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600">{po.invoiceNo || "—"}</td>
                          <td className="py-3 px-4 text-right font-black text-slate-900">
                            ₹{Number(po.total || 0).toLocaleString("en-IN")}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedPo(po)}
                              className="px-3 py-1.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold cursor-pointer"
                            >
                              {po.status === "confirmed" ? "Pack & Ship" : "Open"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeNav === "Money & Khata" && (
            <SupplierKhataTab
              selectedStoreFilter={selectedStoreFilter}
              canSendReminders={hasPerm("send_reminders")}
            />
          )}

          {activeNav === "Price List & Offers" && (
            <SupplierCatalogTab canManageCatalog={hasPerm("manage_catalog")} />
          )}

          {activeNav === "Supplied Batches" && (
            <div className="space-y-4">
              <div className="bg-white rounded-3xl border border-indigo-200/80 p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                    <Package className="w-5 h-5 text-[#283566]" />
                    <span>Supplied Batches &amp; Near-Expiry Monitor</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    See stock you sent to pharmacies and get early warnings for medicines expiring in 1–3 months.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBatchesMode("all")}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      batchesMode === "all"
                        ? "bg-[#283566] text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    All Batches ({batchesSummary.totalBatches})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!hasFeature("supplierNearExpiryAlerts")) {
                        openUpgradeModal({ featureKey: "supplierNearExpiryAlerts" });
                        return;
                      }
                      setBatchesMode("expiry_alerts");
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                      batchesMode === "expiry_alerts"
                        ? "bg-rose-600 text-white"
                        : "bg-amber-50 border border-amber-200 text-amber-900"
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Expiring Soon Alerts</span>
                    {!hasFeature("supplierNearExpiryAlerts") && <Lock className="w-3 h-3" />}
                  </button>
                  <input
                    value={batchSearch}
                    onChange={(e) => setBatchSearch(e.target.value)}
                    placeholder="Search medicine or batch..."
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              {batchesMode === "expiry_alerts" ? (
                <SupplierFeatureGate feature="supplierNearExpiryAlerts" title="1–3 Month Early Expiry Alerts">
                  <BatchesTable batches={batches} loading={batchesLoading} />
                </SupplierFeatureGate>
              ) : (
                <BatchesTable batches={batches} loading={batchesLoading} />
              )}
            </div>
          )}

          {activeNav === "Returns & Credits" && (
            <SupplierReturnsTab
              selectedStoreFilter={selectedStoreFilter}
              canManageReturns={hasPerm("manage_returns")}
            />
          )}

          {activeNav === "New Leads & Quotes" && (
            <SupplierLeadsTab
              canManageDirectory={hasPerm("manage_catalog")}
              canQuoteRfqs={hasPerm("quote_prices")}
            />
          )}

          {activeNav === "Team & Roles" && <SupplierTeamTab />}

          {activeNav === "Sales Reports" && (
            <SupplierAnalyticsTab selectedStoreFilter={selectedStoreFilter} />
          )}

          {activeNav === "Messages" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={handleSendMessage}
                className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-extrabold text-slate-900">Message a Connected Pharmacy</h3>
                {msgNotice && (
                  <div
                    className={`p-3 rounded-xl text-xs font-bold ${
                      msgNotice.type === "ok"
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        : "bg-rose-50 text-rose-700 border border-rose-200"
                    }`}
                  >
                    {msgNotice.text}
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Pharmacy</label>
                  <select
                    value={msgTargetStoreId}
                    onChange={(e) => setMsgTargetStoreId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                  >
                    {connectedStores.map((cs) => (
                      <option key={cs.supplierId} value={String(cs.storeId)}>
                        {cs.storeName}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  required
                  value={msgSubject}
                  onChange={(e) => setMsgSubject(e.target.value)}
                  placeholder="Subject (e.g. Today's delivery / Stock check)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <textarea
                  required
                  rows={4}
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  placeholder="Write your message..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <button
                  type="submit"
                  disabled={sendingMsg || connectedStores.length === 0}
                  className="w-full py-2.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {sendingMsg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Send Message</span>
                </button>
              </form>

              <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
                <div className="px-6 py-4 border-b border-slate-100">
                  <h3 className="text-sm font-extrabold text-slate-900">Recent Inbox Messages</h3>
                </div>
                {messages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">No messages yet.</div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                    {messages.map((m) => (
                      <div key={m.id} className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-slate-900">{m.subject}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              m.direction === "out"
                                ? "bg-indigo-100 text-[#283566]"
                                : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {m.direction === "out"
                              ? `From ${m.store?.storeName || "Pharmacy"}`
                              : `To ${m.store?.storeName || "Pharmacy"}`}
                          </span>
                        </div>
                        <p className="text-slate-600 whitespace-pre-line">{m.message}</p>
                        {m.reply && (
                          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 mt-1">
                            <strong>Reply:</strong> {m.reply}
                          </div>
                        )}
                        <p className="text-[10px] text-slate-400">
                          {new Date(m.createdAt).toLocaleString("en-IN")}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      <SupplierPoOrderModal
        po={selectedPo}
        companyName={supplier.companyName}
        canQuote={hasPerm("quote_prices")}
        canDispatch={hasPerm("dispatch_orders")}
        onClose={() => setSelectedPo(null)}
        onUpdated={(updatedPo) => {
          setSelectedPo(updatedPo);
          loadOrders();
          loadNotifications();
        }}
      />
    </div>
  );
}

function BatchesTable({ batches, loading }: { batches: any[]; loading: boolean }) {
  return (
    <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
      {loading ? (
        <div className="py-12 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#283566] mx-auto" />
        </div>
      ) : batches.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-500">No supplied batches found.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                <th className="py-3 px-4 font-bold">Medicine</th>
                <th className="py-3 px-4 font-bold">Batch No</th>
                <th className="py-3 px-4 font-bold">Pharmacy</th>
                <th className="py-3 px-4 font-bold">Expiry</th>
                <th className="py-3 px-4 font-bold text-right">Stock Left</th>
                <th className="py-3 px-4 font-bold text-right">MRP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.map((b) => {
                const daysLeft = b.daysToExpiry ?? 999;
                return (
                  <tr key={b.id} className="hover:bg-indigo-50/20">
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{b.medicine?.name || "Medicine"}</p>
                      <p className="text-[11px] text-slate-500">{b.medicine?.company || ""}</p>
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-[#283566]">{b.batchNo}</td>
                    <td className="py-3 px-4 text-slate-600">{b.storeName || b.branch?.name || "Pharmacy"}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          daysLeft <= 0
                            ? "bg-rose-100 text-rose-800"
                            : daysLeft <= 30
                            ? "bg-amber-100 text-amber-800"
                            : daysLeft <= 90
                            ? "bg-yellow-100 text-yellow-800"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {new Date(b.expiryDate).toLocaleDateString("en-IN")}
                        {daysLeft <= 90 ? ` (${daysLeft <= 0 ? "Expired" : `${daysLeft}d left`})` : ""}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-extrabold">{b.quantity}</td>
                    <td className="py-3 px-4 text-right">₹{Number(b.mrp).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
