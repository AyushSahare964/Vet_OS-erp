// Inventory data repair. DRY RUN by default; pass --apply to write.
//  1. Item stock vs active-batch quantity: when ONE batch holds the stock in purchase units (batch qty x pack size
//     == item stock) the batch is rewritten in base units. Anything else is only listed (needs a human).
//  2. PRICE_FIXES: batches whose price is known to be wrong (listed below, with the reason).
import "dotenv/config";
import { MongoClient } from "mongodb";

const APPLY = process.argv.includes("--apply");
const PRICE_FIXES = [
  // Glove Large: one 200-glove batch was priced at the box price (₹100) per glove; the other batch and lastPurchaseRate say ₹4.40.
  { itemCode: "C-0021", from: 100, to: 4.4 },
];

const c = new MongoClient(process.env.MONGODB_URI);
await c.connect();
const db = c.db();
const items = await db.collection("inventory_items").find({}).toArray();
const batches = await db.collection("stock_batches").find({ status: "Active" }).toArray();
const by = new Map();
batches.forEach((b) => (by.get(b.itemCode) ?? by.set(b.itemCode, []).get(b.itemCode)).push(b));

const per = (h) => (h && h.purchaseUnit !== h.baseUnit ? h.baseUnitsPerPurchase || 1 : 1);
const auto = [], manual = [];
for (const it of items) {
  const bs = by.get(it.itemCode) || [];
  if (!bs.length) continue;
  const sum = bs.reduce((s, b) => s + (b.qty || 0), 0);
  const stock = it.currentStock || 0;
  if (Math.abs(sum - stock) < 1e-9) continue;
  const p = per(it.packagingHierarchy);
  if (bs.length === 1 && p > 1 && Math.abs(bs[0].qty * p - stock) < 1e-9) auto.push({ it, b: bs[0], p });
  else manual.push({ it, bs, sum, stock, p });
}

console.log(`\n[1] AUTO-FIX (batch is in ${"purchase"} units, rewrite to base units): ${auto.length}`);
auto.forEach(({ it, b, p }) => console.log(`  ${it.itemCode} ${it.name}: batch qty ${b.qty} -> ${b.qty * p} (item stock ${it.currentStock}, x${p})`));
console.log(`\n[2] NEEDS A HUMAN (item stock and batches disagree, no clean rule): ${manual.length}`);
manual.forEach(({ it, bs, sum, stock, p }) => console.log(`  ${it.itemCode} ${it.name}: item stock ${stock}, batches ${sum} [${bs.map((b) => b.qty).join("+")}], pack x${p}`));
console.log(`\n[3] PRICE FIXES`);
const priceTodo = [];
for (const f of PRICE_FIXES) {
  const hits = (by.get(f.itemCode) || []).filter((b) => b.purchasePricePerUnit === f.from);
  hits.forEach((b) => { priceTodo.push({ b, f }); console.log(`  ${f.itemCode}: batch ${b.batchCode} qty ${b.qty} price ${f.from} -> ${f.to}`); });
  if (!hits.length) console.log(`  ${f.itemCode}: nothing to fix`);
}

if (!APPLY) { console.log("\nDRY RUN - nothing written. Re-run with --apply."); await c.close(); process.exit(0); }
const col = db.collection("stock_batches");
for (const { b, p } of auto) {
  const q = b.qty * p;
  await col.updateOne({ _id: b._id }, { $set: { qty: q, receivedQty: (b.receivedQty || b.qty) * p, acceptedQty: (b.acceptedQty || b.qty) * p, purchasePricePerUnit: b.purchasePricePerUnit / p, totalValue: q * (b.purchasePricePerUnit / p) } });
}
for (const { b, f } of priceTodo) await col.updateOne({ _id: b._id }, { $set: { purchasePricePerUnit: f.to, totalValue: b.qty * f.to } });
console.log(`\nAPPLIED: ${auto.length} batch rewrites, ${priceTodo.length} price fixes.`);
await c.close();
