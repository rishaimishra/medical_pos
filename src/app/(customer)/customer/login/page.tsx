"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  User,
  Phone,
  Mail,
  MapPin,
  KeyRound,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Plus,
  FileText,
  Upload,
  PackageCheck,
  Wallet,
  Building2,
} from "lucide-react";
import { ForgotPasswordModal } from "@/components/auth/ForgotPasswordModal";
import { AuthShell } from "@/components/auth/AuthShell";

export default function CustomerLoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pendingVerifyIdentifier, setPendingVerifyIdentifier] = useState<string | null>(null);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [storeContact, setStoreContact] = useState<{
    name: string;
    email: string | null;
    phone: string | null;
  } | null>(null);

  // Login Form (empty defaults - zero prefilled data)
  const [identifier, setIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Register Form (empty defaults - zero prefilled data)
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regAddress, setRegAddress] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("verified") === "1") {
        queueMicrotask(() => {
          setSuccessMsg("Email verified successfully! You can now sign in.");
        });
      } else if (sp.get("verifyError")) {
        queueMicrotask(() => {
          setErrorMsg(
            "Verification link is invalid or expired. Enter your email/phone to resend verification."
          );
        });
      }
    }

    fetch("/api/auth/customer?storeContact=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.success && json?.store) setStoreContact(json.store);
      })
      .catch(() => {});

    fetch("/api/auth/customer", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.authenticated) {
          router.replace("/customer/dashboard");
        }
      })
      .catch(() => {});
  }, [router]);

  const handleResendVerification = async () => {
    const targetId = pendingVerifyIdentifier || identifier.trim() || regEmail.trim();
    if (!targetId) {
      setErrorMsg("Enter your email or mobile number first to resend verification.");
      return;
    }
    setResendingVerify(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/customer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend_verification", identifier: targetId }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setSuccessMsg(json.message || "Verification link resent! Please check your email inbox.");
      } else {
        setErrorMsg(json.message || "Unable to resend verification email.");
      }
    } catch {
      setErrorMsg("Network error while resending verification.");
    } finally {
      setResendingVerify(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setPendingVerifyIdentifier(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/customer", {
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
        setSuccessMsg("Signed in! Opening your account...");
        router.replace("/customer/dashboard");
      } else {
        if (json.requiresVerification) {
          setPendingVerifyIdentifier(json.email || identifier.trim());
        }
        setErrorMsg(json.message || "Could not sign in. Please check your details.");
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
    setPendingVerifyIdentifier(null);

    if (regPassword !== regConfirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/customer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          name: regName.trim(),
          phone: regPhone.trim(),
          email: regEmail.trim(),
          address: regAddress.trim(),
          password: regPassword,
        }),
      });
      const json = await res.json();

      if (res.ok && json.success) {
        if (json.requiresVerification) {
          setPendingVerifyIdentifier(json.verificationSentTo || regEmail.trim());
          setSuccessMsg(
            json.message ||
              "Account created! Please verify your email address via the link sent to your inbox before signing in."
          );
          setMode("login");
          setIdentifier(regEmail.trim() || regPhone.trim());
        } else {
          setSuccessMsg("Account created! Opening your dashboard...");
          router.replace("/customer/dashboard");
        }
      } else {
        setErrorMsg(json.message || "Could not create account.");
      }
    } catch {
      setErrorMsg("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const passwordsEntered = regPassword.length > 0 && regConfirmPassword.length > 0;
  const passwordsMatch = passwordsEntered && regPassword === regConfirmPassword;

  return (
    <AuthShell
      theme="customer"
      portalBadge="Customer & Patient Portal"
      portalIcon={<ShieldCheck className="w-3.5 h-3.5" />}
      heroTitle="Your bills, orders & prescriptions in one place."
      heroSubtitle="Sign in or register once to order medicines, download GST bills anytime, upload prescriptions, and view your due balance clearly."
      highlights={[
        {
          icon: <FileText className="w-4 h-4" />,
          title: "Download GST Bills Anytime",
          description: "Access past shop purchases and tax invoices in one click.",
        },
        {
          icon: <Upload className="w-4 h-4" />,
          title: "Upload Doctor Prescriptions",
          description: "Send your prescription photo so medicines are packed fast.",
        },
        {
          icon: <PackageCheck className="w-4 h-4" />,
          title: "Track Medicine Orders & Returns",
          description: "Follow order status from packing to pickup or delivery.",
        },
        {
          icon: <Wallet className="w-4 h-4" />,
          title: "Clear Baki / Credit Summary",
          description: "See paid bills and any remaining store balance clearly.",
        },
      ]}
      heroFooter={
        storeContact ? (
          <div className="rounded-2xl bg-white/10 border border-white/20 p-3.5 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-extrabold text-white">
              <Building2 className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
              <span>Pharmacy Helpdesk: {storeContact.name}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-emerald-100">
              {storeContact.phone && <span>Phone: {storeContact.phone}</span>}
              {storeContact.email && <span>Email: {storeContact.email}</span>}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-emerald-100/85">
            One account works across all branches linked to your mobile number.
          </p>
        )
      }
    >
      <div className="p-6 sm:p-8 space-y-5">
        {/* Card Header + Mode Toggle */}
        <div className="space-y-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#EAF5F0] border border-emerald-200 text-[#0F5A47] flex items-center justify-center shrink-0">
              <Plus className="w-6 h-6 stroke-[2.75]" />
            </div>
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F5A47] block">
                Patient Account
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                {mode === "login" ? "Customer Sign In" : "Create Customer Account"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {mode === "login"
                  ? "Sign in with your mobile number or email address"
                  : "Register once to order medicines & track bills online"}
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
                  ? "bg-[#0F5A47] text-white shadow-sm"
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
                  ? "bg-[#0F5A47] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Create Account (Register)
            </button>
          </div>
        </div>

        {/* Feedback Banners */}
        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-2xl bg-[#EAF5F0] border border-emerald-200 text-[#0F5A47] text-xs font-bold flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {pendingVerifyIdentifier && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs">
            <span className="text-amber-900 font-semibold">
              Didn&apos;t get the verification link for <strong>{pendingVerifyIdentifier}</strong>?
            </span>
            <button
              type="button"
              disabled={resendingVerify}
              onClick={handleResendVerification}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 cursor-pointer disabled:opacity-50"
            >
              {resendingVerify ? "Sending..." : "Resend Verify"}
            </button>
          </div>
        )}

        {/* Forms */}
        {mode === "login" ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Mobile Number or Email *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter your mobile number or email"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700">Password *</label>
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="text-xs font-bold text-[#0F5A47] hover:underline cursor-pointer"
                >
                  Forgot Password? Reset via OTP
                </button>
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                  tabIndex={-1}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#0F5A47] to-[#147A5E] hover:from-[#0b4637] hover:to-[#0f644c] disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md shadow-emerald-950/15"
            >
              <span>{loading ? "Signing In..." : "Sign In to My Account"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">Your Full Name *</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Mobile Number *</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Email Address *</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="Required for verification"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700">
                Home / Delivery Address
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={regAddress}
                  onChange={(e) => setRegAddress(e.target.value)}
                  placeholder="House no, street, area, pin code"
                  className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Create Password *</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showRegPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    tabIndex={-1}
                    aria-label={showRegPassword ? "Hide password" : "Show password"}
                  >
                    {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">
                  Confirm Password *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showRegPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#0F5A47] focus:ring-4 focus:ring-[#0F5A47]/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition"
                  />
                </div>
              </div>
            </div>

            {passwordsEntered && (
              <div
                className={`text-[11px] font-bold flex items-center gap-1.5 ${
                  passwordsMatch ? "text-emerald-700" : "text-rose-600"
                }`}
              >
                {passwordsMatch ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Passwords match</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Passwords do not match yet</span>
                  </>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#0F5A47] to-[#147A5E] hover:from-[#0b4637] hover:to-[#0f644c] disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md shadow-emerald-950/15 mt-1"
            >
              <span>{loading ? "Creating Account..." : "Create My Customer Account"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>

      <ForgotPasswordModal
        open={forgotOpen}
        panel="customer"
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
