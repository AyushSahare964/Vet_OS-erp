/**
 * VetOS Shared Money Math Utilities
 * ────────────────────────────────────
 * All billing/payment calculations must use these helpers.
 * Never use raw binary floating-point arithmetic for currency.
 *
 * Strategy: round intermediate results to 2 decimal places at each step.
 * This prevents 0.1 + 0.2 = 0.30000000000000004 style errors.
 */

/** Round to 2 decimal places (half-up). */
export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Multiply and round to 2dp. */
export function mulMoney(a: number, b: number): number {
  return roundMoney(a * b);
}

/** Add two money values and round. */
export function addMoney(a: number, b: number): number {
  return roundMoney(a + b);
}

/** Subtract two money values and round. */
export function subMoney(a: number, b: number): number {
  return roundMoney(a - b);
}

/**
 * Calculate line item totals given the billing inputs.
 * Applies discount BEFORE tax (per REQ-DISC-04).
 *
 * @returns Object with all intermediate and final values
 */
export function calcLineItem(params: {
  quantity: number;
  unitPrice: number;
  discountType?: "percentage" | "fixed" | "%" | "₹" | undefined;
  discountValue?: number | undefined;
  gstRate: number;
  applyGst: boolean; // false for Non-GST bills
}): {
  baseAmount: number;       // qty × unitPrice
  discountAmount: number;   // monetary discount
  taxableAmount: number;    // baseAmount − discountAmount
  gstAmount: number;        // taxableAmount × gstRate/100 (0 if Non-GST)
  lineTotal: number;        // taxableAmount + gstAmount
} {
  const baseAmount = roundMoney(params.quantity * params.unitPrice);
  const isPct = params.discountType === "percentage" || params.discountType === "%";
  const discVal = params.discountValue ?? 0;

  let discountAmount = 0;
  if (isPct) {
    const pct = Math.min(100, Math.max(0, discVal));
    discountAmount = roundMoney((baseAmount * pct) / 100);
  } else {
    discountAmount = roundMoney(Math.min(baseAmount, Math.max(0, discVal)));
  }

  const taxableAmount = roundMoney(baseAmount - discountAmount);

  let gstAmount = 0;
  if (params.applyGst && params.gstRate > 0) {
    gstAmount = roundMoney((taxableAmount * params.gstRate) / 100);
  }

  const lineTotal = roundMoney(taxableAmount + gstAmount);

  return { baseAmount, discountAmount, taxableAmount, gstAmount, lineTotal };
}

/**
 * Summary rows for a saved bill: subtotal − discount (+ GST + other) = preRound,
 * preRound + roundOff = totalAmount.
 *
 * `billDiscount` is not enough on its own: billing screens store either the
 * overall discount only or the sum of line discounts, so it is derived from the totals.
 */
export function billBreakdown(bill: any) {
  const n = (v: unknown) => Number(v) || 0;
  const roundOff = n(bill.roundOff);
  const preRound = subMoney(n(bill.totalAmount), roundOff);
  const gst = n(bill.gstAmount);
  const billDiscount = n(bill.billDiscount);
  const lineDiscount = (bill.items || []).reduce(
    (sum: number, it: any) =>
      addMoney(
        sum,
        n(it.discountAmount) ||
          calcLineItem({
            quantity: n(it.quantity) || 1,
            unitPrice: n(it.unitPrice),
            discountType: it.discountType || "percentage",
            discountValue: n(it.discountValue) || n(it.discountPercent),
            gstRate: 0,
            applyGst: false,
          }).discountAmount,
      ),
    0,
  );
  const stored = Math.max(billDiscount, lineDiscount);
  const subtotal = roundMoney(n(bill.subtotal) || preRound + stored - gst);
  // Imported bills have GST already inside the line prices.
  const gstInclusive = gst > 0 && Math.abs(subtotal - billDiscount - preRound) < 0.011;
  const discount = gstInclusive
    ? billDiscount
    : roundMoney(Math.max(stored, subtotal + gst - preRound));
  // Anything not stored as its own field (e.g. shipping).
  const other = roundMoney(preRound - subtotal + discount - (gstInclusive ? 0 : gst));

  return { subtotal, discount, other, preRound, roundOff };
}

/**
 * Validate a discount value before accepting it.
 * Returns an error string or null if valid.
 */
export function validateDiscount(
  discountType: "percentage" | "fixed" | "%" | "₹" | undefined,
  discountValue: number,
  baseAmount: number
): string | null {
  if (isNaN(discountValue)) return "Discount must be a number";
  if (discountValue < 0) return "Discount cannot be negative";
  const isPct = discountType === "percentage" || discountType === "%";
  if (isPct && discountValue > 100) {
    return "Percentage discount cannot exceed 100%";
  }
  if (!isPct && discountValue > baseAmount) {
    return `Fixed discount (₹${discountValue}) cannot exceed line amount (₹${baseAmount})`;
  }
  return null;
}

/**
 * Calculate the full bill summary from an array of line items.
 */
export function calcBillSummary(
  lines: Array<{
    quantity: number;
    unitPrice: number;
    discountType?: "percentage" | "fixed" | "%" | "₹" | undefined;
    discountValue?: number | undefined;
    gstRate: number;
    /** Per-line override — when set, wins over the bill-wide `defaultApplyGst` below. */
    applyGst?: boolean | undefined;
  }>,
  defaultApplyGst: boolean
): {
  subtotal: number;        // sum of taxable amounts (post-discount, pre-GST)
  totalGst: number;        // sum of all GST amounts
  exactTotal: number;      // subtotal + totalGst
  roundedTotal: number;    // Math.round(exactTotal)
  roundOff: number;        // roundedTotal - exactTotal
} {
  let subtotal = 0;
  let totalGst = 0;

  for (const line of lines) {
    const calc = calcLineItem({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountType: line.discountType,
      discountValue: line.discountValue,
      gstRate: line.gstRate,
      applyGst: line.applyGst ?? defaultApplyGst,
    });
    subtotal = addMoney(subtotal, calc.taxableAmount);
    totalGst = addMoney(totalGst, calc.gstAmount);
  }

  const exactTotal = addMoney(subtotal, totalGst);
  const roundedTotal = Math.round(exactTotal);
  const roundOff = roundMoney(roundedTotal - exactTotal);

  return { subtotal, totalGst, exactTotal, roundedTotal, roundOff };
}

/**
 * Re-price lines so they add up to `total`, keeping their relative shares
 * (even split when all are unpriced). Unit prices are left unrounded so each
 * line's rounded amount, and therefore the sum, is exact.
 */
export function distributeTotal<T extends { quantity: number; unitPrice: number }>(lines: T[], total: number): T[] {
  const qty = (l: T) => Number(l.quantity) || 1;
  const old = lines.map((l) => qty(l) * (Number(l.unitPrice) || 0));
  const oldSum = old.reduce((a, b) => a + b, 0);
  let left = roundMoney(total);
  return lines.map((l, i) => {
    const share =
      i === lines.length - 1 ? left : Math.min(left, roundMoney(total * (oldSum > 0 ? old[i]! / oldSum : 1 / lines.length)));
    left = subMoney(left, share);
    return { ...l, unitPrice: share / qty(l) };
  });
}

/**
 * Patient-facing bills: merge all injection rows into one row that lists the
 * names and only the combined amount, never per-item prices.
 */
export function groupInjectableRows<
  R extends {
    item: any;
    qty: number;
    unitPrice: number;
    discountAmount: number;
    discPercent: number;
    taxableAmt: number;
    gstRate: number;
    gstAmt: number;
    finalAmt: number;
  },
>(rows: R[]) {
  const injections = rows.filter((r) => r.item.rxSection === "INJECTABLE");
  if (injections.length === 0) return rows.map((r) => ({ ...r, grouped: false }));
  const sum = (pick: (r: R) => number) => injections.reduce((t, r) => addMoney(t, pick(r)), 0);
  const same = (pick: (r: R) => number) => (injections.every((r) => pick(r) === pick(injections[0]!)) ? pick(injections[0]!) : 0);
  const merged = {
    ...injections[0]!,
    item: {
      name: injections.map((r) => r.item.name).join("\n"),
      qtyLines: injections.map((r) => r.qty).join("\n"),
      lineType: "Injections",
    },
    discountAmount: sum((r) => r.discountAmount),
    discPercent: same((r) => r.discPercent),
    taxableAmt: sum((r) => r.taxableAmt),
    gstRate: same((r) => r.gstRate),
    gstAmt: sum((r) => r.gstAmt),
    finalAmt: sum((r) => r.finalAmt),
    grouped: true,
  };
  return rows.flatMap((r) =>
    r === injections[0] ? [merged] : r.item.rxSection === "INJECTABLE" ? [] : [{ ...r, grouped: false }],
  );
}

/** The bill-level part of a saved `billDiscount` (which also includes line discounts). */
export function savedOverallDiscount(bill: any): number {
  const lineDiscount = (bill?.items || []).reduce(
    (sum: number, it: any) =>
      addMoney(
        sum,
        calcLineItem({
          quantity: Number(it.quantity) || 1,
          unitPrice: Number(it.unitPrice) || 0,
          discountType: it.discountType || "percentage",
          discountValue: Number(it.discountValue ?? it.discountPercent) || 0,
          gstRate: 0,
          applyGst: false,
        }).discountAmount,
      ),
    0,
  );
  return Math.max(0, subMoney(Number(bill?.billDiscount) || 0, lineDiscount));
}

/**
 * One discount for a group of lines: a percentage applies to each line; a ₹ amount
 * is split by line value (capped at the group's value).
 */
export function discountGroup<T extends { quantity: number; unitPrice: number }>(
  lines: T[],
  value: number,
  type: "percentage" | "fixed",
) {
  const bases = lines.map((l) => mulMoney(Number(l.quantity) || 1, Number(l.unitPrice) || 0));
  const max = type === "percentage" ? 100 : bases.reduce(addMoney, 0);
  const capped = Math.min(max, Math.max(0, value || 0));
  const shares =
    type === "fixed"
      ? distributeTotal(bases.map((b) => ({ quantity: 1, unitPrice: b })), capped).map((s) => s.unitPrice)
      : bases.map(() => capped);
  return lines.map((l, i) => ({
    ...l,
    discountType: type,
    discountValue: shares[i]!,
    discountPercent: type === "percentage" ? capped : 0,
  }));
}

/** Injection quantities: whole or half only (0.5, 1, 1.5 …). */
export function isHalfStep(qty: number): boolean {
  return qty > 0 && Number.isInteger(qty * 2);
}

export interface CashEntry {
  direction: "IN" | "OUT";
  mode: string;
  amount: number;
  label: string;
}

/** Day-end tally: money in by mode, and the cash that left the drawer. Credit ("Account Due") is not money. */
export function tallyDayCash(entries: CashEntry[]) {
  const totals = { cash: 0, upi: 0, card: 0, other: 0, totalIn: 0, cashOut: 0 };
  const paidOut: { label: string; amount: number }[] = [];
  for (const e of entries) {
    const mode = String(e.mode || "").toUpperCase();
    const amount = Number(e.amount) || 0;
    if (!amount || mode === "ACCOUNT DUE") continue;
    if (e.direction === "OUT") {
      if (mode !== "CASH") continue;
      totals.cashOut = addMoney(totals.cashOut, amount);
      paidOut.push({ label: e.label, amount });
      continue;
    }
    const key = mode === "CASH" ? "cash" : mode === "UPI" || mode === "WALLET" ? "upi" : mode === "CARD" ? "card" : "other";
    totals[key] = addMoney(totals[key], amount);
    totals.totalIn = addMoney(totals.totalIn, amount);
  }
  return { ...totals, paidOut };
}
