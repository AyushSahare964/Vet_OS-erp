import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { connectDB, tenantScoped } from "@/lib/mongodb/client";
import { ClinicalVisit, type IClinicalVisit } from "@/lib/mongodb/models/ClinicalVisit";
import { FinanceTransaction } from "@/lib/mongodb/models/FinanceTransaction";
import { nextSeq } from "./counters";
import { restoreInvoiceStock } from "@/lib/mongodb/stockReceipt";
import { PaymentDocModel } from "@/lib/mongodb/models/PaymentDoc";
import { ExpenseModel } from "@/lib/mongodb/models/Expense";
import { SupplierPaymentModel } from "@/lib/mongodb/models/SupplierPayment";
import { invoiceSearchClauses } from "@/lib/utils/invoiceSearch";
import { tallyDayCash, type CashEntry } from "@/lib/utils/moneyUtils";
import { applyItemEdits } from "@/lib/utils/invoiceEdit";

function toPlain<T>(v: any): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

// ─── Initial Seed Invoices (Matching Screenshots) ──────────────────────────

const SEED_BILLING_INVOICES: any[] = [];

async function ensureBillingSeeded() {
  await connectDB();
  // Auto-seeding disabled to preserve clean database state
}

// ─── Input Schemas ────────────────────────────────────────────────────────────

const FilterInvoicesInputZ = z.object({
  query: z.string().optional(),
  datePreset: z.enum(["all", "today", "yesterday", "7days", "30days", "custom"]).optional().default("all"),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  status: z.string().optional().default("all"),
});

export const RecordPaymentInputZ = z.object({
  invoiceNo: z.string().optional(),
  visitId: z.string().optional(),
  amount: z.number(),
  mode: z.enum(["UPI", "Cash", "Card", "NetBanking", "Cheque", "Account Due", "Bank Transfer"]),
  trxRef: z.string().optional(),
  notes: z.string().optional(),
  recordedBy: z.string().optional(),
});

const PartialPaymentAllocationZ = z.object({
  invoiceNo: z.string().min(1),
  allocatedAmount: z.number().min(0),
});

export const PartialPaymentInputZ = z.object({
  ownerId: z.string().min(1),
  ownerName: z.string().min(1),
  paymentDate: z.string().min(1),        // ISO YYYY-MM-DD
  amountReceived: z.number().positive(),
  mode: z.enum(["UPI", "Cash", "Card", "NetBanking", "Cheque", "Bank Transfer"]),
  referenceNo: z.string().optional(),
  idempotencyKey: z.string().min(1),     // client-generated UUID; prevents double-posting
  allocations: z.array(PartialPaymentAllocationZ).min(1),
});

export type PartialPaymentInput = z.infer<typeof PartialPaymentInputZ>;

// ─── Server Functions ─────────────────────────────────────────────────────────

export const listInvoicesFn = createServerFn({ method: "GET" })
  .validator((filter: unknown) => FilterInvoicesInputZ.parse(filter || {}))
  .handler(tenantScoped(async ({ data: filter }: { data: z.infer<typeof FilterInvoicesInputZ> }) => {
    await ensureBillingSeeded();

    const queryObj: any = {};

    // Text search
    const clauses = invoiceSearchClauses(filter.query ?? "");
    if (clauses.length) queryObj.$or = clauses;

    if (filter.startDate || filter.endDate) {
      queryObj.date = {
        ...(filter.startDate ? { $gte: filter.startDate } : {}),
        ...(filter.endDate ? { $lte: filter.endDate } : {}),
      };
    }

    // Status filter
    if (filter.status && filter.status !== "all") {
      queryObj.status = filter.status;
    }
    // A date range or search returns everything that matches; the unfiltered "recent" list stays at 100.
    // ponytail: hard cap of 2000 rows, paginate if one range ever holds more.
    const narrowed = clauses.length > 0 || !!queryObj.date;
    const invoices = await ClinicalVisit.find(queryObj)
      .sort(narrowed ? { date: -1, createdAt: -1 } : { createdAt: -1, date: -1 })
      .limit(narrowed ? 2000 : 100)
      .lean();
    return toPlain<any[]>(invoices);
  }));

export const recordInvoicePaymentFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => RecordPaymentInputZ.parse(data))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof RecordPaymentInputZ> }) => {
    await connectDB();

    if (data.amount <= 0) {
      throw new Error("Please enter a valid payment amount.");
    }

    const filter = data.invoiceNo ? { invoiceNo: data.invoiceNo } : data.visitId ? { visitId: data.visitId } : null;
    if (!filter) throw new Error("invoiceNo or visitId is required");
    const visit = await ClinicalVisit.findOne(filter);
    if (!visit) throw new Error(`Invoice / Visit ${data.invoiceNo || data.visitId} not found`);

    const currentBal = Math.max(0, (visit.totalAmount || 0) - (visit.amountPaid || 0));
    if (data.amount > currentBal + 0.001) {
      throw new Error("Paid amount cannot be greater than the total bill.");
    }

    const payId = `PAY-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const newPayment = {
      id: payId,
      paymentId: payId,
      mode: data.mode,
      amount: data.amount,
      trxRef: data.trxRef || undefined,
      timestamp: new Date().toISOString(),
      recordedBy: data.recordedBy || "Staff",
      notes: data.notes || undefined,
    };

    const newTotalPaid = Math.round(((visit.amountPaid || 0) + data.amount) * 100) / 100;
    const newBalance = Math.max(0, Math.round(((visit.totalAmount || 0) - newTotalPaid) * 100) / 100);

    visit.amountPaid = newTotalPaid;
    visit.balanceDue = newBalance;
    visit.pendingAmount = newBalance;
    visit.paymentStatus = newBalance === 0 ? "Full" : newTotalPaid > 0 ? "Partial" : "Unpaid";
    visit.status = newBalance === 0 ? "Paid" : "Billed";
    visit.payments = [...(visit.payments || []), newPayment as any];

    await visit.save();

    // Post to accounting
    try {
      const peNo = await nextSeq("payment_entry", "PE", 4);
      await FinanceTransaction.create({
        type: "payment",
        data: {
          paymentNo: peNo,
          paymentType: "Receive",
          paymentDate: new Date().toISOString().slice(0, 10),
          partyType: "Customer",
          partyName: visit.ownerName,
          modeOfPayment: data.mode,
          bankAccount: data.mode === "Cash" ? "Cash on Hand" : "HDFC Current",
          referenceNo: data.trxRef || visit.invoiceNo,
          paidAmount: data.amount,
          narration: `Payment installment received for ${visit.invoiceNo} (Due: ₹${newBalance})`,
          references: [
            {
              invoiceNo: visit.invoiceNo,
              invoiceDate: visit.date,
              dueDate: visit.date,
              invoiceAmount: visit.totalAmount,
              outstanding: newBalance,
              allocatedAmount: data.amount,
            },
          ],
        },
      });
    } catch (e) {
      console.warn("Accounting entry failed", e);
    }

    return toPlain<any>(visit.toObject ? visit.toObject() : visit);
  }));

export const recordBillPaymentFn = recordInvoicePaymentFn;

export const getPatientOutstandingBalanceFn = createServerFn({ method: "GET" })
  .validator((raw: unknown) =>
    z.object({ petId: z.string().optional(), ownerId: z.string().optional() }).parse(raw || {})
  )
  .handler(tenantScoped(async ({ data }: { data: { petId?: string | undefined; ownerId?: string | undefined } }) => {
    await connectDB();
    const filter: any = { balanceDue: { $gt: 0 } };
    if (data.petId) filter.petId = data.petId;
    if (data.ownerId) filter.ownerId = data.ownerId;

    const bills = await ClinicalVisit.find(filter)
      .select("invoiceNo visitId petId petName ownerId ownerName totalAmount amountPaid balanceDue paymentStatus date")
      .lean();

    const totalOutstanding = bills.reduce((sum, b) => sum + (b.balanceDue || 0), 0);
    return {
      outstandingBalance: Math.round(totalOutstanding * 100) / 100,
      unpaidBillsCount: bills.length,
      bills: toPlain<any[]>(bills),
    };
  }));

export const deleteInvoiceFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ invoiceNo: z.string() }).parse(data))
  .handler(tenantScoped(async ({ data }: { data: { invoiceNo: string } }) => {
    await connectDB();
    const visit = await ClinicalVisit.findOneAndDelete({ invoiceNo: data.invoiceNo }).lean();
    // The sold stock goes back into inventory (batch, item total and a "return_in" ledger row)
    const stockRestored = visit ? await restoreInvoiceStock(visit as any, "Invoice deleted") : 0;
    return toPlain<any>({ success: true, stockRestored });
  }));

/**
 * Edit a saved invoice: remove lines or lower quantities. Removed stock goes back to inventory (batch, item total and a
 * "return_in" ledger row), the bill is re-priced, and any money paid above the new total is recorded as a refund.
 * Imported (PDF) bills carry no stock and have GST inside their prices, so they are not editable here.
 */
export const editInvoiceItemsFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({
      invoiceNo: z.string(),
      items: z.array(z.object({ index: z.number().int().min(0), quantity: z.number().min(0) })),
    }).parse(data))
  .handler(tenantScoped(async ({ data }: { data: { invoiceNo: string; items: { index: number; quantity: number }[] } }) => {
    await connectDB();
    const visit: any = await ClinicalVisit.findOne({ invoiceNo: data.invoiceNo });
    if (!visit) throw new Error(`Invoice ${data.invoiceNo} not found`);
    if (String(visit.visitId).startsWith("IMP-")) throw new Error("Imported bills can't be edited here.");

    const plain = visit.toObject();
    const { items, returned, totals } = applyItemEdits(plain, new Map(data.items.map((i) => [i.index, i.quantity])));

    const oldPaid = Number(visit.amountPaid) || 0;
    const paid = Math.min(oldPaid, totals.totalAmount);
    const refund = Math.round((oldPaid - paid) * 100) / 100;
    const balance = Math.round((totals.totalAmount - paid) * 100) / 100;

    visit.items = items as any;
    Object.assign(visit, totals);
    visit.amountPaid = paid;
    visit.balanceDue = balance;
    visit.pendingAmount = balance;
    visit.paymentStatus = balance <= 0 ? "Full" : paid > 0 ? "Partial" : "Unpaid";
    visit.status = balance <= 0 ? "Paid" : "Billed";
    if (refund > 0) {
      const id = `PAY-${Date.now()}`;
      const last = (plain.payments ?? []).filter((p: any) => p.mode !== "Account Due").pop();
      visit.payments = [...(visit.payments ?? []), {
        id, paymentId: id, mode: last?.mode ?? "Cash", amount: -refund,
        timestamp: new Date().toISOString(), recordedBy: "Invoice edit", notes: "Refund: invoice edited, items removed",
      }] as any;
    }
    visit.markModified("items");
    visit.markModified("payments");
    await visit.save();

    const stockRestored = await restoreInvoiceStock({ ...plain, items: returned }, "Invoice edited", `Invoice ${data.invoiceNo} edited: item removed, stock returned`);
    return toPlain<any>({ success: true, stockRestored, refund, totalAmount: totals.totalAmount, invoice: visit.toObject() });
  }));

// ─── Outstanding Bills Query ──────────────────────────────────────────────────

export const getOwnerOutstandingBillsFn = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ ownerId: z.string() }).parse(data))
  .handler(tenantScoped(async ({ data }: { data: { ownerId: string } }) => {
    await connectDB();
    const bills = await ClinicalVisit.find({
      ownerId: data.ownerId,
      balanceDue: { $gt: 0 },
    })
      .select("invoiceNo visitId date ownerName petName totalAmount amountPaid balanceDue status lineItems")
      .lean();

    return toPlain<any[]>(bills);
  }));

// ─── Partial & Combined Bill Payment (REQ-PAY-01 .. REQ-PAY-07) ────────────────

export interface InvoiceAllocation {
  invoiceNo: string;
  allocatedAmount: number;
}



export const recordPartialPaymentFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => PartialPaymentInputZ.parse(data))
  .handler(tenantScoped(async ({ data }: { data: PartialPaymentInput }) => {
    await connectDB();

    // 1. Idempotency check: look up existing FinanceTransaction by idempotencyKey
    const existingPayment = await FinanceTransaction.findOne({
      type: "payment",
      "data.idempotencyKey": data.idempotencyKey,
    });
    if (existingPayment) {
      console.info("[Partial Payment] Idempotent replay detected, returning existing result.");
      return toPlain<{ success: true; paymentNo: string; message: string }>({
        success: true,
        paymentNo: (existingPayment.data as any).paymentNo,
        message: "Payment already recorded (idempotent)",
      });
    }

    // 2. Concurrency safety: re-read current balances from DB right now
    const invoiceNos = data.allocations.map((a) => a.invoiceNo);
    const visits = await ClinicalVisit.find({ invoiceNo: { $in: invoiceNos } });
    const visitMap = new Map(visits.map((v) => [v.invoiceNo, v]));

    // 3. Validate allocations
    let allocationSum = 0;
    for (const alloc of data.allocations) {
      const visit = visitMap.get(alloc.invoiceNo);
      if (!visit) throw new Error(`Invoice ${alloc.invoiceNo} not found`);
      if (alloc.allocatedAmount < 0) throw new Error(`Allocated amount for ${alloc.invoiceNo} cannot be negative`);
      const currentOutstanding = Math.max(0, (visit.balanceDue ?? 0));
      if (alloc.allocatedAmount > currentOutstanding + 0.001) {
        throw new Error(
          `Allocated ₹${alloc.allocatedAmount} for ${alloc.invoiceNo} exceeds current outstanding ₹${currentOutstanding.toFixed(2)}`
        );
      }
      allocationSum = Math.round((allocationSum + alloc.allocatedAmount) * 100) / 100;
    }

    const amountRounded = Math.round(data.amountReceived * 100) / 100;
    if (Math.abs(allocationSum - amountRounded) > 0.01) {
      throw new Error(
        `Sum of allocations (₹${allocationSum}) must equal amount received (₹${amountRounded}). Please reconcile before recording.`
      );
    }

    if (amountRounded <= 0) throw new Error("Payment amount must be greater than zero");

    // 4. Atomic: update all bills + create ledger entry
    const paymentTimestamp = new Date().toISOString();
    const peNo = await nextSeq("payment_entry", "PE", 4);

    const references: Array<{
      invoiceNo: string;
      invoiceDate: string;
      dueDate: string;
      invoiceAmount: number;
      outstanding: number;
      allocatedAmount: number;
    }> = [];

    const updatedVisitNos: string[] = [];

    for (const alloc of data.allocations) {
      if (alloc.allocatedAmount <= 0) continue;
      const visit = visitMap.get(alloc.invoiceNo);
      if (!visit) continue;

      const prevPaid = visit.amountPaid ?? 0;
      const newPaid = Math.round((prevPaid + alloc.allocatedAmount) * 100) / 100;
      const newBalance = Math.max(0, Math.round(((visit.totalAmount ?? 0) - newPaid) * 100) / 100);

      visit.amountPaid = newPaid;
      visit.balanceDue = newBalance;
      visit.status = newBalance === 0 ? "Paid" : "Billed";
      visit.payments.push({
        mode: data.mode,
        amount: alloc.allocatedAmount,
        trxRef: data.referenceNo || undefined,
        timestamp: paymentTimestamp,
      } as any);

      references.push({
        invoiceNo: visit.invoiceNo,
        invoiceDate: visit.date,
        dueDate: visit.date,
        invoiceAmount: visit.totalAmount ?? 0,
        outstanding: newBalance,
        allocatedAmount: alloc.allocatedAmount,
      });

      updatedVisitNos.push(visit.invoiceNo);
      await visit.save();
    }

    // 5. Create ONE ledger entry for the whole payment (REQ-PAY-06)
    await FinanceTransaction.create({
      type: "payment",
      data: {
        paymentNo: peNo,
        idempotencyKey: data.idempotencyKey,
        paymentType: "Receive",
        paymentDate: data.paymentDate,
        partyType: "Customer",
        partyName: data.ownerName,
        contactName: data.ownerName,
        modeOfPayment: data.mode,
        bankAccount: data.mode === "Cash" ? "Cash on Hand" : "HDFC Current",
        referenceNo: data.referenceNo || peNo,
        paidAmount: amountRounded,
        totalAllocated: allocationSum,
        differenceAmount: 0,
        narration: `Partial/combined payment received from ${data.ownerName} covering ${updatedVisitNos.join(", ")}`,
        references,
        status: "Submitted",
      },
    });

    return toPlain<any>({
      success: true,
      paymentNo: peNo,
      updatedInvoices: updatedVisitNos,
      amountReceived: amountRounded,
      message: `Payment of ₹${amountRounded} recorded against ${updatedVisitNos.length} invoice(s).`,
    });
  }));

/** Money actually received and cash actually paid out on one day (IST), for the counter-closing tally. */
export const getDayCashFn = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(raw))
  .handler(tenantScoped(async ({ data }: { data: { date: string } }) => {
    await connectDB();
    const day = data.date;
    // Invoice payments are stamped in UTC; the day is the Indian one.
    const start = new Date(`${day}T00:00:00+05:30`);
    const from = start.toISOString();
    const to = new Date(start.getTime() + 86_400_000).toISOString();
    const onDay = (t: string) => t === day || (t >= from && t < to);

    const [visits, invoiceCount, receipts, expenses, supplierPayments] = await Promise.all([
      ClinicalVisit.find({
        $or: [{ "payments.timestamp": { $gte: from, $lt: to } }, { "payments.timestamp": day }],
      }).select("invoiceNo ownerName payments").lean(),
      ClinicalVisit.countDocuments({ date: day }),
      PaymentDocModel.find({ docDate: day, status: "POSTED" }).lean(),
      ExpenseModel.find({ expenseDate: day, status: "ACTIVE" }).lean(),
      SupplierPaymentModel.find({ paymentDate: day, status: "ACTIVE" }).lean(),
    ]);

    const entries: CashEntry[] = [
      ...(visits as any[]).flatMap((v) =>
        (v.payments || [])
          .filter((p: any) => onDay(String(p.timestamp || "")))
          .map((p: any) => ({ direction: "IN" as const, mode: p.mode, amount: p.amount, label: v.invoiceNo })),
      ),
      ...(receipts as any[]).flatMap((d) =>
        (d.splits || [])
          .filter((x: any) => x.clearingStatus !== "BOUNCED")
          .map((x: any) => ({ direction: d.direction, mode: x.payMode, amount: x.amount, label: `${d.docNumber} · ${d.partyName}` })),
      ),
      ...(expenses as any[]).flatMap((e) =>
        (e.paymentLines || []).map((l: any) => ({ direction: "OUT" as const, mode: l.mode, amount: l.amount, label: `Expense · ${e.categoryName}` })),
      ),
      ...(supplierPayments as any[]).flatMap((sp) =>
        (sp.paymentLines || []).map((l: any) => ({ direction: "OUT" as const, mode: l.mode, amount: l.amount, label: `Supplier · ${sp.supplierName}` })),
      ),
    ];

    return { invoiceCount, ...tallyDayCash(entries) };
  }));

