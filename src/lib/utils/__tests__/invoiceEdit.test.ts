import { describe, expect, it } from "vitest";
import { applyItemEdits } from "../invoiceEdit";

const visit = {
  billType: "Non-GST", billDiscount: 0,
  items: [
    { name: "Consult", unitPrice: 500, quantity: 1, discountType: "percentage", discountValue: 0 },
    { name: "Cefpet", itemCode: "M1", unitPrice: 5, quantity: 4, discountType: "percentage", discountValue: 0 },
  ],
};

describe("applyItemEdits", () => {
  it("removing a medicine returns it and re-prices the bill", () => {
    const r = applyItemEdits(visit, new Map([[0, 1]]));
    expect(r.returned.map((x) => [x.name, x.quantity])).toEqual([["Cefpet", 4]]);
    expect(r.totals.totalAmount).toBe(500);
    expect(r.items).toHaveLength(1);
  });
  it("lowering a quantity returns only the difference", () => {
    const r = applyItemEdits(visit, new Map([[0, 1], [1, 1]]));
    expect(r.returned.map((x) => [x.name, x.quantity])).toEqual([["Cefpet", 3]]);
    expect(r.totals.totalAmount).toBe(505);
  });
  it("rejects increases, empty bills and no-ops", () => {
    expect(() => applyItemEdits(visit, new Map([[0, 1], [1, 9]]))).toThrow(/reduced/);
    expect(() => applyItemEdits(visit, new Map())).toThrow();
    expect(() => applyItemEdits(visit, new Map([[0, 1], [1, 4]]))).toThrow(/No change/);
  });
});

import { removedQuantities } from "../invoiceEdit";
describe("removedQuantities", () => {
  const old = [{ itemCode: "M1", name: "A", quantity: 3 }, { name: "No code", quantity: 2 }, { itemCode: "M2", name: "B", quantity: 1 }];
  it("returns only what is no longer billed", () => {
    const r = removedQuantities(old, [{ itemCode: "M1", name: "A", quantity: 1 }, { name: "No code", quantity: 2 }]);
    expect(r.map((x) => [x.name, x.quantity])).toEqual([["A", 2], ["B", 1]]);
  });
  it("reversed arguments give what was added (used to deduct only new stock on a re-save)", () => {
    const added = removedQuantities([...old, { itemCode: "M1", name: "A", quantity: 2 }], old);
    expect(added.map((x) => [x.name, x.quantity])).toEqual([["A", 2]]);
  });
  it("nothing removed when the bill only grows", () => {
    expect(removedQuantities(old, [...old, { itemCode: "M3", name: "C", quantity: 5 }])).toEqual([]);
  });
});
