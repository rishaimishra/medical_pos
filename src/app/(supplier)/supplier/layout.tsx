import React from "react";

export default function SupplierLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="min-h-screen bg-[#EEF0F8] text-slate-900">{children}</div>;
}
