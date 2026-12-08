"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Truck,
  User,
  Phone,
  Mail,
  Building2,
  KeyRound,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  ClipboardList,
  MessageSquare,
  IndianRupee,
  Package,
} from "lucide-react";
import { ForgotPasswordModal } from "@/components/auth/ForgotPasswordModal";
import { AuthShell } from "@/components/auth/AuthShell";

export default function SupplierLoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [showRegPass, setShowRegPass] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);

  // Login Form (empty defaults)
  const [identifier, setIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Register Form (empty defaults)
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [gstNo, setGstNo] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    fetch("/api/auth/supplier", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.authenticated) {
          router.replace("/supplier/dashboard");
        }
      })
      .catch(() => {});
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/supplier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          identifier: identifier.trim(),
          password: loginPassword,
        }),
      });
      const json = await res.json();

      if (res.ok && json.success) {
        setSuccessMsg("Signed in! Opening Supplier Dashboard...");
        router.replace("/supplier/dashboard");
      } else {
        setErrorMsg(json.message || "Could not sign in.");
      }
    } catch {
      setErrorMsg("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/supplier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          companyName: companyName.trim(),
          name: contactName.trim(),
          username: username.trim(),
          email: email.trim(),
          phone: phone.trim(),
          gstNo: gstNo.trim(),
          city: city.trim(),
          state: stateName.trim(),
          password,
        }),
      });
      const json = await res.json();

      if (res.ok && json.success) {
        setSuccessMsg("Supplier account registered! Opening portal...");
        router.replace("/supplier/dashboard");
      } else {
        setErrorMsg(json.message || "Could not register supplier account.");
      }
    } catch {
      setErrorMsg("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      theme="supplier"
      portalBadge="Supplier & Distributor Portal"
      portalIcon={<ShieldCheck className="w-3.5 h-3.5" />}
      heroTitle="Supply medicines & track store orders directly."
      heroSubtitle="Sign in or register your wholesale company to confirm purchase orders, enter batch rates & expiry dates, and message pharmacy stores."
      highlights={[
        {
          icon: <ClipboardList className="w-4 h-4" />,
          title: "View & Confirm Purchase Orders",
          description: "Check new orders from pharmacy branches in real time.",
        },
        {
          icon: <Package className="w-4 h-4" />,
          title: "Dispatch Batches, MRP & Expiry",
          description: "Share batch numbers and rates before stock arrives at the shop.",
        },
        {
          icon: <IndianRupee className="w-4 h-4" />,
          title: "Track Wholesale Invoices & Dues",
          description: "See paid invoices, credit terms, and pending balances clearly.",
        },
        {
          icon: <MessageSquare className="w-4 h-4" />,
          title: "Direct Purchasing Desk Chat",
          description: "Reply to store purchase queries without losing track of orders.",
        },
      ]}
      heroFooter={
        <div className="flex items-center justify-between gap-3 text-xs text-indigo-100">
          <span>Questions for store purchasing?</span>
          <Link
            href="/supplier/contact"
            className="inline-flex items-center gap-1 font-extrabold text-white hover:underline shrink-0"
          >
            <span>Contact Store Desk</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      }
    >
      <div className="p-6 sm:p-8 space-y-5">
        {/* Card Header + Toggle */}
        <div className="space-y-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#EEF0F8] border border-indigo-200 text-[#283566] flex items-center justify-center shrink-0">
              <Truck className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#283566] block">
                Distributor Access
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                {mode === "login" ? "Supplier Sign In" : "Register as Distributor"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {mode === "login"
                  ? "Manage purchase orders, stock dispatches & wholesale invoices"
                  : "Set up your distributor company login in less than a minute"}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-2xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setErrorMsg(null);
              }}
              className={`py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                mode === "login"
                  ? "bg-[#283566] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setErrorMsg(null);
              }}
              className={`py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                mode === "register"
                  ? "bg-[#283566] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Register Supplier
            </button>
          </div>
        </div>

        {/* Alerts */}
        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Forms */}
        {mode === "login" ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Username or Email *</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter your supplier username or email"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700">Password *</label>
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="text-xs font-bold text-[#283566] hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showLoginPass ? "text" : "password"}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPass((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                  tabIndex={-1}
                  aria-label={showLoginPass ? "Hide password" : "Show password"}
                >
                  {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#283566] to-[#364785] hover:from-[#1e284f] hover:to-[#293769] disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md shadow-indigo-950/15"
            >
              <span>{loading ? "Signing In..." : "Sign In to Supplier Portal"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                Distributor / Company Name *
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Enter distributor company name"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Contact Person *</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Full name"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Login Username *</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Choose username"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Phone Number *</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Mobile number"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Email Address *</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Official email"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Kolkata"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">State</label>
                <input
                  type="text"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  placeholder="e.g. West Bengal"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">GST Number</label>
                <input
                  type="text"
                  value={gstNo}
                  onChange={(e) => setGstNo(e.target.value.toUpperCase())}
                  placeholder="Optional GSTIN"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Password *</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showRegPass ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#283566] focus:ring-4 focus:ring-[#283566]/10 rounded-xl pl-9 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPass((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    tabIndex={-1}
                    aria-label={showRegPass ? "Hide password" : "Show password"}
                  >
                    {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#283566] to-[#364785] hover:from-[#1e284f] hover:to-[#293769] disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md shadow-indigo-950/15 mt-1"
            >
              <span>{loading ? "Registering..." : "Create Supplier Account"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-slate-100 text-center text-xs text-slate-500">
          Have a question for pharmacy purchasing?{" "}
          <Link href="/supplier/contact" className="font-bold text-[#283566] hover:underline">
            Contact Store Desk
          </Link>
        </div>
      </div>

      <ForgotPasswordModal
        open={forgotOpen}
        panel="supplier"
        defaultIdentifier={identifier}
        onClose={() => setForgotOpen(false)}
        onSuccess={(msg, usedId) => {
          setSuccessMsg(msg);
          setErrorMsg(null);
          if (usedId) setIdentifier(usedId);
          setLoginPassword("");
        }}
      />
    </AuthShell>
  );
}
