"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Lock,
  User,
  Eye,
  EyeOff,
  AlertTriangle,
  Clock,
  Store,
  ArrowRight,
  KeyRound,
  Sparkles,
  ShoppingCart,
  Package,
  CalendarClock,
  ReceiptText,
  CheckCircle2,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { ForgotPasswordModal } from "@/components/auth/ForgotPasswordModal";
import { AuthShell } from "@/components/auth/AuthShell";

export default function AdminLoginPage() {
  const router = useRouter();
  const { isAuthenticated, isLocked, loading, login, checkSession } = useAuthStore();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (!loading && isAuthenticated && !isLocked) {
      router.replace("/admin/dashboard");
    }
  }, [loading, isAuthenticated, isLocked, router]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          setErrorMsg(null);
          setRemainingAttempts(5);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  const formatCountdown = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const remSec = sec % 60;
    return `${String(mins).padStart(2, "0")}:${String(remSec).padStart(2, "0")}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSeconds > 0 || submitting) return;

    setErrorMsg(null);
    setResetSuccessMsg(null);
    setSubmitting(true);

    const result = await login(identifier.trim(), password);
    setSubmitting(false);

    if (result.success) {
      router.replace("/admin/dashboard");
      return;
    }

    setErrorMsg(result.message || "Wrong username or password.");
    if (typeof result.remainingAttempts === "number") {
      setRemainingAttempts(result.remainingAttempts);
    }
    if (result.lockedOut && result.remainingSeconds) {
      setLockoutSeconds(result.remainingSeconds);
    }
  };

  return (
    <AuthShell
      theme="admin"
      portalBadge="Staff & Store Portal"
      portalIcon={<ShieldCheck className="w-3.5 h-3.5" />}
      heroTitle="Run your pharmacy counter faster & safer."
      heroSubtitle="Sign in to bill customers, track strip & loose-tablet stock, monitor expiry dates, and manage daily cash close across branches."
      highlights={[
        {
          icon: <ShoppingCart className="w-4 h-4" />,
          title: "Quick Barcode & POS Billing",
          description: "Bill full strips or loose tablets with instant GST invoices.",
        },
        {
          icon: <Package className="w-4 h-4" />,
          title: "Pack + Loose Stock Tracking",
          description: "Live stock counts and bulk CSV stock updates with batch expiry.",
        },
        {
          icon: <CalendarClock className="w-4 h-4" />,
          title: "Expiry Alerts & FEFO Guard",
          description: "Expiring batches highlighted early; expired stock stays locked.",
        },
        {
          icon: <ReceiptText className="w-4 h-4" />,
          title: "Baki Khata & Supplier Orders",
          description: "Track customer credit balances, supplier bills, and GRN inward.",
        },
      ]}
      heroFooter={
        <div className="rounded-2xl bg-white/10 border border-white/20 p-4 flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-start xl:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
              <Sparkles className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
              <span>Opening a New Pharmacy Store?</span>
            </div>
            <p className="text-[11px] text-white/80 mt-0.5 leading-snug">
              Register your store & owner login in 4 simple steps.
            </p>
          </div>
          <Link
            href="/setup/wizard"
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white text-[#14353F] hover:bg-emerald-50 text-xs font-extrabold transition-colors shadow-xs"
          >
            <span>Register Store</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      }
    >
      <div className="p-6 sm:p-9 space-y-6">
        {/* Form Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#EAF2F4] border border-[#1F4E5B]/15 text-[#1F4E5B] flex items-center justify-center shrink-0">
              <Store className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F6E56] block">
                Store Team Sign In
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                Sign In to Your Store
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                For store owners, pharmacists, managers & counter cashiers
              </p>
            </div>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Temporary 15-Minute Wait Banner */}
          {lockoutSeconds > 0 && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm text-rose-700">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Too Many Wrong Attempts</span>
                </div>
                <span className="font-mono text-xs font-bold bg-white px-2.5 py-1 rounded-lg border border-rose-200 flex items-center gap-1 text-rose-700">
                  <Clock className="w-3.5 h-3.5" />
                  {formatCountdown(lockoutSeconds)}
                </span>
              </div>
              <p className="text-xs text-rose-700 leading-relaxed">
                You entered the wrong password 5 times in a row. For store safety, please wait 15
                minutes before trying again.
              </p>
            </div>
          )}

          {resetSuccessMsg && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{resetSuccessMsg}</span>
            </div>
          )}

          {errorMsg && lockoutSeconds === 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="font-bold">{errorMsg}</p>
                {remainingAttempts !== null && remainingAttempts > 0 && (
                  <p className="text-[11px] text-amber-700">
                    You have <strong>{remainingAttempts}</strong> try(s) left before a 15-minute
                    wait.
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">Username or Email</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                disabled={lockoutSeconds > 0 || submitting}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Enter your username or work email"
                className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#1F4E5B] focus:ring-4 focus:ring-[#1F4E5B]/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition disabled:opacity-50"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700">Password</label>
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="text-xs font-bold text-[#1F4E5B] hover:underline cursor-pointer"
              >
                Forgot Password?
              </button>
            </div>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? "text" : "password"}
                required
                disabled={lockoutSeconds > 0 || submitting}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full bg-slate-50/70 border border-slate-300 focus:bg-white focus:border-[#1F4E5B] focus:ring-4 focus:ring-[#1F4E5B]/10 rounded-xl pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                tabIndex={-1}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={lockoutSeconds > 0 || submitting}
            className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#1F4E5B] to-[#0F6E56] hover:from-[#173d47] hover:to-[#0c5945] disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 text-white font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-md shadow-[#1F4E5B]/15 cursor-pointer"
          >
            {submitting ? (
              <span>Signing In...</span>
            ) : lockoutSeconds > 0 ? (
              <>
                <Lock className="w-4 h-4" />
                <span>Please Wait ({formatCountdown(lockoutSeconds)})</span>
              </>
            ) : (
              <>
                <span>Sign In to Store</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Bottom Helper Strip */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <Link
            href="/setup/wizard"
            className="inline-flex items-center gap-1 text-[#0F6E56] font-extrabold hover:underline"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>New pharmacy? Register your store</span>
          </Link>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-medium">
            <Clock className="w-3 h-3" />
            Auto-locks after 2h idle
          </span>
        </div>
      </div>

      <ForgotPasswordModal
        open={forgotOpen}
        panel="admin"
        defaultIdentifier={identifier}
        onClose={() => setForgotOpen(false)}
        onSuccess={(msg, usedId) => {
          setResetSuccessMsg(msg);
          setErrorMsg(null);
          setLockoutSeconds(0);
          if (usedId) setIdentifier(usedId);
          setPassword("");
        }}
      />
    </AuthShell>
  );
}
