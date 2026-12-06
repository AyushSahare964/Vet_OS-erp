/** Mongo `$or` clauses for the invoice register search: number, customer, phone, pet, doctor, date, month or amount. */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: string | number) => String(n).padStart(2, "0");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function invoiceSearchClauses(raw: string): Record<string, unknown>[] {
  const q = raw.trim();
  if (!q) return [];
  const rx = { $regex: escapeRe(q), $options: "i" };
  const or: Record<string, unknown>[] = [
    "invoiceNo",
    "ownerName",
    "ownerPhone",
    "petName",
    "petId",
    "doctorName",
  ].map((f) => ({ [f]: rx }));

  // As printed on the PDF ("INV/2026-27/13") or typed short: the stored form is "INV/2026-27-0013"
  const no = /^(?:INV\/)?(\d{4}-\d\d)[/-]0*(\d+)$/i.exec(q);
  if (no) or.push({ invoiceNo: { $regex: `${no[1]}-0*${no[2]}(-[A-Z])?$` } });

  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(q);
  if (dmy) or.push({ date: `${dmy[3]}-${pad(dmy[2]!)}-${pad(dmy[1]!)}` });
  if (/^\d{4}-\d\d(-\d\d)?$/.test(q)) or.push({ date: { $regex: `^${q}` } });
  const my = /^(\d{1,2})[/.-](\d{4})$/.exec(q);
  if (my) or.push({ date: { $regex: `^${my[2]}-${pad(my[1]!)}-` } });
  const named = /^(?:(\d{1,2})\s+)?([a-z]{3,9})\s+(\d{4})$/i.exec(q);
  const month = named ? MONTHS.indexOf(named[2]!.slice(0, 3).toLowerCase()) + 1 : 0;
  if (named && month) {
    const ym = `${named[3]}-${pad(month)}`;
    or.push({ date: named[1] ? `${ym}-${pad(named[1])}` : { $regex: `^${ym}-` } });
  }

  const amount = Number(q.replace(/^(₹|rs\.?)\s*/i, "").replace(/,/g, ""));
  // 10-digit input is a phone number, not an amount
  if (Number.isFinite(amount) && amount > 0 && amount < 1e8) or.push({ totalAmount: amount });
  return or;
}
