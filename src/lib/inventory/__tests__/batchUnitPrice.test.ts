import { describe, expect, it } from "vitest";
import { batchUnitPrice } from "../packagingUtils";

const strip10 = { baseUnit: "Tablet", purchaseUnit: "Strip", baseUnitsPerPurchase: 10, hasIntermediateUnit: false };

describe("batchUnitPrice", () => {
  it("divides a batch price that is really the item's pack price", () => {
    expect(batchUnitPrice(250, 250, strip10)).toBe(25);
  });
  it("keeps a genuine per-unit batch price", () => {
    expect(batchUnitPrice(25, 250, strip10)).toBe(25);
  });
  it("leaves single-unit packs alone", () => {
    expect(batchUnitPrice(4.4, 4.4, { ...strip10, baseUnitsPerPurchase: 1 })).toBe(4.4);
  });
});
