/**
 * Imports historical invoices (JSON from extract-invoice-folder.py) into one clinic. The PDFs are not stored.
 *
 *   npx tsx --env-file=.env scripts/import-invoice-pdfs.ts parsed.json            # dry run, writes nothing
 *   npx tsx --env-file=.env scripts/import-invoice-pdfs.ts parsed.json --apply
 *
 * Adds only: one ClinicalVisit (the register's invoice record) per bill. It never updates or
 * deletes anything, and posts no stock movement, accounting entry, client or pet. Safe to re-run.
 */
import fs from "node:fs";
import mongoose from "mongoose";
import { runWithTenant } from "../src/lib/mongodb/tenantContext";
import { TenantModel } from "../src/lib/mongodb/models/Tenant";
import { ClinicalVisit } from "../src/lib/mongodb/models/ClinicalVisit";
import { Owner } from "../src/lib/mongodb/models/Owner";
import { Pet } from "../src/lib/mongodb/models/Pet";

interface Bill {
  printedNo: string; gstin?: string; date: string; owner: string; phone: string;
  pet: { name: string; species: string; breed: string };
  items: { category: string; name: string; qty: number; price: number; total: number; gst?: number }[];
  totals: Record<string, number>;
}

const [jsonPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const APPLY = process.argv.includes("--apply");
const CLINIC = /real care small animal clinic/i;
const round = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// Same number format as the app (and scripts/import-realcare-bills.ts), so duplicates are recognised.
const appNo = (printed: string) => {
  const [, fy, n] = printed.split("/");
  return `INV/${fy}-${n!.padStart(4, "0")}`;
};
const lineType = (category: string, name: string) =>
  category === "Vaccine" ? "Vaccine"
  : category === "Medicine" || category === "Deworming" ? "Pharmacy"
  : category.startsWith("Product") ? "Food"
  : /consult|consutation|home visit/i.test(name) ? "Consultation"
  : /^(cbc|lft|kft|slide)\b|stool/i.test(name) ? "Diagnostic"
  : "Service";

async function main() {
  if (!jsonPath) throw new Error("Usage: import-invoice-pdfs.ts <parsed.json> [--apply]");
  const bills: Bill[] = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  await mongoose.connect(process.env["MONGODB_URI"]!);
  const tenants = await TenantModel.find({ name: CLINIC }).lean();
  if (tenants.length !== 1) throw new Error(`Expected exactly 1 clinic matching ${CLINIC}, found ${tenants.length}`);
  const { tenantId, name } = tenants[0] as any;
  console.log(`${APPLY ? "APPLY" : "DRY RUN"} -> ${name} (${tenantId}), db ${mongoose.connection.name}, ${bills.length} bills`);

  await runWithTenant({ tenantId, userId: "bill-import", roleId: "admin" }, async () => {
    const count = { imported: 0, duplicate: 0, possible: 0, renumbered: 0 };
    const notes: string[] = [];
    const taken = new Map<string, { date: string; totalAmount: number; ownerName: string }>();
    const existing: any[] = await ClinicalVisit.find({}).select("invoiceNo visitId date totalAmount ownerName ownerPhone").lean();
    for (const v of existing) taken.set(v.invoiceNo, v);

    for (const b of bills) {
      const total = b.totals["TOTAL AMOUNT"]!;
      const base = appNo(b.printedNo);
      const same = (v: { date: string; totalAmount: number; ownerName: string }) =>
        v.date === b.date && Math.abs(v.totalAmount - total) < 0.01 && norm(v.ownerName) === norm(b.owner);

      // The printed number, then -A, -B... for a different bill that was issued the same number.
      let invoiceNo = base;
      let found = false;
      for (let i = 0; taken.has(invoiceNo); i++) {
        if (same(taken.get(invoiceNo)!)) { found = true; break; }
        invoiceNo = `${base}-${String.fromCharCode(65 + i)}`;
      }

      if (found) {
        count.duplicate++;
        continue;
      }
      // Same bill already entered under another number: leave it for a person to decide.
      const twin = existing.find((v) => !String(v.visitId).startsWith("IMP-") && same(v) && v.ownerPhone?.slice(-10) === b.phone);
      if (twin) {
        count.possible++;
        notes.push(`SKIPPED ${b.printedNo} (${b.date}, ${b.owner}, ${total}): looks like existing ${twin.invoiceNo}`);
        continue;
      }
      if (invoiceNo !== base) { count.renumbered++; notes.push(`${b.printedNo} (${b.date}, ${b.owner}, ${total}) stored as ${invoiceNo}: ${base} is a different bill`); }
      if (total <= 0) notes.push(`CHECK ${invoiceNo}: PDF prints a total of ${total} with ${b.totals["AMOUNT PAID"]} paid`);

      // Link to the client and pet when they already exist. Nothing is created for them.
      const owner: any = await Owner.findOne({ phone: b.phone }).lean();
      const pet: any = owner && b.pet.name
        ? await Pet.findOne({ ownerId: owner.ownerId, name: new RegExp(`^${b.pet.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }).lean()
        : null;

      const t = b.totals;
      const lines = round(b.items.reduce((s, i) => s + i.total, 0));
      const discount = round(lines - (t["SUBTOTAL"] ?? lines) + Math.abs(t["DISCOUNT"] ?? 0));
      const gstAmount = t["GST AMOUNT"] ?? 0;
      const roundOff = t["ROUND-OFF"] ?? 0;
      const paid = Math.min(t["AMOUNT PAID"] ?? 0, total); // printed "paid" can include cash before change
      const balance = round(total - paid);
      const ref = invoiceNo.replace(/^INV\//, "");
      const at = new Date(`${b.date}T12:00:00+05:30`); // so old bills don't appear as "recent"

      const visit = new ClinicalVisit({
        // "IMP-" sorts below the app's "V-" / "RX-" ids, so it does not disturb their counters
        visitId: `IMP-${ref}`, prescriptionNo: `IMP-${ref}`, invoiceNo, date: b.date,
        billType: gstAmount > 0 || b.gstin ? "GST" : "Non-GST",
        petId: pet?.petId ?? "IMPORTED", petName: pet?.name ?? (b.pet.name || "Not recorded"),
        species: b.pet.species || "Other", breed: b.pet.breed || "Mixed",
        ownerId: owner?.ownerId ?? "IMPORTED", ownerName: b.owner, ownerPhone: b.phone || "-",
        status: balance <= 0 ? "Paid" : "Billed",
        clinicalNotes: `Imported from PDF invoice ${b.printedNo}.`,
        items: b.items.map((it) => ({
          lineType: lineType(it.category, it.name), name: it.name, quantity: it.qty, unitPrice: it.price,
          gstRate: it.gst ?? 0, gstApplicable: Boolean(it.gst), taxableAmount: it.total, lineTotal: it.total,
        })),
        subtotal: lines, billDiscount: discount, taxableAmount: round(total - roundOff - gstAmount), gstAmount, roundOff,
        totalAmount: total, amountPaid: paid, balanceDue: balance, pendingAmount: balance,
        paymentStatus: balance <= 0 ? "Full" : paid > 0 ? "Partial" : "Unpaid",
        payments: [], // the PDFs do not print a payment mode
        inventoryDeducted: false, accountingPosted: true,
        createdAt: at, updatedAt: at,
      });
      await visit.validate();
      if (APPLY) await visit.save({ timestamps: false });
      taken.set(invoiceNo, { date: b.date, totalAmount: total, ownerName: b.owner });
      count.imported++;
      if (count.imported % 100 === 0) console.log(`  ${count.imported}...`);
    }

    console.log(notes.join("\n"));
    console.log(`\n${APPLY ? "Imported" : "Would import"} ${count.imported} (${count.renumbered} renumbered); already present ${count.duplicate}; possible duplicates skipped ${count.possible}.`);
  });
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
