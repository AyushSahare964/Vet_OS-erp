import { addMoney, calcBillSummary, calcLineItem, roundMoney, savedOverallDiscount } from "./moneyUtils";

/**
 * Removes lines / lowers quantities on a saved invoice and re-prices it. `keep` maps a line's index to its new
 * quantity (missing or 0 = removed). Quantities can only go down: more stock needs a new bill.
 * An overall (bill-level) discount is kept as the same share of the total.
 */
export function applyItemEdits(visit: any, keep: Map<number, number>) {
  const old: any[] = visit.items ?? [];
  const isGst = visit.billType === "GST";
  const price = (it: any, qty: number) =>
    calcLineItem({
      quantity: qty,
      unitPrice: Number(it.unitPrice) || 0,
      discountType: it.discountType === "fixed" || it.discountType === "₹" ? "fixed" : "percentage",
      discountValue: Number(it.discountValue ?? it.discountPercent) || 0,
      gstRate: Number(it.gstRate) || 0,
      applyGst: Boolean(it.gstApplicable),
    });
  const spec = (it: any, qty: number) => ({
    quantity: qty, unitPrice: Number(it.unitPrice) || 0,
    discountType: (it.discountType === "fixed" || it.discountType === "₹" ? "fixed" : "percentage") as "fixed" | "percentage",
    discountValue: Number(it.discountValue ?? it.discountPercent) || 0,
    gstRate: Number(it.gstRate) || 0, applyGst: Boolean(it.gstApplicable),
  });

  for (const [i, q] of keep) {
    if (!old[i]) throw new Error("That line is no longer on the invoice. Reopen it and try again.");
    if (q > Number(old[i].quantity)) throw new Error(`${old[i].name}: quantity can only be reduced here. Make a new bill to add more.`);
  }
  const returned = old
    .map((it, i) => ({ ...it, quantity: Number(it.quantity) - (keep.get(i) ?? 0) }))
    .filter((it) => it.quantity > 0);
  const kept = old.map((it, i) => ({ it, qty: keep.get(i) ?? 0 })).filter((x) => x.qty > 0);
  if (!returned.length) throw new Error("No change to save.");
  if (!kept.length) throw new Error("An invoice needs at least one line. Delete the invoice instead.");

  const oldExact = calcBillSummary(old.map((it) => spec(it, Number(it.quantity))), isGst).exactTotal;
  const overallShare = oldExact > 0 ? savedOverallDiscount(visit) / oldExact : 0;

  const items = kept.map(({ it, qty }) => {
    const c = price(it, qty);
    return { ...it, quantity: qty, discountAmount: c.discountAmount, taxableAmount: c.taxableAmount, lineTotal: c.lineTotal };
  });
  const s = calcBillSummary(kept.map(({ it, qty }) => spec(it, qty)), isGst);
  const overall = Math.min(roundMoney(s.exactTotal * overallShare), s.subtotal);
  const exact = roundMoney(s.exactTotal - overall);
  const totalAmount = Math.round(exact);
  const lineDiscount = items.reduce((t, l) => addMoney(t, l.discountAmount), 0);

  return {
    items, returned,
    totals: {
      subtotal: items.reduce((t, l) => addMoney(t, roundMoney(l.quantity * l.unitPrice)), 0),
      billDiscount: addMoney(lineDiscount, overall),
      taxableAmount: roundMoney(s.subtotal - overall),
      gstAmount: s.totalGst,
      roundOff: roundMoney(totalAmount - exact),
      totalAmount,
    },
  };
}

/**
 * Stock to return when a bill is re-saved with fewer units: per item (code, else name), old quantity minus new,
 * where positive. Returns lines shaped like invoice lines so they can go straight to restoreInvoiceStock.
 */
export function removedQuantities(oldItems: any[], newItems: any[]) {
  const key = (it: any) => String(it.itemCode || it.name || "").toLowerCase();
  const left = new Map<string, number>();
  for (const it of newItems) left.set(key(it), (left.get(key(it)) ?? 0) + (Number(it.quantity) || 0));
  const out: any[] = [];
  for (const it of oldItems) {
    const k = key(it);
    if (!k) continue;
    const had = Number(it.quantity) || 0;
    const stillBilled = Math.min(had, left.get(k) ?? 0); // new units are matched against old lines in order
    left.set(k, (left.get(k) ?? 0) - stillBilled);
    if (had - stillBilled > 0) out.push({ ...it, quantity: had - stillBilled });
  }
  return out;
}
