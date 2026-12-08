"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Barcode,
  Bell,
  Building2,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  CreditCard,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Layers,
  LockKeyhole,
  MessageSquare,
  Package,
  Printer,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Truck,
  Upload,
  User,
  UserCheck,
} from "lucide-react";
import PlanDetailsCard, { type PlanCardData } from "@/components/saas/PlanDetailsCard";
import type { AnyFeatureMeta, AnyQuotaMeta } from "@/components/saas/FeatureInfoModal";

export default function MedicalPosHomePage() {
  const [setupDone, setSetupDone] = useState<boolean | null>(null);
  const [storeName, setStoreName] = useState<string>("");
  const [adminUser, setAdminUser] = useState<{ name: string; role: string } | null>(null);
  const [customerUser, setCustomerUser] = useState<{ name: string; phone: string } | null>(null);
  const [supplierUser, setSupplierUser] = useState<{ name: string; companyName: string } | null>(
    null
  );
  const [publicPlans, setPublicPlans] = useState<PlanCardData[]>([]);
  const [featureRegistry, setFeatureRegistry] = useState<AnyFeatureMeta[]>([]);
  const [quotaRegistry, setQuotaRegistry] = useState<AnyQuotaMeta[]>([]);
  const [supplierPlans, setSupplierPlans] = useState<PlanCardData[]>([]);
  const [supplierFeatureRegistry, setSupplierFeatureRegistry] = useState<AnyFeatureMeta[]>([]);
  const [supplierQuotaRegistry, setSupplierQuotaRegistry] = useState<AnyQuotaMeta[]>([]);
  const [defaultTrialDays, setDefaultTrialDays] = useState<number>(14);
  const [plansLoading, setPlansLoading] = useState<boolean>(true);
  const [planCycleFilter, setPlanCycleFilter] = useState<
    "all" | "monthly" | "quarterly" | "yearly" | "lifetime"
  >("all");

  useEffect(() => {
    fetch("/api/auth/admin", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (typeof json?.setupDone === "boolean") {
          setSetupDone(json.setupDone);
        }
        if (json?.authenticated && json?.session) {
          setAdminUser({
            name: json.session.name || json.session.username,
            role: json.session.role,
          });
          fetch("/api/admin/settings", { cache: "no-store" })
            .then((sr) => (sr.ok ? sr.json() : null))
            .then((sJson) => {
              if (sJson?.data?.storeName) {
                setStoreName(sJson.data.storeName);
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});

    fetch("/api/auth/customer", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.authenticated && json?.customer) {
          setCustomerUser({ name: json.customer.name, phone: json.customer.phone });
        }
      })
      .catch(() => {});

    fetch("/api/auth/supplier", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.authenticated && json?.supplier) {
          setSupplierUser({
            name: json.supplier.name,
            companyName: json.supplier.companyName,
          });
        }
      })
      .catch(() => {});

    fetch("/api/public/plans", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.success) {
          setPublicPlans(json.plans || []);
          setFeatureRegistry(json.featureRegistry || []);
          setQuotaRegistry(json.quotaRegistry || []);
          setSupplierPlans(json.supplierPlans || []);
          setSupplierFeatureRegistry(json.supplierFeatureRegistry || []);
          setSupplierQuotaRegistry(json.supplierQuotaRegistry || []);
          if (json.defaultTrialDays) {
            setDefaultTrialDays(Number(json.defaultTrialDays) || 14);
          }
        }
      })
      .catch(() => {})
      .finally(() => setPlansLoading(false));
  }, []);

  const allCatalogPlans = [...publicPlans, ...supplierPlans];
  const hasQuarterlyPlans = allCatalogPlans.some((p) => p.billingCycle === "quarterly");
  const hasYearlyPlans = allCatalogPlans.some((p) => p.billingCycle === "yearly");
  const hasLifetimePlans = allCatalogPlans.some((p) => p.billingCycle === "lifetime");
  const filteredStorePlans = publicPlans.filter((p) => {
    if (planCycleFilter === "all") return true;
    return p.billingCycle === planCycleFilter;
  });
  const filteredSupplierPlans = supplierPlans.filter((p) => {
    if (planCycleFilter === "all") return true;
    return p.billingCycle === planCycleFilter;
  });

  const brandTitle = storeName || "Medical POS & Pharmacy Suite";

  return (
    <div className="min-h-screen bg-[#F6F9FB] text-slate-900 flex flex-col font-sans selection:bg-emerald-100 selection:text-emerald-950">
      {/* Top Clinical Utility Ribbon */}
      <div className="bg-[#0F5A47] text-emerald-50 text-xs py-2 px-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 font-medium">
            <span className="inline-flex items-center gap-1.5 font-bold text-white">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
              <span>Complete Pharmacy Billing &amp; Care Software</span>
            </span>
            <span className="hidden md:inline text-emerald-300/50">•</span>
            <span className="hidden md:inline text-emerald-100/90">
              Expiry-First Stock • Schedule H/H1 Register • GST Bills • Baki Khata • Daily Cash Close
            </span>
          </div>

          <div className="flex items-center gap-2">
            {setupDone === false ? (
              <Link
                href="/setup/wizard"
                className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-amber-400 text-amber-950 font-extrabold text-[11px] hover:bg-amber-300 transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                <span>Complete Initial Store Setup</span>
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                <span>{storeName ? `Connected: ${storeName}` : "All Pharmacy Portals Online"}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Main Sticky Header */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#0F6E56] to-[#1F4E5B] flex items-center justify-center text-white shadow-sm group-hover:scale-[1.03] transition-transform">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight text-slate-900 block leading-tight">
                {brandTitle}
              </span>
              <span className="text-[11px] text-slate-500 font-semibold block">
                Billing Counter, Inventory, Distributor &amp; Patient Portal
              </span>
            </div>
          </Link>

          <nav className="flex flex-wrap items-center gap-2">
            <a
              href="#plans"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold transition-colors"
            >
              <CreditCard className="w-3.5 h-3.5 text-[#0F6E56]" />
              <span>Plans &amp; Free Trial</span>
            </a>

            {!adminUser && (
              <Link
                href="/setup/wizard"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0F5A47] border border-emerald-200 text-xs font-extrabold transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Register Store</span>
              </Link>
            )}

            <Link
              href={adminUser ? "/admin/dashboard" : "/admin/login"}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1F4E5B] hover:bg-[#173c46] text-white text-xs font-bold transition-colors shadow-2xs"
            >
              <Store className="w-3.5 h-3.5" />
              <span>{adminUser ? `Store Console (${adminUser.name})` : "Staff Login"}</span>
            </Link>

            <Link
              href={supplierUser ? "/supplier/dashboard" : "/supplier/login"}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold transition-colors shadow-2xs"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>{supplierUser ? `Supplier (${supplierUser.name})` : "Supplier Login"}</span>
            </Link>

            <Link
              href={customerUser ? "/customer/dashboard" : "/customer/login"}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F6E56] hover:bg-[#0b5643] text-white text-xs font-bold transition-colors shadow-2xs"
            >
              <User className="w-3.5 h-3.5" />
              <span>{customerUser ? `Patient (${customerUser.name})` : "Patient Portal"}</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden bg-gradient-to-b from-white via-[#F6F9FB] to-[#F6F9FB] border-b border-slate-200/70">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 -right-24 w-96 h-96 rounded-full bg-emerald-200/25 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-teal-200/25 blur-3xl"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Hero Copy & CTAs */}
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EAF5F0] border border-emerald-200 text-[#0F5A47] text-xs font-extrabold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Built for Indian Retail Pharmacies, Multi-Branch Chains &amp; Clinics</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.12]">
                Fast Counter Billing,{" "}
                <span className="text-[#0F6E56]">Smart Expiry-First Stock</span> &amp; Connected Patient Care
              </h1>

              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
                Run every branch from one simple pharmacy panel—scan barcodes for strip or loose-tablet sales, block expired stock automatically, manage supplier orders and received stock, and let patients download GST bills or upload prescriptions online.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={adminUser ? "/admin/dashboard" : "/admin/login"}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-[#1F4E5B] hover:bg-[#163a44] text-white font-extrabold text-sm shadow-md transition-all"
                >
                  <span>{adminUser ? "Open Store Dashboard" : "Sign In to Store Counter"}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>

                {!adminUser && (
                  <Link
                    href="/setup/wizard"
                    className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-[#0F6E56] hover:bg-[#0b5643] text-white font-extrabold text-sm shadow-sm transition-all"
                  >
                    <Building2 className="w-4 h-4" />
                    <span>Register New Pharmacy</span>
                  </Link>
                )}

                <Link
                  href={customerUser ? "/customer/dashboard" : "/customer/login"}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-bold text-sm transition-colors"
                >
                  <UserCheck className="w-4 h-4 text-[#0F6E56]" />
                  <span>{customerUser ? "My Patient Account" : "Patient Orders & Rx"}</span>
                </Link>
              </div>

              {/* Compact Trust Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {[
                  { label: "Expiry Safety", val: "Zero Expired Sale" },
                  { label: "GST Ready", val: "GSTR-1 & 3B" },
                  { label: "Recovery", val: "Email OTP Reset" },
                  { label: "Multi-Branch", val: "All Branches Sync" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="bg-white/90 border border-slate-200/80 rounded-2xl px-3.5 py-2.5"
                  >
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      {stat.label}
                    </div>
                    <div className="text-xs sm:text-sm font-extrabold text-slate-800 mt-0.5">
                      {stat.val}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Hero Right Operational Snapshot Card */}
            <div className="lg:col-span-5">
              <div className="bg-white border border-slate-200/90 rounded-3xl shadow-xl p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F6E56]">
                      Everyday Counter Workflow
                    </span>
                    <h2 className="text-base font-extrabold text-slate-900 mt-0.5">
                      Everything Your Counter Team Needs
                    </h2>
                  </div>
                  <div className="w-10 h-10 rounded-2xl bg-[#EAF5F0] text-[#0F6E56] flex items-center justify-center">
                    <Barcode className="w-5 h-5" />
                  </div>
                </div>

                <div className="space-y-3.5">
                  {[
                    {
                      icon: Clock3,
                      color: "bg-[#EAF2F4] text-[#1F4E5B]",
                      title: "Fast Counter Billing (POS)",
                      desc: "F2 search, F4 collect payment, split Cash/UPI/Card/Credit & thermal or A4 GST bill print.",
                    },
                    {
                      icon: Layers,
                      color: "bg-[#EAF5F0] text-[#0F5A47]",
                      title: "Batch & Shelf Finder",
                      desc: "Shows exact rack, shelf & box numbers along with 30/90-day near-expiry alerts.",
                    },
                    {
                      icon: ClipboardCheck,
                      color: "bg-amber-50 text-amber-800",
                      title: "Controlled Medicine Records (H & H1)",
                      desc: "Saves prescribing doctor details & keeps easy-to-filter Schedule H/H1 sales logs.",
                    },
                    {
                      icon: LockKeyhole,
                      color: "bg-[#EEF0F8] text-[#283566]",
                      title: "Separate Portals & OTP Reset",
                      desc: "Separate portals for Staff, Suppliers & Patients with 6-digit Email OTP password reset.",
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.title}
                        className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50/80 border border-slate-100"
                      >
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold text-slate-900">{item.title}</div>
                          <p className="text-[11px] text-slate-600 leading-relaxed mt-0.5">
                            {item.desc}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
          {/* First-Run Setup Banner (shown only if initial setup is incomplete) */}
          {setupDone === false && (
            <section className="bg-gradient-to-r from-amber-50 via-[#FFFDF7] to-emerald-50/50 border border-amber-300/90 rounded-3xl p-6 md:p-8 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 shadow-xs">
              <div className="space-y-3 max-w-3xl">
                <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-200/70 text-amber-950 text-xs font-extrabold tracking-wide">
                  <Sparkles className="w-3.5 h-3.5 text-amber-800" />
                  <span>First-Run 4-Step Store Setup Wizard</span>
                </div>
                <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  Your Pharmacy Store Is Not Registered Yet
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Complete the quick 4-step wizard to activate your pharmacy store, Drug License, GSTIN, and POS counter:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
                  {[
                    { step: "Step 1", title: "Store Profile, DL & GST" },
                    { step: "Step 2", title: "Store Owner Account" },
                    { step: "Step 3", title: "System Verification" },
                    { step: "Step 4", title: "20 Default Categories" },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className="bg-white/90 border border-amber-200/80 rounded-xl px-3.5 py-2"
                    >
                      <span className="text-[11px] font-extrabold uppercase text-amber-800 block">
                        {item.step}
                      </span>
                      <span className="text-xs font-bold text-slate-800">{item.title}</span>
                    </div>
                  ))}
                </div>
              </div>

              <Link
                href="/setup/wizard"
                className="shrink-0 inline-flex items-center gap-2.5 px-6 py-4 rounded-2xl bg-[#0F6E56] hover:bg-[#0b5643] text-white text-sm font-extrabold shadow-md transition-all"
              >
                <span>Start 4-Step Store Setup</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </section>
          )}

          {/* Section 1: 3 Dedicated Pharmacy Portals */}
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#0F6E56]">
                  All-in-One Pharmacy System
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
                  3 Separate Portals for Everyone
                </h2>
              </div>
              <p className="text-sm text-slate-500 font-medium">
                Pick your portal below to sign in or register
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-7">
              {/* PORTAL 1: STORE ADMIN & STAFF PANEL */}
              <div className="bg-white border border-slate-200/90 hover:border-[#1F4E5B]/60 rounded-3xl overflow-hidden shadow-xs hover:shadow-xl transition-all flex flex-col justify-between">
                <div>
                  <div className="bg-[#1F4E5B] text-white px-7 py-6">
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider px-3 py-1 rounded-full bg-white/15 text-emerald-200">
                        Portal 01 • Store &amp; Counter
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center">
                        <Store className="w-5 h-5 text-emerald-200" />
                      </div>
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight">
                      Store Admin &amp; Staff Panel
                    </h3>
                    <p className="text-xs text-slate-200/90 mt-1.5 font-medium leading-relaxed">
                      For Store Owners, Store Managers, Pharmacists, Cashiers &amp; Accountants
                    </p>
                  </div>

                  <div className="p-6 sm:p-7 space-y-4">
                    {[
                      {
                        icon: Calculator,
                        title: "Superfast POS Billing Counter",
                        desc: "Strip & loose tablet calculation, barcode scan, shelf finder, UPI QR, Cash, Card & Baki Khata.",
                      },
                      {
                        icon: Layers,
                        title: "Batches & Expiry Tracking",
                        desc: "Picks earliest-expiring stock first, blocks expired stock & shows 30/90-day expiry alerts.",
                      },
                      {
                        icon: ClipboardList,
                        title: "Purchase Orders, Stock Entry & Returns",
                        desc: "Low-stock reorder suggestions, fast stock entry with free items & bill-linked returns.",
                      },
                      {
                        icon: FileText,
                        title: "Accounts, GST & Day Cash Close",
                        desc: "Note-counting cash box closing, real profit/loss, GSTR-1/3B reports & store backups.",
                      },
                    ].map((feat) => {
                      const Icon = feat.icon;
                      return (
                        <div key={feat.title} className="flex items-start gap-3.5">
                          <div className="w-9 h-9 rounded-xl bg-[#EAF2F4] text-[#1F4E5B] flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-sm font-extrabold text-slate-900">{feat.title}</h4>
                            <p className="text-xs text-slate-600 leading-relaxed mt-0.5">
                              {feat.desc}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="px-6 sm:px-7 pb-7 pt-1 space-y-2.5">
                  <Link
                    href={adminUser ? "/admin/dashboard" : "/admin/login"}
                    className="w-full py-3.5 px-5 rounded-2xl bg-[#1F4E5B] hover:bg-[#163a44] text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-sm"
                  >
                    <span>
                      {adminUser ? "Open Store Dashboard" : "Sign In to Staff & Store Panel"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  {!adminUser && (
                    <Link
                      href="/setup/wizard"
                      className="w-full py-2.5 px-4 rounded-xl bg-[#EAF2F4] hover:bg-[#d8e6ea] text-[#1F4E5B] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>New Pharmacy? Start 4-Step Store Setup</span>
                    </Link>
                  )}
                </div>
              </div>

              {/* PORTAL 2: DISTRIBUTOR & SUPPLIER PORTAL */}
              <div className="bg-white border border-slate-200/90 hover:border-[#283566]/60 rounded-3xl overflow-hidden shadow-xs hover:shadow-xl transition-all flex flex-col justify-between">
                <div>
                  <div className="bg-[#283566] text-white px-7 py-6">
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider px-3 py-1 rounded-full bg-white/15 text-indigo-200">
                        Portal 02 • Supplier Login
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center">
                        <Truck className="w-5 h-5 text-indigo-200" />
                      </div>
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight">
                      Supplier &amp; Wholesaler Portal
                    </h3>
                    <p className="text-xs text-indigo-100/90 mt-1.5 font-medium leading-relaxed">
                      For Wholesale Medicine Distributors &amp; Supplying Companies
                    </p>
                  </div>

                  <div className="p-6 sm:p-7 space-y-4">
                    {[
                      {
                        icon: ClipboardList,
                        title: "View & Print Purchase Orders (PO)",
                        desc: "Check incoming pharmacy purchase orders in real time from computer or phone.",
                      },
                      {
                        icon: FileSpreadsheet,
                        title: "Update Wholesale Rates & MRP",
                        desc: "Send updated supply rates and GST rates directly to the store owner for approval.",
                      },
                      {
                        icon: Truck,
                        title: "Delivery Challan & Order Status",
                        desc: "Update order status step-by-step from Confirmed to Shipped and Received with challan number.",
                      },
                      {
                        icon: MessageSquare,
                        title: "Payment Balance & Store Chat",
                        desc: "Track paid vs pending supplier payments and message the pharmacy team directly.",
                      },
                    ].map((feat) => {
                      const Icon = feat.icon;
                      return (
                        <div key={feat.title} className="flex items-start gap-3.5">
                          <div className="w-9 h-9 rounded-xl bg-[#EEF0F8] text-[#283566] flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-sm font-extrabold text-slate-900">{feat.title}</h4>
                            <p className="text-xs text-slate-600 leading-relaxed mt-0.5">
                              {feat.desc}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="px-6 sm:px-7 pb-7 pt-1 space-y-2.5">
                  <Link
                    href={supplierUser ? "/supplier/dashboard" : "/supplier/login"}
                    className="w-full py-3.5 px-5 rounded-2xl bg-[#283566] hover:bg-[#1e284f] text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-sm"
                  >
                    <span>
                      {supplierUser ? "Open Supplier Dashboard" : "Sign In / Register Supplier"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <a
                    href="#supplier-plans"
                    className="w-full py-2.5 px-4 rounded-xl bg-[#EEF0F8] hover:bg-indigo-100 text-[#283566] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>View Supplier Plans (₹0 / ₹499 / ₹999)</span>
                  </a>
                </div>
              </div>

              {/* PORTAL 3: CUSTOMER & PATIENT PORTAL */}
              <div className="bg-white border border-slate-200/90 hover:border-[#0F5A47]/60 rounded-3xl overflow-hidden shadow-xs hover:shadow-xl transition-all flex flex-col justify-between">
                <div>
                  <div className="bg-[#0F5A47] text-white px-7 py-6">
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider px-3 py-1 rounded-full bg-white/15 text-emerald-200">
                        Portal 03 • Patient Account
                      </span>
                      <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center">
                        <UserCheck className="w-5 h-5 text-emerald-200" />
                      </div>
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight">
                      Customer &amp; Patient Portal
                    </h3>
                    <p className="text-xs text-emerald-100/90 mt-1.5 font-medium leading-relaxed">
                      For Regular Pharmacy Customers &amp; Monthly Medicine Patients
                    </p>
                  </div>

                  <div className="p-6 sm:p-7 space-y-4">
                    {[
                      {
                        icon: Upload,
                        title: "Send Prescription to Your Store",
                        desc: "Upload PDF or photo prescriptions directly to your chosen pharmacy store and branch.",
                      },
                      {
                        icon: Printer,
                        title: "All Bills & GST Invoices",
                        desc: "See purchase history across all visited pharmacies on one phone number and print bills anytime.",
                      },
                      {
                        icon: RotateCcw,
                        title: "Online Return Requests",
                        desc: "Send medicine return requests from past bills for quick checking at the store counter.",
                      },
                      {
                        icon: Bell,
                        title: "Monthly Refill Alerts & Store Chat",
                        desc: "Get timely monthly reminders for regular medicines and chat with your pharmacist safely.",
                      },
                    ].map((feat) => {
                      const Icon = feat.icon;
                      return (
                        <div key={feat.title} className="flex items-start gap-3.5">
                          <div className="w-9 h-9 rounded-xl bg-[#EAF5F0] text-[#0F5A47] flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-sm font-extrabold text-slate-900">{feat.title}</h4>
                            <p className="text-xs text-slate-600 leading-relaxed mt-0.5">
                              {feat.desc}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="px-6 sm:px-7 pb-7 pt-1">
                  <Link
                    href={customerUser ? "/customer/dashboard" : "/customer/login"}
                    className="w-full py-3.5 px-5 rounded-2xl bg-[#0F5A47] hover:bg-[#0b4637] text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-sm"
                  >
                    <span>
                      {customerUser
                        ? "Open Patient Dashboard"
                        : "Customer Sign In / Create Account"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Both Panel Subscription Plans Side-by-Side / Stacked with Clear Separation */}
          <section id="plans" className="space-y-8 scroll-mt-24">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#0F6E56]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Transparent Pricing for Both Panels</span>
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
                  Separate Plans for Pharmacy Stores &amp; Medicine Distributors
                </h2>
                <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                  See plans for both panels clearly in one place — medical shops get a {defaultTrialDays}-day free trial, and wholesale suppliers can join free at ₹0 forever.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <a
                  href="#store-plans"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF2F4] hover:bg-[#d8e6ea] text-[#1F4E5B] text-xs font-extrabold border border-[#1F4E5B]/20 transition"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Panel 1: Pharmacy Store ({publicPlans.length})</span>
                </a>
                <a
                  href="#supplier-plans"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EEF0F8] hover:bg-indigo-100 text-[#283566] text-xs font-extrabold border border-[#283566]/20 transition"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Panel 2: Supplier / Wholesaler ({supplierPlans.length})</span>
                </a>

                {(hasQuarterlyPlans || hasYearlyPlans || hasLifetimePlans) && (
                  <div className="inline-flex flex-wrap bg-white border border-slate-200 rounded-2xl p-1 text-xs font-bold shadow-2xs">
                    {(
                      [
                        { id: "all", label: "All Cycles" },
                        { id: "monthly", label: "Monthly" },
                        ...(hasQuarterlyPlans ? [{ id: "quarterly", label: "Every 3 Months" } as const] : []),
                        ...(hasYearlyPlans ? [{ id: "yearly", label: "Yearly" } as const] : []),
                        ...(hasLifetimePlans ? [{ id: "lifetime", label: "One-Time" } as const] : []),
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPlanCycleFilter(opt.id)}
                        className={`px-3 py-1.5 rounded-xl cursor-pointer transition-colors ${
                          planCycleFilter === opt.id
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* PANEL 1: PHARMACY STORE SUBSCRIPTION PLANS */}
            <div
              id="store-plans"
              className="scroll-mt-24 rounded-[2rem] border-2 border-[#1F4E5B]/20 bg-white/90 p-5 sm:p-8 shadow-sm space-y-6"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200/80 pb-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-[#1F4E5B] text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Store className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#EAF2F4] text-[#1F4E5B] text-[10px] font-extrabold uppercase tracking-wider border border-[#1F4E5B]/20">
                        Panel 01 • Pharmacy &amp; Medical Store Owners
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-[#0F6E56] text-[10px] font-extrabold">
                        {defaultTrialDays}-Day Free Trial
                      </span>
                    </div>
                    <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight mt-1">
                      Pharmacy Store Plans
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
                      For medical shops managing POS counter billing, batch &amp; expiry alerts, purchase orders, GRN stock entry, Baki Khata, GST reports &amp; branches.
                    </p>
                  </div>
                </div>
                <Link
                  href={adminUser ? "/admin/billing" : "/setup/wizard"}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F6E56] hover:bg-[#0b5643] text-white text-xs font-extrabold shrink-0 shadow-xs transition"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{adminUser ? "Manage Store Billing" : `Start ${defaultTrialDays}-Day Store Trial`}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {/* 3-Step Store Trial Strip */}
              <div className="bg-gradient-to-r from-[#EAF5F0] via-[#F6F9FB] to-[#EAF2F4] border border-emerald-200/80 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#0F6E56] text-white text-xs font-black flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900">Quick Store Setup</h4>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Finish the 4-step setup — your {defaultTrialDays}-day free trial starts right away without any card.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#1F4E5B] text-white text-xs font-black flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900">Use Full Features Free</h4>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Test POS counter billing, batch expiry tracking, Baki Khata, GST reports &amp; portals live.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#283566] text-white text-xs font-black flex items-center justify-center shrink-0">
                    3
                  </span>
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900">Keep All Your Data Safe</h4>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      All medicines, customers &amp; bills stay safe — choose Starter, Growth, or Enterprise anytime.
                    </p>
                  </div>
                </div>
              </div>

              {plansLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="bg-slate-50 border border-slate-200 rounded-2xl p-5 h-[440px] animate-pulse space-y-3"
                    />
                  ))}
                </div>
              ) : filteredStorePlans.length === 0 ? (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  No Pharmacy Store plans match the selected billing filter.
                </div>
              ) : (
                <div
                  className={`grid grid-cols-1 gap-4 ${
                    filteredStorePlans.length === 1
                      ? "max-w-md mx-auto"
                      : filteredStorePlans.length === 2
                      ? "md:grid-cols-2 max-w-3xl mx-auto"
                      : filteredStorePlans.length === 3
                      ? "md:grid-cols-2 lg:grid-cols-3"
                      : "md:grid-cols-2 xl:grid-cols-4"
                  }`}
                >
                  {filteredStorePlans.map((plan) => {
                    const isFreeTrial = plan.code === "FREE_TRIAL" || Number(plan.priceInr) <= 0;
                    return (
                      <PlanDetailsCard
                        key={plan.id ?? plan.code}
                        plan={plan}
                        featureRegistry={featureRegistry}
                        quotaRegistry={quotaRegistry}
                        compact={true}
                        showGstNote={!isFreeTrial}
                        footerSlot={
                          isFreeTrial ? (
                            <Link
                              href={adminUser ? "/admin/billing" : "/setup/wizard"}
                              className="w-full py-2.5 px-4 rounded-xl bg-[#0F6E56] hover:bg-[#0b5643] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>
                                {adminUser
                                  ? "Check Trial Status"
                                  : `Start ${plan.trialDays || defaultTrialDays}-Day Free Trial`}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          ) : adminUser ? (
                            <Link
                              href="/admin/billing"
                              className="w-full py-2.5 px-4 rounded-xl bg-[#1F4E5B] hover:bg-[#163a44] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Select or Upgrade in Billing</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          ) : (
                            <div className="flex flex-col gap-2">
                              <Link
                                href="/setup/wizard"
                                className="w-full py-2.5 px-3.5 rounded-xl bg-[#0F6E56] hover:bg-[#0b5643] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm"
                              >
                                <span>Start {defaultTrialDays}-Day Free Trial</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </Link>
                              <Link
                                href="/admin/billing"
                                className="w-full py-2 px-3.5 rounded-xl bg-[#EAF2F4] hover:bg-[#d8e6ea] text-[#1F4E5B] font-extrabold text-[11px] flex items-center justify-center gap-1.5 transition-colors"
                              >
                                <span>Store Login &amp; Subscribe</span>
                              </Link>
                            </div>
                          )
                        }
                      />
                    );
                  })}
                </div>
              )}
            </div>

            {/* Visual Divider Between Panel 1 and Panel 2 */}
            <div className="flex items-center gap-4 px-2">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-slate-300 to-indigo-300" />
              <span className="px-4 py-1.5 rounded-full bg-white border border-indigo-200 text-[#283566] text-[11px] font-extrabold uppercase tracking-wider shadow-2xs">
                For Medicine Suppliers &amp; Wholesale Distributors
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent via-slate-300 to-indigo-300" />
            </div>

            {/* PANEL 2: SUPPLIER & DISTRIBUTOR SUBSCRIPTION PLANS */}
            <div
              id="supplier-plans"
              className="scroll-mt-24 rounded-[2rem] border-2 border-[#283566]/25 bg-gradient-to-b from-[#EEF0F8]/75 via-white to-white p-5 sm:p-8 shadow-sm space-y-6"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-indigo-200/70 pb-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-[#283566] text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Truck className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-white text-[#283566] text-[10px] font-extrabold uppercase tracking-wider border border-indigo-200">
                        Panel 02 • Suppliers &amp; Wholesale Distributors
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                        Free ₹0 • Basic ₹499 • Premium ₹999
                      </span>
                    </div>
                    <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight mt-1">
                      Supplier &amp; Wholesaler Plans
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
                      For distributors supplying medical shops — receive orders, send wholesale quotes, manage Digital Khata dues, send 1-click payment reminders, offer 10+1 deals &amp; create staff logins.
                    </p>
                  </div>
                </div>
                <Link
                  href={supplierUser ? "/supplier/billing" : "/supplier/login"}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-extrabold shrink-0 shadow-xs transition"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>{supplierUser ? "Manage Supplier Billing" : "Join Free as Distributor (₹0)"}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {/* 3-Step Supplier Onboarding Strip */}
              <div className="bg-white/90 border border-indigo-200/80 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#283566] text-white text-xs font-black flex items-center justify-center shrink-0">
                    1
                  </span>
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900">Free Distributor Join (₹0)</h4>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Register free in 1 minute without any card — view pharmacy POs, send your rates &amp; update delivery challans.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-indigo-700 text-white text-xs font-black flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900">Connect Pharmacies in 1 Click</h4>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Share your Invite Code with medical shops so orders, GRN batch numbers &amp; Khata dues stay 100% synced.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-lg bg-[#0F6E56] text-white text-xs font-black flex items-center justify-center shrink-0">
                    3
                  </span>
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900">Upgrade for Khata, Offers &amp; Team</h4>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Pick Basic (₹499/mo) or Premium (₹999/mo) anytime for Digital Khata, Payment Reminders, Returns &amp; Staff Logins.
                    </p>
                  </div>
                </div>
              </div>

              {plansLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-6xl mx-auto">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-indigo-100 rounded-2xl p-5 h-[440px] animate-pulse space-y-3"
                    />
                  ))}
                </div>
              ) : filteredSupplierPlans.length === 0 ? (
                <div className="bg-white border border-indigo-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                  No Supplier plans match the selected billing filter.
                </div>
              ) : (
                <div
                  className={`grid grid-cols-1 gap-5 ${
                    filteredSupplierPlans.length === 1
                      ? "max-w-md mx-auto"
                      : filteredSupplierPlans.length === 2
                      ? "md:grid-cols-2 max-w-3xl mx-auto"
                      : "md:grid-cols-2 lg:grid-cols-3 max-w-6xl mx-auto"
                  }`}
                >
                  {filteredSupplierPlans.map((plan) => {
                    const isFree = Number(plan.priceInr) <= 0;
                    const supFooter = isFree ? (
                      <Link
                        href={supplierUser ? "/supplier/dashboard" : "/supplier/login"}
                        className="w-full py-2.5 px-4 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        <span>{supplierUser ? "Open Supplier Portal" : "Join Free Forever (₹0)"}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : supplierUser ? (
                      <Link
                        href="/supplier/billing"
                        className="w-full py-2.5 px-4 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Subscribe or Upgrade Now</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <Link
                          href="/supplier/login"
                          className="w-full py-2.5 px-3.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm"
                        >
                          <span>Create Supplier Account</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                        <Link
                          href="/supplier/billing"
                          className="w-full py-2 px-3.5 rounded-xl bg-[#EEF0F8] hover:bg-indigo-100 text-[#283566] font-extrabold text-[11px] flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <span>Already Signed Up? Go to Billing</span>
                        </Link>
                      </div>
                    );

                    return (
                      <PlanDetailsCard
                        key={plan.id ?? plan.code}
                        plan={plan}
                        featureRegistry={supplierFeatureRegistry}
                        quotaRegistry={supplierQuotaRegistry}
                        compact={true}
                        showGstNote={!isFree}
                        footerSlot={supFooter}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Section 3: Store-Level Team Roles (Strictly Store-Scoped — Zero Super Admin / CEO info) */}
          <section className="bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#1F4E5B]">
                  Staff Access Rules
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
                  4 Team Roles Inside Your Store Panel
                </h2>
              </div>
              <Link
                href={setupDone === false ? "/setup/wizard" : "/admin/login"}
                className="text-xs font-extrabold text-[#1F4E5B] hover:underline inline-flex items-center gap-1.5"
              >
                <span>Open Store Staff Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="p-5 rounded-2xl bg-[#EAF2F4]/60 border border-slate-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#1F4E5B] bg-white px-3 py-1 rounded-lg border border-slate-200">
                    Role 01
                  </span>
                  <KeyRound className="w-4 h-4 text-[#1F4E5B]" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Store Owner (Admin)
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Complete control over store settings, multiple branches, staff permissions, database backups, and profit/loss financials.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-[#EAF5F0]/60 border border-emerald-200/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#0F5A47] bg-white px-3 py-1 rounded-lg border border-emerald-200">
                    Role 02
                  </span>
                  <Package className="w-4 h-4 text-[#0F5A47]" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">Pharmacist</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Manage medicines &amp; shelf locations, check near-expiry alerts, add incoming supplier stock, and handle prescriptions.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-amber-50/60 border border-amber-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-amber-900 bg-white px-3 py-1 rounded-lg border border-amber-200">
                    Role 03
                  </span>
                  <ShoppingCart className="w-4 h-4 text-amber-700" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Cashier (POS Counter)
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Focused on fast counter billing, barcode scanning, split payments, and customer search with profit screens hidden.
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-[#EEF0F8]/70 border border-indigo-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#283566] bg-white px-3 py-1 rounded-lg border border-indigo-200">
                    Role 04
                  </span>
                  <Calculator className="w-4 h-4 text-[#283566]" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">Accountant</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Handle shop income &amp; expenses, supplier and customer credit books (Baki Khata), GST reports, and daily cash drawer closing.
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Clean Public Pharmacy Footer (No Super Admin / CEO Links) */}
      <footer className="bg-white border-t border-slate-200 py-5 px-4 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 font-bold text-slate-700">
            <Store className="w-4 h-4 text-[#0F6E56]" />
            <span>{brandTitle}</span>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-semibold">
            <a href="#plans" className="hover:text-[#0F6E56]">
              Plans &amp; Free Trial
            </a>
            <Link href="/setup/wizard" className="hover:text-[#0F6E56]">
              4-Step Store Setup
            </Link>
            <Link href="/admin/login" className="hover:text-[#0F6E56]">
              Store &amp; Staff Login
            </Link>
            <Link href="/supplier/login" className="hover:text-[#0F6E56]">
              Supplier Portal
            </Link>
            <Link href="/customer/login" className="hover:text-[#0F6E56]">
              Patient Portal
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
