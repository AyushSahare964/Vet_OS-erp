export interface PackagingSuggestion {
  purchaseUnit: string;
  middleUnit: string; // "" when there is no middle unit
  baseUnit: string;
  perPurchase: number; // middle units (or base units) in one purchase unit
  basePerMiddle: number; // 0 when there is no middle unit
}

/** The model's answer is only trusted for units the form offers and sensible counts; otherwise null. */
export function parsePackagingSuggestion(raw: unknown, units: string[]): PackagingSuggestion | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const unit = (v: unknown) => units.find((u) => u.toLowerCase() === String(v ?? "").trim().toLowerCase()) ?? "";
  const count = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && n <= 100_000 ? n : 0;
  };
  const purchaseUnit = unit(r["purchaseUnit"]);
  const baseUnit = unit(r["baseUnit"]);
  if (!purchaseUnit || !baseUnit) return null;
  const middle = unit(r["middleUnit"]);
  const middleUnit = middle && middle !== purchaseUnit && middle !== baseUnit && count(r["basePerMiddle"]) ? middle : "";
  return {
    purchaseUnit,
    middleUnit,
    baseUnit,
    perPurchase: count(r["perPurchase"]),
    basePerMiddle: middleUnit ? count(r["basePerMiddle"]) : 0,
  };
}
