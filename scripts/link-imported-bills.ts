/**
 * Links imported bills (visitId IMP-*, petId "IMPORTED") to patients that ALREADY exist. Creates nothing.
 * Match = same owner AND same pet name, found in the pet registry or in older bills of a real patient.
 * Only sets petId/ownerId on the imported visit, and only when exactly one patient matches.
 *   npx tsx --env-file=.env scripts/link-imported-bills.ts          # dry run
 *   npx tsx --env-file=.env scripts/link-imported-bills.ts --apply
 */
import mongoose from "mongoose";
import { runWithTenant } from "../src/lib/mongodb/tenantContext";
import { ClinicalVisit } from "../src/lib/mongodb/models/ClinicalVisit";
import { Owner } from "../src/lib/mongodb/models/Owner";
import { Pet } from "../src/lib/mongodb/models/Pet";

const APPLY = process.argv.includes("--apply");
const norm = (s: any) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const digits = (s: any) => String(s ?? "").replace(/\D/g, "").slice(-10);

(async () => {
  await mongoose.connect(process.env["MONGODB_URI"]!);
  await runWithTenant({ tenantId: "tid_legacy_realcare", userId: "bill-link", roleId: "admin" }, async () => {
    const pets: any[] = await Pet.find({}).select("petId name ownerId").lean();
    const owners: any[] = await Owner.find({}).select("ownerId name phone").lean();
    const ownerById = new Map(owners.map((o) => [o.ownerId, o]));
    const petById = new Map(pets.map((p) => [p.petId, p]));
    const all: any[] = await ClinicalVisit.find({}).select("visitId petId petName ownerId ownerName ownerPhone invoiceNo").lean();
    // candidate patients: registry pets + pets seen on non-imported bills
    const cands = new Map<string, { petId: string; ownerId: string }>();
    const add = (petId: string, ownerId: string, petName: string, ownerName: string, phone: string) =>
      cands.set([petId, norm(petName), norm(ownerName), digits(phone)].join("|"), { petId, ownerId });
    for (const p of pets) { const o = ownerById.get(p.ownerId); if (o) add(p.petId, p.ownerId, p.name, o.name, o.phone); }
    for (const v of all) if (!String(v.visitId).startsWith("IMP-") && petById.has(v.petId)) { const p = petById.get(v.petId); add(v.petId, p.ownerId, v.petName, v.ownerName, v.ownerPhone); }
    const list = [...cands.entries()].map(([k, v]) => ({ k: k.split("|"), ...v }));

    const todo = all.filter((v) => String(v.visitId).startsWith("IMP-") && !petById.has(v.petId));
    let linked = 0, ambiguous = 0, none = 0; const ops: any[] = []; const shown: string[] = [];
    for (const v of todo) {
      const hits = list.filter((c) => c.k[1] === norm(v.petName) && (c.k[2] === norm(v.ownerName) || (digits(v.ownerPhone).length === 10 && c.k[3] === digits(v.ownerPhone))));
      const ids = new Set(hits.map((h) => h.petId));
      if (ids.size === 1) { const h = hits[0]!; linked++; ops.push({ updateOne: { filter: { _id: v._id }, update: { $set: { petId: h.petId, ownerId: h.ownerId } } } }); if (shown.length < 8) shown.push(`${v.invoiceNo} ${v.ownerName}/${v.petName} -> ${h.petId}`); }
      else if (ids.size > 1) ambiguous++; else none++;
    }
    console.log({ unlinkedImported: todo.length, wouldLink: linked, ambiguousSkipped: ambiguous, noExistingPatient: none });
    console.log(shown.join("\n"));
    if (APPLY && ops.length) { (await import("node:fs")).writeFileSync(process.argv.find((a) => a.endsWith(".json")) ?? "link-rollback.json", JSON.stringify(ops.map((o) => String(o.updateOne.filter._id)))); const r = await ClinicalVisit.bulkWrite(ops, { timestamps: false } as any); console.log("modified", r.modifiedCount); }
  });
  await mongoose.disconnect();
})();
