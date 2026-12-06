// Shared bits of the drill-down report popups (tiles, ₹ format, Excel styling and download).
import type { Worksheet } from "exceljs";

export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function Tile({ icon: Icon, label, value, sub }: { icon: React.ElementType; label: string; value: string; sub?: string | undefined }) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-4">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <Icon className="size-3.5" />
        <p className="text-[10px] font-bold uppercase tracking-wider">{label}</p>
      </div>
      <p className="mt-1 text-2xl font-black tracking-tight text-foreground">{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}

export const XL = {
  navy: "FF0F3D6E",
  money: '"₹"#,##0.00',
  band: "FFF5F8FC",
  total: "FFE8EEF7",
  border: (() => {
    const b = { style: "thin" as const, color: { argb: "FFD0D7E2" } };
    return { top: b, left: b, bottom: b, right: b };
  })(),
  fill: (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } }),
};

/** Style row `rowNo` of a sheet as a navy header. */
export function styleHeader(ws: Worksheet, rowNo: number) {
  const r = ws.getRow(rowNo);
  r.height = 22;
  r.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = XL.fill(XL.navy);
    c.alignment = { vertical: "middle", horizontal: "center" };
  });
}

export const loadExcel = async () => new (await import("exceljs")).default.Workbook();

export async function saveWorkbook(wb: Awaited<ReturnType<typeof loadExcel>>, name: string) {
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
