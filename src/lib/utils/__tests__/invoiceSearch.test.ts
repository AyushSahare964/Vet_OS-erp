import { describe, expect, it } from "vitest";
import { invoiceSearchClauses } from "../invoiceSearch";

const has = (q: string, clause: unknown) => expect(invoiceSearchClauses(q)).toContainEqual(clause);

describe("invoiceSearchClauses", () => {
  it("matches the PDF's invoice number against the stored format", () => {
    has("INV/2026-27/13", { invoiceNo: { $regex: "2026-27-0*13(-[A-Z])?$" } });
  });
  it("understands dates and months", () => {
    has("1/4/2026", { date: "2026-04-01" });
    has("04/2026", { date: { $regex: "^2026-04-" } });
    has("April 2026", { date: { $regex: "^2026-04-" } });
    has("15 Apr 2026", { date: "2026-04-15" });
  });
  it("understands amounts", () => {
    has("2,250", { totalAmount: 2250 });
    has("₹2250.00", { totalAmount: 2250 });
  });
  it("escapes regex characters and ignores blank input", () => {
    has("a(b", { ownerName: { $regex: "a\\(b", $options: "i" } });
    expect(invoiceSearchClauses("  ")).toEqual([]);
  });
});
