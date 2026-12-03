import { useState, useEffect } from "react";
import { getDayCashFn } from "@/lib/mongodb/serverFns/billing";
import { printOrSaveDocumentAsPdf } from "@/lib/utils/pdfExport";
import { roundMoney } from "@/lib/utils/moneyUtils";
import {
  X,
  Printer,
  Calendar,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  DollarSign,
  Receipt,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { todayIST, formatDisplayDate } from "@/lib/utils/dateUtils";

interface DailySummaryModalProps {
  open: boolean;
  onClose: () => void;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const EMPTY = { invoiceCount: 0, cash: 0, upi: 0, card: 0, other: 0, totalIn: 0, cashOut: 0, paidOut: [] as { label: string; amount: number }[] };
// ponytail: opening cash is remembered in this browser only; store it on the server if several counters share a drawer.
const openingKey = (date: string) => `vetos_opening_cash_${date}`;

export function DailySummaryModal({ open, onClose }: DailySummaryModalProps) {
  const [selectedDate, setSelectedDate] = useState(todayIST());
  const [countedCash, setCountedCash] = useState<string>("");
  const [opening, setOpening] = useState<string>("");
  const [day, setDay] = useState(EMPTY);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    if (!open || !selectedDate) return;
    let stale = false;
    setState("loading");
    setDay(EMPTY);
    setCountedCash("");
    try {
      setOpening(localStorage.getItem(openingKey(selectedDate)) ?? "");
    } catch {
      setOpening("");
    }
    getDayCashFn({ data: { date: selectedDate } })
      .then((d) => {
        if (stale) return;
        setDay(d);
        setState("ready");
      })
      .catch((err) => {
        console.error("[DailySummary]", err);
        if (!stale) setState("error");
      });
    return () => {
      stale = true;
    };
  }, [open, selectedDate]);

  if (!open) return null;

  const openingCash = Number(opening) || 0;
  const expected = roundMoney(openingCash + day.cash - day.cashOut);
  const cashDiff = countedCash !== "" && state === "ready" ? roundMoney(Number(countedCash) - expected) : null;

  const saveOpening = (value: string) => {
    setOpening(value);
    try {
      localStorage.setItem(openingKey(selectedDate), value);
    } catch {}
  };

  const printRows: [string, string][] = [
    ["Opening cash", rupees(openingCash)],
    ["Cash received", rupees(day.cash)],
    ["Cash paid out", rupees(day.cashOut)],
    ["Expected in drawer", rupees(expected)],
    ["Cash counted", countedCash !== "" ? rupees(Number(countedCash)) : "—"],
    ["Difference", cashDiff !== null ? rupees(cashDiff) : "—"],
    ["UPI / QR", rupees(day.upi)],
    ["Debit / credit card", rupees(day.card)],
    ["Cheque / bank transfer", rupees(day.other)],
    ["Total collected", rupees(day.totalIn)],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in">
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4 bg-muted/20">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Wallet className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Daily Cash Summary &amp; Day-End Tally</h2>
              <p className="text-xs text-muted-foreground">Cash drawer audit and collection breakdown for counter closing</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Date Picker */}
          <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/10 p-3">
            <Calendar className="size-4 text-muted-foreground" />
            <span className="text-xs font-medium text-muted-foreground">Select Day:</span>
            <Input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-8 w-40 text-xs font-semibold"
            />
            <span className="text-xs text-muted-foreground ml-auto">
              {state === "loading"
                ? "Loading…"
                : state === "error"
                ? "Could not load this day. Change the date to retry."
                : `${day.invoiceCount} invoice${day.invoiceCount === 1 ? "" : "s"} dated ${formatDisplayDate(selectedDate)}`}
            </span>
          </div>

          {/* Cash In Hand & Drawer Reconciliation */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Cash In Hand Reconciliation
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg bg-muted/30 p-2.5">
                <label htmlFor="opening-cash" className="text-muted-foreground">Opening Cash (₹)</label>
                <Input
                  id="opening-cash"
                  type="number"
                  min={0}
                  placeholder="Enter"
                  value={opening}
                  onChange={(e) => saveOpening(e.target.value)}
                  className="mt-1 h-7 text-xs font-bold font-mono"
                />
              </div>
              <div className="rounded-lg bg-emerald-500/10 p-2.5">
                <span className="text-emerald-700 dark:text-emerald-400">Cash Received</span>
                <p className="mt-1 text-sm font-bold text-emerald-600">+{rupees(day.cash)}</p>
              </div>
              <div className="rounded-lg bg-rose-500/10 p-2.5">
                <span className="text-rose-700 dark:text-rose-400">Cash Paid Out</span>
                <p className="mt-1 text-sm font-bold text-rose-600">-{rupees(day.cashOut)}</p>
              </div>
              <div className="rounded-lg bg-primary/10 p-2.5">
                <span className="text-primary font-medium">Expected in Drawer</span>
                <p className="mt-1 text-sm font-bold text-primary font-mono">
                  {rupees(expected)}
                </p>
              </div>
            </div>

            {day.paidOut.length > 0 && (
              <ul className="rounded-lg border border-border/60 p-2 text-xs space-y-1">
                {day.paidOut.map((p, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="truncate text-muted-foreground">{p.label}</span>
                    <span className="font-mono">{rupees(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Physical Cash Verification */}
            <div className="mt-3 pt-3 border-t border-border flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <Label htmlFor="counted-cash" className="text-xs font-semibold">
                  Physical Cash Counted (₹)
                </Label>
                <Input
                  id="counted-cash"
                  type="number"
                  placeholder="Enter counted cash in till"
                  value={countedCash}
                  onChange={(e) => setCountedCash(e.target.value)}
                  className="h-8 w-48 text-xs font-bold font-mono"
                />
              </div>

              {cashDiff !== null && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs font-semibold flex items-center gap-1.5 ${
                    cashDiff === 0
                      ? "bg-emerald-500/10 text-emerald-600"
                      : cashDiff > 0
                      ? "bg-blue-500/10 text-blue-600"
                      : "bg-rose-500/10 text-rose-600"
                  }`}
                >
                  {cashDiff === 0 ? (
                    <>
                      <CheckCircle2 className="size-4" /> Perfect Match (0 difference)
                    </>
                  ) : cashDiff > 0 ? (
                    <>
                      <AlertCircle className="size-4" /> Excess: +₹{cashDiff.toLocaleString("en-IN")}
                    </>
                  ) : (
                    <>
                      <AlertCircle className="size-4" /> Shortage: -₹{Math.abs(cashDiff).toLocaleString("en-IN")}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Mode-wise Collections */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total Inward Collections By Mode
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg border border-border p-2.5">
                <span className="text-muted-foreground">Physical Cash</span>
                <p className="mt-1 text-sm font-bold text-foreground">{rupees(day.cash)}</p>
              </div>
              <div className="rounded-lg border border-border p-2.5">
                <span className="text-muted-foreground">UPI / QR Codes</span>
                <p className="mt-1 text-sm font-bold text-emerald-600">{rupees(day.upi)}</p>
              </div>
              <div className="rounded-lg border border-border p-2.5">
                <span className="text-muted-foreground">Debit / Credit Card</span>
                <p className="mt-1 text-sm font-bold text-blue-600">{rupees(day.card)}</p>
              </div>
              <div className="rounded-lg border border-border p-2.5">
                <span className="text-muted-foreground">Cheque / Bank Transfer</span>
                <p className="mt-1 text-sm font-bold text-purple-600">{rupees(day.other)}</p>
              </div>
            </div>

            <div className="border-t border-border pt-2 flex justify-between text-xs font-semibold">
              <span className="text-muted-foreground">Total Inward Collected:</span>
              <span className="text-foreground font-mono">{rupees(day.totalIn)}</span>
            </div>
          </div>
        </div>

        {/* What gets printed: only the summary, not the screen behind it */}
        <div className="hidden">
          <div id="daily-summary-print">
            <h2 className="text-base font-bold">Daily Cash Summary — {formatDisplayDate(selectedDate)}</h2>
            <table className="w-full text-xs">
              <tbody>
                {[...printRows, ...day.paidOut.map((p): [string, string] => [`Paid out: ${p.label}`, rupees(p.amount)])].map(([label, value], i) => (
                  <tr key={i} className="border-b">
                    <td className="p-1.5">{label}</td>
                    <td className="p-1.5 text-right font-mono">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border px-6 py-4 bg-muted/20">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => printOrSaveDocumentAsPdf("daily-summary-print", `Cash_Summary_${selectedDate}`)}
            disabled={state !== "ready"}
            className="gap-1.5"
          >
            <Printer className="size-4" /> Print Daily Summary
          </Button>
        </div>
      </div>
    </div>
  );
}
