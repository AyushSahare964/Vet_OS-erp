# Codebase analysis: Clinical Consultation modal (VisitWorkspaceModal) for single-page redesign

Paths are relative to `C:/Guidelify/Multi-tenent/src/`. "Cited" = read directly from code (file:line). Inferences are labelled. Source is the local repo, so citations are file paths, not URLs.

## 1. How is the current workflow structured (files, sizes, tabs, sections, nav, right panel)?

### Takeaway
A 3,536-line modal (`VisitWorkspaceModal`) owns the tab switch, all billing/settlement UI and the finalized preview inline. The 2,471-line `PrescriptionWorkflow` renders sections 0-10 plus the right-hand "Prescribed Items" panel. The consultation tab is always mounted (hidden via CSS); the billing tab is conditionally rendered.

### Cited Findings
- File sizes: `components/erp/clinical/VisitWorkspaceModal.tsx` 3536 lines; `prescription/PrescriptionWorkflow.tsx` 2471; `prescription/InventoryItemSection.tsx` 1365; `prescription/LaboratoryOrderSection.tsx` 738; `PrescriptionPrintView.tsx` 562; `prescription/LivePrescriptionSummaryPanel.tsx` 496; `InvoicePrintView.tsx` 456; `prescription/FollowUpSection.tsx` 451; `prescription/CatalogueSearch.tsx` 417; `SectionJumpBar.tsx` 210; `ConsultationFeeSection.tsx` 185; `SectionCard.tsx` 172.
- Tab state: `const [tab, setTab] = useState<"consultation"|"billing"|"completed">` at VisitWorkspaceModal.tsx:158. Tab buttons "1. Doctor Rx & Diagnosis", "2. Billing & Settlement (₹total)", and (only if `finalizedVisit`) "3. Finalized Rx & Bill" at :1627-1654.
- Consultation body is ALWAYS mounted: `<div className={cn("space-y-5", tab !== "consultation" && "hidden")}>` at :1668, so `PrescriptionWorkflow` state survives tab switches. Billing is `{tab === "billing" && (...)}` at :1775 (unmounted when not active); completed is `{tab === "completed" && finalizedVisit && ...}` at :2385.
- Modal chrome: `Dialog`/`DialogContent` `h-[92vh] w-[96vw] max-w-[1480px]` at :1585-1586; header (pet/owner/visit id, "Previous History (n)" button, tab pills) :1588-1656; one scroll container `scrollContainerRef` (`flex-1 overflow-y-auto`) at :1667; `useEffect` scrolls it to top whenever `tab` changes (:163-167).
- Pre-section widgets in the modal: allergy banner (:1670-1705, uses `visit.allergies`/`petDetails.allergies`), "Attending vet" select (:1708-1725, writes `activeVisit.doctorName`).
- Sections (all in `PrescriptionWorkflow.tsx`, 2-col grid `grid-cols-1 lg:grid-cols-3`, left `lg:col-span-2`, right sticky) :1643-2468:
  - 0 Vitals `#sec-vitals` :1647 (plain div, not SectionCard)
  - 1 History `#sec-history` :1794 (SectionCard)
  - 2 Symptoms `#sec-symptoms` :1877 (SectionCard; triage badge)
  - 3 Findings `#sec-findings` :2098 (SectionCard)
  - 4 Treatment `#sec-treatment` :2236, containing 4 `InventoryItemSection`s: immediate meds (:2250, hidden when `advisedMode`), prescribed meds (:2272), injectables (:2295, hidden in advisedMode), consumables (:2317, hidden in advisedMode)
  - 5 Fee `ConsultationFeeSection #sec-fee` :2338
  - 6 Follow-up `FollowUpSection #sec-followup` :2354
  - 7 Laboratory `LaboratoryOrderSection #sec-laboratory` :2367
  - 8 Animal Food (`InventoryItemSection`, `catalogueType="food"`) :2381; 9 Prescribed Food :2401; 10 Accessories :2422
- Jump nav: `jumpSections` array (11 entries, ids sec-vitals ... sec-accessories, each with `isDirty`) built at PrescriptionWorkflow.tsx:805-817 and pushed UP to the modal through `onJumpSectionsChange` in a `useEffect` (:819-836); modal stores in `rxJumpSections` (VisitWorkspaceModal.tsx:159) and renders `<SectionJumpBar>` only when `tab === "consultation"` (:1659-1664). `SectionJumpBar.tsx:75-95` scrolls via `document.getElementById(id)` + `target.closest(".overflow-y-auto")`; :96-99 auto-tracks active section on vertical scroll. PrescriptionWorkflow has its own copy of that scroll logic (`focusAndScrollToSection`, :1313-1351, also `.closest(".overflow-y-auto")`).
- Right panel "Prescribed Items": `LivePrescriptionSummaryPanel` in `<div className="self-start sticky top-0">` at PrescriptionWorkflow.tsx:2442-2467. Props (LivePrescriptionSummaryPanel.tsx:24-46) take all 8 item arrays + lab tests + fee, "Save All Draft"/"Proceed to Billing"/Clone/History callbacks, `overallDiscountPercent`. It computes its own per-section totals and `grandTotal` (:85-119) via local summing, NOT via `billSummary` from the modal.
- Billing tab layout: `grid lg:grid-cols-3`; left 2 cols = "Invoice Itemization" card with Bill Type select (:1779-1796) + editable lines table (qty, price, discount, GST, total, remove; :1798-2002); right col = "Billing & Settlement" card (:2007-2381) containing summary rows, "Discount on Total" input, Full/Partial toggle, amount paid, remaining, payment mode, trx ref, notes, `Finalize` button (:2258), and "Send to Receptionist for Payment Collection" button (:2295-2377, hidden when `isReceptionist`).
- Completed tab (:2385 to ~3280, ~900 lines) contains inline Rx and Invoice preview cards with DOM ids `prescription-preview-card` (:2530) and `invoice-preview-card` (:2968), printed via `printOrSaveDocumentAsPdf(elementId, title)` (:1576-1582).
- Separate print dialogs: `PrescriptionPrintView` (props `visit, open, onClose`; :3289-3296, can preview an unsaved draft) and `InvoicePrintView` (:3299-3305; `showInvoicePrint` is never set true inside the modal, per grep, so effectively unused).
- Previous History slide-in panel (`framer-motion`, `AnimatePresence`, `absolute inset-0` backdrop) at :3307-~3530, modal-relative positioning; has "copy previous Rx" via `handleCopyPreviousRx` (:402, used at :3519).
- Dead/legacy code in the modal (each symbol appears exactly once in the file, i.e. defined but never called): `handleAddMedicineFromCatalog`, `handleAddFoodItem`, `handleAddAccessoryItem`, `handleAddBloodTest`, `handleAddVaccineRecord`, `handleAddServiceLine`, `handleSetConsultationFee`, plus their state (`selectedMedicine`, `foodItems`, `accessoryItems`, `newFood*`, `newAcc*`, `vaccineRecords`, `bloodTests`, `foodPurchases` etc., :186-243) and `filteredCatalog/foodCatalog/accessoryCatalog` memos (:631-710). Verified by grep count only; the `handleAdd*` fns were counted as 1 occurrence (definition only).
- No dedicated "Doctor advice" section exists. Closest: per-item "Parent Advice / Notes" in `InventoryItemSection.tsx:928-931` (`note` field, :65) and history/clinical notes (`previousHistory`, `clinicalNotes`). A grep for "advice" in clinical/ found nothing else. (`advisedMode` is a different concept: receptionist "Doctor-Advised Medicine" mode.)

### Inferences
- Merging into one page is mostly a layout job, since the consultation subtree is already mounted persistently and the billing UI is plain JSX in the modal.
- The modal is effectively three components in one file; roughly 1,000 lines are dead legacy handlers/state, so cleanup shrinks the target.
- "Doctor advice" is a new section (or maps to history/notes); it needs a data field decision (assumption: could reuse `prescriptionData` or add a field to the `ADVICE`-style section; no existing server section key for it).

### Gaps
- Did not read every line of the billing table (lines 1898-1960, discount/GST cells) or the Rx/Invoice preview JSX (2490-3280) in detail.
- Did not read symptoms/findings/vitals JSX bodies in full.

## 2. What state is held, how is it saved, how do items flow into invoice lines?

### Takeaway
Two parallel state holders: `PrescriptionWorkflow` holds per-section item arrays + dirty tracking; the modal holds a separate `lines: BillLine[]` bill and payment state. Sections save individually to the server, which returns bill lines that overwrite the modal's `lines` via `onSyncLines`; this is the main coupling to preserve.

### Cited Findings
- Modal state count: 70 `useState`, 8 `useEffect`, 3 `useRef`, 9 `useMemo/useCallback` (grep counts). Live ones: `activeVisit`, `visitDate`, `tab`, `prescriptionData`, `lines` (:196), `overallDisc` (:198, absolute-value or % on whole bill), `billType` (:246), payment: `paymentType, paymentMode, trxRef, paymentNotes, amountReceived, hasManuallyEditedAmount` (:247-252), flags `isFinalizing`, `isSyncingPrescription` (:257), `finalizedVisit`, send-to-receptionist flags (:263-266), `historyVisits`, `petDetails`, `catalogItems`, `doctorsList`, `rxJumpSections`.
- Workflow state (PrescriptionWorkflow.tsx): ~14 section states: vitals (weight/temp + units, :293-304), `previousHistory` :322, symptoms (:329-341, many dropdown refs), findings (:344-355), `immediateMedicines/prescribedMedicines/injectables/consumables` (:436-516, 658-672), `consultationFee/Preset` (:528-529), `followUp` (:579), `laboratory` (:604), `animalFood/prescribedFood/accessories` (:620-655), `overallDiscount` % (:1000), `version`+`versionRef` (:314-315), `lastSaved` snapshot map (:675-705), `sectionStatus`, `sectionSavedAt`, `isSavingAll`, `isProceeding`.
- Dirty detection: per-section `serializeSectionState(...) !== lastSaved[KEY]` memos (:715-786); `hasAnyDirtySection` :788.
- Per-section save: `executeSaveSection(sectionKey, payload)` :842-916 calls `savePrescriptionSectionFn` with `version: versionRef.current` (optimistic concurrency); on success updates `versionRef`, `lastSaved`, and calls `onVisitUpdated(res.visit)` and `onSyncLines(res.visit.items)` (:882-887); on `CONFLICT_VERSION` it toasts and calls `onRefreshVisit`. Before saving any non-FEE section it auto-saves the fee once if not on the bill (`feeOnBillRef`, :839-849).
- Save buttons: each section has its own save (`Save Immediate Meds ✓` etc., via `SectionCard`/`InventoryItemSection` `onSave`, `isDirty`, `status`, `lastSavedAt`). Handlers :919-969. `handleSaveAllDraft` :972-997 saves dirty sections sequentially (not parallel, because of shared version).
- Proceed to Billing: `handleProceed` (PrescriptionWorkflow.tsx:1175-1288) builds `billableLines = buildCurrentBillableLines()` (:1003-1172; maps fee, immediate meds, prescribed meds with itemCode only, injectables, animal food, prescribed food, accessories, consumables, lab tests to line objects tagged `sourceType: "RX_ITEM"|"RX_CONSULT"`, `rxSection`), builds an `rxSnapshot`, calls modal `onProceedToBilling` (which does `setTab("billing")` first, maps lines into `lines`, then `handleSavePrescription`, VisitWorkspaceModal.tsx:573-628), then saves all dirty sections one at a time in the background while raising `onBackgroundSyncStateChange(true/false)`. The modal's Finalize button is disabled while `isSyncingPrescription` (:2260).
- GST rate hard-codes: 12% pharmacy, 18% food/accessory/lab/fee-only-if-GST in `buildCurrentBillableLines` (:1017, 1042, 1060, 1077, 1093, 1109, 1125, 1141, 1158), keyed on `visit?.billType`, while the modal separately controls `billType` state (:246). Two sources for bill type.
- Overall discount exists twice: Workflow `overallDiscount` % folded into every line's `discountPercent` (:1165-1170) and shown in summary panel (`onOverallDiscountChange`), versus modal `overallDisc` applied after GST in `billSummary` (:1198-1264, 2047-2069). Potential double application.
- `lines` refreshed from several places: initial effect from `visit.items` (:965-1025, filters out `PRESCRIBED_MED` rows and zero-price non-injectable rows), `loadFreshVisit` (:268-335), `onSyncLines` (:1757-1762), `handleProceedToBilling`, `handleSavePrescription`.
- Props crossing modal to workflow (VisitWorkspaceModal.tsx:1728-1772): `visit, visitDate, onVisitDateChange, prescriptionData, petDetails, catalogItems, onSavePrescription, onProceedToBilling, onOpenPrint, doctorName, onJumpSectionsChange, onPrescriptionDataChange, onBackgroundSyncStateChange, advisedMode, onVisitUpdated, onSyncLines, onRefreshVisit, onClonePrevious, onViewHistory, pastVisits`. Workflow is remounted per visit via `key={activeVisit?.visitId || visit?.visitId}`.
- `isSettled` in workflow = `visit.status` in Paid/Settled/Closed (:308-310) and locks all sections (`isLocked`), while the modal's "completed" detection uses a broader test (status PAID/Settled/Paid/Completed, `paymentRequestStatus === "collected"`, or amountPaid>=total; :339-345, 1003-1009). Two different definitions.

### Inferences
- The `lines` array is a derived/serialized view of the Rx item arrays plus manual billing edits (qty/price/discount/GST edited only in the billing table). In a single-page layout both must be visible at once, so "edit price in billing table" vs "edit price in section" will conflict unless one is made canonical (inference; the server currently makes the Rx section arrays canonical on every section save by replacing that section's lines).
- Once billing is always visible, `handleProceed` as "navigation + background save" disappears; replace with "Save all then Finalize", and keep the sequential-save ordering rule.

### Gaps
- Did not read client `InventoryItemSection` price/discount edit internals; did not verify whether billing-table edits (price/qty) are written back into section arrays (they are not, from code read: `updateLine` only mutates `lines`, :1107-1123), so a later section re-save overwrites them (inference from server "replace-set for this section's lines", clinical.ts ~:1075).

## 3. Totals, discount, stock and server functions

### Takeaway
Totals are computed client-side with `moneyUtils` and sent to `finalizeVisitAndBillFn`, which does FEFO stock deduction, journal posting, follow-up booking. Draft section saves also adjust inventory stock by delta, so stock is touched BEFORE finalization.

### Cited Findings
- `billSummary` useMemo (VisitWorkspaceModal.tsx:1199-1264) uses `calcLineItem`, `calcBillSummary`, `roundMoney`, `addMoney` from `lib/utils/moneyUtils.ts` (:12-160). Per-line discount (percentage|fixed), per-line GST (`gstApplicable`, falls back to bill-wide `billType`; Consultation never taxed, :1214), overall discount applied after GST and capped at pre-GST subtotal (:1240-1251), integer round-off (:1253-1263).
- Payment: auto-fills `amountReceived = totalAmount` when `paymentType === "full"` (effect :1385-1389); `pendingAmount`, `paymentStatus` Full/Partial/Unpaid (:1391-1398); validation only blocks over/negative amount (:1403-1407).
- Finalize gate `handleFinalize` :1470-1574: requires `diagnosis.trim() || lines.length > 0`, no `paymentValidationError`; sends everything (visit identity, rx snapshot `prescriptionData`, vitals, items with computed calc fields, totals, `amountPaid`, `pendingAmount`, `paymentStatus`, `paymentMode`, `trxRef`, notes) to `finalizeVisitAndBillFn` (:1562); then `setFinalizedVisit(updated)`, `setTab("completed")`, `onVisitFinalized`, dispatches window events `visits:changed` and `invoices:changed` (:1564-1568).
- "Send to Receptionist" calls `requestPaymentFn` with totals + items (:2306-2333) then closes modal after 700 ms (:2345-2347); a second variant exists in completed tab (:2453).
- Server (`lib/mongodb/serverFns/clinical.ts`, 1995 lines): `savePrescriptionFn` :299; `savePrescriptionSectionFn` :751 (replaces that section's lines on the bill unless settled, :1075+; runs `applyInventoryStockDelta` for stock-backed sections IMMEDIATE_MED, INJECTABLE, ANIMAL_FOOD, PRESCRIBED_FOOD, ACCESSORY, CONSUMABLE and PRESCRIBED_MED lines that have `quantityBase`, :946-960, 1067-1070, helper :429-462 which `$inc`s `InventoryItem.currentStock` by -delta and clamps negatives); `finalizeVisitAndBillFn` :1288 (FEFO batch deduction from `StockBatch` plus `InventoryItem.currentStock` decrement + ledger, only if `!visit.inventoryDeducted`, :1370-1440; restores stock for removed lines on re-save via `restoreInvoiceStock`, :1324-1326, 1601-1605; posts double-entry journal :1448-1500; books follow-up appointments and lab blood-test follow-ups :1609-1623; pending-balance reminder/due entry ~:1637-1650); `getVisitByIdFn` :1867; `requestPaymentFn` :1892.
- Other server fns used by the modal: `getItemsFn` (inventory catalogue), `getLatestVisitFn`, `getPatientHistoryFn`, `listApprovedDoctorsFn`, `getPetFn`, `updateVisitDateFn` (workflow :~250), `setDoctorSignatureFn`, `listDoctorSignaturesFn`.

### Inferences
- Stock is decremented in two places (section-delta at draft save, FEFO at finalize), so the server presumably guards via `inventoryDeducted`; a single-page design that auto-saves more often will trigger more delta calls (risk of drift if saves race; the existing sequential-save + version check mitigates).
- Combined with the item above, "Save per section" semantics must be preserved on one page, or replaced with autosave, but stock-affecting sections should keep explicit idempotent save.

### Gaps
- Did not inspect `savePrescriptionSectionFn` lines 1075-1280 in full (billing sync and FOLLOWUP/LABORATORY handling), nor `finalizeVisitAndBillFn` idempotency edge cases.
- Did not verify whether the two overall-discount mechanisms are intended to be mutually exclusive.

## 4. Coupling hot spots and risks of merging the two tabs

### Takeaway
Biggest risks: duplicated discount/bill-type/settled logic, `.overflow-y-auto` scroll-parent lookups, `tab`-keyed initialization/effects, the `lines` vs section source-of-truth overlap, and 5+ callers of the modal.

### Cited Findings
- Effects keyed to tab/open: `useEffect([tab])` scroll-to-top (:163-167); `useEffect([open, visit?.visitId, ...])` picks initial tab and loads catalogue/fresh visit/pet/history (:337-361); `useEffect([visit, open])` re-initializes vitals, notes, dates, `overallDisc`, `lines` from props and re-picks tab (:965-1025). That last effect resets `lines` whenever the `visit` prop identity changes, a risk when always-on billing sits beside live editing. `loadFreshVisit` also forces `setTab("billing")`/`"completed"` (:318-330).
- Role-based tab routing: receptionist (and `openedFromReception`, or `paymentRequestStatus === "pending"`) opens straight on billing (:350-351, :1017); `initialTab` prop used by callers `ClinicHome.tsx:629`, `ConsultationQueue`, etc. (`StartConsultPicker`, `ConsultationQueue.tsx:200` pass `initialTab="consultation"`). A single page needs a replacement for "receptionist sees only billing".
- Hard-wired `.overflow-y-auto` scroll parent: `SectionJumpBar.tsx:81` and `PrescriptionWorkflow.tsx:1317` (`closest(".overflow-y-auto")`), plus `scrollContainerRef` in the modal. If the new layout has several scroll containers or sticky panes, jump scroll will target the wrong element.
- Jump bar and sticky Rx panel assume a single scroll column (`sticky top-0` at PrescriptionWorkflow.tsx:2443); adding a second sticky settlement panel will compete with it for the right column.
- Section DOM ids (`sec-*`) are global `document.getElementById` targets, fine on one page but fragile if two modals/instances render.
- "Edit in Rx" link in billing rows jumps back with `setTab("consultation")` (:1852) and "Edit Consultation" in completed tab (:2413); both become scroll/focus actions.
- Print: `PrescriptionPrintView` takes `visit` and can preview the draft (:3289-3296); `printOrSaveDocumentAsPdf` works by DOM id of cards rendered ONLY in completed tab (:2530, :2968). On a single page those are not in the DOM before finalize, so keep them in the completed state or print views.
- Modal-only assumptions: `Dialog` with `h-[92vh]`; history panel is `absolute inset-0` inside DialogContent (:3307+); `window.dispatchEvent` for `visits:changed` and `invoices:changed`; `onClose` called 700 ms after "send to receptionist".
- Callers of `VisitWorkspaceModal` (grep): `clinic/ClinicDashboard.tsx:184`, `clinic/ClinicHome.tsx:629`, `doctor/patient/PatientPage.tsx:271`, `erp/clinical/StartConsultPicker.tsx:173`, `erp/crm/Patient360Profile.tsx:1830`, `erp/crm/PetOwnerCrmHub.tsx:829`, `erp/hubs/ConsultationQueue.tsx:200` (7 sites; one passes `advisedMode`, found via the receptionist flow file listed near `ConsultationQueue`-style usage). No route-based page for the consultation exists; it is only opened as a dialog.
- Data gating quirks: vitals defaults to "24.5"/"38.5" in modal state (:170-171) though the workflow uses empty-when-missing; `PrescribedMed` lines without `itemCode` are advice only and filtered from the bill (:1048-1049 and modal filter :979-983); injectables are grouped into one billing row (`renderInjectionRow`, :1267, :1813-1815).
- Unit test only for catalogue filter: `prescription/__tests__/catalogueFilter.test.ts`; no tests found for billing or workflow logic.

### Inferences
- The `[visit, open]` re-init effect is the highest-risk piece (it clobbers `lines`, notes and tab); with live editing and billing co-visible it should run only on visit id change.
- Because section saves return lines that overwrite `lines`, a user editing billing price/discount then saving a section will lose the billing edit (already true today across tabs; becomes more visible on one page).

### Gaps
- Did not read call sites in `PatientPage`, `Patient360Profile`, `PetOwnerCrmHub` beyond props; did not check Playwright/e2e tests (none searched).

## 5. Reusable pieces that can be embedded as a panel

### Takeaway
There is NO standalone settlement component: the settlement card is inline JSX in the modal (:2007-2381). It would be extracted first. Other reusable parts exist.

### Cited Findings
- Reusable now: `LivePrescriptionSummaryPanel` (presentational plus actions; props listed above), `SectionCard` (`SaveStatus` type, `isDirty`, `onSave`, `lastSavedAt`), `InventoryItemSection`, `ConsultationFeeSection`, `FollowUpSection`, `LaboratoryOrderSection`, `SectionJumpBar` (accepts `sections` + `className`), `ActiveSchemeBanner`, `TriageBadge`, `CatalogueSearch`.
- `lib/utils/moneyUtils.ts` exports pure fns: `calcLineItem`, `calcBillSummary`, `roundMoney`, `addMoney`, `validateDiscount`, `groupInjectableRows`, `distributeTotal`, `discountGroup`, `savedOverallDiscount`, `billBreakdown`, `tallyDayCash` etc. (:12-298): safe to reuse for a `useBillSummary(lines, billType, overallDisc)` hook.
- Other payment UIs elsewhere in `components/erp/billing/`: `PartialPaymentModal.tsx`, `PaymentInModal.tsx`, `InvoiceDetailModal.tsx`, `NewSalesInvoiceModal.tsx`. Not inspected in detail, so reuse is unverified (could duplicate or diverge from modal inline logic).
- Print components `PrescriptionPrintView`, `InvoicePrintView` are standalone dialogs (props `visit, open, onClose`) so they embed unchanged.

### Inferences
- Extraction candidates, in order: `BillingTable` (:1798-2002 and `renderInjectionRow`), `SettlementPanel` (:2007-2381), `PaymentForm` (mode/ref/notes), `FinalizedPreview` (:2385-3280), `HistoryPanel` (:3307+).

### Gaps
- Did not compare the billing-folder payment modals with the inline panel; may share logic worth consolidating.

## 6. Estimated staged refactor plan and risks (labelled estimates)

### Takeaway
A staged approach in about 5 steps keeps behavior safe: dead code removal, extraction without layout change, single-owner state/hook, embed settlement in the right column, then single-page layout and nav changes.

### Cited Findings
(Plan is an inference; facts above.)

### Inferences
1. Stage 0 (small, safe): delete dead legacy handlers/state (item 1 list); add characterization tests for `billSummary` math and `buildCurrentBillableLines`. Low risk.
2. Stage 1: extract from modal, with NO UI change: `useBillSummary`, `BillingTable`, `SettlementPanel` (receives `billSummary`, payment state/handlers, `onFinalize`, `onSendToReceptionist`), `FinalizedPreview`, `HistoryPanel`. Behavior-identical, medium effort; verify finalize payload byte-for-byte.
3. Stage 2: unify state ownership. Choose one `isSettled` definition, one `billType` source, one overall-discount mechanism (resolve Workflow % vs modal absolute/%), narrow the `[visit, open]` effect to visit-id change only. Highest risk of regressions in totals; add tests.
4. Stage 3: embed `SettlementPanel` under or beside the sticky Prescribed Items panel (right column), or make the right column a two-part sticky stack (summary on top, settlement below); keep the billing table either as a collapsible "Invoice review" section at the bottom of the left column or inside the right panel. Remove the `tab` switch and `hidden` wrapper; keep `completed` as a post-finalize state/view. Replace `setTab` links with scroll-to-section. Medium risk (sticky layout at 1480 px modal width: right column is ~1/3 of the width, billing table with 7 columns needs more width, so a full-width bottom section is likelier than the narrow column; estimate).
5. Stage 4: nav and validation. Extend `SectionJumpBar` with "Billing" and "Doctor advice" anchors; add an "Advice" section (new field/section key needs server support in `savePrescriptionSectionFn` and print views); replace "Proceed to Billing" with "Save all and review" (still sequential saves) and gate Finalize on `isSyncingPrescription` and no dirty sections; role handling: receptionist view shows only the billing region or a compact layout.
6. Risks: stock double-adjust under auto-save; lost billing-table edits when sections re-save (needs a rule: billing edits vs Rx edits); jump-scroll against `.overflow-y-auto`; print DOM ids only in completed view; 7 call sites with differing `initialTab`/`advisedMode` semantics; vitals default values; GST rate sources differing (visit.billType vs modal billType); large re-render cost since 70 states in one component and all sections mounted on one screen (performance, estimate).
7. Rough size (estimate): stages 0-1 about 1-2 days; stage 2 about 1-2 days with tests; stage 3 about 2-3 days incl. responsive layout; stage 4 about 2-3 days incl. new advice section and server work. Treat as order-of-magnitude only.

### Gaps
- No performance profiling was done; no screenshots of the running UI were taken (code read only).
- Whether receptionists should see the full consultation or only billing on the single page is a product decision, not answered by the code.
