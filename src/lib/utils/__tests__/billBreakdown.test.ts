import { describe, expect, it } from "vitest";
import { billBreakdown } from "../moneyUtils";

describe("billBreakdown", () => {
  it("adds line and bill discounts, and shows the total before round-off", () => {
    expect(
      billBreakdown({
        subtotal: 1282.81,
        billDiscount: 1,
        roundOff: 0.19,
        totalAmount: 1264,
        items: [{ quantity: 1, unitPrice: 360, discountPercent: 5, discountAmount: 18 }],
      }),
    ).toEqual({ subtotal: 1282.81, discount: 19, other: 0, preRound: 1263.81, roundOff: 0.19 });
  });

  it("does not double count when billDiscount is the line total", () => {
    const items = [{ quantity: 1, unitPrice: 100, discountPercent: 10, discountAmount: 10 }];
    expect(billBreakdown({ subtotal: 100, billDiscount: 10, totalAmount: 90, items }).discount).toBe(10);
  });

  it("treats GST inside imported prices as no discount", () => {
    expect(
      billBreakdown({ subtotal: 108, gstAmount: 5.14, totalAmount: 108 }),
    ).toMatchObject({ discount: 0, other: 0 });
  });
});
