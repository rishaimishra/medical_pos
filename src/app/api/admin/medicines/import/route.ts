import { NextRequest, NextResponse } from "next/server";
import { prisma, runInTransaction } from "@/lib/db-transaction";
import { verifyAdminRequest } from "@/lib/auth";
import { logAudit, getClientIp } from "@/lib/audit";
import { checkStoreQuota, requireStoreFeature } from "@/lib/entitlements";
import {
  parsePackMetadata,
  formatPackMetadata,
  upsertBatchPackPricesInDescription,
  composeStock,
  decomposeStock,
  computeUnitPrices,
  toLooseUnitPrice,
  normalizeUnitsPerPack,
} from "@/lib/packaging";

export interface ParsedImportRow {
  rowIdx: number;
  name: string;
  genericName?: string;
  company: string;
  category: string;
  hsnCode?: string;
  gstPercent: number;
  rackLocation?: string;
  scheduleType: string;
  packUnit: string;
  looseUnit: string;
  unitsPerPack: number;
  stockPacks: number;
  looseUnits: number;
  totalStockUnits: number;
  formattedStock: string;
  looseMrp: number;
  packMrp: number;
  exactPackMrp?: number | null;
  looseCost: number;
  packCost: number;
  exactPackCost?: number | null;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  branchCode?: string;
  description?: string;
  existingMedicineId?: number;
  isAdditionalBatch?: boolean;
  status: "ready" | "duplicate" | "invalid";
  reason?: string;
}

/**
 * Robust CSV Line Parser (handles quotes and commas inside cells)
 */
function parseCSV(text: string): string[][] {
  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    const nextChar = clean[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = "";
    } else if (char === "\n" && !inQuotes) {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== "")) {
        lines.push(currentRow);
      }
      currentRow = [];
      currentCell = "";
    } else {
      currentCell += char;
    }
  }

  if (currentCell !== "" || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c !== "")) {
      lines.push(currentRow);
    }
  }

  return lines;
}

function parseOptionalNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/[^0-9.\-]/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseFlexibleDate(raw: string | undefined): { isoDate: string | null; valid: boolean } {
  const val = (raw || "").trim();
  if (!val) return { isoDate: null, valid: true };

  // YYYY-MM-DD
  const isoMatch = val.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d) {
      return { isoDate: parsed.toISOString().split("T")[0], valid: true };
    }
    return { isoDate: null, valid: false };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = val.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d) {
      return { isoDate: parsed.toISOString().split("T")[0], valid: true };
    }
    return { isoDate: null, valid: false };
  }

  // MM/YYYY or MM-YYYY -> last day of that month
  const myMatch = val.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (myMatch) {
    const m = Number(myMatch[1]);
    const y = Number(myMatch[2]);
    if (m >= 1 && m <= 12) {
      const parsed = new Date(Date.UTC(y, m, 0));
      return { isoDate: parsed.toISOString().split("T")[0], valid: true };
    }
    return { isoDate: null, valid: false };
  }

  // MM/YY or MM-YY -> last day of that month
  const myShortMatch = val.match(/^(\d{1,2})[\/\-](\d{2})$/);
  if (myShortMatch) {
    const m = Number(myShortMatch[1]);
    const yy = Number(myShortMatch[2]);
    if (m >= 1 && m <= 12) {
      const parsed = new Date(Date.UTC(2000 + yy, m, 0));
      return { isoDate: parsed.toISOString().split("T")[0], valid: true };
    }
    return { isoDate: null, valid: false };
  }

  const fallback = new Date(val);
  if (!isNaN(fallback.getTime())) {
    return { isoDate: fallback.toISOString().split("T")[0], valid: true };
  }

  return { isoDate: null, valid: false };
}

function defaultFutureExpiryIso(monthsAhead = 18): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + monthsAhead);
  return d.toISOString().split("T")[0];
}

function makeDefaultBatchNo(name: string, rowIdx: number): string {
  const slug = name
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 4)
    .padEnd(3, "X");
  const now = new Date();
  const ym = `${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return `OPEN-${slug}-${ym}-${rowIdx}`;
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req, { requiredPermission: "manage_medicines" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const importGate = await requireStoreFeature(auth.session.storeId, "bulkMedicineImport");
  if (!importGate.allowed) return importGate.response!;

  const clientIp = getClientIp(req);

  try {
    const body = await req.json();
    const action = body.action || "preview";
    const priceBasis: "pack" | "loose" = body.priceBasis === "loose" ? "loose" : "pack";

    // ─────────────────────────────────────────────────────────────────────────
    // ACTION 1: PREVIEW (Parse CSV, detect stock pack/loose & duplicates)
    // ─────────────────────────────────────────────────────────────────────────
    if (action === "preview") {
      const csvText = (body.csvContent || "").trim();
      if (!csvText) {
        return NextResponse.json({ success: false, message: "CSV content is empty." }, { status: 400 });
      }

      const rows = parseCSV(csvText);
      if (rows.length < 2) {
        return NextResponse.json(
          {
            success: false,
            message: "CSV must contain a header row and at least one medicine data row.",
          },
          { status: 400 }
        );
      }

      const rawHeaders = rows[0].map((h) =>
        h
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, "_")
          .replace(/_+/g, "_")
          .replace(/^_|_$/g, "")
          .trim()
      );
      const headerMap: Record<string, number> = {};

      rawHeaders.forEach((h, idx) => {
        if (["name", "medicine_name", "medicine", "brand_name", "trade_name", "item_name", "drug_name"].includes(h)) headerMap["name"] = idx;
        else if (["generic", "generic_name", "generic_composition", "composition", "formula", "chemical_name", "salt"].includes(h)) headerMap["generic"] = idx;
        else if (["company", "manufacturer", "manufacturer_company", "mfg", "brand", "mfg_name", "manufacturer_name"].includes(h)) headerMap["company"] = idx;
        else if (["category", "dosage_form", "dosage", "type", "category_name", "form"].includes(h)) headerMap["category"] = idx;
        else if (["hsn", "hsn_code", "hsn_sac", "sac"].includes(h)) headerMap["hsn"] = idx;
        else if (["gst", "gst_percent", "gst_pct", "tax", "tax_percent", "gst_rate"].includes(h)) headerMap["gst"] = idx;
        else if (["rack", "rack_location", "shelf", "locator", "location", "bin"].includes(h)) headerMap["rack"] = idx;
        else if (["schedule", "schedule_type", "drug_schedule"].includes(h)) headerMap["schedule"] = idx;
        else if (["pack_unit", "packing", "packaging"].includes(h)) headerMap["pack_unit"] = idx;
        else if (["loose_unit", "dispense_unit", "unit"].includes(h)) headerMap["loose_unit"] = idx;
        else if (["units_per_pack", "pack_size", "strip_size", "ratio", "conversion", "units_pack"].includes(h)) headerMap["units_per_pack"] = idx;
        else if (["stock_packs", "packs", "pack_qty", "pack_stock", "strips", "boxes"].includes(h)) headerMap["stock_packs"] = idx;
        else if (["loose_units", "loose_stock", "loose_qty", "loose", "extra_units", "loose_tablets"].includes(h)) headerMap["loose_units"] = idx;
        else if (["total_units", "total_loose_units", "total_in_stock_units", "stock", "quantity", "qty", "opening_stock", "stock_qty"].includes(h)) headerMap["total_units"] = idx;
        else if (["pack_mrp", "strip_mrp", "mrp_per_pack"].includes(h)) headerMap["pack_mrp"] = idx;
        else if (["loose_mrp", "loose_unit_mrp", "unit_mrp"].includes(h)) headerMap["loose_mrp"] = idx;
        else if (["mrp", "max_mrp", "rate", "selling_price"].includes(h)) headerMap["mrp"] = idx;
        else if (["pack_cost", "pack_purchase_price", "purchase_per_pack"].includes(h)) headerMap["pack_cost"] = idx;
        else if (["loose_cost", "loose_unit_cost", "unit_cost"].includes(h)) headerMap["loose_cost"] = idx;
        else if (["purchase_price", "cost", "cost_price", "buy_price", "rate_cost"].includes(h)) headerMap["purchase_price"] = idx;
        else if (["batch_no", "batch", "batch_number", "lot", "lot_no", "latest_batch_no"].includes(h)) headerMap["batch_no"] = idx;
        else if (["expiry_date", "expiry", "exp_date", "exp", "latest_expiry"].includes(h)) headerMap["expiry_date"] = idx;
        else if (["mfg_date", "mfg_dt", "manufactured_date"].includes(h)) headerMap["mfg_date"] = idx;
        else if (["branch_code", "branch", "store_branch"].includes(h)) headerMap["branch_code"] = idx;
        else if (["description", "notes", "details", "remarks"].includes(h)) headerMap["description"] = idx;
      });

      if (headerMap["name"] === undefined) {
        return NextResponse.json(
          {
            success: false,
            message: "Missing required 'name' or 'medicine_name' column header in CSV.",
          },
          { status: 400 }
        );
      }

      const existingMeds = await prisma.medicine.findMany({
        where: auth.session.storeId ? { storeId: auth.session.storeId } : undefined,
        select: { id: true, name: true, company: true, description: true },
      });
      const existingMap = new Map<
        string,
        { id: number; packUnit: string; looseUnit: string; unitsPerPack: number }
      >();
      for (const m of existingMeds) {
        const { meta } = parsePackMetadata(m.description);
        existingMap.set(`${m.name.toLowerCase().trim()}::${m.company.toLowerCase().trim()}`, {
          id: m.id,
          packUnit: meta.packUnit || "Strip",
          looseUnit: meta.looseUnit || "Tablet",
          unitsPerPack: normalizeUnitsPerPack(meta.unitsPerPack),
        });
      }

      const parsedRows: ParsedImportRow[] = [];
      const seenNewMedKeys = new Set<string>();
      const seenMedBatchKeys = new Set<string>();

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const cell = (key: string) =>
          headerMap[key] !== undefined ? (row[headerMap[key]] || "").trim() : "";

        const nameVal = cell("name");
        const companyVal = cell("company");
        const itemKey = `${nameVal.toLowerCase()}::${companyVal.toLowerCase()}`;
        const existingInfo = nameVal && companyVal ? existingMap.get(itemKey) : undefined;

        const catVal = cell("category") || "Tablet";
        const genericVal = cell("generic");
        const hsnVal = cell("hsn");
        const rackVal = cell("rack");
        const schedVal = cell("schedule").toLowerCase() || "normal";
        const packVal = cell("pack_unit") || existingInfo?.packUnit || "Strip";
        const looseVal = cell("loose_unit") || existingInfo?.looseUnit || "Tablet";
        const descVal = cell("description");
        const branchCodeVal = cell("branch_code");

        const gstRaw = parseOptionalNumber(cell("gst"));
        const gstVal = gstRaw !== null && gstRaw >= 0 ? gstRaw : 12;

        const ratioRaw = parseOptionalNumber(cell("units_per_pack"));
        const ratioVal = normalizeUnitsPerPack(
          ratioRaw !== null && ratioRaw > 0 ? ratioRaw : existingInfo?.unitsPerPack ?? 10
        );

        let normalizedSchedule = "normal";
        const cleanSched = schedVal.toLowerCase().replace(/[\s\-_]/g, "");
        if (cleanSched === "scheduleh" || cleanSched === "h" || cleanSched === "schh") {
          normalizedSchedule = "schedule_h";
        } else if (cleanSched === "scheduleh1" || cleanSched === "h1" || cleanSched === "schh1") {
          normalizedSchedule = "schedule_h1";
        } else if (cleanSched === "narcotic" || cleanSched === "nar") {
          normalizedSchedule = "narcotic";
        } else if (["schedule_h", "schedule_h1", "narcotic"].includes(schedVal)) {
          normalizedSchedule = schedVal;
        }

        // Stock Calculation: Pack + Loose takes precedence; falls back cleanly to Total Units
        const packsNum = parseOptionalNumber(cell("stock_packs"));
        const looseNum = parseOptionalNumber(cell("loose_units"));
        const totalNum = parseOptionalNumber(cell("total_units"));

        let totalStockUnits = 0;
        if (packsNum !== null || looseNum !== null) {
          totalStockUnits = composeStock(packsNum ?? 0, looseNum ?? 0, ratioVal);
          if (totalStockUnits === 0 && totalNum !== null && totalNum > 0) {
            totalStockUnits = Math.max(0, Math.round(totalNum));
          }
        } else if (totalNum !== null && totalNum > 0) {
          totalStockUnits = Math.max(0, Math.round(totalNum));
        }

        const stockDecomp = decomposeStock(totalStockUnits, ratioVal, packVal, looseVal);

        // Price Calculation: Pack MRP preserves exact pack rate; Loose MRP preserves exact loose rate
        const looseMrpRaw = parseOptionalNumber(cell("loose_mrp"));
        const packMrpRaw = parseOptionalNumber(cell("pack_mrp"));
        const genericMrpRaw = parseOptionalNumber(cell("mrp"));

        let resolvedLooseMrp = 0;
        let exactPackMrp: number | null = null;

        if (packMrpRaw !== null && packMrpRaw > 0) {
          exactPackMrp = +packMrpRaw.toFixed(2);
          resolvedLooseMrp =
            looseMrpRaw !== null && looseMrpRaw > 0
              ? +looseMrpRaw.toFixed(2)
              : toLooseUnitPrice(packMrpRaw, "pack", ratioVal);
        } else if (looseMrpRaw !== null && looseMrpRaw > 0) {
          resolvedLooseMrp = +looseMrpRaw.toFixed(2);
        } else if (genericMrpRaw !== null && genericMrpRaw > 0) {
          if (priceBasis === "pack") {
            exactPackMrp = +genericMrpRaw.toFixed(2);
          }
          resolvedLooseMrp = toLooseUnitPrice(genericMrpRaw, priceBasis, ratioVal);
        }

        const looseCostRaw = parseOptionalNumber(cell("loose_cost"));
        const packCostRaw = parseOptionalNumber(cell("pack_cost"));
        const genericCostRaw = parseOptionalNumber(cell("purchase_price"));

        let resolvedLooseCost = 0;
        let exactPackCost: number | null = null;

        if (packCostRaw !== null && packCostRaw >= 0) {
          exactPackCost = +packCostRaw.toFixed(2);
          resolvedLooseCost =
            looseCostRaw !== null && looseCostRaw >= 0
              ? +looseCostRaw.toFixed(2)
              : toLooseUnitPrice(packCostRaw, "pack", ratioVal);
        } else if (looseCostRaw !== null && looseCostRaw >= 0) {
          resolvedLooseCost = +looseCostRaw.toFixed(2);
        } else if (genericCostRaw !== null && genericCostRaw >= 0) {
          if (priceBasis === "pack") {
            exactPackCost = +genericCostRaw.toFixed(2);
          }
          resolvedLooseCost = toLooseUnitPrice(genericCostRaw, priceBasis, ratioVal);
        }

        const unitPrices = computeUnitPrices(
          resolvedLooseMrp > 0 ? resolvedLooseMrp : null,
          resolvedLooseCost > 0 ? resolvedLooseCost : null,
          ratioVal,
          exactPackMrp,
          exactPackCost
        );

        const expiryCheck = parseFlexibleDate(cell("expiry_date"));
        const mfgCheck = parseFlexibleDate(cell("mfg_date"));
        const batchNoVal =
          cell("batch_no") ||
          (totalStockUnits > 0 ? makeDefaultBatchNo(nameVal || "MED", i + 1) : "");
        const expiryIsoVal =
          expiryCheck.isoDate || (totalStockUnits > 0 ? defaultFutureExpiryIso(18) : "");

        const baseRow: Omit<ParsedImportRow, "status" | "reason"> = {
          rowIdx: i + 1,
          name: nameVal || "(Missing Name)",
          genericName: genericVal,
          company: companyVal || "(Missing Company)",
          category: catVal || "Tablet",
          hsnCode: hsnVal,
          gstPercent: gstVal,
          rackLocation: rackVal,
          scheduleType: normalizedSchedule,
          packUnit: packVal,
          looseUnit: looseVal,
          unitsPerPack: ratioVal,
          stockPacks: stockDecomp.packs,
          looseUnits: stockDecomp.looseUnits,
          totalStockUnits,
          formattedStock: stockDecomp.formatted,
          looseMrp: unitPrices.looseMrp ?? 0,
          packMrp: unitPrices.packMrp ?? 0,
          exactPackMrp,
          looseCost: unitPrices.looseCost ?? 0,
          packCost: unitPrices.packCost ?? 0,
          exactPackCost,
          batchNo: batchNoVal,
          expiryDate: expiryIsoVal,
          mfgDate: mfgCheck.isoDate || undefined,
          branchCode: branchCodeVal || undefined,
          description: descVal,
        };

        if (!nameVal) {
          parsedRows.push({
            ...baseRow,
            status: "invalid",
            reason: "Medicine name cannot be blank",
          });
          continue;
        }

        if (!companyVal) {
          parsedRows.push({
            ...baseRow,
            status: "invalid",
            reason: "Manufacturer / Company name cannot be blank",
          });
          continue;
        }

        if (totalStockUnits > 0 && resolvedLooseMrp <= 0) {
          parsedRows.push({
            ...baseRow,
            status: "invalid",
            reason: "Pack MRP or Loose Unit MRP (> 0) is required when importing stock",
          });
          continue;
        }

        if (!expiryCheck.valid) {
          parsedRows.push({
            ...baseRow,
            status: "invalid",
            reason: "Invalid expiry date (use YYYY-MM-DD, DD/MM/YYYY, or MM/YYYY)",
          });
          continue;
        }

        if (existingInfo) {
          parsedRows.push({
            ...baseRow,
            existingMedicineId: existingInfo.id,
            status: "duplicate",
            reason:
              totalStockUnits > 0
                ? `In catalog ("${companyVal}") — ${stockDecomp.formatted} ready if enabled`
                : `Already exists in catalog ("${companyVal}")`,
          });
          continue;
        }

        const batchBranchKey = `${itemKey}::${batchNoVal.toLowerCase()}::${branchCodeVal.toLowerCase()}`;

        if (seenNewMedKeys.has(itemKey)) {
          if (totalStockUnits > 0 && !seenMedBatchKeys.has(batchBranchKey)) {
            seenMedBatchKeys.add(batchBranchKey);
            parsedRows.push({
              ...baseRow,
              isAdditionalBatch: true,
              status: "ready",
              reason: `Additional batch (${batchNoVal}) for new medicine`,
            });
            continue;
          }

          parsedRows.push({
            ...baseRow,
            status: "duplicate",
            reason: `Duplicate entry within this CSV file ("${companyVal}")`,
          });
          continue;
        }

        seenNewMedKeys.add(itemKey);
        if (totalStockUnits > 0) {
          seenMedBatchKeys.add(batchBranchKey);
        }

        parsedRows.push({
          ...baseRow,
          status: "ready",
        });
      }

      const readyCount = parsedRows.filter((r) => r.status === "ready").length;
      const duplicateCount = parsedRows.filter((r) => r.status === "duplicate").length;
      const invalidCount = parsedRows.filter((r) => r.status === "invalid").length;
      const withStockCount = parsedRows.filter((r) => r.status === "ready" && r.totalStockUnits > 0).length;
      const existingWithStockCount = parsedRows.filter(
        (r) => r.status === "duplicate" && Boolean(r.existingMedicineId) && r.totalStockUnits > 0
      ).length;
      const readyImportUnits = parsedRows
        .filter((r) => r.status === "ready")
        .reduce((acc, r) => acc + (r.totalStockUnits || 0), 0);
      const existingImportUnits = parsedRows
        .filter((r) => r.status === "duplicate" && Boolean(r.existingMedicineId))
        .reduce((acc, r) => acc + (r.totalStockUnits || 0), 0);

      return NextResponse.json({
        success: true,
        summary: {
          totalRows: parsedRows.length,
          readyToImport: readyCount,
          duplicatesSkipped: duplicateCount,
          invalidSkipped: invalidCount,
          withStockCount,
          existingWithStockCount,
          readyImportUnits,
          existingImportUnits,
          totalImportUnits: readyImportUnits,
        },
        rows: parsedRows,
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ACTION 2: COMMIT (Persist approved medicines & opening/reconciled stock)
    // ─────────────────────────────────────────────────────────────────────────
    if (action === "commit") {
      const rowsToImport: ParsedImportRow[] = Array.isArray(body.rows) ? body.rows : [];
      const allowStockUpdateForExisting = Boolean(body.allowStockUpdateForExisting);
      const existingStockMode: "set" | "add" = body.existingStockMode === "add" ? "add" : "set";
      const requestedBranchId = body.branchId ? parseInt(String(body.branchId), 10) : null;

      const readyRows = rowsToImport.filter((r) => r.status === "ready");
      const existingStockRows = allowStockUpdateForExisting
        ? rowsToImport.filter(
            (r) =>
              r.status === "duplicate" &&
              Boolean(r.existingMedicineId) &&
              (r.totalStockUnits > 0 || r.stockPacks > 0 || r.looseUnits > 0) &&
              r.looseMrp > 0
          )
        : [];

      if (readyRows.length === 0 && existingStockRows.length === 0) {
        return NextResponse.json(
          { success: false, message: "No valid rows or stock updates available to import." },
          { status: 400 }
        );
      }

      const storeId = auth.session.storeId ?? null;

      // Re-verify existing medicines for tenant isolation
      const currentDbMeds = await prisma.medicine.findMany({
        where: storeId ? { storeId } : undefined,
        select: { id: true, name: true, company: true, description: true },
      });
      const currentDbMap = new Map<string, { id: number; description: string | null }>();
      for (const m of currentDbMeds) {
        currentDbMap.set(`${m.name.toLowerCase().trim()}::${m.company.toLowerCase().trim()}`, {
          id: m.id,
          description: m.description,
        });
      }

      const toInsertRows = readyRows.filter(
        (r) => !currentDbMap.has(`${r.name.toLowerCase().trim()}::${r.company.toLowerCase().trim()}`)
      );

      // Deduplicate medicine master rows so multi-batch CSV rows create 1 medicine + N batches
      const uniqueMedRowsMap = new Map<string, ParsedImportRow>();
      for (const r of toInsertRows) {
        const k = `${r.name.toLowerCase().trim()}::${r.company.toLowerCase().trim()}`;
        if (!uniqueMedRowsMap.has(k)) {
          uniqueMedRowsMap.set(k, r);
        }
      }
      const uniqueMedicineRows = Array.from(uniqueMedRowsMap.values());

      if (uniqueMedicineRows.length === 0 && existingStockRows.length === 0) {
        return NextResponse.json(
          { success: false, message: "All selected rows already exist in the database." },
          { status: 400 }
        );
      }

      if (uniqueMedicineRows.length > 0) {
        const bulkMedQuota = await checkStoreQuota(storeId, "maxMedicines", {
          incrementBy: uniqueMedicineRows.length,
        });
        if (!bulkMedQuota.allowed) return bulkMedQuota.response!;
      }

      const needsBranch =
        toInsertRows.some((r) => (r.totalStockUnits || 0) > 0) || existingStockRows.length > 0;

      const storeBranches = await prisma.branch.findMany({
        where: {
          ...(storeId ? { storeId } : {}),
          active: true,
        },
        select: { id: true, code: true },
        orderBy: { id: "asc" },
      });

      const branchByCode = new Map(storeBranches.map((b) => [b.code.toLowerCase().trim(), b.id]));
      const validBranchIds = new Set(storeBranches.map((b) => b.id));
      const fallbackBranchId =
        requestedBranchId && validBranchIds.has(requestedBranchId)
          ? requestedBranchId
          : auth.session.branchId && validBranchIds.has(auth.session.branchId)
          ? auth.session.branchId
          : storeBranches[0]?.id ?? null;

      if (needsBranch && !fallbackBranchId) {
        return NextResponse.json(
          {
            success: false,
            message: "No active store branch found to assign imported opening stock.",
          },
          { status: 400 }
        );
      }

      const result = await runInTransaction(async (tx) => {
        // 1. Auto-create missing categories
        const existingCategories = await tx.category.findMany({ select: { name: true } });
        const catSet = new Set(existingCategories.map((c) => c.name.toLowerCase()));
        const newCatNames: string[] = [];
        for (const r of uniqueMedicineRows) {
          const catName = (r.category || "").trim();
          if (catName && !catSet.has(catName.toLowerCase())) {
            catSet.add(catName.toLowerCase());
            newCatNames.push(catName);
          }
        }
        if (newCatNames.length > 0) {
          await tx.category.createMany({
            data: newCatNames.map((name) => ({ name, type: "custom" })),
            skipDuplicates: true,
          });
        }

        // 2. Insert new medicines (with exact batch pack pricing map when applicable)
        let importedCount = 0;
        const createdMedMap = new Map<string, { id: number; description: string | null }>();

        if (uniqueMedicineRows.length > 0) {
          // Group all batch pack prices belonging to each new medicine
          const batchPricesByMedKey = new Map<
            string,
            { mrps: Record<string, number>; costs: Record<string, number> }
          >();
          for (const r of toInsertRows) {
            const k = `${r.name.toLowerCase().trim()}::${r.company.toLowerCase().trim()}`;
            const bNo = (r.batchNo || makeDefaultBatchNo(r.name, r.rowIdx)).trim().toUpperCase();
            if (r.exactPackMrp || r.exactPackCost !== undefined) {
              const entry = batchPricesByMedKey.get(k) || { mrps: {}, costs: {} };
              if (r.exactPackMrp && r.exactPackMrp > 0) entry.mrps[bNo] = +r.exactPackMrp.toFixed(2);
              if (r.exactPackCost !== null && r.exactPackCost !== undefined && r.exactPackCost >= 0) {
                entry.costs[bNo] = +r.exactPackCost.toFixed(2);
              }
              batchPricesByMedKey.set(k, entry);
            }
          }

          const dataToInsert = uniqueMedicineRows.map((r) => {
            const k = `${r.name.toLowerCase().trim()}::${r.company.toLowerCase().trim()}`;
            const bp = batchPricesByMedKey.get(k);
            const fullDesc = formatPackMetadata(r.description || "", {
              packUnit: r.packUnit || "Strip",
              looseUnit: r.looseUnit || "Tablet",
              unitsPerPack: normalizeUnitsPerPack(r.unitsPerPack),
              minStockLevel: 10,
              batchPackMrps: bp && Object.keys(bp.mrps).length > 0 ? bp.mrps : undefined,
              batchPackCosts: bp && Object.keys(bp.costs).length > 0 ? bp.costs : undefined,
            });

            return {
              storeId,
              name: r.name.trim(),
              genericName: r.genericName ? r.genericName.trim() : null,
              company: r.company.trim(),
              category: r.category.trim(),
              hsnCode: r.hsnCode ? r.hsnCode.trim() : null,
              gstPercent: r.gstPercent,
              rackLocation: r.rackLocation ? r.rackLocation.trim() : null,
              scheduleType: r.scheduleType || "normal",
              description: fullDesc,
            };
          });

          const batchResult = await tx.medicine.createMany({
            data: dataToInsert,
            skipDuplicates: true,
          });
          importedCount = batchResult.count;

          const insertedWithStock = toInsertRows.filter((r) => {
            const units =
              r.totalStockUnits > 0
                ? r.totalStockUnits
                : composeStock(r.stockPacks, r.looseUnits, r.unitsPerPack);
            return units > 0;
          });

          if (insertedWithStock.length > 0) {
            const insertedMeds = await tx.medicine.findMany({
              where: {
                ...(storeId ? { storeId } : {}),
                name: { in: Array.from(new Set(insertedWithStock.map((r) => r.name.trim()))) },
              },
              select: { id: true, name: true, company: true, description: true },
            });
            for (const m of insertedMeds) {
              createdMedMap.set(
                `${m.name.toLowerCase().trim()}::${m.company.toLowerCase().trim()}`,
                { id: m.id, description: m.description }
              );
            }
          }
        }

        // 3. Create / reconcile / increment opening stock batches
        let stockBatchesAdded = 0;
        let stockUnitsAdded = 0;
        let existingStockUpdatedCount = 0;

        const saveExactPackPriceOnExistingMed = async (
          medInfo: { id: number; description: string | null },
          batchNo: string,
          row: ParsedImportRow
        ) => {
          if (row.exactPackMrp || row.exactPackCost !== undefined) {
            const nextDesc = upsertBatchPackPricesInDescription(
              medInfo.description,
              batchNo,
              row.exactPackMrp ?? null,
              row.exactPackCost
            );
            if (nextDesc !== medInfo.description) {
              await tx.medicine.update({
                where: { id: medInfo.id },
                data: { description: nextDesc },
              });
              medInfo.description = nextDesc;
            }
          }
        };

        const processStockRow = async (
          medInfo: { id: number; description: string | null },
          row: ParsedImportRow,
          isExisting: boolean
        ) => {
          const medicineId = medInfo.id;
          const units =
            row.totalStockUnits > 0
              ? Math.round(row.totalStockUnits)
              : composeStock(row.stockPacks, row.looseUnits, row.unitsPerPack);

          if (units <= 0 || row.looseMrp <= 0) return;

          const resolvedBranchId =
            (row.branchCode && branchByCode.get(row.branchCode.toLowerCase().trim())) ||
            fallbackBranchId!;

          const batchNo = (row.batchNo || makeDefaultBatchNo(row.name, row.rowIdx)).trim();
          const parsedExp = parseFlexibleDate(row.expiryDate);
          const expiryDate = new Date(parsedExp.isoDate || defaultFutureExpiryIso(18));
          const parsedMfg = parseFlexibleDate(row.mfgDate);
          const mfgDate = parsedMfg.isoDate ? new Date(parsedMfg.isoDate) : null;

          if (isExisting) {
            await saveExactPackPriceOnExistingMed(medInfo, batchNo, row);
          }

          // Safe Set / Reconcile Mode for existing catalog medicines (prevents doubling on Export -> Re-Import)
          if (isExisting && existingStockMode === "set") {
            const branchBatches = await tx.batch.findMany({
              where: { medicineId, branchId: resolvedBranchId },
              orderBy: { expiryDate: "asc" },
            });
            const currentBranchTotal = branchBatches.reduce((sum, b) => sum + b.quantity, 0);
            const matchedBatch = branchBatches.find(
              (b) => b.batchNo.toLowerCase() === batchNo.toLowerCase()
            );

            if (currentBranchTotal === units) {
              // Stock count unchanged from export — only sync price if needed, do NOT double stock
              if (matchedBatch) {
                await tx.batch.update({
                  where: { id: matchedBatch.id },
                  data: {
                    mrp: row.looseMrp > 0 ? row.looseMrp : undefined,
                    purchasePrice: row.looseCost > 0 ? row.looseCost : undefined,
                  },
                });
              }
              return;
            }

            const delta = units - currentBranchTotal;
            const breakdown = decomposeStock(
              Math.abs(delta),
              row.unitsPerPack,
              row.packUnit || "Strip",
              row.looseUnit || "Tablet"
            );

            if (delta > 0) {
              if (matchedBatch) {
                const oldQty = matchedBatch.quantity;
                const newQty = oldQty + delta;
                await tx.batch.update({
                  where: { id: matchedBatch.id },
                  data: {
                    quantity: newQty,
                    mrp: row.looseMrp > 0 ? row.looseMrp : undefined,
                    purchasePrice: row.looseCost > 0 ? row.looseCost : undefined,
                  },
                });
                await tx.stockAdjustment.create({
                  data: {
                    batchId: matchedBatch.id,
                    medicineId,
                    branchId: resolvedBranchId,
                    type: "add",
                    quantity: delta,
                    reason: `CSV Stock Reconcile (+${breakdown.formatted})`,
                    oldQty,
                    newQty,
                    userId: auth.session!.userId,
                  },
                });
              } else {
                const createdBatch = await tx.batch.create({
                  data: {
                    medicineId,
                    batchNo,
                    mfgDate,
                    expiryDate,
                    quantity: delta,
                    purchasePrice: row.looseCost >= 0 ? row.looseCost : 0,
                    mrp: row.looseMrp,
                    branchId: resolvedBranchId,
                  },
                });
                await tx.stockAdjustment.create({
                  data: {
                    batchId: createdBatch.id,
                    medicineId,
                    branchId: resolvedBranchId,
                    type: "add",
                    quantity: delta,
                    reason: `CSV Stock Reconcile (+${breakdown.formatted})`,
                    oldQty: 0,
                    newQty: delta,
                    userId: auth.session!.userId,
                  },
                });
              }
              stockBatchesAdded += 1;
              stockUnitsAdded += delta;
              existingStockUpdatedCount += 1;
              return;
            }

            // delta < 0: reduce across matchedBatch first, then FEFO batches
            let remainingToRemove = Math.abs(delta);
            const orderedForReduction = matchedBatch
              ? [matchedBatch, ...branchBatches.filter((b) => b.id !== matchedBatch.id)]
              : branchBatches;

            for (const b of orderedForReduction) {
              if (remainingToRemove <= 0) break;
              if (b.quantity <= 0) continue;
              const deduct = Math.min(b.quantity, remainingToRemove);
              const oldQty = b.quantity;
              const newQty = oldQty - deduct;
              await tx.batch.update({
                where: { id: b.id },
                data: { quantity: newQty },
              });
              await tx.stockAdjustment.create({
                data: {
                  batchId: b.id,
                  medicineId,
                  branchId: resolvedBranchId,
                  type: "remove",
                  quantity: -deduct,
                  reason: `CSV Stock Reconcile (-${deduct})`,
                  oldQty,
                  newQty,
                  userId: auth.session!.userId,
                },
              });
              remainingToRemove -= deduct;
            }
            existingStockUpdatedCount += 1;
            return;
          }

          // Additive mode (new medicines OR existingStockMode === "add")
          const breakdown = decomposeStock(
            units,
            row.unitsPerPack,
            row.packUnit || "Strip",
            row.looseUnit || "Tablet"
          );

          const existingBatch = await tx.batch.findFirst({
            where: {
              medicineId,
              batchNo: { equals: batchNo, mode: "insensitive" },
              branchId: resolvedBranchId,
            },
          });

          if (existingBatch) {
            const oldQty = existingBatch.quantity;
            const newQty = oldQty + units;
            await tx.batch.update({
              where: { id: existingBatch.id },
              data: {
                quantity: newQty,
                mrp: row.looseMrp > 0 ? row.looseMrp : undefined,
                purchasePrice: row.looseCost > 0 ? row.looseCost : undefined,
              },
            });
            await tx.stockAdjustment.create({
              data: {
                batchId: existingBatch.id,
                medicineId,
                branchId: resolvedBranchId,
                type: "add",
                quantity: units,
                reason: `CSV Import Stock (+${breakdown.formatted})`,
                oldQty,
                newQty,
                userId: auth.session!.userId,
              },
            });
          } else {
            const createdBatch = await tx.batch.create({
              data: {
                medicineId,
                batchNo,
                mfgDate,
                expiryDate,
                quantity: units,
                purchasePrice: row.looseCost >= 0 ? row.looseCost : 0,
                mrp: row.looseMrp,
                branchId: resolvedBranchId,
              },
            });
            await tx.stockAdjustment.create({
              data: {
                batchId: createdBatch.id,
                medicineId,
                branchId: resolvedBranchId,
                type: "add",
                quantity: units,
                reason: `CSV Opening Stock (${breakdown.formatted})`,
                oldQty: 0,
                newQty: units,
                userId: auth.session!.userId,
              },
            });
          }

          stockBatchesAdded += 1;
          stockUnitsAdded += units;
          if (isExisting) existingStockUpdatedCount += 1;
        };

        for (const r of toInsertRows) {
          const medInfo = createdMedMap.get(
            `${r.name.toLowerCase().trim()}::${r.company.toLowerCase().trim()}`
          );
          if (medInfo) {
            await processStockRow(medInfo, r, false);
          }
        }

        for (const r of existingStockRows) {
          const verifiedInfo = currentDbMap.get(
            `${r.name.toLowerCase().trim()}::${r.company.toLowerCase().trim()}`
          );
          if (verifiedInfo) {
            await processStockRow(verifiedInfo, r, true);
          }
        }

        return {
          importedCount,
          stockBatchesAdded,
          stockUnitsAdded,
          existingStockUpdatedCount,
        };
      });

      await logAudit({
        action: "MEDICINE_CREATED",
        entity: "Medicine",
        entityId: 0,
        storeId: auth.session.storeId,
        branchId: auth.session.branchId,
        userId: auth.session.userId,
        ipAddress: clientIp,
        details: {
          bulkImport: true,
          existingStockMode,
          importedCount: result.importedCount,
          stockBatchesAdded: result.stockBatchesAdded,
          stockUnitsAdded: result.stockUnitsAdded,
          existingStockUpdatedCount: result.existingStockUpdatedCount,
        },
      });

      const parts: string[] = [];
      if (result.importedCount > 0) parts.push(`${result.importedCount} medicine(s) added`);
      if (result.stockBatchesAdded > 0) {
        parts.push(
          `${result.stockBatchesAdded} stock batch(es) (${result.stockUnitsAdded} units) stocked`
        );
      }
      if (result.existingStockUpdatedCount > 0) {
        parts.push(`${result.existingStockUpdatedCount} existing medicine(s) updated`);
      }

      return NextResponse.json({
        success: true,
        message:
          parts.length > 0
            ? `Imported: ${parts.join(", ")}.`
            : "Import complete (existing stock counts already matched CSV).",
        ...result,
      });
    }

    return NextResponse.json({ success: false, message: "Invalid action." }, { status: 400 });
  } catch (err: unknown) {
    console.error("POST /api/admin/medicines/import error:", err);
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Bulk import failed.",
      },
      { status: 500 }
    );
  }
}
