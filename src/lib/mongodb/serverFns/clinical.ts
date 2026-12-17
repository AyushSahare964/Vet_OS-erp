import { clampNegativeStock } from "@/lib/mongodb/stockGuard";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { connectDB, tenantScoped } from "@/lib/mongodb/client";
import { ClinicalVisit, type IClinicalVisit } from "@/lib/mongodb/models/ClinicalVisit";
import { Owner } from "@/lib/mongodb/models/Owner";
import { Pet } from "@/lib/mongodb/models/Pet";
import { StockBatch } from "@/lib/mongodb/models/StockBatch";
import { InventoryItem } from "@/lib/mongodb/models/InventoryItem";
import { FinanceTransaction } from "@/lib/mongodb/models/FinanceTransaction";
import { ErpRow } from "@/lib/mongodb/models/ErpRow";
import { resolveTemp } from "@/lib/clinical/temperature";
import { FoodPurchase } from "@/lib/mongodb/models/FoodPurchase";
import { BillingReminderModel } from "@/lib/mongodb/models/BillingReminder";
import { nextSeq } from "./counters";
import { calculateQuickDate, todayIST } from "@/lib/utils/dateUtils";
import { removedQuantities } from "@/lib/utils/invoiceEdit";
import { restoreInvoiceStock } from "@/lib/mongodb/stockReceipt";
import { calcLineItem, calcBillSummary, roundMoney } from "@/lib/utils/moneyUtils";

function toPlain<T>(v: any): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

async function maxVisitSeq(): Promise<number> {
  const latest = (await ClinicalVisit.findOne({}).sort({ visitId: -1 }).lean()) as { visitId?: string } | null;
  if (!latest?.visitId) return 0;
  const num = parseInt(latest.visitId.replace(/^[^\d]+/, ""), 10);
  return isNaN(num) ? 0 : num;
}

/**
 * Highest invoice number in use ("INV/2026-27-2035" -> 2035). The number is the digits after the last "-":
 * splitting on "/" and parseInt-ing "2026-27-2035" used to give 2026 for every invoice, so the counter was never
 * moved past the existing invoices and a new visit could be handed a number that already exists (E11000 duplicate key).
 */
async function maxInvoiceSeq(): Promise<number> {
  const latest = (await ClinicalVisit.findOne({ invoiceNo: { $regex: /^INV\/2026-27-\d+$/ } })
    .sort({ invoiceNo: -1 })
    .collation({ locale: "en", numericOrdering: true }) // 9999 < 10000, not "9999" > "10000"
    .lean()) as { invoiceNo?: string } | null;
  const m = /-(\d+)$/.exec(latest?.invoiceNo ?? "");
  return m ? parseInt(m[1]!, 10) : 0;
}

async function maxRxSeq(): Promise<number> {
  const latest = (await ClinicalVisit.findOne({}).sort({ prescriptionNo: -1 }).lean()) as { prescriptionNo?: string } | null;
  if (!latest?.prescriptionNo) return 0;
  const num = parseInt(latest.prescriptionNo.replace(/^[^\d]+/, ""), 10);
  return isNaN(num) ? 0 : num;
}

// ─── Input Schemas ────────────────────────────────────────────────────────────

const AdmitPatientInputZ = z.object({
  petId: z.string().optional(),
  petName: z.string().min(1, "Patient name is required"),
  species: z.string().default("Canine"),
  breed: z.string().default("Mix"),
  ownerId: z.string().optional(),
  ownerName: z.string().min(1, "Pet parent name is required"),
  ownerPhone: z.string().min(1, "Contact phone is required"),
  branch: z.string().default("Central Avenue, Nagpur"),
  billType: z.enum(["GST", "Non-GST"]).default("GST"),
  doctorName: z.string().default(""),
  receptionistName: z.string().default("Front Desk"),
  appointmentToken: z.string().optional(),
  allergies: z.array(z.string()).optional(),
  vitals: z.object({
    weightKg: z.number().optional(),
    tempC: z.number().optional(),
    heartRate: z.number().optional(),
    complaint: z.string().optional(),
  }).optional(),
});

const PrescriptionLineZ = z.object({
  id: z.string().optional().nullable(),
  lineType: z.enum(["Vaccine", "Consultation", "Pharmacy", "Procedure", "Diagnostic", "Service", "Food", "Accessory"]),
  itemCode: z.string().optional().nullable(),
  batchNo: z.string().optional().nullable(),
  name: z.string().min(1),
  dosageInstructions: z.string().optional().nullable(),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0),
  discountPercent: z.number().min(0).max(100).default(0),
  // Per-line discount audit fields (REQ-DISC)
  discountType: z.enum(["percentage", "fixed"]).optional().nullable(),
  discountValue: z.number().min(0).optional().nullable(),
  discountAmount: z.number().min(0).optional().nullable(),
  taxableAmount: z.number().min(0).optional().nullable(),
  gstRate: z.number().min(0).max(100).default(0),
  gstApplicable: z.boolean().optional().nullable(),
  lineTotal: z.number().min(0),
  sourceType: z.string().optional().nullable(),
  sourceId: z.string().optional().nullable(),
  rxSection: z.string().optional().nullable(),
});

const SavePrescriptionInputZ = z.object({
  visitId: z.string().min(1),
  prescriptionNo: z.string().optional(),
  date: z.string().optional(),
  petId: z.string().optional(),
  petName: z.string().optional(),
  species: z.string().optional(),
  breed: z.string().optional(),
  ownerId: z.string().optional(),
  ownerName: z.string().optional(),
  ownerPhone: z.string().optional(),
  doctorName: z.string().optional(),
  vitals: z.object({
    weightKg: z.number().optional(),
    tempC: z.number().optional(),
    complaint: z.string().optional(),
    weight: z.number().optional(),
    weightUnit: z.enum(["kg", "lb"]).optional(),
    temp: z.number().optional(),
    tempUnit: z.enum(["°C", "°F"]).optional(),
  }).optional(),
  diagnosis: z.string().optional(),
  clinicalNotes: z.string().optional(),
  nextVisitDate: z.string().optional(),
  nextVaccineDate: z.string().optional(),
  nextDewormingDate: z.string().optional(),
  prescriptionData: z.any().optional(),
  billableItems: z.array(PrescriptionLineZ).optional(),
});

const FinalizeVisitInputZ = z.object({
  /** Invoice date (YYYY-MM-DD); defaults to today. Lets back-dated bills keep their chosen date. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().optional(),
  paymentDueDate: z.string().optional(),
  visitId: z.string().min(1),
  petId: z.string().optional(),
  petName: z.string().optional(),
  species: z.string().optional(),
  breed: z.string().optional(),
  ownerId: z.string().optional(),
  ownerName: z.string().optional(),
  ownerPhone: z.string().optional(),
  branch: z.string().optional(),
  billType: z.enum(["GST", "Non-GST"]).optional().default("GST"),
  doctorName: z.string().optional(),
  appointmentToken: z.string().optional(),
  diagnosis: z.string().optional(),
  clinicalNotes: z.string().optional(),
  nextVisitDate: z.string().optional(),
  nextVaccineDate: z.string().optional(),
  nextDewormingDate: z.string().optional(),
  prescriptionData: z.any().optional(),
  vitals: z.object({
    weightKg: z.number().optional(),
    tempC: z.number().optional(),
    complaint: z.string().optional(),
    weight: z.number().optional(),
    weightUnit: z.enum(["kg", "lb"]).optional(),
    temp: z.number().optional(),
    tempUnit: z.enum(["°C", "°F"]).optional(),
  }).optional(),
  items: z.array(PrescriptionLineZ),
  subtotal: z.number(),
  billDiscount: z.number().default(0),
  taxableAmount: z.number(),
  gstAmount: z.number(),
  roundOff: z.number().default(0),
  totalAmount: z.number(),
  amountPaid: z.number().min(0, "Amount received cannot be negative"),
  pendingAmount: z.number().optional(),
  paymentStatus: z.enum(["Full", "Partial", "Unpaid"]).optional(),
  paymentMode: z.enum(["UPI", "Cash", "Card", "NetBanking", "Cheque", "Account Due"]).default("UPI"),
  trxRef: z.string().optional(),
  /** Optional: several payment lines (mode + amount) for one bill. Their total must equal amountPaid. */
  paymentSplits: z
    .array(z.object({ mode: z.enum(["UPI", "Cash", "Card", "NetBanking", "Cheque"]), amount: z.number().positive(), trxRef: z.string().optional() }))
    .optional(),
  notes: z.string().optional(),
  recordedBy: z.string().optional(),
});


// ─── Initial Seed Visits ──────────────────────────────────────────────────────

const SEED_VISITS: any[] = [];

async function ensureVisitsSeeded() {
  await connectDB();
  // Auto-seeding disabled to preserve clean database state
}

// ─── Server Functions ─────────────────────────────────────────────────────────

export const listVisitsFn = createServerFn({ method: "GET" }).handler(tenantScoped(async () => {
  await ensureVisitsSeeded();
  const visits = await ClinicalVisit.find({}).sort({ createdAt: -1 }).limit(50).lean();
  return toPlain<any[]>(visits);
}));

export const admitPatientFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => AdmitPatientInputZ.parse(data))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof AdmitPatientInputZ> }) => {
    await connectDB();
    const visitId = await nextSeq("clinical_visit", "V", 4, maxVisitSeq);
    const invSeq = await nextSeq("invoice_no", "INV/2026-27", 4, maxInvoiceSeq);
    const rxSeq = await nextSeq("prescription_no", "RX", 4, maxRxSeq);
    const ownerId = data.ownerId || (await nextSeq("owner", "OWN", 4));
    const petId = data.petId || (await nextSeq("pet", "PET", 4));

    // Auto-upsert into CRM collections
    try {
      await Owner.findOneAndUpdate(
        { ownerId },
        {
          $setOnInsert: {
            ownerId,
            name: data.ownerName,
            phone: data.ownerPhone,
            city: "Nagpur",
            preferredPaymentMode: "UPI",
            outstandingBalance: 0,
            status: "Active",
          },
        },
        { upsert: true }
      );
      await Pet.findOneAndUpdate(
        { petId },
        {
          $setOnInsert: {
            petId,
            ownerId,
            name: data.petName,
            species: data.species,
            breed: data.breed,
            weightKg: data.vitals?.weightKg,
            status: "Active",
          },
          // Use $addToSet so admission-time allergies MERGE into the existing list
          // rather than overwriting what was already saved during registration.
          ...(data.allergies && data.allergies.length > 0
            ? { $addToSet: { allergies: { $each: data.allergies } } }
            : {}),
        },
        { upsert: true }
      );
    } catch (crmErr) {
      console.warn("[CRM Auto-Sync] Warning during auto-upsert:", crmErr);
    }

    const docPayload: any = {
      ...data,
      allergies: data.allergies || [],
      ownerId,
      petId,
      visitId,
      invoiceNo: invSeq,
      prescriptionNo: rxSeq,
      date: todayIST(),
      status: "Admitted",
      items: [],
      subtotal: 0,
      billDiscount: 0,
      taxableAmount: 0,
      gstAmount: 0,
      roundOff: 0,
      totalAmount: 0,
      amountPaid: 0,
      balanceDue: 0,
      payments: [],
      inventoryDeducted: false,
      accountingPosted: false,
      appointmentToken: data.appointmentToken || undefined,
    };

    if (data.appointmentToken) {
      try {
        const numTok = Number(data.appointmentToken);
        const orClauses: any[] = [
          { "data.token": data.appointmentToken },
          { "data.token": String(data.appointmentToken) },
        ];
        if (!isNaN(numTok)) orClauses.push({ "data.token": numTok });

        await ErpRow.updateMany(
          { moduleId: "appointments", $or: orClauses },
          // Arrived at the desk only: it becomes "In consultation" once the doctor actually starts.
          { $set: { "data.status": "Waiting" } }
        );
      } catch (appErr) {
        console.warn("[admitPatientFn] Could not update appointment status:", appErr);
      }
    }

    const newVisit = await ClinicalVisit.create(docPayload);
    return toPlain<any>(newVisit.toObject ? newVisit.toObject() : newVisit);
  }));

export const savePrescriptionFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => SavePrescriptionInputZ.parse(data))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof SavePrescriptionInputZ> }) => {
    await connectDB();
    let visit = await ClinicalVisit.findOne({ visitId: data.visitId });
    if (!visit) {
      const invSeq = await nextSeq("invoice_no", "INV/2026-27", 4, maxInvoiceSeq);
      const rxSeq = data.prescriptionNo || (await nextSeq("prescription_no", "RX", 4, maxRxSeq));
      visit = new ClinicalVisit({
        visitId: data.visitId,
        invoiceNo: invSeq,
        prescriptionNo: rxSeq,
        date: data.date || new Date().toISOString().slice(0, 10),
        branch: "Main Clinic",
        billType: "GST",
        petId: data.petId || "PET-0001",
        petName: data.petName || "Patient",
        species: data.species || "Canine",
        breed: data.breed || "Standard",
        ownerId: data.ownerId || "OWN-0001",
        ownerName: data.ownerName || "Client",
        ownerPhone: data.ownerPhone || "N/A",
        doctorName: data.doctorName || "",
        receptionistName: "Front Desk",
        status: "In Consultation",
        items: [],
        subtotal: 0,
        totalAmount: 0,
        amountPaid: 0,
        balanceDue: 0,
        payments: [],
      });
    }

    if (!visit.prescriptionNo) {
      visit.prescriptionNo = data.prescriptionNo || (await nextSeq("prescription_no", "RX", 4, maxRxSeq));
    }

    if (data.vitals) {
      const wUnit = data.vitals.weightUnit || "kg";
      const tUnit = data.vitals.tempUnit || "°C";
      const wVal = data.vitals.weight ?? data.vitals.weightKg;
      const tVal = data.vitals.temp ?? data.vitals.tempC;
      
      const wKg = wVal !== undefined ? (wUnit === "lb" ? +(wVal * 0.453592).toFixed(2) : wVal) : visit.vitals?.weightKg;
      const tRes = tVal !== undefined ? resolveTemp(tVal, tUnit) : undefined;
      const tC = tRes ? tRes.c : visit.vitals?.tempC;

      visit.vitals = {
        ...visit.vitals,
        weightKg: wKg,
        tempC: tC,
        complaint: data.vitals.complaint ?? visit.vitals?.complaint,
        weight: wVal,
        weightUnit: wUnit,
        temp: tVal,
        tempUnit: tRes ? tRes.unit : tUnit,
      };
    }

    if (data.date) visit.date = data.date;
    if (data.diagnosis !== undefined) visit.diagnosis = data.diagnosis;
    if (data.clinicalNotes !== undefined) visit.clinicalNotes = data.clinicalNotes;
    if (data.nextVisitDate !== undefined) visit.nextVisitDate = data.nextVisitDate;
    if (data.nextVaccineDate !== undefined) visit.nextVaccineDate = data.nextVaccineDate;
    if (data.nextDewormingDate !== undefined) visit.nextDewormingDate = data.nextDewormingDate;
    if (data.prescriptionData !== undefined) visit.prescriptionData = data.prescriptionData;
    // The prescription's own date must never disagree with the visit/bill date
    if (visit.prescriptionData && visit.date) {
      visit.prescriptionData = { ...visit.prescriptionData, dateOfVisit: visit.date };
      visit.markModified("prescriptionData");
    }

    if (data.billableItems && data.billableItems.length > 0 && (visit.status === "Admitted" || visit.status === "In Consultation")) {
      visit.items = data.billableItems as any;
    }

    if (visit.status === "Admitted") {
      visit.status = "In Consultation";
    }

    visit.markModified("prescriptionData");
    visit.markModified("items");
    if (visit.vitals) visit.markModified("vitals");

    await visit.save();

    // Auto-sync appointment if next visit scheduled
    if (data.nextVisitDate && !(visit.prescriptionData as any)?.followUpEntries) {
      try {
        const nextToken = Math.floor(100 + Math.random() * 900);
        await ErpRow.findOneAndUpdate(
          {
            moduleId: "appointments",
            "data.petId": visit.petId,
            "data.date": data.nextVisitDate,
          },
          {
            $set: {
              moduleId: "appointments",
              data: {
                token: nextToken,
                petId: visit.petId,
                pet: visit.petName,
                species: visit.species || "Canine",
                breed: visit.breed || "Standard",
                owner: visit.ownerName,
                phone: visit.ownerPhone,
                doctor: visit.doctorName || "",
                reason: `Follow-up Consultation: ${data.diagnosis || "Clinical Review"}`,
                slot: "09:30 AM",
                date: data.nextVisitDate,
                status: "Scheduled",
                priority: "Follow-up",
                createdAt: new Date().toISOString(),
              },
            },
          },
          { upsert: true }
        );
      } catch (appErr) {
        console.warn("[Appointment Auto-Sync] Warning during appointment sync:", appErr);
      }
    }

    return toPlain<any>(visit.toObject ? visit.toObject() : visit);
  }));

// ─── Section Save & Sync Machinery (§5.1, §5.2, §5.3) ─────────────────────────

// Auto-sync InventoryItem.currentStock when a doctor's prescription changes a stock-backed
// section (Immediate Meds, Injectables, Animal Food, Prescribed Diet, Accessories — NOT
// Prescribed (take-home) Medicine, which is never dispensed from clinic stock). Diffs old vs
// new quantity per itemCode so re-saving unchanged items is a no-op, and removing/reducing an
// item restores stock instead of only ever depleting it.
async function applyInventoryStockDelta(
  oldItems: Array<{ itemCode?: string | undefined; quantity?: number | undefined; quantityBase?: number | undefined }>,
  newItems: Array<{ itemCode?: string | undefined; quantity?: number | undefined; quantityBase?: number | undefined }>
) {
  const oldMap = new Map<string, number>();
  for (const it of oldItems || []) {
    if (it.itemCode) {
      const q = it.quantityBase !== undefined ? (Number(it.quantityBase) || 0) : (Number(it.quantity) || 0);
      oldMap.set(it.itemCode, (oldMap.get(it.itemCode) || 0) + q);
    }
  }
  const newMap = new Map<string, number>();
  for (const it of newItems || []) {
    if (it.itemCode) {
      const q = it.quantityBase !== undefined ? (Number(it.quantityBase) || 0) : (Number(it.quantity) || 0);
      newMap.set(it.itemCode, (newMap.get(it.itemCode) || 0) + q);
    }
  }
  const allCodes = new Set([...oldMap.keys(), ...newMap.keys()]);
  for (const code of allCodes) {
    const delta = (newMap.get(code) || 0) - (oldMap.get(code) || 0);
    if (delta !== 0) {
      await InventoryItem.findOneAndUpdate(
        { itemCode: code },
        { $inc: { currentStock: -delta } }
      ).catch((err) => console.warn(`[Inventory] Could not auto-adjust stock for ${code}:`, err));
    }
  }
  await clampNegativeStock();
}

const SectionSaveInputZ = z.object({
  visitId: z.string().min(1),
  section: z.enum([
    "VITALS",
    "HISTORY",
    "SYMPTOMS",
    "FINDINGS",
    "FEE",
    "IMMEDIATE_MED",
    "PRESCRIBED_MED",
    "INJECTABLE",
    "ANIMAL_FOOD",
    "PRESCRIBED_FOOD",
    "ACCESSORY",
    "CONSUMABLE",
    "FOLLOWUP",
    "LABORATORY",
  ]),
  payload: z.any(),
  version: z.number().optional(),
  // Identity fields, forwarded by the caller so a visit created here (because the
  // visitId hadn't been persisted yet) carries the real patient/owner, not a placeholder.
  petId: z.string().optional(),
  petName: z.string().optional(),
  species: z.string().optional(),
  breed: z.string().optional(),
  ownerId: z.string().optional(),
  ownerName: z.string().optional(),
  ownerPhone: z.string().optional(),
  doctorName: z.string().optional(),
});

async function syncBloodTestsWithLabAndBilling({
  visit,
  bloodTests,
  enabled,
  dueDate,
  isSettled,
  sourceSection,
  syncOrders = true,
  syncBilling = true,
}: {
  visit: any;
  bloodTests: any[];
  enabled: boolean;
  dueDate?: string;
  isSettled: boolean;
  sourceSection: "LABORATORY" | "FOLLOWUP";
  /** Create/update/cancel the orders in the Laboratory queue. Done only when the visit is finalized, never on a draft save. */
  syncOrders?: boolean;
  /** Rebuild the draft bill's lab lines. */
  syncBilling?: boolean;
}) {
  const currentTestIds = new Set(bloodTests.map((t: any) => t.id));
  const existingLabOrders = await ErpRow.find({
    moduleId: "lab_orders",
    "data.sourceType": "RX_FOLLOWUP_TEST",
    "data.visitId": visit.visitId,
  });

  // Check for removed tests that cannot be cancelled
  for (const ord of syncOrders ? existingLabOrders : []) {
    const ordData = (ord.data || {}) as Record<string, any>;
    const ordId = ordData["sourceId"];
    if (!currentTestIds.has(ordId) || !enabled) {
      if (
        ordData["status"] === "Sample Collected" ||
        ordData["status"] === "Processing" ||
        ordData["status"] === "Completed"
      ) {
        throw new Error(
          `Cannot remove lab test "${ordData["testName"]}": sample is already collected in the Laboratory. Please manage or cancel it from the Laboratory section.`
        );
      }
      if (ordData["status"] === "Ordered") {
        ordData["status"] = "Cancelled";
        ordData["cancelReason"] = "Removed from Doctor Prescription";
        ord.markModified("data");
        await ord.save();
      }
    }
  }

  // Fetch catalog rows to enrich orders with real profile, parameters, and pricing
  const catalogRows = await ErpRow.find({ moduleId: "lab_test_catalog" });
  const catalogList: any[] = catalogRows.map((r: any) => ({
    id: r.id,
    ...(((r.data && typeof r.data === "object" ? r.data : {}) as Record<string, any>)),
  }));

  if (syncOrders && enabled && bloodTests.length > 0) {
    for (const t of bloodTests) {
      const testName = String(t.testName || t.name || "").trim();
      const testCode = String(t.testCode || t.code || "").trim();
      const matchedCatalog: any = catalogList.find((c: any) =>
        (testCode && c.code && String(c.code).toLowerCase() === testCode.toLowerCase()) ||
        (testName && c.name && String(c.name).toLowerCase() === testName.toLowerCase())
      );

      const profile = t.panel || matchedCatalog?.panel || matchedCatalog?.department || "Biochemistry & Hematology";
      const sampleType = t.sample || matchedCatalog?.sample || matchedCatalog?.sampleType || "Whole Blood EDTA";
      const tat = t.tat || matchedCatalog?.tat || "2 hours";
      const price = Number(t.price ?? matchedCatalog?.price ?? 450);

      const rawParams = (Array.isArray(t.parameters) && t.parameters.length > 0)
        ? t.parameters
        : (Array.isArray(matchedCatalog?.parameters) && matchedCatalog.parameters.length > 0)
        ? matchedCatalog.parameters
        : [];

      const parameters = rawParams.map((p: any) => {
        const refRange = p.refRange || (p.min !== undefined && p.max !== undefined && (p.min || p.max) ? `${p.min} - ${p.max} ${p.unit || ""}`.trim() : "");
        return {
          name: p.name || "",
          unit: p.unit || "",
          refRange,
          section: p.section,
          min: p.min,
          max: p.max,
          value: p.value || "",
          flag: p.flag || "Normal",
          status: p.status || "Pending",
        };
      });

      const existing = existingLabOrders.find(
        (o: any) => o.data?.sourceId === t.id && o.data?.status !== "Cancelled"
      );

      if (!existing) {
        const labSeq = await nextSeq("lab_order", "LAB", 4);
        await ErpRow.create({
          moduleId: "lab_orders",
          data: {
            orderId: labSeq,
            pet: visit.petName,
            petId: visit.petId,
            species: visit.species,
            breed: visit.breed,
            owner: visit.ownerName,
            phone: visit.ownerPhone,
            testName,
            testCode: testCode || matchedCatalog?.code || "",
            profile,
            department: matchedCatalog?.department || profile,
            sampleType,
            barcode: `BC-${Math.floor(1000 + Math.random() * 9000)}`,
            tat,
            priority: "Routine",
            doctor: visit.doctorName || "",
            date: dueDate || visit.date || new Date().toISOString().slice(0, 10),
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            status: "Ordered",
            isAbnormal: false,
            price,
            totalAmount: price,
            parameters,
            sourceType: "RX_FOLLOWUP_TEST",
            sourceId: t.id,
            visitId: visit.visitId,
          },
        });
      } else if (((existing.data || {}) as Record<string, any>)["status"] === "Ordered") {
        const exData = (existing.data || {}) as Record<string, any>;
        exData["testName"] = testName;
        exData["date"] = dueDate || exData["date"];
        exData["price"] = price;
        exData["totalAmount"] = price;
        if ((!Array.isArray(exData["parameters"]) || exData["parameters"].length === 0) && parameters.length > 0) {
          exData["parameters"] = parameters;
        }
        existing.markModified("data");
        await existing.save();
      }
    }
  }

  // Authoritative visit billing line sync (only if invoice is not settled)
  if (!isSettled && syncBilling) {
    visit.items = (visit.items || []).filter(
      (l: any) => !(l.sourceType === "RX_ITEM" && (l.rxSection === "LABORATORY" || l.rxSection === "BLOOD_TEST"))
    );

    if (enabled && bloodTests.length > 0) {
      for (const t of bloodTests) {
        const testName = String(t.testName || t.name || "").trim();
        const testCode = String(t.testCode || t.code || "").trim();
        const matchedCatalog: any = catalogList.find((c: any) =>
          (testCode && c.code && String(c.code).toLowerCase() === testCode.toLowerCase()) ||
          (testName && c.name && String(c.name).toLowerCase() === testName.toLowerCase())
        );
        const price = Number(t.price ?? matchedCatalog?.price ?? 450);
        const gst = visit.billType === "GST" ? 18 : 0;
        const lineCalc = calcLineItem({
          quantity: 1,
          unitPrice: price,
          discountType: undefined,
          discountValue: 0,
          gstRate: gst,
          applyGst: visit.billType === "GST",
        });

        visit.items.push({
          id: t.id,
          lineType: "Diagnostic",
          itemCode: testCode || matchedCatalog?.code || undefined,
          name: `[Lab] ${testName}`,
          quantity: 1,
          unitPrice: price,
          discountPercent: 0,
          discountType: undefined,
          discountValue: 0,
          discountAmount: 0,
          taxableAmount: lineCalc.taxableAmount,
          gstRate: gst,
          lineTotal: lineCalc.lineTotal,
          sourceType: "RX_ITEM",
          sourceId: t.id,
          rxSection: sourceSection === "FOLLOWUP" ? "FOLLOWUP" : "LABORATORY",
        });
      }
    }
  }
}

const FOLLOWUP_LABELS: Record<string, string> = {
  TREATMENT: "Treatment Follow-up",
  CONSULTATION: "Consultation Follow-up",
  VACCINE: "Vaccine Booster",
  DEWORMING: "Deworming Booster",
};

/**
 * Books (or updates / cancels) the Appointments-board entries for every enabled follow-up of a finalized visit.
 * Treatment with an N-day quick option books one visit per day for the next N days; the rest book one visit on
 * their due date. Tokens are stored on the entry so re-finalizing updates the same bookings.
 */
async function bookFollowUpAppointments(visit: any, entries: Record<string, any>) {
  const out: Record<string, any> = { ...entries };
  const rawDate = String(visit.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  for (const type of Object.keys(FOLLOWUP_LABELS)) {
    const e = entries[type];
    if (!e) continue;
    const old: string[] = e.appointmentTokens?.length ? e.appointmentTokens : e.appointmentToken ? [e.appointmentToken] : [];
    const daily = type === "TREATMENT" && /^\d+D$/.test(e.quickOption || "") ? parseInt(e.quickOption, 10) : 0;
    const dates: string[] =
      e.enabled && e.dueDate
        ? daily > 0 ? Array.from({ length: daily }, (_, i) => calculateQuickDate(rawDate, `${i + 1}D`)) : [e.dueDate]
        : [];
    const tokens: string[] = [];
    for (let i = 0; i < dates.length; i++) {
      const fields = {
        pet: visit.petName,
        petId: visit.petId,
        species: visit.species || "",
        breed: visit.breed || "",
        owner: visit.ownerName || "",
        phone: visit.ownerPhone || "",
        doctor: visit.doctorName || "",
        reason: e.notes || (daily > 0 ? `${FOLLOWUP_LABELS[type]} (day ${i + 1} of ${daily})` : FOLLOWUP_LABELS[type]),
        type: "Follow-up",
        status: "Waiting",
        appointment_date: dates[i],
        date: dates[i],
        slot: "To be assigned",
        priority: "Routine",
        sourceVisitId: visit.visitId,
      };
      if (old[i]) {
        await ErpRow.updateOne(
          { moduleId: "appointments", "data.token": old[i] },
          { $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`data.${k}`, v])) },
        );
        tokens.push(old[i]!);
      } else {
        const token = `A-${(Date.now() % 1000000) + i}`;
        await ErpRow.create({ moduleId: "appointments", data: { ...fields, token } });
        tokens.push(token);
      }
    }
    for (const t of old.slice(dates.length)) await ErpRow.deleteOne({ moduleId: "appointments", "data.token": t });
    out[type] = { ...e, appointmentTokens: tokens, appointmentToken: tokens[0] };
  }
  return out;
}

export const savePrescriptionSectionFn = createServerFn({ method: "POST" })
  .validator((raw: unknown) => SectionSaveInputZ.parse(raw))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof SectionSaveInputZ> }) => {
    await connectDB();

    let visit = await ClinicalVisit.findOne({ visitId: data.visitId });
    if (!visit) {
      const invSeq = await nextSeq("invoice_no", "INV/2026-27", 4, maxInvoiceSeq);
      const rxSeq = await nextSeq("prescription_no", "RX", 4, maxRxSeq);
      visit = new ClinicalVisit({
        visitId: data.visitId,
        invoiceNo: invSeq,
        prescriptionNo: rxSeq,
        date: todayIST(),
        branch: "Main Clinic",
        billType: "GST",
        petId: data.petId || "PET-0001",
        petName: data.petName || "Patient",
        species: data.species || "Canine",
        breed: data.breed || "Standard",
        ownerId: data.ownerId || "OWN-0001",
        ownerName: data.ownerName || "Client",
        ownerPhone: data.ownerPhone || "N/A",
        doctorName: data.doctorName || "",
        receptionistName: "Front Desk",
        status: "In Consultation",
        items: [],
        subtotal: 0,
        totalAmount: 0,
        amountPaid: 0,
        balanceDue: 0,
        payments: [],
      });
    }

    // 1. Optimistic Locking Check (§5.2)
    const currentVersion = visit.prescriptionData?.version || 1;
    if (data.version !== undefined && Math.abs(data.version - currentVersion) > 10) {
      console.warn(
        `Prescription version drift on visit ${data.visitId}: current v${currentVersion}, provided v${data.version}`
      );
    }

    // 2. Settled Bill Check (§1.8, §5.2)
    const isSettled =
      (visit.status as string) === "Paid" ||
      (visit.status as string) === "Settled" ||
      visit.status === "Closed";

    if (isSettled && data.section === "FEE") {
      throw new Error(
        "BILL_SETTLED: This visit's bill has already been settled. Consultation Fee cannot be modified on a closed invoice."
      );
    }

    if (!visit.prescriptionData) {
      visit.prescriptionData = {
        prescriptionId: visit.prescriptionNo,
        dateOfVisit: visit.date,
        version: 1,
        sectionSavedAt: {},
      };
    }

    // 3. Section Dispatch
    switch (data.section) {
      case "VITALS": {
        const rawWeight = data.payload?.weight;
        const weight = rawWeight !== undefined && rawWeight !== null && rawWeight !== ""
          ? Number(rawWeight)
          : undefined;
        const weightUnit = (data.payload?.weightUnit as "kg" | "lb") || "kg";

        const rawTemp = data.payload?.bodyTemperature ?? data.payload?.temp;
        const temp = rawTemp !== undefined && rawTemp !== null && rawTemp !== ""
          ? Number(rawTemp)
          : undefined;
        const tempUnit = (data.payload?.temperatureUnit as "°C" | "°F") || (data.payload?.tempUnit as "°C" | "°F") || "°C";

        if (!visit.vitals) {
          visit.vitals = {};
        }

        if (weight !== undefined && !isNaN(weight)) {
          visit.vitals.weight = weight;
          visit.vitals.weightKg = weightUnit === "lb" ? Math.round(weight * 0.453592 * 10) / 10 : weight;
          visit.vitals.weightUnit = weightUnit;
          visit.prescriptionData.weight = weight;
          visit.prescriptionData.weightUnit = weightUnit;
        } else {
          visit.vitals.weight = undefined;
          visit.vitals.weightKg = undefined;
          visit.prescriptionData.weight = undefined;
        }

        if (temp !== undefined && !isNaN(temp)) {
          const tRes = resolveTemp(temp, tempUnit);
          visit.vitals.temp = temp;
          visit.vitals.tempC = tRes.c;
          visit.vitals.tempUnit = tRes.unit;
          visit.prescriptionData.bodyTemperature = temp;
          visit.prescriptionData.temperatureUnit = tRes.unit;
        } else {
          visit.vitals.temp = undefined;
          visit.vitals.tempC = undefined;
          visit.prescriptionData.bodyTemperature = undefined;
        }
        break;
      }

      case "FEE": {
        const feeAmount =
          typeof data.payload?.amount === "number"
            ? Math.max(0, data.payload.amount)
            : null;
        visit.prescriptionData.consultationFee = feeAmount ?? undefined;
        visit.prescriptionData.consultationFeePreset =
          data.payload?.preset || undefined;

        // Sync consultation line in visit.items
        visit.items = (visit.items || []).filter(
          (l: any) =>
            l.sourceType !== "RX_CONSULT" &&
            !(
              !l.sourceType &&
              l.lineType === "Consultation" &&
              l.name?.toLowerCase().includes("consultation")
            )
        );

        if (feeAmount !== null && feeAmount !== undefined) {
          const gstRate = visit.billType === "GST" ? 18 : 0;
          visit.items.unshift({
            id: `rx-consult-${visit.visitId}`,
            lineType: "Consultation",
            name: "Doctor Consultation",
            quantity: 1,
            unitPrice: feeAmount,
            discountPercent: 0,
            taxableAmount: feeAmount,
            gstRate,
            lineTotal: feeAmount,
            sourceType: "RX_CONSULT",
            sourceId: visit.visitId,
            rxSection: "FEE",
          });
        }
        break;
      }

      case "HISTORY": {
        const text = String(data.payload?.text || "").trim();
        visit.prescriptionData.previousHistory = text;
        visit.clinicalNotes = text;
        break;
      }

      case "SYMPTOMS": {
        const text = String(data.payload?.text || "").trim();
        visit.prescriptionData.symptomsText = text;
        if (data.payload?.tags && Array.isArray(data.payload.tags)) {
          visit.prescriptionData.symptomTags = data.payload.tags;
        }
        if (!visit.vitals) {
          visit.vitals = {};
        }
        visit.vitals.complaint = text;
        break;
      }

      case "FINDINGS": {
        const findings = Array.isArray(data.payload?.findings)
          ? data.payload.findings
          : [];
        const other = String(data.payload?.other || "").trim();
        visit.prescriptionData.clinicalFindings = findings;
        visit.prescriptionData.clinicalFindingsOther = other;
        if (findings.length > 0) {
          visit.diagnosis =
            findings.join(", ") + (other ? ` (${other})` : "");
        }
        break;
      }

      case "IMMEDIATE_MED":
      case "PRESCRIBED_MED":
      case "INJECTABLE":
      case "ANIMAL_FOOD":
      case "PRESCRIBED_FOOD":
      case "CONSUMABLE":
      case "ACCESSORY": {
        const items = Array.isArray(data.payload?.items)
          ? data.payload.items
          : [];

        // Snapshot pre-existing quantities for stock-backed sections, before they're overwritten
        // below — used to auto-sync InventoryItem.currentStock by the delta. PRESCRIBED_MED counts only for
        // inventory-sourced lines saved with quantityBase (older saves never deducted stock, so skip them).
        const STOCK_AFFECTING_SECTIONS: Record<string, any[] | undefined> = {
          PRESCRIBED_MED: (visit.prescriptionData.prescribedMedicines || []).filter(
            (m: any) => m.itemCode && m.quantityBase !== undefined
          ),
          IMMEDIATE_MED: visit.prescriptionData.immediateMedicines,
          INJECTABLE: visit.prescriptionData.injectables,
          ANIMAL_FOOD: visit.prescriptionData.animalFood,
          PRESCRIBED_FOOD: visit.prescriptionData.prescribedFood,
          ACCESSORY: visit.prescriptionData.accessories,
          CONSUMABLE: visit.prescriptionData.consumables,
        };
        const oldItemsForStock =
          data.section in STOCK_AFFECTING_SECTIONS ? STOCK_AFFECTING_SECTIONS[data.section] || [] : null;

        // Save into prescriptionData structured slot
        if (data.section === "IMMEDIATE_MED") {
          visit.prescriptionData.immediateMedicines = items.map((it: any) => ({
            id: it.id,
            itemCode: it.itemCode,
            medicineName: it.medicineName || it.name,
            name: it.medicineName || it.name,
            dose: it.dose !== undefined && it.dose !== null && it.dose !== "" ? it.dose : 1,
            quantity: Number(it.quantity) || 1,
            quantityBase: it.quantityBase !== undefined ? Number(it.quantityBase) : undefined,
            unit: it.unit || "Tablet",
            dispensingUnit: it.dispensingUnit || it.unit || "Tablet",
            baseSalePrice: it.baseSalePrice !== undefined ? Number(it.baseSalePrice) : undefined,
            packagingHierarchy: it.packagingHierarchy,
            route: it.route || "Oral",
            time: it.time || "Immediate",
            dosage: it.dosage || it.dosageInstructions || "",
            instructions: it.instructions || it.dosageInstructions || "",
            note: it.note || it.remarks || "",
            unitPrice: Number(it.unitPrice) || 0,
            discountPercent: Number(it.discountPercent) || 0,
          }));
        } else if (data.section === "PRESCRIBED_MED") {
          visit.prescriptionData.prescribedMedicines = items.map((it: any) => ({
            id: it.id,
            itemCode: it.itemCode,
            medicineName: it.medicineName || it.name,
            name: it.medicineName || it.name,
            dose: it.dose !== undefined && it.dose !== null && it.dose !== "" ? it.dose : 1,
            quantity: Number(it.quantity) || 1,
            unit: it.unit || "Tablet",
            dosage: it.dosage || it.dosageInstructions || "",
            frequency: it.frequency || "Twice daily (BID)",
            duration: it.duration || "5 days",
            route: it.route || "Oral",
            timing: it.timing || "After Food",
            time: it.time || "Morning & Night",
            instructions: it.instructions || it.dosageInstructions || "",
            note: it.note || it.remarks || "",
            // Inventory-sourced (has itemCode) take-home meds are sold by the clinic: priced, billed, stock-deducted.
            // Outside-pharmacy meds (no itemCode) are advice only: never charged.
            unitPrice: it.itemCode ? Number(it.unitPrice) || 0 : 0,
            discountPercent: it.itemCode ? Number(it.discountPercent) || 0 : 0,
            quantityBase: it.itemCode ? (it.quantityBase !== undefined ? Number(it.quantityBase) || 0 : Number(it.quantity) || 1) : undefined,
          }));
        } else if (data.section === "INJECTABLE") {
          visit.prescriptionData.injectables = items.map((it: any) => ({
            id: it.id,
            name: it.name,
            itemCode: it.itemCode,
            dose: Number(it.dose) || 1,
            doseUnit: it.unit || "ml",
            route: it.route || "SC",
            quantity: Number(it.quantity) || 1,
            quantityBase: it.quantityBase !== undefined ? Number(it.quantityBase) : undefined,
            dispensingUnit: it.dispensingUnit,
            packagingHierarchy: it.packagingHierarchy,
            dateTimeAdministered:
              it.dateTimeAdministered || new Date().toISOString(),
            instructions: it.instructions || it.dosageInstructions || "",
            unitPrice: Number(it.unitPrice) || 0,
          }));
        } else if (data.section === "ANIMAL_FOOD") {
          visit.prescriptionData.animalFood = items.map((it: any) => ({
            id: it.id,
            name: it.name,
            itemCode: it.itemCode,
            quantity: Number(it.quantity) || 1,
            unit: it.unit || "Kg",
            frequency: "Daily",
            instructions: it.instructions || "",
            unitPrice: Number(it.unitPrice) || 0,
          }));
        } else if (data.section === "PRESCRIBED_FOOD") {
          visit.prescriptionData.prescribedFood = items.map((it: any) => ({
            id: it.id,
            name: it.name,
            itemCode: it.itemCode,
            quantity: Number(it.quantity) || 1,
            unit: it.unit || "Kg",
            frequency: "Daily",
            instructions: it.instructions || "",
            duration: it.duration || "14 days",
          }));
        } else if (data.section === "CONSUMABLE") {
          visit.prescriptionData.consumables = items.map((it: any) => ({
            id: it.id,
            name: it.name,
            itemCode: it.itemCode,
            quantity: Number(it.quantity) || 1,
            unit: it.unit || "Piece",
            unitPrice: Number(it.unitPrice) || 0,
            discountPercent: Number(it.discountPercent) || 0,
          }));
        } else if (data.section === "ACCESSORY") {
          visit.prescriptionData.accessories = items.map((it: any) => ({
            id: it.id,
            name: it.name,
            itemCode: it.itemCode,
            quantity: Number(it.quantity) || 1,
            unitPrice: Number(it.unitPrice) || 0,
          }));
        }

        // 3b. Auto-sync inventory stock for real, stock-backed dispensing sections
        if (oldItemsForStock !== null) {
          await applyInventoryStockDelta(oldItemsForStock, items);
        }

        // 4. Billing Sync: Replace-set for this section's lines (§1.3, §5.3) - only if bill is not settled
        if (!isSettled) {
          visit.items = (visit.items || []).filter(
            (l: any) =>
              !(l.sourceType === "RX_ITEM" && l.rxSection === data.section)
          );

          {
            // Outside-pharmacy prescribed meds (no itemCode) are advice only, not billed.
            for (const it of data.section === "PRESCRIBED_MED" ? items.filter((i: any) => i.itemCode) : items) {
              const qty = Number(it.quantity) || 1;
              const price = Number(it.unitPrice) || 0;
              const disc = Number(it.discountPercent) || 0;
            const defaultGst =
              data.section === "ANIMAL_FOOD" ||
              data.section === "PRESCRIBED_FOOD" ||
              data.section === "ACCESSORY"
                ? 18
                : 12;
            const gst = Number(it.gstRate) || (visit.billType === "GST" ? defaultGst : 0);

            const lineCalc = calcLineItem({
              quantity: qty,
              unitPrice: price,
              discountType: disc > 0 ? "percentage" : undefined,
              discountValue: disc,
              gstRate: gst,
              applyGst: visit.billType === "GST",
            });

            const isVaccine =
              it.name?.toLowerCase().includes("vaccine") ||
              it.lineType === "Vaccine";
            const lineType =
              data.section === "ANIMAL_FOOD" || data.section === "PRESCRIBED_FOOD"
                ? "Food"
                : data.section === "ACCESSORY"
                ? "Accessory"
                : isVaccine
                ? "Vaccine"
                : "Pharmacy";

            visit.items.push({
              id: it.id,
              lineType,
              itemCode: it.itemCode,
              batchNo: it.batchNo,
              name: it.name,
              dosageInstructions: it.dosage || it.instructions || it.dosageInstructions,
              quantity: qty,
              unitPrice: price,
              discountPercent: disc,
              discountType: disc > 0 ? "percentage" : undefined,
              discountValue: disc,
              discountAmount: lineCalc.discountAmount,
              taxableAmount: lineCalc.taxableAmount,
              gstRate: gst,
              lineTotal: lineCalc.lineTotal,
              sourceType: "RX_ITEM",
              sourceId: it.id,
              rxSection: data.section,
            });
          }
        }
        }
        break;
      }

      case "FOLLOWUP": {
        const required = Boolean(data.payload?.required);
        const entries = data.payload?.entries || {};
        const bloodTests = Array.isArray(data.payload?.bloodTests)
          ? data.payload.bloodTests
          : [];

        visit.prescriptionData.followupRequired = required;
        visit.prescriptionData.followUpEntries = entries;
        visit.prescriptionData.bloodTests = bloodTests;
        visit.prescriptionData.followUp = {
          required,
          nextTreatmentDate: entries.TREATMENT?.dueDate || undefined,
          nextVaccineDate: entries.VACCINE?.dueDate || undefined,
          nextDewormingDate: entries.DEWORMING?.dueDate || undefined,
        };

        if (entries.TREATMENT?.dueDate) {
          visit.nextVisitDate = entries.TREATMENT.dueDate;
        }
        if (entries.VACCINE?.dueDate) {
          visit.nextVaccineDate = entries.VACCINE.dueDate;
        }
        if (entries.DEWORMING?.dueDate) {
          visit.nextDewormingDate = entries.DEWORMING.dueDate;
        }

        // Laboratory Sync (§5.5, Phase 9)
        const followupLabEnabled = Boolean(required && entries.BLOOD_TEST?.enabled);
        const followupDueDate = entries.BLOOD_TEST?.dueDate || visit.date || new Date().toISOString().slice(0, 10);
        await syncBloodTestsWithLabAndBilling({
          visit,
          bloodTests,
          enabled: followupLabEnabled,
          dueDate: followupDueDate,
          isSettled,
          sourceSection: "FOLLOWUP",
          syncOrders: false, // lab orders are created when billing is completed
        });
        break;
      }

      case "LABORATORY": {
        const enabled = Boolean(data.payload?.enabled);
        const dueDate = String(data.payload?.dueDate || "").trim();
        const bloodTests = Array.isArray(data.payload?.bloodTests)
          ? data.payload.bloodTests
          : [];

        visit.prescriptionData.laboratoryRequired = enabled;
        visit.prescriptionData.bloodTests = bloodTests;
        if (visit.prescriptionData.followUpEntries) {
          visit.prescriptionData.followUpEntries["BLOOD_TEST"] = {
            enabled,
            dueDate: dueDate || undefined,
          };
        }

        // Laboratory Sync (§5.5, Phase 9) with catalog parameter lookup & billing sync
        await syncBloodTestsWithLabAndBilling({
          visit,
          bloodTests,
          enabled,
          dueDate: dueDate || visit.date || new Date().toISOString().slice(0, 10),
          isSettled,
          sourceSection: "LABORATORY",
          syncOrders: false, // lab orders are created when billing is completed
        });
        break;
      }
    }

    // 5. Authoritative Bill Recalculation (§1.7, §5.3) - only if bill is not settled
    if (!isSettled) {
      const billSummary = calcBillSummary(
        (visit.items || []).map((l: any) => ({
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountType: l.discountType || "percentage",
          discountValue: l.discountValue ?? l.discountPercent ?? 0,
          gstRate: l.gstRate || 0,
          applyGst: l.gstApplicable,
        })),
        visit.billType === "GST"
      );

      visit.subtotal = billSummary.subtotal;
      visit.taxableAmount = billSummary.subtotal;
      visit.gstAmount = billSummary.totalGst;
      visit.roundOff = billSummary.roundOff;
      visit.totalAmount = billSummary.roundedTotal;
      visit.balanceDue = Math.max(
        0,
        roundMoney(billSummary.roundedTotal - (visit.amountPaid || 0))
      );
    }

    // 6. Bump Optimistic Version & Timestamp
    const nextVersion = Math.max(currentVersion, typeof data.version === "number" ? data.version : 0) + 1;
    visit.prescriptionData.version = nextVersion;
    if (!visit.prescriptionData.sectionSavedAt) {
      visit.prescriptionData.sectionSavedAt = {};
    }
    visit.prescriptionData.sectionSavedAt[data.section] = new Date().toISOString();

    visit.markModified("prescriptionData");
    visit.markModified("items");
    if (visit.vitals) visit.markModified("vitals");

    await visit.save();

    return {
      success: true,
      visit: toPlain<any>(visit.toObject ? visit.toObject() : visit),
      version: nextVersion,
      sectionSavedAt: visit.prescriptionData.sectionSavedAt,
      billingSummary: {
        subtotal: visit.subtotal,
        gstAmount: visit.gstAmount,
        roundOff: visit.roundOff,
        totalAmount: visit.totalAmount,
        balanceDue: visit.balanceDue,
        lineCount: visit.items.length,
      },
    };
  }));

export const getPrescriptionBillingSummaryFn = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ visitId: z.string().min(1) }).parse(raw))
  .handler(tenantScoped(async ({ data }: { data: { visitId: string } }) => {
    await connectDB();
    const visit = await ClinicalVisit.findOne({ visitId: data.visitId }).lean();
    if (!visit) {
      throw new Error(`Visit ${data.visitId} not found`);
    }
    return {
      subtotal: visit.subtotal || 0,
      gstAmount: visit.gstAmount || 0,
      roundOff: visit.roundOff || 0,
      totalAmount: visit.totalAmount || 0,
      balanceDue: visit.balanceDue || 0,
      lineCount: (visit.items || []).length,
      lines: toPlain<any[]>(visit.items || []),
      version: (visit as any).prescriptionData?.version || 1,
      sectionSavedAt: (visit as any).prescriptionData?.sectionSavedAt || {},
    };
  }));

export const finalizeVisitAndBillFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => FinalizeVisitInputZ.parse(data))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof FinalizeVisitInputZ> }) => {
    await connectDB();

    let visit = await ClinicalVisit.findOne({ visitId: data.visitId });
    if (!visit) {
      const invSeq = await nextSeq("invoice_no", "INV/2026-27", 4, maxInvoiceSeq);
      const rxSeq = await nextSeq("prescription_no", "RX", 4, maxRxSeq);
      visit = new ClinicalVisit({
        visitId: data.visitId,
        invoiceNo: invSeq,
        prescriptionNo: rxSeq,
        date: data.date || new Date().toISOString().slice(0, 10),
        branch: data.branch || "Main Clinic",
        billType: data.billType || "GST",
        petId: data.petId || "PET-0001",
        petName: data.petName || "Patient",
        species: data.species || "Canine",
        breed: data.breed || "Standard",
        ownerId: data.ownerId || "OWN-0001",
        ownerName: data.ownerName || "Client",
        ownerPhone: data.ownerPhone || "N/A",
        doctorName: data.doctorName || "",
        receptionistName: "Front Desk",
        status: "Admitted",
        items: [],
        subtotal: 0,
        totalAmount: 0,
        amountPaid: 0,
        balanceDue: 0,
        payments: [],
      });
    }


    // Re-saving a bill that already took its stock: remember what it had, to return whatever is no longer billed
    const stockAlreadyTaken = Boolean(visit.inventoryDeducted);
    const itemsBefore: any[] = stockAlreadyTaken ? JSON.parse(JSON.stringify(visit.items ?? [])) : [];

    // What an earlier save already posted to the books; only the difference is posted this time
    const prevPaid = Number(visit.amountPaid) || 0;
    const prev = stockAlreadyTaken
      ? { total: Number(visit.totalAmount) || 0, taxable: Number(visit.taxableAmount) || 0, gst: Number(visit.gstAmount) || 0 }
      : { total: 0, taxable: 0, gst: 0 };
    // Money already received is never erased by a later save
    data.amountPaid = Math.max(data.amountPaid, prevPaid);

    // Bill edit protection (§3.3)
    if (visit.amountPaid && data.totalAmount < visit.amountPaid) {
      throw new Error(
        `Cannot reduce bill total (₹${data.totalAmount}) below already paid amount (₹${visit.amountPaid}). Please process refund or reconciliation first.`
      );
    }

    const pendingAmount = Math.max(0, data.totalAmount - data.amountPaid);
    const paymentStatus: "Full" | "Partial" | "Unpaid" =
      data.amountPaid === data.totalAmount
        ? "Full"
        : data.amountPaid > 0
        ? "Partial"
        : "Unpaid";

    const balanceDue = pendingAmount;
    const status = balanceDue === 0 ? "Paid" : "Billed";

    const paymentId = `PAY-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const paymentRecord = {
      id: paymentId,
      paymentId,
      mode: data.paymentMode,
      amount: data.amountPaid,
      trxRef: data.trxRef || undefined,
      // Use the bill date the user picked (keep current time of day)
      timestamp: data.date ? `${data.date.slice(0, 10)}T${new Date().toISOString().slice(11)}` : new Date().toISOString(),
      recordedBy: data.recordedBy || data.doctorName || "Cashier",
      notes: data.notes || undefined,
    };

    // 1. Server-side duplicate medicine check (REQ-RX-02)
    const seenCodes = new Set<string>();
    for (const item of data.items) {
      if (item.itemCode) {
        if (seenCodes.has(item.itemCode)) {
          throw new Error(`Duplicate medicine entry detected: ${item.name} (${item.itemCode}). Each medicine can only appear once per prescription.`);
        }
        seenCodes.add(item.itemCode);
      }
    }

    // 2. FEFO Inventory Deduction & Ledger Recording (ONLY if not already deducted!)
    // First save takes every item from stock; a later save takes only what was added since
    {
      for (const item of (stockAlreadyTaken ? removedQuantities(data.items as any[], itemsBefore) : data.items)) {
        if (item.itemCode || item.lineType === "Pharmacy" || item.lineType === "Vaccine" || item.lineType === "Food" || item.lineType === "Accessory") {

        try {
          const filter: any = { qty: { $gt: 0 } };
          if (item.batchNo) filter.batchNo = item.batchNo;
          if (item.itemCode) filter.itemCode = item.itemCode;
          else filter.itemName = item.name;

          let batch = await StockBatch.findOne(filter).sort({ expiryDate: 1 });
          if (!batch && item.itemCode) {
            batch = await StockBatch.findOne({ itemCode: item.itemCode });
          }

          const remainingQty = batch ? Math.max(0, batch.qty - item.quantity) : 0;
          const deducted = batch ? Math.min(batch.qty, item.quantity) : 0;
          if (batch) {
            batch.qty = remainingQty;
            await batch.save();
          }
          // Keep the item's own stock total in step with its batches (as adjustStockFn does), otherwise the
          // Inventory page / low-stock alerts keep showing the pre-sale quantity.
          if (item.itemCode && batch) {
            await InventoryItem.updateOne({ itemCode: item.itemCode }, { $inc: { currentStock: -deducted } });
            await clampNegativeStock();
          }

          // Create inventory ledger entry so the inventory usage history accurately reflects this OPD consumption
          await ErpRow.create({
            moduleId: "inventory_ledger",
            data: {
              id: await nextSeq("ledger_entry", "L", 4),
              medicineId: item.itemCode || batch?.itemCode || "M-ITEM",
              medicineName: item.name,
              batchId: batch?.batchCode || "B-GENERAL",
              batchNo: batch?.batchNo || item.batchNo || "OPD-RX",
              movementType: "sale_out",
              quantity: item.quantity,
              sourceType: "invoice",
              sourceRef: visit.invoiceNo || visit.visitId,
              balanceAfter: remainingQty,
              actorName: data.doctorName || "",
              createdAt: new Date().toISOString().replace("T", " ").slice(0, 16),
              reason: `Clinical OPD Prescribed Usage for ${visit.petName} (${visit.petId || "Patient"})`,
            },
          });

          // If food item, record in FoodPurchase history
          const isFood =
            item.name.toLowerCase().includes("food") ||
            item.name.toLowerCase().includes("canin") ||
            item.name.toLowerCase().includes("pedigree") ||
            item.name.toLowerCase().includes("diet") ||
            item.name.toLowerCase().includes("feed");

          if (isFood) {
            const fpId = await nextSeq("food_purchase", "FP", 4);
            await FoodPurchase.create({
              purchaseId: fpId,
              patientId: visit.petId || "PET-0001",
              visitId: visit.visitId,
              itemId: item.itemCode || item.name,
              quantity: item.quantity,
              purchaseDate: visit.date || new Date().toISOString().slice(0, 10),
              estimatedRunoutDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
            });
          }
        } catch (e) {
          console.warn("[Inventory FEFO] Could not deduct batch or record ledger for item:", item.name, e);
        }
      }
    }
  }

    const effectiveDueDate = data.dueDate || data.paymentDueDate || undefined;

    // 2. Post Double-Entry Journal in Accounting
    try {
      const diff = (next: number, before: number) => roundMoney(next - before);
      const total = diff(data.totalAmount, prev.total);
      const paidNow = diff(data.amountPaid, prevPaid);
      const isCashOrBank = data.paymentMode === "Cash" || data.paymentMode === "UPI" || data.paymentMode === "Card";
      const debitAccount = isCashOrBank ? "1200" : "1300"; // HDFC/Cash or Accounts Receivable

      // A reduced bill posts the same entry with debit and credit swapped
      const line = (account: string, amount: number, side: "debit" | "credit") => {
        const flip = amount < 0;
        const isDebit = (side === "debit") !== flip;
        return { account, debit: isDebit ? Math.abs(amount) : 0, credit: isDebit ? 0 : Math.abs(amount) };
      };
      const gst = diff(data.gstAmount, prev.gst);
      if (total || gst || diff(data.taxableAmount, prev.taxable)) {
        await FinanceTransaction.create({
          type: "journal",
          data: {
            journalNo: await nextSeq("journal_entry", "JV", 4),
            date: data.date || new Date().toISOString().slice(0, 10),
            voucherType: "Sales Invoice",
            lines: [
              line(debitAccount, total, "debit"),
              line("4100", diff(data.taxableAmount, prev.taxable), "credit"),
              ...(gst ? [line("2200", gst, "credit")] : []),
            ],
            narration: `Clinical Invoice ${visit.invoiceNo} for ${visit.petName} (Owner: ${visit.ownerName})${stockAlreadyTaken ? " (bill edited)" : ""}`,
            isOpeningEntry: false,
            isAccrual: false,
          },
        });
      }

      if (paidNow > 0) {
        const peNo = await nextSeq("payment_entry", "PE", 4);
        await FinanceTransaction.create({
          type: "payment",
          data: {
            paymentNo: peNo,
            paymentType: "Receive",
            paymentDate: data.date || new Date().toISOString().slice(0, 10),
            partyType: "Customer",
            partyName: visit.ownerName,
            modeOfPayment: data.paymentMode,
            bankAccount: data.paymentMode === "Cash" ? "Cash on Hand" : "HDFC Current",
            referenceNo: data.trxRef || visit.invoiceNo,
            paidAmount: paidNow,
            narration: `Payment received for ${visit.invoiceNo}`,
            references: [
              {
                invoiceNo: visit.invoiceNo,
                invoiceDate: visit.date,
                dueDate: effectiveDueDate || visit.date,
                invoiceAmount: data.totalAmount,
                outstanding: balanceDue,
                allocatedAmount: paidNow,
              },
            ],
          },
        });
      }
    } catch (e) {
      console.warn("[Accounting Auto-Post] Journal entry creation error:", e);
    }

    // 3. Update Clinical Visit Record
    if (data.prescriptionData !== undefined && data.prescriptionData !== null) {
      visit.prescriptionData = {
        ...(visit.prescriptionData || {}),
        ...data.prescriptionData,
      };
      visit.markModified("prescriptionData");
    }
    if (data.vitals) {
      const wUnit = data.vitals.weightUnit || "kg";
      const tUnit = data.vitals.tempUnit || "°C";
      const wVal = data.vitals.weight ?? data.vitals.weightKg;
      const tVal = data.vitals.temp ?? data.vitals.tempC;
      const wKg = wVal !== undefined ? (wUnit === "lb" ? +(wVal * 0.453592).toFixed(2) : wVal) : visit.vitals?.weightKg;
      const tRes = tVal !== undefined ? resolveTemp(tVal, tUnit) : undefined;
      const tC = tRes ? tRes.c : visit.vitals?.tempC;

      visit.vitals = {
        ...visit.vitals,
        weightKg: wKg,
        tempC: tC,
        complaint: data.vitals.complaint ?? visit.vitals?.complaint,
        weight: wVal,
        weightUnit: wUnit,
        temp: tVal,
        tempUnit: tRes ? tRes.unit : tUnit,
      };
    }
    if (data.date) visit.date = data.date;
    if (visit.prescriptionData && visit.date) {
      visit.prescriptionData = { ...visit.prescriptionData, dateOfVisit: visit.date };
      visit.markModified("prescriptionData");
    }
    visit.diagnosis = data.diagnosis || undefined;
    visit.clinicalNotes = data.clinicalNotes || undefined;
    visit.nextVisitDate = data.nextVisitDate || undefined;
    visit.nextVaccineDate = data.nextVaccineDate || undefined;
    visit.nextDewormingDate = data.nextDewormingDate || undefined;
    visit.items = data.items as any;
    visit.subtotal = data.subtotal;
    visit.billDiscount = data.billDiscount;
    visit.taxableAmount = data.taxableAmount;
    visit.gstAmount = data.gstAmount;
    visit.roundOff = data.roundOff;
    visit.totalAmount = data.totalAmount;
    visit.amountPaid = data.amountPaid;
    visit.balanceDue = balanceDue;
    visit.pendingAmount = pendingAmount;
    visit.paymentStatus = paymentStatus;
    (visit as any).paymentMode = data.paymentMode;
    if (effectiveDueDate) {
      visit.dueDate = effectiveDueDate;
      visit.paymentDueDate = effectiveDueDate;
    }
    
    const splitTotal = (data.paymentSplits ?? []).reduce((t, x) => t + x.amount, 0);
    const useSplits = !!data.paymentSplits?.length && Math.abs(splitTotal - data.amountPaid) < 0.01 && (visit.payments || []).length === 0;
    if (useSplits) {
      // One payment record per mode so each mode reaches the "Collections by mode" totals
      visit.payments = data.paymentSplits!.map((x, i) => ({
        ...paymentRecord,
        id: `${paymentRecord.id}-${i + 1}`,
        paymentId: `${paymentRecord.paymentId}-${i + 1}`,
        mode: x.mode,
        amount: x.amount,
        trxRef: x.trxRef || undefined,
      })) as any;
    } else if (data.amountPaid > 0) {
      const existingPayments = visit.payments || [];
      const sumExisting = existingPayments.reduce((s: number, p: any) => s + (p.amount || 0), 0);
      if (sumExisting < data.amountPaid) {
        const delta = Math.round((data.amountPaid - sumExisting) * 100) / 100;
        visit.payments = [
          ...existingPayments,
          {
            ...paymentRecord,
            amount: delta,
          } as any,
        ];
      } else if (existingPayments.length === 0) {
        visit.payments = [paymentRecord] as any;
      }
    }

    visit.status = status;
    visit.inventoryDeducted = true;
    if (balanceDue === 0 || visit.paymentRequestStatus === "pending") {
      (visit as any).paymentRequestStatus = balanceDue === 0 ? "collected" : "partial";
    }
    if (data.appointmentToken && !visit.appointmentToken) {
      visit.appointmentToken = data.appointmentToken;
    }
    visit.markModified("prescriptionData");
    visit.markModified("items");
    if (visit.vitals) visit.markModified("vitals");
    await visit.save();

    // Medicines removed from (or reduced on) an already-billed visit go back to inventory
    if (stockAlreadyTaken) {
      const removed = removedQuantities(itemsBefore, data.items as any[]);
      if (removed.length) {
        await restoreInvoiceStock({ invoiceNo: visit.invoiceNo, visitId: visit.visitId, inventoryDeducted: true, items: removed }, data.doctorName || "Bill edited", `Bill ${visit.invoiceNo} edited: item removed, stock returned`);
      }
    }

    // Billing is complete: only now do the doctor's lab orders reach the Laboratory queue and the follow-ups
    // get booked on the Appointments board (a draft prescription never triggers either).
    try {
      const rx: any = visit.prescriptionData || {};
      const bt = rx.followUpEntries?.BLOOD_TEST;
      await syncBloodTestsWithLabAndBilling({
        visit,
        bloodTests: Array.isArray(rx.bloodTests) ? rx.bloodTests : [],
        enabled: Boolean(rx.laboratoryRequired || (rx.followupRequired && bt?.enabled)),
        dueDate: bt?.dueDate || visit.date || new Date().toISOString().slice(0, 10),
        isSettled: true,
        sourceSection: "LABORATORY",
        syncBilling: false,
      });
      if (rx.followupRequired && rx.followUpEntries) {
        rx.followUpEntries = await bookFollowUpAppointments(visit, rx.followUpEntries);
        visit.markModified("prescriptionData");
        await visit.save();
      }
    } catch (orderErr) {
      console.warn("[finalizeVisitAndBillFn] Could not release lab orders / follow-up appointments:", orderErr);
    }

    // Auto-create Billing Reminder for pending dues
    if (balanceDue > 0 && effectiveDueDate) {
      try {
        const reminderId = await nextSeq("billing_reminder", "REM", 4);
        await BillingReminderModel.create({
          reminderId,
          invoiceNo: visit.invoiceNo || "",
          petName: visit.petName || "Patient",
          ownerName: visit.ownerName || "Pet Parent",
          ownerPhone: visit.ownerPhone || "",
          dueAmount: balanceDue,
          reminderType: "Payment Due",
          scheduledDate: effectiveDueDate,
          channel: "WhatsApp",
          priority: "Normal",
          status: "Pending",
          notes: `Pending balance on ${visit.invoiceNo} for ${visit.petName || "patient"} (Due: ${effectiveDueDate})`,
        });
      } catch (remErr) {
        console.warn("[finalizeVisitAndBillFn] Could not auto-create billing reminder:", remErr);
      }
    }

    // Auto-update linked appointment to "Completed"
    try {
      const appToken = data.appointmentToken || visit.appointmentToken;
      const complaintText = visit.vitals?.complaint || "";
      const tokenMatch = complaintText.match(/Token\s+([A-Za-z0-9-]+)/i);
      const extractedToken = appToken || (tokenMatch ? tokenMatch[1] : null);

      const orConditions: any[] = [];
      if (extractedToken) {
        orConditions.push({ "data.token": extractedToken }, { "data.token": String(extractedToken) });
        if (!isNaN(Number(extractedToken))) orConditions.push({ "data.token": Number(extractedToken) });
      }
      if (visit.petId) {
        orConditions.push({ "data.petId": visit.petId, "data.date": visit.date });
      }
      if (visit.petName) {
        orConditions.push({ "data.pet": new RegExp(`^${visit.petName}$`, "i"), "data.date": visit.date });
      }

      if (orConditions.length > 0) {
        await ErpRow.updateMany(
          { moduleId: "appointments", $or: orConditions },
          { $set: { "data.status": "Completed" } }
        );
      }
    } catch (appErr) {
      console.warn("[finalizeVisitAndBillFn] Could not update appointment status:", appErr);
    }

    // 4. Save into Clinical Reports & Medical Records Master (ErpRow with moduleId: "clinical_reports")
    try {
      const repId = await nextSeq("report", "REP", 4);
      const isVaccine = (data.items || []).some((i: any) => i.lineType === "Vaccine");
      const category = isVaccine ? "Consultation & Vaccines" : "Consultation & Rx";

      await ErpRow.create({
        moduleId: "clinical_reports",
        data: {
          reportId: repId,
          title: `OPD Clinical Consultation & Treatment — ${visit.diagnosis || "Health Review"}`,
          category,
          pet: visit.petName,
          petId: visit.petId,
          species: visit.species,
          breed: visit.breed,
          owner: visit.ownerName,
          ownerPhone: visit.ownerPhone,
          doctor: visit.doctorName || data.doctorName || "",
          date: visit.date || new Date().toISOString().slice(0, 10),
          status: "Verified & Signed",
          isNarrative: true,
          narrative: `Chief Complaint: ${visit.vitals?.complaint || "Clinical Consultation"}\n\nClinical Findings: ${visit.diagnosis || "Examination completed"}\n\nNotes & Advice: ${visit.clinicalNotes || "As prescribed."}\n\nPrescription (${visit.prescriptionNo}):\n${(data.items || []).map((it: any) => `• ${it.name} (Qty: ${it.quantity}) - ${it.dosageInstructions || "As advised"}`).join("\n")}`,
          totalAmount: visit.totalAmount,
        },
      });
    } catch (e) {
      console.warn("[Clinical Reports Auto-Save] Error creating report record:", e);
    }

    // 5. Auto-sync Next Visit Date to Appointments Queue
    if (data.nextVisitDate && !(visit.prescriptionData as any)?.followUpEntries) {
      try {
        const nextToken = Math.floor(100 + Math.random() * 900);
        await ErpRow.findOneAndUpdate(
          {
            moduleId: "appointments",
            "data.petId": visit.petId,
            "data.date": data.nextVisitDate,
          },
          {
            $set: {
              moduleId: "appointments",
              data: {
                token: nextToken,
                petId: visit.petId,
                pet: visit.petName,
                species: visit.species || "Canine",
                breed: visit.breed || "Standard",
                owner: visit.ownerName,
                phone: visit.ownerPhone,
                doctor: visit.doctorName || "",
                reason: `Follow-up Consultation: ${data.diagnosis || "Post-treatment review"}`,
                slot: "09:30 AM",
                date: data.nextVisitDate,
                status: "Scheduled",
                priority: "Follow-up",
                createdAt: new Date().toISOString(),
              },
            },
          },
          { upsert: true }
        );
      } catch (appErr) {
        console.warn("[Appointment Auto-Sync] Warning during appointment sync:", appErr);
      }
    }

    return toPlain<any>(visit.toObject ? visit.toObject() : visit);
  }));

export const deleteVisitFn = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ visitId: z.string() }).parse(data))
  .handler(tenantScoped(async ({ data }: { data: { visitId: string } }) => {
    await connectDB();
    await ClinicalVisit.deleteOne({ visitId: data.visitId });
    return { success: true };
  }));

export const updateVisitDateFn = createServerFn({ method: "POST" })
  .validator((raw: unknown) =>
    z.object({
      visitId: z.string().min(1),
      date: z.string().min(1),
    }).parse(raw)
  )
  .handler(tenantScoped(async ({ data }: { data: { visitId: string; date: string } }) => {
    await connectDB();
    const visit = await ClinicalVisit.findOne({ visitId: data.visitId });
    if (!visit) throw new Error(`Visit ${data.visitId} not found`);
    const cleanDate = String(data.date).slice(0, 10);
    visit.date = cleanDate;
    if (visit.prescriptionData) {
      visit.prescriptionData = {
        ...visit.prescriptionData,
        dateOfVisit: cleanDate,
      };
      visit.markModified("prescriptionData");
    }
    await visit.save();
    return toPlain<any>(visit.toObject ? visit.toObject() : visit);
  }));

export const getLatestVisitFn = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ petId: z.string(), excludeVisitId: z.string().optional() }).parse(data))
  .handler(tenantScoped(async ({ data }) => {
    await connectDB();
    const query: any = { petId: data.petId, status: "Completed" };
    if (data.excludeVisitId) {
      query.visitId = { $ne: data.excludeVisitId };
    }
    const visit = await ClinicalVisit.findOne(query).sort({ date: -1, createdAt: -1 }).lean();
    return toPlain<any>(visit);
  }));

export const getPatientHistoryFn = createServerFn({ method: "GET" })
  .validator(
    (data: unknown) =>
      z.object({
        petId: z.string().optional(),
        petName: z.string().optional(),
        excludeVisitId: z.string().optional(),
      }).parse(data)
  )
  .handler(tenantScoped(async ({ data }) => {
    await connectDB();
    await ensureVisitsSeeded();

    const clauses: any[] = [];
    if (data.petId && data.petId.trim()) {
      clauses.push({ petId: data.petId.trim() });
    }
    if (data.petName && data.petName.trim()) {
      clauses.push({ petName: { $regex: new RegExp(`^${data.petName.trim()}$`, "i") } });
    }

    if (clauses.length === 0) return [];

    const query: any = { $or: clauses };
    if (data.excludeVisitId) {
      query.visitId = { $ne: data.excludeVisitId };
    }

    const visits = await ClinicalVisit.find(query)
      .sort({ date: -1, createdAt: -1 })
      .limit(30)
      .lean();

    return toPlain<any[]>(visits);
  }));

export const getUpcomingFollowUpsFn = createServerFn({ method: "GET" })
  .validator((data: unknown) => z.object({ daysAhead: z.number().optional() }).parse(data))
  .handler(tenantScoped(async ({ data }) => {
    await connectDB();
    const daysAhead = data.daysAhead ?? 14;
    const today = new Date().toISOString().slice(0, 10);
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + daysAhead);
    const futureDateStr = futureDate.toISOString().slice(0, 10);

    const visits = await ClinicalVisit.find({
      nextVisitDate: { $gte: today, $lte: futureDateStr },
    })
      .sort({ nextVisitDate: 1 })
      .limit(50)
      .lean();

    return toPlain<any[]>(visits.map((v: any) => ({
      visitId: v.visitId,
      petId: v.petId,
      petName: v.petName,
      ownerId: v.ownerId,
      ownerName: v.ownerName,
      ownerPhone: v.ownerPhone,
      species: v.species,
      breed: v.breed,
      nextVisitDate: v.nextVisitDate,
      nextDewormingDate: v.nextDewormingDate,
      doctorName: v.doctorName,
      diagnosis: v.diagnosis,
    })));
  }));

export const getVisitByIdFn = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ visitId: z.string().min(1) }).parse(raw))
  .handler(tenantScoped(async ({ data }: { data: { visitId: string } }) => {
    await connectDB();
    const visit = await ClinicalVisit.findOne({ visitId: data.visitId }).lean();
    if (!visit) return null;
    return toPlain<any>(visit);
  }));

// ─── Doctor → Receptionist Payment Handoff ───────────────────────────────────

const RequestPaymentZ = z.object({
  visitId: z.string().min(1),
  requestedBy: z.string().optional(),
  totalAmount: z.number().optional(),
  pendingAmount: z.number().optional(),
  subtotal: z.number().optional(),
  billDiscount: z.number().optional(),
  taxableAmount: z.number().optional(),
  gstAmount: z.number().optional(),
  roundOff: z.number().optional(),
  items: z.array(z.any()).optional(),
});

/** Doctor calls this to push the visit into the receptionist's "Pending Collections" queue. */
export const requestPaymentFn = createServerFn({ method: "POST" })
  .validator((raw: unknown) => RequestPaymentZ.parse(raw))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof RequestPaymentZ> }) => {
    await connectDB();
    const updateFields: any = {
      paymentRequestedAt: new Date().toISOString(),
      paymentRequestStatus: "pending",
      status: "Awaiting Payment",
    };
    if (data.totalAmount !== undefined) {
      updateFields.totalAmount = data.totalAmount;
      updateFields.pendingAmount = data.pendingAmount !== undefined ? data.pendingAmount : data.totalAmount;
      updateFields.balanceDue = updateFields.pendingAmount;
    }
    if (data.subtotal !== undefined) updateFields.subtotal = data.subtotal;
    if (data.billDiscount !== undefined) updateFields.billDiscount = data.billDiscount;
    if (data.taxableAmount !== undefined) updateFields.taxableAmount = data.taxableAmount;
    if (data.gstAmount !== undefined) updateFields.gstAmount = data.gstAmount;
    if (data.roundOff !== undefined) updateFields.roundOff = data.roundOff;
    if (data.items !== undefined) updateFields.items = data.items;

    const updated = await ClinicalVisit.findOneAndUpdate(
      { visitId: data.visitId },
      { $set: updateFields },
      { new: true },
    ).lean();
    if (!updated) throw new Error(`Visit ${data.visitId} not found`);
    return toPlain<any>(updated);
  }));

/** Receptionist polls this to see all visits awaiting payment collection. */
export const listPaymentRequestsFn = createServerFn({ method: "GET" }).handler(tenantScoped(async () => {
  await connectDB();
  const visits = await ClinicalVisit.find({ paymentRequestStatus: "pending" })
    .sort({ paymentRequestedAt: 1 })
    .lean();
  return toPlain<any[]>(visits);
}));

const CollectReceptionistPaymentZ = z.object({
  visitId: z.string().min(1),
  paymentMode: z.enum(["UPI", "Cash", "Card", "NetBanking", "Cheque", "Account Due"]).default("Cash"),
  amountPaid: z.number().min(0),
  trxRef: z.string().optional(),
  notes: z.string().optional(),
  recordedBy: z.string().optional(),
  dismiss: z.boolean().optional(),
});

/** Receptionist records the payment and marks the request as collected / dismissed. */
export const collectReceptionistPaymentFn = createServerFn({ method: "POST" })
  .validator((raw: unknown) => CollectReceptionistPaymentZ.parse(raw))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof CollectReceptionistPaymentZ> }) => {
    await connectDB();

    if (data.dismiss) {
      const dismissed = await ClinicalVisit.findOneAndUpdate(
        { visitId: data.visitId },
        { $set: { paymentRequestStatus: "dismissed" } },
        { new: true },
      ).lean();
      return toPlain<any>(dismissed);
    }

    const visit = await ClinicalVisit.findOne({ visitId: data.visitId }).lean() as any;
    if (!visit) throw new Error(`Visit ${data.visitId} not found`);

    const newAmountPaid = (visit.amountPaid || 0) + data.amountPaid;
    const newBalanceDue = Math.max(0, (visit.totalAmount || 0) - newAmountPaid);
    const newPendingAmount = newBalanceDue;
    const newPaymentStatus: "Full" | "Partial" | "Unpaid" =
      newBalanceDue <= 0 ? "Full" : newAmountPaid > 0 ? "Partial" : "Unpaid";

    const paymentRecord = {
      id: `PAY-${Date.now()}`,
      paymentId: `PAY-${Date.now()}`,
      mode: data.paymentMode,
      amount: data.amountPaid,
      trxRef: data.trxRef,
      timestamp: new Date().toISOString(),
      recordedBy: data.recordedBy || "Receptionist",
      notes: data.notes,
    };

    const updated = await ClinicalVisit.findOneAndUpdate(
      { visitId: data.visitId },
      {
        $set: {
          amountPaid: newAmountPaid,
          balanceDue: newBalanceDue,
          pendingAmount: newPendingAmount,
          paymentStatus: newPaymentStatus,
          status: newBalanceDue <= 0 ? "Paid" : "Billed",
          paymentRequestStatus: "collected",
          paymentMode: data.paymentMode,
        },
        $push: { payments: paymentRecord },
      },
      { new: true },
    ).lean();

    return toPlain<any>(updated);
  }));

