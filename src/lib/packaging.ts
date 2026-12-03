export interface PackMetadata {
  packUnit?: string;      // e.g. "Strip", "Box", "Bottle", "Vial", "Tube"
  looseUnit?: string;     // e.g. "Tablet", "Capsule", "ml", "gm", "Dose"
  unitsPerPack?: number;  // e.g. 10 tablets per strip
  minStockLevel?: number; // low-stock threshold in base (loose) units
  notes?: string;
  rackNo?: string;
  shelfNo?: string;
  boxNo?: string;
  batchPackMrps?: Record<string, number>;
  batchPackCosts?: Record<string, number>;
}

export interface StockDecomposition {
  totalUnits: number;
  unitsPerPack: number;
  packUnit: string;
  looseUnit: string;
  packs: number;
  looseUnits: number;
  formatted: string;
  compactFormatted: string;
}

export interface UnitPriceSummary {
  unitsPerPack: number;
  looseMrp: number | null;
  packMrp: number | null;
  looseCost: number | null;
  packCost: number | null;
}

const INVARIANT_UNITS = new Set(["ml", "gm", "mg", "g", "kg", "l", "mcg", "iu", "%"]);
const SEALED_SUB_UNITS = new Set(["ml", "gm", "mg", "g", "kg", "l", "mcg", "iu"]);

export function pluralizeUnit(unit: string, count: number): string {
  const clean = (unit || "Unit").trim() || "Unit";
  if (Math.abs(count) === 1) return clean;
  const lower = clean.toLowerCase();
  if (INVARIANT_UNITS.has(lower)) return clean;
  if (lower.endsWith("s")) return clean;
  if (lower === "box") return `${clean}es`;
  return `${clean}s`;
}

export function normalizeUnitsPerPack(unitsPerPack?: number | string | null): number {
  const parsed = Number(unitsPerPack);
  if (!Number.isFinite(parsed) || parsed < 1) return 10;
  return Math.floor(parsed);
}

/**
 * Returns true when the loose unit is a liquid/weight measurement (ml, gm, etc.)
 * that is dispensed as a full sealed pack (Bottle, Tube, Vial) by default at POS.
 */
export function isSealedPackSubUnit(looseUnit?: string | null): boolean {
  if (!looseUnit) return false;
  return SEALED_SUB_UNITS.has(looseUnit.trim().toLowerCase());
}

/**
 * Determines the safest default POS quantity and unit mode when adding/scanning an item.
 * Sealed liquid/weight packs (e.g. 100ml Bottle, 30gm Tube) default to 1 full Pack when in stock.
 */
export function getDefaultPosSelection(
  unitsPerPack?: number | null,
  looseUnit?: string | null,
  availableStock = 0
): { quantity: number; isLooseUnit: boolean } {
  const perPack = normalizeUnitsPerPack(unitsPerPack);
  if (perPack > 1 && isSealedPackSubUnit(looseUnit) && availableStock >= perPack) {
    return { quantity: perPack, isLooseUnit: false };
  }
  return { quantity: 1, isLooseUnit: true };
}

function sanitizeNumberMap(input: unknown): Record<string, number> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const num = Number(v);
    if (k && Number.isFinite(num) && num >= 0) {
      out[k.trim().toUpperCase()] = +num.toFixed(2);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Helper to encode/parse packaging and locator metadata in Medicine.description
 */
export function parsePackMetadata(description: string | null | undefined): {
  cleanDesc: string;
  meta: PackMetadata;
} {
  if (!description) {
    return {
      cleanDesc: "",
      meta: { packUnit: "Strip", looseUnit: "Tablet", unitsPerPack: 10, minStockLevel: 10 },
    };
  }

  try {
    const metaMatch = description.match(/<!--PACK_META:([\s\S]*?)-->/);
    if (metaMatch && metaMatch[1]) {
      const parsed = JSON.parse(metaMatch[1]);
      const clean = description.replace(/<!--PACK_META:([\s\S]*?)-->/, "").trim();
      return {
        cleanDesc: clean,
        meta: {
          packUnit: parsed.packUnit || "Strip",
          looseUnit: parsed.looseUnit || "Tablet",
          unitsPerPack:
            typeof parsed.unitsPerPack === "number" && parsed.unitsPerPack >= 1
              ? Math.floor(parsed.unitsPerPack)
              : 10,
          minStockLevel:
            typeof parsed.minStockLevel === "number" && parsed.minStockLevel >= 0
              ? Math.floor(parsed.minStockLevel)
              : 10,
          notes: parsed.notes || "",
          rackNo: parsed.rackNo || "",
          shelfNo: parsed.shelfNo || "",
          boxNo: parsed.boxNo || "",
          batchPackMrps: sanitizeNumberMap(parsed.batchPackMrps),
          batchPackCosts: sanitizeNumberMap(parsed.batchPackCosts),
        },
      };
    }
  } catch {
    // Fallback if parsing fails
  }

  return {
    cleanDesc: description,
    meta: { packUnit: "Strip", looseUnit: "Tablet", unitsPerPack: 10, minStockLevel: 10 },
  };
}

export function formatPackMetadata(cleanDesc: string, meta: PackMetadata): string {
  const metaStr = JSON.stringify(meta);
  const trimmed = cleanDesc.trim();
  return trimmed ? `${trimmed}\n<!--PACK_META:${metaStr}-->` : `<!--PACK_META:${metaStr}-->`;
}

export function getBatchExactPackPrices(
  meta: PackMetadata | undefined,
  batchNo: string | null | undefined
): { exactPackMrp: number | null; exactPackCost: number | null } {
  const key = (batchNo || "").trim().toUpperCase();
  if (!key || !meta) return { exactPackMrp: null, exactPackCost: null };
  const exactPackMrp =
    meta.batchPackMrps && typeof meta.batchPackMrps[key] === "number"
      ? meta.batchPackMrps[key]
      : null;
  const exactPackCost =
    meta.batchPackCosts && typeof meta.batchPackCosts[key] === "number"
      ? meta.batchPackCosts[key]
      : null;
  return { exactPackMrp, exactPackCost };
}

export function upsertBatchPackPricesInDescription(
  description: string | null | undefined,
  batchNo: string,
  packMrp: number | null,
  packCost?: number | null
): string {
  const { cleanDesc, meta } = parsePackMetadata(description);
  const key = batchNo.trim().toUpperCase();
  if (!key) return formatPackMetadata(cleanDesc, meta);

  const nextMrps = { ...(meta.batchPackMrps || {}) };
  const nextCosts = { ...(meta.batchPackCosts || {}) };

  if (packMrp !== null && Number.isFinite(packMrp) && packMrp > 0) {
    nextMrps[key] = +packMrp.toFixed(2);
  } else {
    delete nextMrps[key];
  }

  if (packCost !== undefined) {
    if (packCost !== null && Number.isFinite(packCost) && packCost >= 0) {
      nextCosts[key] = +packCost.toFixed(2);
    } else {
      delete nextCosts[key];
    }
  }

  return formatPackMetadata(cleanDesc, {
    ...meta,
    batchPackMrps: Object.keys(nextMrps).length > 0 ? nextMrps : undefined,
    batchPackCosts: Object.keys(nextCosts).length > 0 ? nextCosts : undefined,
  });
}

/**
 * Converts a flat base-unit stock count (e.g. 105 Tablets at 10 per Strip)
 * into Pack + Loose counts (10 Strips + 5 Tablets).
 */
export function decomposeStock(
  totalUnits: number | null | undefined,
  unitsPerPack: number | null | undefined = 10,
  packUnit = "Strip",
  looseUnit = "Tablet"
): StockDecomposition {
  const raw = Math.round(Number(totalUnits) || 0);
  const sign = raw < 0 ? "-" : "";
  const absTotal = Math.abs(raw);
  const safePerPack = normalizeUnitsPerPack(unitsPerPack);
  const safePackUnit = (packUnit || "Strip").trim() || "Strip";
  const safeLooseUnit = (looseUnit || "Tablet").trim() || "Tablet";

  if (safePerPack <= 1) {
    const label = `${sign}${absTotal} ${pluralizeUnit(safeLooseUnit, absTotal)}`;
    return {
      totalUnits: raw,
      unitsPerPack: safePerPack,
      packUnit: safePackUnit,
      looseUnit: safeLooseUnit,
      packs: 0,
      looseUnits: raw,
      formatted: label,
      compactFormatted: label,
    };
  }

  const packsAbs = Math.floor(absTotal / safePerPack);
  const looseAbs = absTotal % safePerPack;
  const packs = raw < 0 ? -packsAbs : packsAbs;
  const looseUnits = raw < 0 ? -looseAbs : looseAbs;

  let formatted = "";
  let compactFormatted = "";

  if (absTotal === 0) {
    formatted = `0 ${pluralizeUnit(safeLooseUnit, 0)}`;
    compactFormatted = `0 ${safeLooseUnit}`;
  } else if (packsAbs > 0 && looseAbs > 0) {
    formatted = `${sign}${packsAbs} ${pluralizeUnit(safePackUnit, packsAbs)} + ${looseAbs} ${pluralizeUnit(safeLooseUnit, looseAbs)}`;
    compactFormatted = `${sign}${packsAbs} ${safePackUnit} + ${looseAbs} ${safeLooseUnit}`;
  } else if (packsAbs > 0) {
    formatted = `${sign}${packsAbs} ${pluralizeUnit(safePackUnit, packsAbs)}`;
    compactFormatted = `${sign}${packsAbs} ${safePackUnit}`;
  } else {
    formatted = `${sign}${looseAbs} ${pluralizeUnit(safeLooseUnit, looseAbs)}`;
    compactFormatted = `${sign}${looseAbs} ${safeLooseUnit}`;
  }

  return {
    totalUnits: raw,
    unitsPerPack: safePerPack,
    packUnit: safePackUnit,
    looseUnit: safeLooseUnit,
    packs,
    looseUnits,
    formatted,
    compactFormatted,
  };
}

/**
 * Converts pack + loose quantities into total base loose units.
 * Example: (10 strips, 5 tablets, 10/strip) -> 105 tablets.
 */
export function composeStock(
  packs: number | string | null | undefined,
  looseUnits: number | string | null | undefined,
  unitsPerPack: number | null | undefined = 10
): number {
  const safePerPack = normalizeUnitsPerPack(unitsPerPack);
  const p = Math.max(0, Number(packs) || 0);
  const l = Math.max(0, Number(looseUnits) || 0);
  return Math.max(0, Math.round(p * safePerPack + l));
}

/**
 * Computes consistent per-loose-unit and per-pack prices, honoring exact saved pack prices
 * when present so 3-tablet or 7-tablet strips never suffer 1-paisa rounding drift.
 */
export function computeUnitPrices(
  looseMrp: number | string | null | undefined,
  looseCost: number | string | null | undefined,
  unitsPerPack: number | null | undefined = 10,
  exactPackMrp?: number | null,
  exactPackCost?: number | null
): UnitPriceSummary {
  const safePerPack = normalizeUnitsPerPack(unitsPerPack);
  const mrpNum = looseMrp !== null && looseMrp !== undefined && looseMrp !== "" ? Number(looseMrp) : null;
  const costNum = looseCost !== null && looseCost !== undefined && looseCost !== "" ? Number(looseCost) : null;

  const validMrp = mrpNum !== null && Number.isFinite(mrpNum) && mrpNum >= 0 ? +mrpNum.toFixed(2) : null;
  const validCost = costNum !== null && Number.isFinite(costNum) && costNum >= 0 ? +costNum.toFixed(2) : null;

  const resolvedPackMrp =
    exactPackMrp !== undefined && exactPackMrp !== null && Number.isFinite(exactPackMrp) && exactPackMrp > 0
      ? +exactPackMrp.toFixed(2)
      : validMrp !== null
      ? +(validMrp * safePerPack).toFixed(2)
      : null;

  const resolvedPackCost =
    exactPackCost !== undefined && exactPackCost !== null && Number.isFinite(exactPackCost) && exactPackCost >= 0
      ? +exactPackCost.toFixed(2)
      : validCost !== null
      ? +(validCost * safePerPack).toFixed(2)
      : null;

  return {
    unitsPerPack: safePerPack,
    looseMrp: validMrp,
    packMrp: resolvedPackMrp,
    looseCost: validCost,
    packCost: resolvedPackCost,
  };
}

/**
 * Calculates gross line total for `quantity` base units, using `exactPackMrp` for full packs
 * when available so e.g. 3 tablets of a ₹100/3-tab strip bills ₹100.00 instead of ₹99.99.
 */
export function computeLineGross(
  quantity: number,
  looseMrp: number,
  unitsPerPack?: number | null,
  exactPackMrp?: number | null
): number {
  const qty = Math.max(0, Math.round(Number(quantity) || 0));
  const unitRate = Number(looseMrp) || 0;
  const perPack = normalizeUnitsPerPack(unitsPerPack);

  if (
    perPack > 1 &&
    exactPackMrp !== undefined &&
    exactPackMrp !== null &&
    Number.isFinite(exactPackMrp) &&
    exactPackMrp > 0
  ) {
    const fullPacks = Math.floor(qty / perPack);
    const remLoose = qty % perPack;
    return +(fullPacks * Number(exactPackMrp) + remLoose * unitRate).toFixed(2);
  }

  return +(qty * unitRate).toFixed(2);
}

/**
 * Resolves stored per-loose-unit price from an input that may be entered either per pack or per loose unit.
 */
export function toLooseUnitPrice(
  enteredPrice: number | string | null | undefined,
  priceBasis: "pack" | "loose" = "loose",
  unitsPerPack: number | null | undefined = 10
): number {
  const num = Number(enteredPrice);
  if (!Number.isFinite(num) || num < 0) return 0;
  if (priceBasis === "pack") {
    const safePerPack = normalizeUnitsPerPack(unitsPerPack);
    return +(num / safePerPack).toFixed(2);
  }
  return +num.toFixed(2);
}
