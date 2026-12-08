"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Lock,
  Printer,
  Send,
  Truck,
  X,
} from "lucide-react";
import { useSupplierSubscriptionStore } from "@/stores/useSupplierSubscriptionStore";
import { promptSupplierUpgradeFromApiResponse } from "@/components/saas/SupplierFeatureGate";

interface DispatchBatchInput {
  batchNo: string;
  mfgDate: string;
  expiryDate: string;
  dispatchedQty: string;
  bonusQty: string;
}

export function SupplierPoOrderModal({
  po,
  companyName,
  canQuote,
  canDispatch,
  onClose,
  onUpdated,
}: {
  po: any | null;
  companyName: string;
  canQuote: boolean;
  canDispatch: boolean;
  onClose: () => void;
  onUpdated: (updatedPo: any) => void;
}) {
  const { hasFeature, openUpgradeModal } = useSupplierSubscriptionStore();
  const [priceEdits, setPriceEdits] = useState<Record<number, { price: string; mrp: string }>>({});
  const [batchEdits, setBatchEdits] = useState<Record<number, DispatchBatchInput>>({});
  const [dispatchInvoiceNo, setDispatchInvoiceNo] = useState("");
  const [dispatchNotes, setDispatchNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!po) return;
    const pMap: Record<number, { price: string; mrp: string }> = {};
    const bMap: Record<number, DispatchBatchInput> = {};
    for (const item of po.items || []) {
      pMap[item.id] = {
        price: String(Number(item.price || 0)),
        mrp: String(Number(item.mrp || 0)),
      };
      bMap[item.id] = {
        batchNo: item.batchNo || "",
        mfgDate: item.mfgDate ? new Date(item.mfgDate).toISOString().slice(0, 10) : "",
        expiryDate: item.expiryDate ? new Date(item.expiryDate).toISOString().slice(0, 10) : "",
        dispatchedQty: String(item.dispatchedQty > 0 ? item.dispatchedQty : item.quantity),
        bonusQty: String(item.bonusQty || 0),
      };
    }
    setPriceEdits(pMap);
    setBatchEdits(bMap);
    setDispatchInvoiceNo(po.invoiceNo || "");
    setDispatchNotes("");
    setFeedback(null);
  }, [po]);

  if (!po) return null;

  const canSendBatchEarly = hasFeature("supplierPreDispatchBatchEntry");
  const canPrintSlip = hasFeature("supplierStatementAndSlipExport");

  const handleSubmitPrices = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const items = (po.items || []).map((it: any) => ({
        itemId: it.id,
        price: parseFloat(priceEdits[it.id]?.price || String(it.price)),
        mrp: parseFloat(priceEdits[it.id]?.mrp || String(it.mrp)),
      }));
      const res = await fetch(`/api/supplier/orders/${po.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setFeedback({ type: "ok", text: data.message || "Your rates have been sent to the pharmacy!" });
        onUpdated(data.purchaseOrder);
      } else {
        setFeedback({ type: "err", text: data.message || "Could not send prices." });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchOrder = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const payload: any = {
        status: "shipped",
        invoiceNo: dispatchInvoiceNo.trim(),
        notes: dispatchNotes.trim(),
      };
      if (canSendBatchEarly) {
        payload.items = (po.items || []).map((it: any) => {
          const b = batchEdits[it.id];
          return {
            itemId: it.id,
            batchNo: b?.batchNo?.trim() || undefined,
            mfgDate: b?.mfgDate || undefined,
            expiryDate: b?.expiryDate || undefined,
            dispatchedQty: parseInt(b?.dispatchedQty || String(it.quantity), 10) || 0,
            bonusQty: parseInt(b?.bonusQty || "0", 10) || 0,
          };
        });
      }

      const res = await fetch(`/api/supplier/orders/${po.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (promptSupplierUpgradeFromApiResponse(data)) return;
      if (res.ok && data.success) {
        setFeedback({ type: "ok", text: data.message || "Order marked as Shipped!" });
        onUpdated(data.purchaseOrder);
      } else {
        setFeedback({ type: "err", text: data.message || "Could not mark shipped." });
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePrintPackingSlip = () => {
    if (!canPrintSlip) {
      openUpgradeModal({ featureKey: "supplierStatementAndSlipExport" });
      return;
    }
    const w = window.open("", "_blank", "width=860,height=700");
    if (!w) return;
    const rowsHtml = (po.items || [])
      .map((it: any, idx: number) => {
        const b = batchEdits[it.id];
        return `<tr>
          <td>${idx + 1}</td>
          <td><strong>${it.medicine?.name || "Medicine"}</strong><br/><small>${it.medicine?.company || ""}</small></td>
          <td>${b?.batchNo || it.batchNo || "—"}</td>
          <td>${b?.expiryDate || (it.expiryDate ? new Date(it.expiryDate).toLocaleDateString("en-IN") : "—")}</td>
          <td style="text-align:right">${b?.dispatchedQty || it.quantity}</td>
          <td style="text-align:right">${b?.bonusQty || it.bonusQty || 0}</td>
          <td style="text-align:right">₹${Number(it.price).toFixed(2)}</td>
          <td style="text-align:right">₹${(it.quantity * Number(it.price)).toFixed(2)}</td>
        </tr>`;
      })
      .join("");
    w.document.write(`<html><head><title>Packing Slip - ${po.poNumber}</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
        h1 { font-size: 20px; margin: 0 0 4px 0; color: #283566; }
        table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
        th, td { border: 1px solid #cbd5e1; padding: 8px; }
        th { background: #eef0f8; text-align: left; }
        .meta { display: flex; justify-content: space-between; margin-top: 12px; font-size: 12px; }
      </style></head><body>
      <h1>DELIVERY PACKING SLIP</h1>
      <div>From: <strong>${companyName}</strong></div>
      <div class="meta">
        <div><strong>To Pharmacy:</strong> ${po.supplier?.store?.storeName || "Medical Store"}</div>
        <div><strong>Order:</strong> ${po.poNumber} &nbsp;|&nbsp; <strong>Challan / Bill:</strong> ${dispatchInvoiceNo || po.invoiceNo || "Pending"} &nbsp;|&nbsp; <strong>Date:</strong> ${new Date(po.poDate).toLocaleDateString("en-IN")}</div>
      </div>
      <table>
        <thead><tr><th>#</th><th>Medicine</th><th>Batch No</th><th>Expiry</th><th style="text-align:right">Qty</th><th style="text-align:right">Free</th><th style="text-align:right">Rate</th><th style="text-align:right">Total</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <p style="text-align:right;font-size:14px;font-weight:bold;margin-top:16px;">Total Order Value: ₹${Number(po.total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
      <p style="font-size:11px;color:#64748b;margin-top:32px;">Receiver Signature &amp; Stamp ______________________ &nbsp;&nbsp;&nbsp;&nbsp; Distributor Signature ______________________</p>
      <script>window.onload = function(){ window.print(); }</script></body></html>`);
    w.document.close();
  };

  const canEditQuote = ["pending", "price_updated"].includes(po.status) && canQuote;
  const canMarkShipped = ["confirmed", "shipped"].includes(po.status) && canDispatch;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-4xl rounded-3xl border border-indigo-200 shadow-2xl overflow-hidden my-8">
        <div className="bg-[#283566] text-white px-6 py-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-amber-300" />
              <span>Order {po.poNumber}</span>
              <span className="text-[11px] uppercase font-bold px-2.5 py-0.5 rounded-full bg-white/15">
                {po.status.replace("_", " ")}
              </span>
            </h3>
            <p className="text-xs text-indigo-100 mt-0.5">
              Pharmacy: <strong>{po.supplier?.store?.storeName || "Medical Store"}</strong>
              {po.branch?.name ? ` (${po.branch.name})` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrintPackingSlip}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Packing Slip</span>
              {!canPrintSlip && <Lock className="w-3 h-3 text-amber-300" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full hover:bg-white/15 text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {feedback && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                feedback.type === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border-rose-200 text-rose-700"
              }`}
            >
              {feedback.type === "ok" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {!canSendBatchEarly && canMarkShipped && (
            <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#283566]">
                Want to enter Batch No, Expiry Date &amp; Free Bonus (10+1) right here so the pharmacy receives stock in 1 click?
              </span>
              <button
                type="button"
                onClick={() => openUpgradeModal({ featureKey: "supplierPreDispatchBatchEntry" })}
                className="px-3 py-1.5 rounded-xl bg-[#283566] text-white font-bold cursor-pointer"
              >
                Unlock on Basic Plan
              </button>
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 px-3 font-bold">Medicine</th>
                  <th className="py-2.5 px-3 font-bold text-center">Qty</th>
                  <th className="py-2.5 px-3 font-bold text-right">Your Rate (₹)</th>
                  <th className="py-2.5 px-3 font-bold text-right">MRP (₹)</th>
                  {(canMarkShipped || po.status === "shipped" || po.status === "received") && canSendBatchEarly && (
                    <>
                      <th className="py-2.5 px-3 font-bold">Batch No</th>
                      <th className="py-2.5 px-3 font-bold">Expiry</th>
                      <th className="py-2.5 px-3 font-bold text-center">Free Bonus</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(po.items || []).map((item: any) => {
                  const pEdit = priceEdits[item.id] || { price: String(item.price), mrp: String(item.mrp) };
                  const bEdit = batchEdits[item.id] || {
                    batchNo: "",
                    mfgDate: "",
                    expiryDate: "",
                    dispatchedQty: String(item.quantity),
                    bonusQty: "0",
                  };
                  return (
                    <tr key={item.id}>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900">{item.medicine?.name || "Medicine"}</p>
                        <p className="text-[10px] text-slate-500">{item.medicine?.company || ""}</p>
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold">{item.quantity}</td>
                      <td className="py-2.5 px-3 text-right">
                        {canEditQuote ? (
                          <input
                            type="number"
                            step="0.01"
                            value={pEdit.price}
                            onChange={(e) =>
                              setPriceEdits((prev) => ({
                                ...prev,
                                [item.id]: { ...pEdit, price: e.target.value },
                              }))
                            }
                            className="w-24 px-2 py-1 rounded-lg border border-indigo-200 text-right font-bold"
                          />
                        ) : (
                          <span className="font-bold">₹{Number(item.price).toFixed(2)}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {canEditQuote ? (
                          <input
                            type="number"
                            step="0.01"
                            value={pEdit.mrp}
                            onChange={(e) =>
                              setPriceEdits((prev) => ({
                                ...prev,
                                [item.id]: { ...pEdit, mrp: e.target.value },
                              }))
                            }
                            className="w-24 px-2 py-1 rounded-lg border border-indigo-200 text-right font-bold"
                          />
                        ) : (
                          <span>₹{Number(item.mrp).toFixed(2)}</span>
                        )}
                      </td>
                      {(canMarkShipped || po.status === "shipped" || po.status === "received") && canSendBatchEarly && (
                        <>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={bEdit.batchNo}
                              disabled={!canMarkShipped}
                              placeholder="Batch #"
                              onChange={(e) =>
                                setBatchEdits((prev) => ({
                                  ...prev,
                                  [item.id]: { ...bEdit, batchNo: e.target.value },
                                }))
                              }
                              className="w-24 px-2 py-1 rounded-lg border border-slate-200 font-mono text-[11px]"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="date"
                              value={bEdit.expiryDate}
                              disabled={!canMarkShipped}
                              onChange={(e) =>
                                setBatchEdits((prev) => ({
                                  ...prev,
                                  [item.id]: { ...bEdit, expiryDate: e.target.value },
                                }))
                              }
                              className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              value={bEdit.bonusQty}
                              disabled={!canMarkShipped}
                              onChange={(e) =>
                                setBatchEdits((prev) => ({
                                  ...prev,
                                  [item.id]: { ...bEdit, bonusQty: e.target.value },
                                }))
                              }
                              className="w-16 px-2 py-1 rounded-lg border border-slate-200 text-center font-bold"
                            />
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {canEditQuote && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleSubmitPrices}
                className="px-5 py-2.5 rounded-xl bg-[#283566] hover:bg-[#1e284f] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Send Rate &amp; MRP to Pharmacy</span>
              </button>
            </div>
          )}

          {canMarkShipped && (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <h4 className="text-xs font-extrabold text-slate-900">Dispatch &amp; Delivery Update</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={dispatchInvoiceNo}
                  onChange={(e) => setDispatchInvoiceNo(e.target.value)}
                  placeholder="Challan or Bill Number (e.g. INV-884)"
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
                <input
                  type="text"
                  value={dispatchNotes}
                  onChange={(e) => setDispatchNotes(e.target.value)}
                  placeholder="Optional delivery note (van number, driver phone)..."
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDispatchOrder}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />}
                  <span>{po.status === "shipped" ? "Update Shipment Details" : "Mark Order Shipped"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
