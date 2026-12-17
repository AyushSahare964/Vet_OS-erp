import { describe, expect, it } from "vitest";
import { smartSearch } from "@/components/erp/clinical/prescription/CatalogueSearch";

describe("medicine smart search", () => {
  const items = [{ name: "Tab Zhbex" }, { name: "Syrup HB Rise 200ml", brand: "Freossi" }, { name: "HB-Plus" }];
  it("matches words in any order and puts the best names first", () => {
    expect(smartSearch(items, "rise hb").map((i) => i.name)).toEqual(["Syrup HB Rise 200ml"]);
    expect(smartSearch(items, "hb").map((i) => i.name)).toEqual(["HB-Plus", "Syrup HB Rise 200ml", "Tab Zhbex"]);
  });
});
