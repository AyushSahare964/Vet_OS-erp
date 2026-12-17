import { describe, expect, it } from "vitest";
import { hierarchyOf, priceForUnit } from "@/lib/inventory/packagingUtils";

describe("unit price from the purchase-unit price", () => {
  it("derives strip and tablet prices from the box price", () => {
    const item = { name: "Melonex (10*10)", unit: "Tablet", defaultSalePrice: 1300 };
    const h = hierarchyOf(item);
    expect(priceForUnit(item, "Box", h)).toBe(1300);
    expect(priceForUnit(item, "Strip", h)).toBe(130);
    expect(priceForUnit(item, "Tablet", h)).toBe(13);
  });
  it("leaves a single-unit item's price alone", () => {
    const item = { name: "x", unit: "Tablet", mrp: 37 };
    expect(priceForUnit(item, "Tablet", hierarchyOf(item))).toBe(37);
  });
});
