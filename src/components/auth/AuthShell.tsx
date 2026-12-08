"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, Store, Truck, User } from "lucide-react";

export type AuthPortalTheme = "admin" | "customer" | "supplier" | "super_admin";

export interface AuthHighlightItem {
  icon: React.ReactNode;
  title: string;
  description: string;
}

interface AuthShellProps {
  theme: AuthPortalTheme;
  portalBadge: string;
  portalIcon: React.ReactNode;
  heroTitle: string;
  heroSubtitle: string;
  highlights: AuthHighlightItem[];
  heroFooter?: React.ReactNode;
  children: React.ReactNode;
}

const THEME_STYLES: Record<
  AuthPortalTheme,
  {
    pageBg: string;
    topNavText: string;
    topBarBorder: string;
    leftPanelBg: string;
    leftBadge: string;
    leftIconBox: string;
    highlightCard: string;
    highlightIcon: string;
    cardShell: string;
    topPillActive: string;
    topPillIdle: string;
    glowOne: string;
    glowTwo: string;
  }
> = {
  admin: {
    pageBg: "bg-[#F2F7F8] text-slate-900",
    topNavText: "text-[#1F4E5B] hover:text-[#143741]",
    topBarBorder: "border-slate-200/80 bg-white/80",
    leftPanelBg: "bg-gradient-to-br from-[#14353F] via-[#1F4E5B] to-[#0F6E56] text-white",
    leftBadge: "bg-white/15 border border-white/20 text-teal-50",
    leftIconBox: "bg-white/15 border border-white/20 text-white",
    highlightCard: "bg-white/10 border border-white/15",
    highlightIcon: "bg-white/15 text-emerald-200",
    cardShell: "bg-white border border-slate-200/90 shadow-xl shadow-slate-900/5",
    topPillActive: "bg-[#1F4E5B] text-white border-[#1F4E5B]",
    topPillIdle: "bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900",
    glowOne: "bg-teal-300/20",
    glowTwo: "bg-emerald-300/20",
  },
  customer: {
    pageBg: "bg-[#EFF8F3] text-slate-900",
    topNavText: "text-[#0F5A47] hover:text-[#093d30]",
    topBarBorder: "border-emerald-200/70 bg-white/80",
    leftPanelBg: "bg-gradient-to-br from-[#0A4032] via-[#0F5A47] to-[#147A5E] text-white",
    leftBadge: "bg-white/15 border border-white/20 text-emerald-50",
    leftIconBox: "bg-white/15 border border-white/20 text-white",
    highlightCard: "bg-white/10 border border-white/15",
    highlightIcon: "bg-white/15 text-emerald-200",
    cardShell: "bg-white border border-emerald-100 shadow-xl shadow-emerald-950/5",
    topPillActive: "bg-[#0F5A47] text-white border-[#0F5A47]",
    topPillIdle: "bg-white text-slate-600 border-slate-200 hover:bg-emerald-50/60 hover:text-[#0F5A47]",
    glowOne: "bg-emerald-300/25",
    glowTwo: "bg-teal-200/25",
  },
  supplier: {
    pageBg: "bg-[#EFF2FA] text-slate-900",
    topNavText: "text-[#283566] hover:text-[#1b2447]",
    topBarBorder: "border-indigo-200/70 bg-white/80",
    leftPanelBg: "bg-gradient-to-br from-[#182147] via-[#283566] to-[#344685] text-white",
    leftBadge: "bg-white/15 border border-white/20 text-indigo-50",
    leftIconBox: "bg-white/15 border border-white/20 text-white",
    highlightCard: "bg-white/10 border border-white/15",
    highlightIcon: "bg-white/15 text-indigo-200",
    cardShell: "bg-white border border-indigo-100 shadow-xl shadow-indigo-950/5",
    topPillActive: "bg-[#283566] text-white border-[#283566]",
    topPillIdle: "bg-white text-slate-600 border-slate-200 hover:bg-indigo-50/60 hover:text-[#283566]",
    glowOne: "bg-indigo-300/20",
    glowTwo: "bg-blue-200/25",
  },
  super_admin: {
    pageBg: "bg-[#070C17] text-slate-100",
    topNavText: "text-teal-300 hover:text-teal-200",
    topBarBorder: "border-slate-800/80 bg-slate-950/70",
    leftPanelBg: "bg-gradient-to-br from-[#0F172A] via-[#0F242C] to-[#0B1120] text-white border border-slate-800/90",
    leftBadge: "bg-teal-500/15 border border-teal-400/25 text-teal-300",
    leftIconBox: "bg-teal-500/15 border border-teal-400/25 text-teal-300",
    highlightCard: "bg-slate-900/60 border border-slate-800/80",
    highlightIcon: "bg-teal-500/15 text-teal-300",
    cardShell: "bg-slate-900/90 backdrop-blur-xl border border-slate-800 shadow-2xl shadow-black/40",
    topPillActive: "bg-teal-600 text-white border-teal-500",
    topPillIdle: "bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800 hover:text-white",
    glowOne: "bg-teal-500/15",
    glowTwo: "bg-emerald-500/10",
  },
};

export function AuthShell({
  theme,
  portalBadge,
  portalIcon,
  heroTitle,
  heroSubtitle,
  highlights,
  heroFooter,
  children,
}: AuthShellProps) {
  const styles = THEME_STYLES[theme];
  const isDark = theme === "super_admin";

  return (
    <div className={`min-h-screen flex flex-col relative overflow-x-hidden font-sans ${styles.pageBg}`}>
      {/* Subtle Ambient Background Blobs */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed -top-32 -left-32 w-[460px] h-[460px] rounded-full blur-3xl ${styles.glowOne}`}
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed -bottom-32 -right-32 w-[460px] h-[460px] rounded-full blur-3xl ${styles.glowTwo}`}
      />

      {/* Minimal Sticky Top Navigation */}
      <header className={`relative z-20 border-b backdrop-blur-md ${styles.topBarBorder}`}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 text-xs font-bold transition-colors ${styles.topNavText}`}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>

          <nav className="flex flex-wrap items-center gap-1.5" aria-label="Switch Portal">
            {isDark ? (
              <Link
                href="/admin/login"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-bold transition-colors ${styles.topPillIdle}`}
              >
                <Store className="w-3.5 h-3.5" />
                <span>Store Staff Login</span>
              </Link>
            ) : (
              <>
                <Link
                  href="/admin/login"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-bold transition-colors ${
                    theme === "admin" ? styles.topPillActive : styles.topPillIdle
                  }`}
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Store Staff</span>
                </Link>
                <Link
                  href="/customer/login"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-bold transition-colors ${
                    theme === "customer" ? styles.topPillActive : styles.topPillIdle
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Customer</span>
                </Link>
                <Link
                  href="/supplier/login"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-bold transition-colors ${
                    theme === "supplier" ? styles.topPillActive : styles.topPillIdle
                  }`}
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Supplier</span>
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Main Split-Screen Container */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left Showcase Panel */}
          <section
            className={`lg:col-span-5 rounded-3xl p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden shadow-lg ${styles.leftPanelBg}`}
          >
            {/* Architectural Dot Matrix */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-15"
              style={{
                backgroundImage: "radial-gradient(circle, currentColor 1px, transparent 1px)",
                backgroundSize: "20px 20px",
              }}
            />

            <div className="relative z-10 space-y-6">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider ${styles.leftBadge}`}
                >
                  {portalIcon}
                  <span>{portalBadge}</span>
                </span>
              </div>

              <div className="space-y-2.5">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                  {heroTitle}
                </h1>
                <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
                  {heroSubtitle}
                </p>
              </div>

              {/* Clean Highlight Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5 pt-1">
                {highlights.map((item, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-2xl flex items-start gap-3 transition-transform duration-150 ${styles.highlightCard}`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${styles.highlightIcon}`}
                    >
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold leading-snug">{item.title}</div>
                      <div className="text-[11px] text-white/75 mt-0.5 leading-snug">
                        {item.description}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {heroFooter && <div className="relative z-10 mt-6 pt-5 border-t border-white/15">{heroFooter}</div>}
          </section>

          {/* Right Form Card */}
          <section
            className={`lg:col-span-7 rounded-3xl overflow-hidden flex flex-col justify-center ${styles.cardShell}`}
          >
            {children}
          </section>
        </div>
      </main>
    </div>
  );
}
