import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Phone, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EnquiryDialog, ENQUIRY_MODULE, ENQUIRIES_CHANGED } from "@/components/erp/EnquiryDialog";
import { downloadCsv } from "@/components/erp/accounts/shared";
import { getRowsFn, updateRowFn } from "@/lib/mongodb/serverFns/rows";
import { formatDisplayDate, todayIST } from "@/lib/utils/dateUtils";

const STATUSES = ["Open", "Followed up", "Converted", "Closed"];
const last10 = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-10);
/** Stops Excel running typed text as a formula. */
const safe = (v: unknown) => String(v ?? "").replace(/^([=+\-@])/, "'$1");

export function EnquiryRegister({ owners, ownersLoading, onRegister }: { owners: any[]; ownersLoading: boolean; onRegister: (name: string, phone: string) => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    getRowsFn({ data: { moduleId: ENQUIRY_MODULE } })
      .then((r) => setRows(r ?? []))
      .catch(() => toast.error("Could not load enquiries"))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener(ENQUIRIES_CHANGED, load);
    return () => window.removeEventListener(ENQUIRIES_CHANGED, load);
  }, [load]);

  const update = async (row: any, patch: Record<string, string>) => {
    // Older enquiries have no id, so they are matched on what was typed.
    const match = row.id ? { id: row.id } : { name: row.name, phone: row.phone, date: row.date, notes: row.notes };
    try {
      const res = await updateRowFn({ data: { moduleId: ENQUIRY_MODULE, match, row: { ...row, ...patch } } });
      if (!res.success) throw new Error("Enquiry not found");
      load();
    } catch (e: any) {
      toast.error(e?.message || "Could not update the enquiry");
    }
  };

  const q = query.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (status === "all" || (r.status || "Open") === status) &&
      (!from || r.date >= from) &&
      (!to || r.date <= to) &&
      (!q || [r.name, r.phone, r.email, r.notes, r.remark].some((v) => String(v ?? "").toLowerCase().includes(q))),
  );

  const download = () =>
    downloadCsv(
      `enquiries_${todayIST()}.csv`,
      ["Date", "Name", "Phone", "Email", "What they want", "Status", "Follow-up remark", "Taken by"],
      shown.map((r) => [formatDisplayDate(r.date), r.name, r.phone, r.email, r.notes, r.status || "Open", r.remark, r.takenBy].map(safe)),
    );

  return (
    <div className="erp-card overflow-hidden shadow-xs">
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-card p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, phone, email or request..." className="h-9 pl-9 text-xs" />
        </div>
        <Input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36 text-xs" />
        <Input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36 text-xs" />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-9 w-36 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={download} disabled={!shown.length} className="h-9 gap-1.5 text-xs font-semibold">
          <Download className="size-3.5" /> Download ({shown.length})
        </Button>
        <Button size="sm" onClick={() => setAdding(true)} className="h-9 gap-1.5 text-xs font-bold">
          <Plus className="size-4" /> New Enquiry
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/40 font-semibold text-muted-foreground">
            <tr>
              {["Date", "Name", "Contact", "What they want", "Status", "Follow-up remark", "Client"].map((h) => (
                <th key={h} className="px-4 py-3">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((r, i) => {
              const owner = owners.find((o) => last10(o.phone) === last10(r.phone));
              return (
                <tr key={r.id ?? `${r.date}-${r.phone}-${i}`} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDisplayDate(r.date)}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-foreground">{r.name}</div>
                    {r.takenBy && <div className="text-[10px] text-muted-foreground">Taken by {r.takenBy}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 font-mono text-primary hover:underline">
                      <Phone className="size-3" /> {r.phone}
                    </a>
                    {r.email && <a href={`mailto:${r.email}`} className="block text-muted-foreground hover:underline">{r.email}</a>}
                  </td>
                  <td className="min-w-[220px] max-w-[360px] whitespace-pre-wrap break-words px-4 py-3">{r.notes || "—"}</td>
                  <td className="px-4 py-3">
                    <Select value={r.status || "Open"} onValueChange={(v) => void update(r, { status: v })}>
                      <SelectTrigger className="h-8 w-32 text-xs" aria-label="Enquiry status"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <Input
                      key={r.remark ?? ""}
                      defaultValue={r.remark ?? ""}
                      aria-label="Follow-up remark"
                      placeholder="Add remark"
                      onBlur={(e) => e.target.value.trim() !== (r.remark ?? "") && void update(r, { remark: e.target.value.trim() })}
                      className="h-8 min-w-[160px] text-xs"
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {owner ? (
                      <span className="font-semibold text-emerald-600">{owner.name} ({owner.ownerId})</span>
                    ) : ownersLoading ? (
                      <span className="text-muted-foreground">Checking…</span>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => onRegister(r.name, last10(r.phone))} className="h-7 text-[11px]">
                        Register
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={7} className="py-12 text-center text-muted-foreground">{loading ? "Loading enquiries..." : "No enquiries found"}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <EnquiryDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
