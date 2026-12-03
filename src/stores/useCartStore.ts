import { create } from "zustand";
import { computeLineGross, normalizeUnitsPerPack } from "@/lib/packaging";

export interface CartItem {
  medicineId: number;
  medicineName: string;
  genericName?: string;
  rackLocation?: string;
  scheduleType?: string;
  batchId: number;
  batchNo: string;
  expiryDate: string;
  quantity: number;
  availableStock: number;
  unitPrice: number; // Loose unit MRP (matches Batch.mrp & POST /api/admin/pos)
  packPrice?: number | null; // Optional exact pack MRP (prevents 1-paisa rounding drift on 3/7-tab strips)
  taxPercent: number;
  isLooseUnit?: boolean; // true = sell by looseUnit (e.g. Tablet), false = sell by packUnit (e.g. Strip)
  packUnit?: string;
  looseUnit?: string;
  unitsPerPack?: number;
  // Module 2.4.2: Item-Level Discounts & Manager Approvals
  discountPercent?: number; // e.g. 5%
  discountAmount?: number; // Calculated or flat ₹ deduction for this line
  managerApprovedBy?: string; // Manager who authorized if > cashier threshold
  managerOverrideToken?: string; // Signed HMAC override token
}

export interface CustomerDetails {
  id: number;
  name: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  creditLimit: number;
  currentDue: number;
  isChronic?: boolean;
}

export interface ParkedBill {
  id: string;
  createdAt: string;
  branchId?: number | null;
  items: CartItem[];
  customer: CustomerDetails | null;
  discountAmount: number;
  discountPercent: number;
  discountId: number | null;
  managerApprovedBillDiscount: ManagerApproval | null;
  doctorName: string;
  doctorRegNo: string;
}

export interface ManagerApproval {
  managerName: string;
  managerId: number;
  percent: number;
  token?: string;
}

export interface SellUnitSwitchResult {
  ok: boolean;
  reason?: string;
  adjustedFrom?: number;
  adjustedTo?: number;
}

interface CartState {
  items: CartItem[];
  discountAmount: number; // Bill-level discount amount in ₹
  discountPercent: number; // Bill-level discount %
  discountId: number | null; // Master Discount policy ID
  managerApprovedBillDiscount: ManagerApproval | null;
  paymentMethod: "cash" | "upi" | "card" | "cheque" | "credit" | "split";

  // Payment dynamic fields (Module 2.1.4)
  tenderedAmount: number;
  upiRef: string;
  chequeNo: string;
  chequeBank: string;
  chequeDate: string;

  // Customer
  customer: CustomerDetails | null;

  // Doctor Info
  doctorName: string;
  doctorRegNo: string;

  // Parked Bills
  parkedBills: ParkedBill[];

  // Actions
  addItem: (item: CartItem) => void;
  removeItem: (batchId: number) => void;
  updateQuantity: (batchId: number, qty: number) => void;
  setSellUnitMode: (batchId: number, isLooseUnit: boolean) => SellUnitSwitchResult;
  updateBatch: (oldBatchId: number, newBatch: Partial<CartItem>) => void;

  // Item-level discount actions (Module 2.4.2)
  updateItemDiscount: (
    batchId: number,
    amount: number,
    percent?: number,
    approvedBy?: string,
    overrideToken?: string
  ) => void;
  removeItemDiscount: (batchId: number) => void;

  // Bill-level discount actions
  setDiscount: (amount: number, percent?: number, discountId?: number | null) => void;
  setManagerApprovedBillDiscount: (approval: ManagerApproval | null) => void;

  setPaymentMethod: (method: CartState["paymentMethod"]) => void;
  setTenderedAmount: (amount: number) => void;
  setPaymentDetails: (details: {
    upiRef?: string;
    chequeNo?: string;
    chequeBank?: string;
    chequeDate?: string;
  }) => void;
  setCustomer: (customer: CustomerDetails | null) => void;
  setDoctor: (name: string, regNo: string) => void;
  clearCart: (clearParked?: boolean) => void;

  // Park & Recall
  parkCurrentBill: (branchId?: number | null) => string | null;
  recallParkedBill: (parkedId: string, branchId?: number | null) => boolean;
  discardParkedBill: (parkedId: string) => void;

  // Computed Methods
  getSubtotal: () => number;
  getTotalItemDiscounts: () => number;
  getSubtotalAfterItemDiscounts: () => number;
  getTotalDiscount: () => number;
  getTotalGst: () => number;
  getGrandTotal: () => number;
  getChangeDue: () => number;
}

function itemGross(item: CartItem, qtyOverride?: number): number {
  return computeLineGross(
    qtyOverride ?? item.quantity,
    item.unitPrice,
    item.unitsPerPack,
    item.packPrice
  );
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

function recalculateBillDiscount(
  items: CartItem[],
  discountAmount: number,
  discountPercent: number
): number {
  const afterItem = items.reduce((sum, item) => {
    const gross = itemGross(item);
    return sum + Math.max(0, gross - (item.discountAmount || 0));
  }, 0);
  if (afterItem <= 0) return 0;
  if (discountPercent > 0) {
    return Math.round(((afterItem * discountPercent) / 100) * 100) / 100;
  }
  return Math.min(afterItem, Math.max(0, discountAmount));
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  discountAmount: 0,
  discountPercent: 0,
  discountId: null,
  managerApprovedBillDiscount: null,
  paymentMethod: "cash",
  tenderedAmount: 0,
  upiRef: "",
  chequeNo: "",
  chequeBank: "",
  chequeDate: new Date().toISOString().split("T")[0],
  customer: null,
  doctorName: "",
  doctorRegNo: "",
  parkedBills: [],

  addItem: (item) => {
    set((state) => {
      const existing = state.items.find((i) => i.batchId === item.batchId);
      let nextItems: CartItem[];
      if (existing) {
        const newQty = Math.min(existing.quantity + item.quantity, item.availableStock);
        const perPack = normalizeUnitsPerPack(item.unitsPerPack ?? existing.unitsPerPack ?? 1);
        const wantedLoose =
          item.isLooseUnit !== undefined ? item.isLooseUnit : existing.isLooseUnit ?? true;
        // Only stay in Pack mode if newQty is a positive exact multiple of perPack
        const safeIsLoose =
          !wantedLoose && perPack > 1 && newQty >= perPack && newQty % perPack === 0
            ? false
            : true;

        const mergedItem: CartItem = {
          ...existing,
          packUnit: item.packUnit ?? existing.packUnit,
          looseUnit: item.looseUnit ?? existing.looseUnit,
          unitsPerPack: item.unitsPerPack ?? existing.unitsPerPack,
          packPrice: item.packPrice !== undefined ? item.packPrice : existing.packPrice,
          isLooseUnit: safeIsLoose,
          quantity: newQty,
        };

        const gross = itemGross(mergedItem);
        let itemDiscountAmt = Math.min(existing.discountAmount || 0, gross);
        if (existing.discountPercent && existing.discountPercent > 0) {
          itemDiscountAmt = (gross * existing.discountPercent) / 100;
        }
        mergedItem.discountAmount = itemDiscountAmt;

        nextItems = state.items.map((i) => (i.batchId === item.batchId ? mergedItem : i));
      } else {
        const safeQty = Math.min(Math.max(1, item.quantity), item.availableStock);
        const perPack = normalizeUnitsPerPack(item.unitsPerPack ?? 1);
        const safeIsLoose =
          item.isLooseUnit === false && perPack > 1 && safeQty >= perPack && safeQty % perPack === 0
            ? false
            : true;
        nextItems = [
          ...state.items,
          {
            ...item,
            isLooseUnit: safeIsLoose,
            quantity: safeQty,
          },
        ];
      }
      return {
        items: nextItems,
        discountAmount: recalculateBillDiscount(
          nextItems,
          state.discountAmount,
          state.discountPercent
        ),
      };
    });
  },

  removeItem: (batchId) => {
    set((state) => {
      const nextItems = state.items.filter((i) => i.batchId !== batchId);
      return {
        items: nextItems,
        discountAmount: recalculateBillDiscount(
          nextItems,
          state.discountAmount,
          state.discountPercent
        ),
      };
    });
  },

  updateQuantity: (batchId, qty) => {
    set((state) => {
      const target = state.items.find((i) => i.batchId === batchId);
      if (!target) return state;
      const safeQty = Math.min(Math.max(1, qty), Math.max(1, target.availableStock));
      const perPack = normalizeUnitsPerPack(target.unitsPerPack ?? 1);
      const safeIsLoose =
        target.isLooseUnit === false && perPack > 1 && safeQty >= perPack && safeQty % perPack === 0
          ? false
          : true;

      const gross = itemGross(target, safeQty);
      let lineDiscount = Math.min(target.discountAmount || 0, gross);
      if (target.discountPercent && target.discountPercent > 0) {
        lineDiscount = (gross * target.discountPercent) / 100;
      }

      const nextItems = state.items.map((i) =>
        i.batchId === batchId
          ? { ...i, quantity: safeQty, isLooseUnit: safeIsLoose, discountAmount: lineDiscount }
          : i
      );
      return {
        items: nextItems,
        discountAmount: recalculateBillDiscount(
          nextItems,
          state.discountAmount,
          state.discountPercent
        ),
      };
    });
  },

  setSellUnitMode: (batchId, isLooseUnit) => {
    const state = get();
    const target = state.items.find((i) => i.batchId === batchId);
    if (!target) return { ok: false, reason: "Item not found" };
    const perPack =
      target.unitsPerPack && target.unitsPerPack > 1 ? Math.floor(target.unitsPerPack) : 1;

    if (!isLooseUnit && perPack > 1 && target.availableStock < perPack) {
      return {
        ok: false,
        reason: `Only ${target.availableStock} ${target.looseUnit || "unit"}(s) in stock — cannot form 1 full ${target.packUnit || "pack"} (${perPack}).`,
      };
    }

    const prevQty = target.quantity;
    let nextQty = target.quantity;
    if (!isLooseUnit && perPack > 1) {
      const fullPacks = Math.max(1, Math.floor(target.quantity / perPack));
      const maxFullPacks = Math.floor(target.availableStock / perPack);
      nextQty = Math.min(fullPacks, maxFullPacks) * perPack;
    }

    const gross = itemGross(target, nextQty);
    let lineDiscount = Math.min(target.discountAmount || 0, gross);
    if (target.discountPercent && target.discountPercent > 0) {
      lineDiscount = (gross * target.discountPercent) / 100;
    }

    const nextItems = state.items.map((i) =>
      i.batchId === batchId
        ? { ...i, isLooseUnit, quantity: nextQty, discountAmount: lineDiscount }
        : i
    );

    set({
      items: nextItems,
      discountAmount: recalculateBillDiscount(
        nextItems,
        state.discountAmount,
        state.discountPercent
      ),
    });
    return { ok: true, adjustedFrom: prevQty, adjustedTo: nextQty };
  },

  updateBatch: (oldBatchId, newBatch) => {
    set((state) => {
      const source = state.items.find((i) => i.batchId === oldBatchId);
      if (!source) return state;

      const cleanPatch = stripUndefined(newBatch);
      const targetBatchId = cleanPatch.batchId ?? oldBatchId;
      const existingTarget =
        targetBatchId !== oldBatchId
          ? state.items.find((i) => i.batchId === targetBatchId)
          : undefined;

      let nextItems: CartItem[];
      if (existingTarget) {
        const maxStock = cleanPatch.availableStock ?? existingTarget.availableStock;
        const mergedQty = Math.min(existingTarget.quantity + source.quantity, maxStock);
        nextItems = state.items
          .filter((i) => i.batchId !== oldBatchId)
          .map((i) => {
            if (i.batchId === targetBatchId) {
              const merged: CartItem = {
                ...i,
                ...cleanPatch,
                quantity: mergedQty,
              };
              const perPack = normalizeUnitsPerPack(merged.unitsPerPack ?? 1);
              if (
                merged.isLooseUnit === false &&
                (perPack <= 1 || mergedQty < perPack || mergedQty % perPack !== 0)
              ) {
                merged.isLooseUnit = true;
              }
              const gross = itemGross(merged);
              const discAmt =
                i.discountPercent && i.discountPercent > 0
                  ? (gross * i.discountPercent) / 100
                  : Math.min(i.discountAmount || 0, gross);
              merged.discountAmount = discAmt;
              return merged;
            }
            return i;
          });
      } else {
        nextItems = state.items.map((i) => {
          if (i.batchId === oldBatchId) {
            const updated: CartItem = { ...i, ...cleanPatch };
            const perPack = normalizeUnitsPerPack(updated.unitsPerPack ?? 1);
            const maxStock = Math.max(1, updated.availableStock);

            if (updated.isLooseUnit === false && perPack > 1) {
              if (maxStock < perPack) {
                updated.isLooseUnit = true;
                updated.quantity = Math.min(i.quantity, maxStock);
              } else {
                const desiredPacks = Math.max(1, Math.floor(i.quantity / perPack));
                const maxPacks = Math.floor(maxStock / perPack);
                updated.quantity = Math.min(desiredPacks, maxPacks) * perPack;
              }
            } else {
              updated.quantity = Math.min(i.quantity, maxStock);
            }

            const gross = itemGross(updated);
            if (updated.discountPercent && updated.discountPercent > 0) {
              updated.discountAmount = (gross * updated.discountPercent) / 100;
            } else if (updated.discountAmount) {
              updated.discountAmount = Math.min(updated.discountAmount, gross);
            }
            return updated;
          }
          return i;
        });
      }

      return {
        items: nextItems,
        discountAmount: recalculateBillDiscount(
          nextItems,
          state.discountAmount,
          state.discountPercent
        ),
      };
    });
  },

  updateItemDiscount: (batchId, amount, percent = 0, approvedBy, overrideToken) => {
    set((state) => {
      const nextItems = state.items.map((i) => {
        if (i.batchId === batchId) {
          const lineGross = itemGross(i);
          const safeDiscount = Math.min(Math.max(0, amount), lineGross);
          return {
            ...i,
            discountAmount: safeDiscount,
            discountPercent: percent,
            managerApprovedBy: approvedBy ?? undefined,
            managerOverrideToken: overrideToken ?? undefined,
          };
        }
        return i;
      });
      return {
        items: nextItems,
        discountAmount: recalculateBillDiscount(
          nextItems,
          state.discountAmount,
          state.discountPercent
        ),
      };
    });
  },

  removeItemDiscount: (batchId) => {
    set((state) => {
      const nextItems = state.items.map((i) =>
        i.batchId === batchId
          ? {
              ...i,
              discountAmount: 0,
              discountPercent: 0,
              managerApprovedBy: undefined,
              managerOverrideToken: undefined,
            }
          : i
      );
      return {
        items: nextItems,
        discountAmount: recalculateBillDiscount(
          nextItems,
          state.discountAmount,
          state.discountPercent
        ),
      };
    });
  },

  setDiscount: (amount, percent = 0, discountId = null) =>
    set({ discountAmount: Math.max(0, amount), discountPercent: percent, discountId }),

  setManagerApprovedBillDiscount: (managerApprovedBillDiscount) =>
    set({ managerApprovedBillDiscount }),

  setPaymentMethod: (paymentMethod) => set({ paymentMethod }),

  setTenderedAmount: (tenderedAmount) => set({ tenderedAmount: Math.max(0, tenderedAmount) }),

  setPaymentDetails: (details) => set((state) => ({ ...state, ...details })),

  setCustomer: (customer) => set({ customer }),

  setDoctor: (doctorName, doctorRegNo) => set({ doctorName, doctorRegNo }),

  clearCart: (clearParked = false) =>
    set((state) => ({
      items: [],
      discountAmount: 0,
      discountPercent: 0,
      discountId: null,
      managerApprovedBillDiscount: null,
      paymentMethod: "cash",
      tenderedAmount: 0,
      upiRef: "",
      chequeNo: "",
      chequeBank: "",
      chequeDate: new Date().toISOString().split("T")[0],
      customer: null,
      doctorName: "",
      doctorRegNo: "",
      parkedBills: clearParked ? [] : state.parkedBills,
    })),

  parkCurrentBill: (branchId = null) => {
    const {
      items,
      customer,
      discountAmount,
      discountPercent,
      discountId,
      managerApprovedBillDiscount,
      doctorName,
      doctorRegNo,
    } = get();
    if (items.length === 0) return null;

    const parkedId = `park_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newParked: ParkedBill = {
      id: parkedId,
      createdAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      branchId,
      items: [...items],
      customer,
      discountAmount,
      discountPercent,
      discountId,
      managerApprovedBillDiscount,
      doctorName,
      doctorRegNo,
    };

    set((state) => ({
      parkedBills: [newParked, ...state.parkedBills],
    }));

    get().clearCart();
    return parkedId;
  },

  recallParkedBill: (parkedId, branchId = null) => {
    const { parkedBills, items } = get();
    const target = parkedBills.find((b) => b.id === parkedId);
    if (!target) return false;
    if (target.branchId && branchId && target.branchId !== branchId) {
      return false;
    }

    if (items.length > 0) {
      get().parkCurrentBill(branchId);
    }

    set((state) => ({
      items: target.items,
      customer: target.customer,
      discountAmount: target.discountAmount,
      discountPercent: target.discountPercent,
      discountId: target.discountId,
      managerApprovedBillDiscount: target.managerApprovedBillDiscount,
      doctorName: target.doctorName,
      doctorRegNo: target.doctorRegNo,
      parkedBills: state.parkedBills.filter((b) => b.id !== parkedId),
    }));
    return true;
  },

  discardParkedBill: (parkedId) => {
    set((state) => ({
      parkedBills: state.parkedBills.filter((b) => b.id !== parkedId),
    }));
  },

  getSubtotal: () => {
    return get().items.reduce((sum, item) => sum + itemGross(item), 0);
  },

  getTotalItemDiscounts: () => {
    return get().items.reduce((sum, item) => sum + (item.discountAmount || 0), 0);
  },

  getSubtotalAfterItemDiscounts: () => {
    const gross = get().getSubtotal();
    const itemDiscounts = get().getTotalItemDiscounts();
    return Math.max(0, gross - itemDiscounts);
  },

  getTotalDiscount: () => {
    const afterItem = get().getSubtotalAfterItemDiscounts();
    const effectiveBillDisc = Math.min(afterItem, get().discountAmount);
    return get().getTotalItemDiscounts() + effectiveBillDisc;
  },

  getTotalGst: () => {
    const afterItem = get().getSubtotalAfterItemDiscounts();
    const billDisc = Math.min(afterItem, get().discountAmount);
    const ratio = afterItem > 0 ? Math.max(0, afterItem - billDisc) / afterItem : 0;

    return get().items.reduce((sum, item) => {
      const lineGross = itemGross(item);
      const lineNet = Math.max(0, lineGross - (item.discountAmount || 0)) * ratio;
      const taxable = lineNet / (1 + item.taxPercent / 100);
      return sum + (lineNet - taxable);
    }, 0);
  },

  getGrandTotal: () => {
    const afterItem = get().getSubtotalAfterItemDiscounts();
    const billDiscount = Math.min(afterItem, get().discountAmount);
    return Math.round(Math.max(0, afterItem - billDiscount) * 100) / 100;
  },

  getChangeDue: () => {
    const grandTotal = get().getGrandTotal();
    const tendered = get().tenderedAmount;
    return Math.max(0, tendered - grandTotal);
  },
}));
