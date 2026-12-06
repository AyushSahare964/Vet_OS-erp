import { useMemo, useState } from "react";
import { Download, Loader2, Receipt, Wallet, AlertCircle, FileText, Search } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AnalyticsResponse } from "@/lib/mongodb/serverFns/analytics";
import { inr, Tile, XL, styleHeader, loadExcel, saveWorkbook } from "./reportKit";

type Row = AnalyticsResponse["billingRevenue"]["billedRows"][number];
const STATUSES = ["Paid", "Partial", "Unpaid"] as const;
const TONE: Record<Row["status"], string> = {
  Paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Partial: "bg-amber-50 text-amber-700 border-amber-200",
  Unpaid: "bg-red-50 text-red-700 border-red-200",
};
const SHOW_MAX = 300;
const monthLabel = (ym: string) => (ym ? new Date(`${ym}-01`).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "No date");

function summarise(rows: Row[]) {
  const sum = (f: (r: Row) => number) => rows.reduce((t, r) => t + f(r), 0);
  const group = (key: (r: Row) => string) => {
    const m = new Map<string, { key: string; count: number; billed: number; paid: number }>();
    rows.forEach((r) => {
      const k = key(r);
      const e = m.get(k) ?? { key: k, count: 0, billed: 0, paid: 0 };
      e.count += 1;
      e.billed += r.billed;
      e.paid += r.paid;
      m.set(k, e);
    });
    return [...m.values()];
  };
  return {
    billed: sum((r) => r.billed),
    paid: sum((r) => r.paid),
    balance: sum((r) => r.balance),
    byStatus: STATUSES.map((s) => group((r) => r.status).find((g) => g.key === s) ?? { key: s, count: 0, billed: 0, paid: 0 }),
    byMonth: group((r) => r.date.slice(0, 7)).sort((a, b) => b.key.localeCompare(a.key)),
  };
}

async function downloadExcel(rows: Row[], title: string) {
  const t = summarise(rows);
  const wb = await loadExcel();
  const { border, money } = XL;

  const s = wb.addWorksheet("Summary", { views: [{ showGridLines: false }] });
  s.columns = [{ width: 30 }, { width: 12 }, { width: 20 }, { width: 20 }];
  s.mergeCells("A1:D1");
  s.getCell("A1").value = `Billing Report: ${title}`;
  s.getCell("A1").font = { size: 16, bold: true, color: { argb: XL.navy } };
  s.mergeCells("A2:D2");
  s.getCell("A2").value = `Generated ${new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })} · ${rows.length} invoices`;
  s.getCell("A2").font = { italic: true, color: { argb: "FF64748B" } };
  s.addRow([]);
  ([["Total billed", t.billed], ["Collected", t.paid], ["Outstanding", t.balance]] as const).forEach(([k, v]) => {
    const r = s.addRow([k, v]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).numFmt = money;
    r.eachCell((c) => (c.border = border));
  });
  const table = (title: string, data: { key: string; count: number; billed: number; paid: number }[], label: (k: string) => string) => {
    s.addRow([]);
    s.addRow([title, "Invoices", "Billed", "Collected"]);
    styleHeader(s, s.rowCount);
    data.forEach((g) => {
      const r = s.addRow([label(g.key), g.count, g.billed, g.paid]);
      r.getCell(3).numFmt = money;
      r.getCell(4).numFmt = money;
      r.eachCell((c) => (c.border = border));
    });
  };
  table("Payment status", t.byStatus, (k) => k);
  table("Month", t.byMonth, monthLabel);

  const w = wb.addWorksheet("Invoices", { views: [{ state: "frozen", ySplit: 1 }] });
  w.columns = [
    { header: "Invoice No", key: "no", width: 18 },
    { header: "Date", key: "date", width: 13 },
    { header: "Client", key: "owner", width: 28 },
    { header: "Patient", key: "pet", width: 22 },
    { header: "Billed (₹)", key: "billed", width: 16 },
    { header: "Collected (₹)", key: "paid", width: 16 },
    { header: "Balance (₹)", key: "bal", width: 16 },
    { header: "Status", key: "status", width: 11 },
  ];
  styleHeader(w, 1);
  rows.forEach((r, i) => {
    const row = w.addRow({ no: r.invoiceNo, date: r.date, owner: r.owner, pet: r.pet, billed: r.billed, paid: r.paid, status: r.status });
    row.getCell("bal").value = { formula: `E${row.number}-F${row.number}`, result: r.billed - r.paid };
    (["billed", "paid", "bal"] as const).forEach((k) => (row.getCell(k).numFmt = money));
    row.getCell("status").alignment = { horizontal: "center" };
    row.eachCell((c) => (c.border = border));
    if (i % 2 === 1) row.eachCell((c) => (c.fill = XL.fill(XL.band)));
  });
  const last = w.rowCount;
  const tot = w.addRow({
    owner: "TOTAL",
    billed: { formula: `SUM(E2:E${last})`, result: t.billed },
    paid: { formula: `SUM(F2:F${last})`, result: t.paid },
    bal: { formula: `SUM(G2:G${last})`, result: t.billed - t.paid },
  });
  tot.font = { bold: true };
  (["billed", "paid", "bal"] as const).forEach((k) => (tot.getCell(k).numFmt = money));
  tot.eachCell({ includeEmpty: true }, (c) => {
    c.border = border;
    c.fill = XL.fill(XL.total);
  });
  w.autoFilter = { from: "A1", to: `H${last}` };
  await saveWorkbook(wb, title.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
}

function Bars({ title, data, label, total }: { title: string; data: { key: string; count: number; billed: number }[]; label: (k: string) => string; total: number }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
      <div className="max-h-52 space-y-2.5 overflow-y-auto pr-1">
        {data.map((g) => {
          const pct = total > 0 ? (g.billed / total) * 100 : 0;
          return (
            <div key={g.key} className="grid grid-cols-[90px_1fr_130px] items-center gap-3 text-xs">
              <span className="truncate font-semibold">{label(g.key)} <span className="font-normal text-muted-foreground">· {g.count}</span></span>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
              <span className="text-right font-semibold tabular-nums">{inr(g.billed)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BilledInvoicesModal({ rows, onClose, title = "Total Billed", description = "Every invoice in the selected period, with what was collected and what is still due" }: { rows: Row[]; onClose: () => void; title?: string; description?: string }) {
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Row["status"] | "all">("all");
  const t = useMemo(() => summarise(rows), [rows]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return rows.filter((r) => (status === "all" || r.status === status) && (!n || `${r.invoiceNo} ${r.owner} ${r.pet}`.toLowerCase().includes(n)));
  }, [rows, q, status]);

  const exportXlsx = async () => {
    setBusy(true);
    try {
      await downloadExcel(rows, title);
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
            <DialogTitle className="text-base font-bold">{title}</DialogTitle>
            <DialogDescription className="text-xs">{description}</DialogDescription>
          </DialogHeader>
          <Button size="sm" onClick={exportXlsx} disabled={busy} className="h-9 gap-1.5 text-xs font-semibold">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            Download Excel
          </Button>
        </div>

        <div className="space-y-5 p-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile icon={Receipt} label="Total billed" value={inr(t.billed)} sub={`${rows.length} invoices`} />
            <Tile icon={Wallet} label="Collected" value={inr(t.paid)} sub={t.billed > 0 ? `${((t.paid / t.billed) * 100).toFixed(1)}% of billed` : undefined} />
            <Tile icon={AlertCircle} label="Outstanding" value={inr(t.balance)} sub={`${(t.byStatus[1]?.count ?? 0) + (t.byStatus[2]?.count ?? 0)} invoices open`} />
            <Tile icon={FileText} label="Average invoice" value={inr(rows.length ? t.billed / rows.length : 0)} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Bars title="By payment status" data={t.byStatus} label={(k) => k} total={t.billed} />
            <Bars title="By month" data={t.byMonth} label={monthLabel} total={t.billed} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search invoice no, client or patient" className="h-9 pl-8 text-xs" />
            </div>
            {(["all", ...STATUSES] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${status === s ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {s === "all" ? "All" : s}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2.5">Invoice</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Client</th>
                  <th className="px-3 py-2.5">Patient</th>
                  <th className="px-3 py-2.5 text-right">Billed</th>
                  <th className="px-3 py-2.5 text-right">Collected</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                  <th className="px-3 py-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.slice(0, SHOW_MAX).map((r) => (
                  <tr key={r.invoiceNo} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-mono font-semibold">{r.invoiceNo}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.date}</td>
                    <td className="px-3 py-2 font-medium">{r.owner}</td>
                    <td className="px-3 py-2">{r.pet}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(r.billed)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{inr(r.paid)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${r.balance > 0 ? "font-semibold text-destructive" : ""}`}>{inr(r.balance)}</td>
                    <td className="px-3 py-2 text-center"><span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${TONE[r.status]}`}>{r.status}</span></td>
                  </tr>
                ))}
                {shown.length === 0 && (
                  <tr><td colSpan={8} className="px-3 py-8 text-center text-muted-foreground">No invoices match.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {shown.length > SHOW_MAX && (
            <p className="text-center text-[11px] text-muted-foreground">Showing the latest {SHOW_MAX} of {shown.length} invoices. Search to narrow down, or download the Excel for all of them.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
