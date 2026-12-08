"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { toast } from "@/stores/useToastStore";
import { ForgotPasswordModal } from "@/components/auth/ForgotPasswordModal";
import { AuthShell } from "@/components/auth/AuthShell";

export default function SuperAdminLoginPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [bootstrapNeeded, setBootstrapNeeded] = useState(false);
  const [mode, setMode] = useState<"login" | "bootstrap">("login");

  // Login fields
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);

  // Bootstrap fields
  const [ceoName, setCeoName] = useState("");
  const [ceoUsername, setCeoUsername] = useState("");
  const [ceoEmail, setCeoEmail] = useState("");
  const [ceoPassword, setCeoPassword] = useState("");
  const [showCeoPass, setShowCeoPass] = useState(false);
  const [bootstrapKey, setBootstrapKey] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockedSeconds, setLockedSeconds] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/super-admin", { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        if (json.authenticated) {
          router.replace("/super-admin/dashboard");
          return;
        }
        setBootstrapNeeded(Boolean(json.bootstrapNeeded));
        if (json.bootstrapNeeded) {
          setMode("bootstrap");
        }
      } catch {
        // Ignore network transient
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (lockedSeconds <= 0) return;
    const t = setInterval(() => {
      setLockedSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [lockedSeconds]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || lockedSeconds > 0) return;
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/super-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", identifier: identifier.trim(), password }),
      });
      const json = await res.json();

      if (res.ok && json.authenticated) {
        toast.success("Welcome to the CEO / Super Admin Panel!");
        router.replace("/super-admin/dashboard");
        return;
      }

      if (json.lockedOut && json.remainingSeconds) {
        setLockedSeconds(Number(json.remainingSeconds));
      }
      setErrorMsg(json.message || "Authentication failed.");
    } catch {
      setErrorMsg("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/super-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bootstrap",
          name: ceoName.trim(),
          username: ceoUsername.trim(),
          email: ceoEmail.trim(),
          password: ceoPassword,
          bootstrapKey,
        }),
      });
      const json = await res.json();
      if (res.ok && json.authenticated) {
        toast.success("Initial Platform CEO account created!");
        router.replace("/super-admin/dashboard");
        return;
      }
      setErrorMsg(json.message || "Bootstrap initialization failed.");
    } catch {
      setErrorMsg("Network error during CEO bootstrap.");
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#070C17] flex items-center justify-center text-slate-200">
        <div className="flex items-center gap-3 text-sm font-semibold">
          <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
          <span>Checking CEO Login Session...</span>
        </div>
      </div>
    );
  }

  return (
    <AuthShell
      theme="super_admin"
      portalBadge="Platform Owner Console"
      portalIcon={<ShieldCheck className="w-3.5 h-3.5" />}
      heroTitle="Central control for every pharmacy store & plan."
      heroSubtitle="Restricted operator login for managing subscriber stores, subscription plans, billing history, and platform-wide settings."
      highlights={[
        {
          icon: <Building2 className="w-4 h-4" />,
          title: "Stores & Branch Overview",
          description: "Monitor active pharmacies, outlets, and subscription status.",
        },
        {
          icon: <Layers className="w-4 h-4" />,
          title: "Custom Plans & Feature Control",
          description: "Create pricing tiers, free trials, and store limits cleanly.",
        },
        {
          icon: <CreditCard className="w-4 h-4" />,
          title: "Payments & Revenue Reports",
          description: "Track subscriptions, proration adjustments, and billing logs.",
        },
        {
          icon: <Activity className="w-4 h-4" />,
          title: "Audit Logs & Platform Health",
          description: "Review critical security actions and announcements live.",
        },
      ]}
      heroFooter={
        <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>Pharmacy team member?</span>
          <Link
            href="/admin/login"
            className="inline-flex items-center gap-1 font-bold text-teal-300 hover:text-teal-200 hover:underline"
          >
            <span>Go to Store Staff Login</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      }
    >
      <div className="p-6 sm:p-9 space-y-6">
        {/* Card Header */}
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/15 border border-teal-400/25 text-teal-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-teal-400 block">
              Executive Access
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              {mode === "login" ? "CEO / Super Admin Sign In" : "First CEO Setup"}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {mode === "login"
                ? "Sign in with your platform operator credentials"
                : "Create the initial Platform Owner account using your setup key"}
            </p>
          </div>
        </div>

        {bootstrapNeeded && (
          <div className="grid grid-cols-2 gap-1.5 bg-slate-950/80 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setErrorMsg(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                mode === "login"
                  ? "bg-teal-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Operator Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("bootstrap");
                setErrorMsg(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                mode === "bootstrap"
                  ? "bg-teal-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>First CEO Setup</span>
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <div>
              <p className="font-semibold">{errorMsg}</p>
              {lockedSeconds > 0 && (
                <p className="text-[11px] text-rose-200/80 mt-0.5">
                  Locked for {lockedSeconds}s for login protection.
                </p>
              )}
            </div>
          </div>
        )}

        {mode === "login" ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-300">
                Username or Platform Email
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  autoFocus
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ceo@medicalpos.local"
                  className="w-full bg-slate-950/80 border border-slate-700 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none transition"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-300">Password</label>
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="text-xs font-bold text-teal-400 hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPass ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter operator password"
                  className="w-full bg-slate-950/80 border border-slate-700 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 rounded-xl pl-10 pr-11 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                  tabIndex={-1}
                  aria-label={showPass ? "Hide password" : "Show password"}
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || lockedSeconds > 0}
              className="w-full py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg shadow-teal-950/40"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowRight className="w-4 h-4" />
              )}
              <span>{submitting ? "Signing in..." : "Sign In to CEO Panel"}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleBootstrap} className="space-y-3.5">
            <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/25 text-[11px] text-teal-200 leading-relaxed">
              No CEO user found yet. Enter <code className="font-mono text-teal-300">PLATFORM_BOOTSTRAP_KEY</code> or run{" "}
              <code className="font-mono text-teal-300">scripts/seed-super-admin.ts</code> via CLI.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={ceoName}
                  onChange={(e) => setCeoName(e.target.value)}
                  placeholder="Platform CEO"
                  className="w-full bg-slate-950/80 border border-slate-700 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none transition"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={ceoUsername}
                  onChange={(e) => setCeoUsername(e.target.value)}
                  placeholder="ceo"
                  className="w-full bg-slate-950/80 border border-slate-700 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">CEO Email</label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={ceoEmail}
                  onChange={(e) => setCeoEmail(e.target.value)}
                  placeholder="ceo@company.com"
                  className="w-full bg-slate-950/80 border border-slate-700 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 rounded-xl pl-9 pr-3 py-2.5 text-xs text-white focus:outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Password (min 8 chars)
              </label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showCeoPass ? "text" : "password"}
                  required
                  minLength={8}
                  value={ceoPassword}
                  onChange={(e) => setCeoPassword(e.target.value)}
                  placeholder="Strong password (min 8 chars)"
                  className="w-full bg-slate-950/80 border border-slate-700 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 rounded-xl pl-9 pr-10 py-2.5 text-xs text-white focus:outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowCeoPass(!showCeoPass)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-200 cursor-pointer"
                  tabIndex={-1}
                  aria-label={showCeoPass ? "Hide password" : "Show password"}
                >
                  {showCeoPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                PLATFORM_BOOTSTRAP_KEY
              </label>
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={bootstrapKey}
                  onChange={(e) => setBootstrapKey(e.target.value)}
                  placeholder="Secret key from .env"
                  className="w-full bg-slate-950/80 border border-slate-700 focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 rounded-xl pl-9 pr-3 py-2.5 text-xs text-white focus:outline-none transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Initialize CEO Account &amp; Sign In</span>
            </button>
          </form>
        )}

        <div className="pt-4 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
          <Link href="/" className="hover:text-teal-300 transition-colors">
            ← Public Website
          </Link>
          <span>Role-locked platform access</span>
        </div>
      </div>

      <ForgotPasswordModal
        open={forgotOpen}
        panel="super_admin"
        defaultIdentifier={identifier}
        onClose={() => setForgotOpen(false)}
        onSuccess={(msg, usedId) => {
          toast.success(msg);
          setErrorMsg(null);
          setLockedSeconds(0);
          if (usedId) setIdentifier(usedId);
          setPassword("");
        }}
      />
    </AuthShell>
  );
}
