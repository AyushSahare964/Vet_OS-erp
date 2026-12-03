import { describe, expect, it } from "vitest";
import { calcLineItem, discountGroup, distributeTotal, groupInjectableRows, isHalfStep, savedOverallDiscount, tallyDayCash } from "../moneyUtils";

const lineSum = (lines: { quantity: number; unitPrice: number }[]) =>
  lines.reduce((t, l) => t + calcLineItem({ ...l, gstRate: 0, applyGst: false }).lineTotal, 0);

describe("injection total", () => {
  it("re-prices lines to exactly the doctor's total", () => {
    const priced = distributeTotal([{ quantity: 3, unitPrice: 95 }, { quantity: 1, unitPrice: 800 }, { quantity: 1, unitPrice: 65 }], 1000);
    expect(lineSum(priced)).toBeCloseTo(1000, 2);
    expect(lineSum(distributeTotal([{ quantity: 3, unitPrice: 0 }, { quantity: 1, unitPrice: 0 }], 100))).toBeCloseTo(100, 2);
  });

  it("shows one patient-facing row with names and the combined amount", () => {
    const row = (name: string, finalAmt: number, rxSection?: string) => ({
      item: { name, rxSection }, qty: 1, unitPrice: finalAmt, discountAmount: 0, discPercent: 0, taxableAmt: finalAmt, gstRate: 0, gstAmt: 0, finalAmt,
    });
    const out = groupInjectableRows([row("Consult", 750), row("A", 95, "INJECTABLE"), row("B", 0, "INJECTABLE")]);
    expect(out.map((r) => [r.item.name, r.item.qtyLines, r.finalAmt, r.grouped])).toEqual([["Consult", undefined, 750, false], ["A\nB", "1\n1", 95, true]]);
  });
});

describe("savedOverallDiscount", () => {
  it("removes line discounts from the stored billDiscount", () => {
    expect(savedOverallDiscount({ billDiscount: 60, items: [{ quantity: 1, unitPrice: 100, discountPercent: 10 }] })).toBe(50);
    expect(savedOverallDiscount({})).toBe(0);
  });
});

describe("discountGroup", () => {
  const lines = [{ quantity: 1, unitPrice: 96.97 }, { quantity: 1, unitPrice: 103.03 }];
  const totalOff = (value: number, type: "percentage" | "fixed") =>
    discountGroup(lines, value, type).reduce((t, l) => t + calcLineItem({ ...l, gstRate: 0, applyGst: false }).discountAmount, 0);

  it("takes exactly the ₹ amount or percentage off the injection total", () => {
    expect(totalOff(33.33, "fixed")).toBeCloseTo(33.33, 2);
    expect(totalOff(10, "percentage")).toBeCloseTo(20, 2);
    expect(totalOff(999, "fixed")).toBeCloseTo(200, 2);
  });
});

describe("isHalfStep", () => {
  it("allows only positive whole or half quantities", () => {
    expect([0.5, 1, 1.5, 2.5, 10].every(isHalfStep)).toBe(true);
    expect([0, -0.5, 0.25, 0.3, 1.2, NaN].some(isHalfStep)).toBe(false);
  });
});

describe("tallyDayCash", () => {
  it("splits money in by mode and counts only cash as paid out", () => {
    const e = (direction: "IN" | "OUT", mode: string, amount: number) => ({ direction, mode, amount, label: mode });
    const t = tallyDayCash([e("IN", "Cash", 500), e("IN", "UPI", 200), e("IN", "Account Due", 900), e("OUT", "CASH", 120), e("OUT", "UPI", 50)]);
    expect([t.cash, t.upi, t.totalIn, t.cashOut, t.paidOut.length]).toEqual([500, 200, 700, 120, 1]);
  });
});
