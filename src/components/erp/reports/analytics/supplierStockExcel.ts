import type { PurchaseBillRow } from "@/lib/mongodb/serverFns/purchaseBills";
import { XL, styleHeader, loadExcel, saveWorkbook } from "./reportKit";

type Line = {
  date: string; supplier: string; billNo: string; ref: string; item: string; batch: string; expiry: string;
  qty: number; free: number; unit: string; rate: number; mrp: number; disc: number; gst: number; total: number; returned: boolean;
};
type Totals = {
  total: number; paid: number; outstanding: number; returned: number; units: number; gst: number; billCount: number;
  suppliers: { name: string; bills: number; items: Set<string>; units: number; total: number; paid: number; last: string }[];
};

/** Formatted workbook of the supplier-stock screen exactly as filtered: Summary, Bills, Items. */
export async function downloadSupplierExcel(bills: PurchaseBillRow[], lines: Line[], t: Totals, filterLabel: string) {
  const { border, money } = XL;
  const wb = await loadExcel();

  // ── Summary ──
  const s = wb.addWorksheet("Summary", { views: [{ showGridLines: false }] });
  s.columns = [{ width: 32 }, { width: 10 }, { width: 12 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 14 }];
  s.mergeCells("A1:G1");
  s.getCell("A1").value = "Supplier Stock Report";
  s.getCell("A1").font = { size: 16, bold: true, color: { argb: XL.navy } };
  s.mergeCells("A2:G2");
  s.getCell("A2").value = `${filterLabel} · generated ${new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`;
  s.getCell("A2").font = { italic: true, color: { argb: "FF64748B" } };
  s.addRow([]);
  const kv: [string, number, string][] = [
    ["Total purchased", t.total, money],
    ["GST included", t.gst, money],
    ["Paid so far", t.paid, money],
    ["Outstanding to suppliers", t.outstanding, money],
    ["Returned (debit notes)", t.returned, money],
    ["Units received", t.units, "#,##0"],
    ["Bills", t.billCount, "#,##0"],
  ];
  kv.forEach(([k, v, f]) => {
    const r = s.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).numFmt = f;
    r.getCell(2).alignment = { horizontal: "right" };
    r.getCell(1).border = border;
    r.getCell(2).border = border;
  });
  s.getColumn(2).width = 18;
  s.addRow([]);
  s.addRow(["Supplier", "Bills", "Items", "Units", "Purchased", "Paid", "Last bill"]);
  styleHeader(s, s.rowCount);
  t.suppliers.forEach((x) => {
    const r = s.addRow([x.name, x.bills, x.items.size, x.units, x.total, x.paid, x.last]);
    r.getCell(5).numFmt = money;
    r.getCell(6).numFmt = money;
    r.eachCell((c) => (c.border = border));
  });

  // ── Bills ──
  const b = wb.addWorksheet("Bills", { views: [{ state: "frozen", ySplit: 1 }] });
  b.columns = [
    { header: "Date", key: "date", width: 12 }, { header: "Supplier", key: "sup", width: 26 }, { header: "Bill No", key: "no", width: 16 },
    { header: "Ref", key: "ref", width: 16 }, { header: "Type", key: "type", width: 10 }, { header: "Items", key: "items", width: 8 },
    { header: "Taxable (₹)", key: "tax", width: 15 }, { header: "GST (₹)", key: "gst", width: 13 }, { header: "Total (₹)", key: "total", width: 15 },
    { header: "Paid (₹)", key: "paid", width: 15 }, { header: "Balance (₹)", key: "bal", width: 15 }, { header: "Status", key: "status", width: 10 }, { header: "Due", key: "due", width: 12 },
  ];
  styleHeader(b, 1);
  bills.forEach((x, i) => {
    const row = b.addRow({
      date: x.billDate, sup: x.supplierName, no: x.billNumber, ref: x.internalRef, type: x.docType === "DEBIT_NOTE" ? "Return" : "Purchase",
      items: x.items.length, tax: x.taxableTotal, gst: x.cgstTotal + x.sgstTotal + x.igstTotal, total: x.grandTotal, paid: x.amountPaid, status: x.status, due: x.dueDate || "",
    });
    row.getCell("bal").value = { formula: `I${row.number}-J${row.number}`, result: x.grandTotal - x.amountPaid };
    (["tax", "gst", "total", "paid", "bal"] as const).forEach((k) => (row.getCell(k).numFmt = money));
    row.eachCell((c) => (c.border = border));
    if (i % 2) row.eachCell((c) => (c.fill = XL.fill(XL.band)));
  });
  b.autoFilter = { from: "A1", to: `M${Math.max(2, b.rowCount)}` };

  // ── Items ──
  const w = wb.addWorksheet("Items", { views: [{ state: "frozen", ySplit: 1 }] });
  w.columns = [
    { header: "Received", key: "date", width: 12 }, { header: "Supplier", key: "sup", width: 24 }, { header: "Bill No", key: "no", width: 15 },
    { header: "Item", key: "item", width: 34 }, { header: "Batch", key: "batch", width: 14 }, { header: "Expiry", key: "exp", width: 12 },
    { header: "Qty", key: "qty", width: 9 }, { header: "Free", key: "free", width: 8 }, { header: "Unit", key: "unit", width: 9 },
    { header: "Rate (₹)", key: "rate", width: 13 }, { header: "MRP (₹)", key: "mrp", width: 13 }, { header: "Disc %", key: "disc", width: 9 },
    { header: "GST %", key: "gst", width: 9 }, { header: "Total (₹)", key: "total", width: 15 }, { header: "Type", key: "type", width: 10 },
  ];
  styleHeader(w, 1);
  lines.forEach((l, i) => {
    const row = w.addRow({
      date: l.date, sup: l.supplier, no: l.billNo, item: l.item, batch: l.batch, exp: l.expiry, qty: l.qty, free: l.free, unit: l.unit,
      rate: l.rate, mrp: l.mrp, disc: l.disc, gst: l.gst, total: l.total, type: l.returned ? "Return" : "Purchase",
    });
    (["rate", "mrp", "total"] as const).forEach((k) => (row.getCell(k).numFmt = money));
    row.eachCell((c) => (c.border = border));
    if (i % 2) row.eachCell((c) => (c.fill = XL.fill(XL.band)));
  });
  w.autoFilter = { from: "A1", to: `O${Math.max(2, w.rowCount)}` };

  await saveWorkbook(wb, "supplier_stock");
}
