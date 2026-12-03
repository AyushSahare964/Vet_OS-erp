import { describe, expect, it } from "vitest";
import { parsePackagingSuggestion } from "../packagingSuggest";

const units = ["Box", "Strip", "Tablet"];

describe("parsePackagingSuggestion", () => {
  it("keeps known units and counts, and rejects anything else", () => {
    expect(parsePackagingSuggestion({ purchaseUnit: "box", middleUnit: "strip", baseUnit: "TABLET", perPurchase: 10, basePerMiddle: "10" }, units))
      .toEqual({ purchaseUnit: "Box", middleUnit: "Strip", baseUnit: "Tablet", perPurchase: 10, basePerMiddle: 10 });
    expect(parsePackagingSuggestion({ purchaseUnit: "Box", baseUnit: "Banana" }, units)).toBeNull();
    expect(parsePackagingSuggestion({ purchaseUnit: "Box", baseUnit: "Tablet", middleUnit: "Strip", perPurchase: -5 }, units))
      .toMatchObject({ middleUnit: "", perPurchase: 0 });
  });
});
