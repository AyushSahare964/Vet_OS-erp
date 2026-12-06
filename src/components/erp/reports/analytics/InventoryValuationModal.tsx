import { useMemo, useState } from "react";
import { Download, Loader2, Package, Layers, Boxes, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { type AnalyticsResponse } from "@/lib/mongodb/serverFns/analytics";
import { inr, Tile, XL, styleHeader, loadExcel, saveWorkbook } from "./reportKit";

type Row = AnalyticsResponse["inventorySales"]["valuationRows"][number];

async function downloadExcel(rows: Row[], categories: { category: string; items: number; value: number }[], total: number) {
  const wb = await loadExcel();
  const NAVY = XL.navy;
  const head = styleHeader;
  const border = XL.border;
  const money = XL.money;
  const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

  // ── Summary sheet ──
  const s = wb.addWorksheet("Summary", { views: [{ showGridLines: false }] });
  s.columns = [{ width: 32 }, { width: 14 }, { width: 22 }, { width: 16 }];
  s.mergeCells("A1:D1");
  s.getCell("A1").value = "Inventory Valuation Report";
  s.getCell("A1").font = { size: 16, bold: true, color: { argb: NAVY } };
  s.mergeCells("A2:D2");
  s.getCell("A2").value = `Generated ${today} · stock valued at cost price`;
  s.getCell("A2").font = { italic: true, color: { argb: "FF64748B" } };
  s.addRow([]);
  const kv: [string, string | number, string?][] = [
    ["Total inventory value", total, money],
    ["Items in stock", rows.length, "#,##0"],
    ["Categories", categories.length, "#,##0"],
    ["Items without a cost price", rows.filter((r) => r.unitCost === 0).length, "#,##0"],
  ];
  kv.forEach(([k, v, fmt]) => {
    const r = s.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).numFmt = fmt!;
    r.getCell(2).alignment = { horizontal: "right" };
    r.getCell(1).border = border;
    r.getCell(2).border = border;
  });
  s.addRow([]);
  s.addRow(["Category", "Items", "Value", "% of total"]);
  head(s, s.rowCount);
  categories.forEach((c) => {
    const r = s.addRow([c.category, c.items, c.value, total > 0 ? c.value / total : 0]);
    r.getCell(3).numFmt = money;
    r.getCell(4).numFmt = "0.0%";
    r.eachCell((cell) => (cell.border = border));
  });
  const tr = s.addRow(["Total", rows.length, total, total > 0 ? 1 : 0]);
  tr.font = { bold: true };
  tr.getCell(3).numFmt = money;
  tr.getCell(4).numFmt = "0.0%";
  tr.eachCell((cell) => {
    cell.border = border;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
  });

  // ── Items sheet ──
  const w = wb.addWorksheet("Items", { views: [{ state: "frozen", ySplit: 1 }] });
  w.columns = [
    { header: "#", key: "n", width: 6 },
    { header: "Item Code", key: "code", width: 14 },
    { header: "Item Name", key: "name", width: 44 },
    { header: "Category", key: "cat", width: 16 },
    { header: "Unit", key: "unit", width: 10 },
    { header: "Stock", key: "stock", width: 12 },
    { header: "Cost / Unit (₹)", key: "cost", width: 16 },
    { header: "Value (₹)", key: "val", width: 18 },
  ];
  head(w, 1);
  rows.forEach((r, i) => {
    const row = w.addRow({ n: i + 1, code: r.itemCode, name: r.name, cat: r.category, unit: r.unit, stock: r.currentStock, cost: r.unitCost, val: r.currentStock * r.unitCost });
    // live formula so edited costs/stock recalculate
    row.getCell("val").value = { formula: `F${row.number}*G${row.number}`, result: r.currentStock * r.unitCost };
    row.getCell("stock").numFmt = "#,##0";
    row.getCell("cost").numFmt = money;
    row.getCell("val").numFmt = money;
    row.eachCell((c) => (c.border = border));
    if (i % 2 === 1) row.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F8FC" } }));
    if (r.unitCost === 0) row.getCell("cost").font = { color: { argb: "FFDC2626" } };
  });
  const last = w.rowCount;
  const t = w.addRow({ name: "TOTAL", stock: { formula: `SUM(F2:F${last})`, result: rows.reduce((a, r) => a + r.currentStock, 0) }, val: { formula: `SUM(H2:H${last})`, result: total } });
  t.font = { bold: true };
  t.getCell("stock").numFmt = "#,##0";
  t.getCell("val").numFmt = money;
  t.eachCell({ includeEmpty: true }, (c) => {
    c.border = border;
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } };
  });
  w.autoFilter = { from: "A1", to: `H${last}` };

  await saveWorkbook(wb, "inventory_valuation");
}

export function InventoryValuationModal({ rows, onClose }: { rows: Row[]; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const total = useMemo(() => rows.reduce((s, r) => s + r.value, 0), [rows]);
  const categories = useMemo(() => {
    const m = new Map<string, { category: string; items: number; value: number }>();
    rows.forEach((r) => {
      const c = m.get(r.category) ?? { category: r.category, items: 0, value: 0 };
      c.items += 1;
      c.value += r.value;
      m.set(r.category, c);
    });
    return [...m.values()].sort((a, b) => b.value - a.value);
  }, [rows]);
  const noCost = rows.filter((r) => r.unitCost === 0).length;

  const exportXlsx = async () => {
    setBusy(true);
    try {
      await downloadExcel(rows, categories, total);
    } catch (e: any) {
      toast.error(e?.message || "Could not create the Excel file");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] w-[96vw] overflow-y-auto p-0 sm:max-w-6xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-border bg-card p-5 pr-14">
          <DialogHeader className="p-0">
            <DialogTitle className="text-base font-bold">Inventory Valuation</DialogTitle>
            <DialogDescription className="text-xs">Current stock valued at cost price, item by item</DialogDescription>
          </DialogHeader>
          <Button size="sm" onClick={exportXlsx} disabled={busy} className="h-9 gap-1.5 text-xs font-semibold">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            Download Excel
          </Button>
        </div>

        <div className="space-y-5 p-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile icon={Package} label="Total value" value={inr(total)} sub="at cost price" />
            <Tile icon={Boxes} label="Items in stock" value={rows.length.toLocaleString("en-IN")} />
            <Tile icon={Layers} label="Categories" value={String(categories.length)} />
            <Tile icon={AlertCircle} label="No cost on record" value={String(noCost)} sub={noCost ? "counted as ₹0" : "all items priced"} />
          </div>

          <div className="rounded-xl border border-border p-4">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Value by category</p>
            <div className="space-y-2.5">
              {categories.map((c) => {
                const pct = total > 0 ? (c.value / total) * 100 : 0;
                return (
                  <div key={c.category} className="grid grid-cols-[130px_1fr_150px] items-center gap-3 text-xs">
                    <span className="truncate font-semibold">{c.category} <span className="font-normal text-muted-foreground">· {c.items}</span></span>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-right font-semibold tabular-nums">{inr(c.value)} <span className="font-normal text-muted-foreground">({pct.toFixed(1)}%)</span></span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2.5">Item code</th>
                  <th className="px-3 py-2.5">Item name</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5 text-right">Stock</th>
                  <th className="px-3 py-2.5 text-right">Cost / unit</th>
                  <th className="px-3 py-2.5 text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.itemCode} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-mono">
                      {r.category === "Medicine" ? (
                        <Link to="/m/$moduleId" params={{ moduleId: "inventory" }} search={{ tab: "catalogue", item: r.itemCode } as never} className="font-semibold text-primary underline-offset-2 hover:underline" title="Open in Inventory">
                          {r.itemCode}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">{r.itemCode}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-medium">{r.name}</td>
                    <td className="px-3 py-2">{r.category}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.currentStock.toLocaleString("en-IN")} {r.unit}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${r.unitCost === 0 ? "text-destructive" : ""}`}>{r.unitCost === 0 ? "Not set" : inr(r.unitCost)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(r.value)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/40 font-bold">
                  <td className="px-3 py-2.5" colSpan={5}>Total</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{inr(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
