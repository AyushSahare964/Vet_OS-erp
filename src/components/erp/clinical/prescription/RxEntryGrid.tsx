import { useState, type ReactNode } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CatalogueSearch } from "./CatalogueSearch";
import {
  STANDARD_FREQUENCIES,
  STANDARD_MEAL_TIMINGS,
  STANDARD_MED_UNITS,
  STANDARD_ROUTES,
  buildPrescriptionDirection,
  computePrescriptionQty,
  type InventoryItemLine,
} from "./InventoryItemSection";
import { convertToBase, hierarchyOf, unitsOf, isWholePackLiquid, sellingUnitOf, priceForUnit } from "@/lib/inventory/packagingUtils";

export type RxKey = "IMMEDIATE_MED" | "PRESCRIBED_MED" | "INJECTABLE" | "CONSUMABLE";
export interface RxTab {
  key: RxKey;
  title: string;
  type: "medicine" | "injection" | "consumable";
  icon: ReactNode;
}

// One shared column template so the entry rows and the added-items table line up like a sheet.
const COLS = "grid grid-cols-[minmax(170px,2.4fr)_62px_96px_84px_140px_62px_104px_62px_84px_84px_34px] items-center gap-1.5";
const HEAD = ["Item", "Dose", "Unit", "Route", "Frequency", "Days", "Timing", "Qty", "Price ₹", "Amount ₹", ""];
const CONSUMABLE_UNITS = ["Piece", "Pack", "Box", "Pair", "Roll", "Set"];
const fld = "h-7 w-full rounded-md border border-input bg-background px-1.5 text-xs outline-none focus:border-primary disabled:opacity-40";

const fldBig = "h-8 w-full rounded-md border border-input bg-muted/30 px-2 text-xs outline-none focus:border-primary";
const ACCENT: Record<RxKey, string> = {
  IMMEDIATE_MED: "border-l-emerald-500 [&_.rx-ico]:bg-emerald-50",
  PRESCRIBED_MED: "border-l-blue-500 [&_.rx-ico]:bg-blue-50",
  INJECTABLE: "border-l-purple-500 [&_.rx-ico]:bg-purple-50",
  CONSUMABLE: "border-l-amber-500 [&_.rx-ico]:bg-amber-50",
};
const rid = () => `rx_${Math.random().toString(36).slice(2, 9)}`;

const isWhole = (l: InventoryItemLine) => l.unit !== "ml" && isWholePackLiquid(l.packagingHierarchy);

/** Applies one edit and keeps qty / direction / price consistent for the section. */
function patch(section: RxKey, line: InventoryItemLine, field: keyof InventoryItemLine, value: any): InventoryItemLine {
  const u: InventoryItemLine = { ...line, [field]: value };
  const hier = u.packagingHierarchy;
  if (field === "unit") {
    u.dispensingUnit = value;
    if (hier && u.baseSalePrice) u.unitPrice = priceForUnit({ defaultSalePrice: u.baseSalePrice }, value, hier);
  }
  const toBase = (q: number) => (hier ? convertToBase(q, u.unit, hier) : q);
  if (section === "PRESCRIBED_MED") {
    if (["dose", "frequency", "duration", "unit"].includes(field as string) && u.dose && u.frequency && u.duration) {
      const { baseQty, displayQty } = computePrescriptionQty(u.dose, u.frequency, u.duration, hier ? { dispensingUnit: u.unit, hierarchy: hier } : undefined);
      u.quantity = displayQty;
      u.quantityBase = baseQty;
    } else if (field === "quantity") u.quantityBase = toBase(Number(value) || 1);
    u.dosageInstructions = buildPrescriptionDirection(u);
  } else if (isWhole(u)) {
    // bottle: the ml dose is only a note, the quantity is the number of bottles
    if (field === "quantity" || field === "unit") u.quantityBase = toBase(Number(u.quantity) || 1);
  } else if (field === "dose" || field === "unit") {
    // Clinic-given items: the dose is the quantity used
    const d = Number(u.dose) > 0 ? Number(u.dose) : 1;
    u.quantity = d;
    u.quantityBase = toBase(d);
  }
  return u;
}

function makeLine(section: RxKey, raw: any, type: RxTab["type"], outside: boolean): InventoryItemLine {
  const price = outside ? 0 : raw.defaultSalePrice || raw.mrp || 0;
  const defUnit = raw.unit || (type === "consumable" ? "Piece" : type === "injection" ? "Vial" : "Tablet");
  const hier = hierarchyOf({ ...raw, unit: defUnit });
  const unit = sellingUnitOf(raw, hier);
  const base: InventoryItemLine = {
    id: rid(),
    itemCode: outside ? undefined : raw.itemCode,
    name: raw.name,
    medicineName: raw.name,
    brand: raw.brand,
    genericName: raw.genericName,
    strength: raw.medicineDetails?.strength,
    category: raw.category || raw.subGroup,
    dose: 1,
    quantity: 1,
    quantityBase: convertToBase(1, unit, hier),
    unit,
    dispensingUnit: unit,
    packagingHierarchy: hier,
    baseSalePrice: price,
    unitPrice: priceForUnit({ defaultSalePrice: price }, unit, hier),
    discountPercent: 0,
    route: section === "INJECTABLE" ? "SC" : "Oral",
    availableStock: raw.currentStock,
    gstRate: raw.gstRate ?? (type === "consumable" ? 18 : 12),
  };
  // Only what the entry card shows is filled in; frequency, days and timing stay empty
  if (section === "IMMEDIATE_MED") return { ...base, dosageInstructions: "Administered at clinic" };
  if (section === "INJECTABLE") return { ...base, dosageInstructions: "Administered in clinic" };
  // Home prescription: staff pick route, frequency and timing themselves
  if (section === "PRESCRIBED_MED") return { ...base, frequency: "", duration: "1 day", timing: "", route: "", quantityBase: convertToBase(1, unit, hier) };
  return { ...base, route: "" };
}

const blankLine = (section: RxKey): InventoryItemLine => ({
  id: "blank", name: "", dose: 1, quantity: 1, unit: section === "CONSUMABLE" ? "Piece" : "Tablet", unitPrice: 0, route: section === "INJECTABLE" ? "SC" : "Oral",
  ...(section === "PRESCRIBED_MED" ? { frequency: "", duration: "1 day", timing: "", route: "" } : {}),
});

/** A home medicine needs its directions (and a quantity, if billed) before it can be added. */
const ready = (k: RxKey, l: InventoryItemLine) =>
  k !== "PRESCRIBED_MED" || Boolean(Number(l.dose) > 0 && l.frequency && l.duration && (!l.itemCode || l.quantity > 0));

const days = (d?: string) => parseFloat(String(d ?? "").match(/\d+(\.\d+)?/)?.[0] ?? "") || "";

/** Editable cells for one line. Table mode: sheet columns. Entry mode (`entry`): labelled fields like the invoice input row. */
function Cells({ section, line, onEdit, onEnter, entry }: { section: RxKey; line: InventoryItemLine; onEdit: (f: keyof InventoryItemLine, v: any) => void; onEnter?: () => void; entry?: boolean }) {
  const rx = section === "PRESCRIBED_MED";
  const imm = section === "IMMEDIATE_MED";
  // A linked item offers only its own units; typed-in / blank lines get the standard list
  const units = line.itemCode && line.packagingHierarchy
    ? isWhole(line) ? [line.unit] : unitsOf(line.packagingHierarchy)
    : section === "CONSUMABLE" ? CONSUMABLE_UNITS : STANDARD_MED_UNITS;
  const f = entry ? fldBig : fld;
  const key = (e: React.KeyboardEvent) => e.key === "Enter" && onEnter?.();
  const sel = (value: string | undefined, opts: string[], field: keyof InventoryItemLine) => (
    <select className={f} value={value ?? ""} onChange={(e) => onEdit(field, e.target.value)}>
      {field !== "unit" && <option value="">Select</option>}
      {value && !opts.includes(value) && <option>{value}</option>}
      {opts.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
  const num = (value: any, field: keyof InventoryItemLine, cls = "text-center") => (
    <input type="number" min="0" step="any" className={cn(f, cls)} value={value ?? ""} onKeyDown={key} onChange={(e) => onEdit(field, e.target.value === "" ? "" : Number(e.target.value))} />
  );
  const amount = (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) * (1 - (Number(line.discountPercent) || 0) / 100);
  const cells: [string, ReactNode, string][] = [
    ["Dose", num(line.dose, "dose"), "w-20"],
    ["UoM", sel(line.unit, units, "unit"), "w-28"],
    ["Route", sel(line.route, STANDARD_ROUTES, "route"), "w-24"],
    ["Frequency", sel(line.frequency, STANDARD_FREQUENCIES.map((x) => x.value), "frequency"), "w-44"],
    ["Days", <input type="number" min="1" className={cn(f, "text-center")} value={days(line.duration)} onKeyDown={key} onChange={(e) => onEdit("duration", e.target.value ? `${e.target.value} days` : "")} />, "w-20"],
    ["Timing", sel(line.timing, [...STANDARD_MEAL_TIMINGS, "Immediate", "At clinic"], "timing"), "w-32"],
    ["Quantity", !rx && !isWhole(line) ? <span className="block text-center text-xs font-semibold">{line.quantity}</span> : num(line.quantity || "", "quantity"), "w-20"],
    ["Sale Price ₹", rx && !line.itemCode ? <span className="block text-center text-[10px] text-muted-foreground">outside</span> : num(line.unitPrice, "unitPrice", "text-right"), "w-28"],
    ["Amount ₹", <span className={cn("block text-right font-mono font-semibold", entry ? "rounded-md border border-input bg-muted/40 px-2 py-1.5 text-xs" : "text-xs")}>{amount.toFixed(2)}</span>, "w-28"],
  ];
  // Clinic-given items (immediate / injection / consumable): just dose-or-qty, unit, route, price
  const hide = !rx ? ["Frequency", "Days", "Timing", ...(isWhole(line) ? [] : ["Quantity"]), ...(section === "CONSUMABLE" ? ["Route"] : [])] : [];
  if (entry)
    return (
      <>
        {cells.filter(([label, n]) => n && !hide.includes(label)).map(([label0, n, w]) => {
          const label = label0 === "Dose" && isWhole(line) ? "Dose (ml)" : label0 === "Dose" && section !== "IMMEDIATE_MED" && !rx ? "Quantity" : label0;
          return (
          <div key={label} className={cn("space-y-1", w)}>
            <div className="text-[11px] font-medium text-foreground">{label}</div>
            {n}
          </div>
          );
        })}
      </>
    );
  return <>{cells.map(([label, n]) => <div key={label} className="min-w-0">{n ?? <span className="block text-center text-muted-foreground/40">–</span>}</div>)}</>;
}

export function RxEntryGrid({
  tabs,
  rx,
  setRx,
  catalogItems,
}: {
  tabs: RxTab[];
  rx: Record<RxKey, InventoryItemLine[]>;
  setRx: (fn: (r: Record<RxKey, InventoryItemLine[]>) => Record<RxKey, InventoryItemLine[]>) => void;
  catalogItems: any[];
}) {
  const [draft, setDraft] = useState<Partial<Record<RxKey, InventoryItemLine>>>({});
  const [outside, setOutside] = useState(false);
  // What was typed over a picked item's name: the search box reopens with it
  const [seed, setSeed] = useState<Partial<Record<RxKey, string>>>({});
  const setD = (k: RxKey, l: InventoryItemLine | undefined) => setDraft((d) => ({ ...d, [k]: l }));
  const add = (k: RxKey) => {
    const l = draft[k];
    if (!l || !ready(k, l)) return;
    setRx((r) => ({ ...r, [k]: [...r[k], l] }));
    setD(k, undefined);
    setTimeout(() => document.querySelector<HTMLInputElement>(`#rx-${k} input`)?.focus(), 0);
  };
  const edit = (k: RxKey, id: string, f: keyof InventoryItemLine, v: any) =>
    setRx((r) => ({ ...r, [k]: r[k].map((l) => (l.id === id ? patch(k, l, f, v) : l)) }));
  const filled = tabs.filter((t) => rx[t.key].length);

  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-border bg-card">
      <div className="min-w-[1080px] space-y-3 p-3">
        {/* One entry card per section (2x2): pick an item, adjust the defaults, press + */}
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
        {tabs.map((t) => {
          const d = draft[t.key];
          return (
            <div key={t.key} id={`rx-${t.key}`} className={cn("rounded-xl border border-l-4 border-border bg-card p-3 shadow-sm", ACCENT[t.key])}>
              <div className="mb-2 flex items-center gap-2 text-xs font-bold tracking-wide text-foreground">
                <span className="rx-ico grid size-6 place-items-center rounded-md">{t.icon}</span> {t.title}
                {t.key === "PRESCRIBED_MED" && (
                  <label className="ml-2 flex items-center gap-1 text-[10px] font-medium normal-case text-muted-foreground">
                    <input type="checkbox" checked={outside} onChange={(e) => { setOutside(e.target.checked); setD(t.key, undefined); }} /> Outside pharmacy (not billed)
                  </label>
                )}
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-full space-y-1">
                  <div className="text-[11px] font-medium text-foreground">Item Name <span className="text-rose-500">*</span></div>
                  {d ? (
                    <div className="flex items-center gap-1">
                      <input className={cn(fldBig, "font-semibold")} value={d.name} onChange={(e) => {
                        // outside medicines are free text; clinic items are searched again
                        if (!d.itemCode) return setD(t.key, { ...d, name: e.target.value, medicineName: e.target.value });
                        setSeed((s) => ({ ...s, [t.key]: e.target.value }));
                        setD(t.key, undefined);
                      }} />
                      <button type="button" onClick={() => { setSeed((s) => ({ ...s, [t.key]: "" })); setD(t.key, undefined); }} className="text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
                    </div>
                  ) : (
                    <CatalogueSearch
                      type={t.type}
                      placeholder="Type or select item name..."
                      onSelect={(m: any) => { setSeed((s) => ({ ...s, [t.key]: "" })); setD(t.key, makeLine(t.key, m, t.type, outside && t.key === "PRESCRIBED_MED")); }}
                      initialQuery={seed[t.key] ?? ""}
                      catalogItems={catalogItems}
                      autoClearOnSelect={true}
                      allowCustomAdd={t.key === "PRESCRIBED_MED" && outside}
                    />
                  )}
                </div>
                {d ? (
                  <Cells entry section={t.key} line={d} onEdit={(f, v) => setD(t.key, patch(t.key, d, f, v))} onEnter={() => add(t.key)} />
                ) : (
                  <fieldset disabled className="contents opacity-60">
                    <Cells entry section={t.key} line={blankLine(t.key)} onEdit={() => {}} />
                  </fieldset>
                )}
                <button type="button" disabled={!d || !ready(t.key, d)} onClick={() => add(t.key)} className="grid h-8 w-20 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-30" title="Add to list">
                  <Plus className="size-4" />
                </button>
              </div>
            </div>
          );
        })}
        </div>

        {/* Added items, grouped under their section name */}
        {filled.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-border">
        {/* Sheet headings */}
          <div className={cn(COLS, "bg-[#1976d2] px-3 py-2.5 text-[11px] font-extrabold uppercase tracking-wide text-white")}>
            {HEAD.map((h, i) => <span key={i} className={i === 8 || i === 9 ? "text-right" : i > 0 && i < 8 ? "text-center" : ""}>{h}</span>)}
          </div>

            {filled.map((t) => (
              <div key={t.key}>
                <div className={cn("border-b border-l-4 border-border bg-muted/40 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-foreground", ACCENT[t.key])}>
                  {t.title} <span className="font-normal">({rx[t.key].length})</span>
                </div>
                {rx[t.key].map((l) => (
                  <div key={l.id} className={cn(COLS, "border-b border-border/60 px-3 py-1 last:border-b-0 hover:bg-muted/20")}>
                    <span className="truncate text-xs font-semibold" title={l.name}>{l.name}</span>
                    <Cells section={t.key} line={l} onEdit={(f, v) => edit(t.key, l.id, f, v)} />
                    <button type="button" onClick={() => setRx((r) => ({ ...r, [t.key]: r[t.key].filter((x) => x.id !== l.id) }))} className="grid size-7 place-items-center text-muted-foreground hover:text-destructive" title="Remove">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
