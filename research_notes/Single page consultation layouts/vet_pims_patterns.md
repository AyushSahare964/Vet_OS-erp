# Vet PIMS consultation / clinical encounter screen layouts

Scope note: ~15 tool calls. Most vendor docs were hard to fetch (ezyVet docs, Cornerstone, AVImark, Vetspire, Instinct, Pulse, Indian products yielded little or only snippets). Reddit/VIN not reachable via search. Coverage is strong for Shepherd, Digitail, Provet; thin for the rest.

## 1. How do leading vet PIMS lay out the consult screen (one page vs tabs/steps; where invoice lives; how treatments reach the invoice)?

### Takeaway
Modern cloud PIMS converge on SOAP-structured records with the invoice as a final section or linked page, fed automatically from Plan/Treatment items. Layouts vary: Shepherd offers a user-selectable single scrollable page or tabs, Digitail SOAP 2.0 uses a single record with a top jump-bar, Provet uses step-style tabs (newly redesigned in 2026) with invoice at reception.

### Cited Findings
- Shepherd "Comprehensive SOAP" has two layouts, Tabular (separate tabs) and Single Page (one scrollable page), same sections in both; chosen per user under User Profile > Preferences > SOAP Format. Sections: Summary, Subjective, Objective, Assessment, Plan, Rx, SOAP Charges. — [Shepherd help](http://help.shepherd.vet/en/articles/4495695-comprehensive-soap-overview)
- Shepherd Summary holds status, title, location, weight, supervising doctor, assigned users, estimates, addendum (addenda allowed after lock). Subjective: complaint, current meds/supplements, med history. Objective: vitals and physical exams (multiple sets per SOAP) plus body maps. Assessment: problems/diagnoses, chronic conditions, prognosis, rule-outs, plus Diagnostics/Lab/Imaging/Documents/Forms; discharge instructions linked to a diagnosis auto-populate. Plan: Tx plan, treatment orders, schedule, Tx history. — [Shepherd help](http://help.shepherd.vet/en/articles/4495695-comprehensive-soap-overview)
- Shepherd invoicing: marking a treatment administered logs it in the record AND adds it to the invoice; in-house Rx also land on invoice; "Client Medication" toggle logs without billing; removing an administered item requires undoing the treatment; "SOAP Charges" page lets you move charges to another invoice. — [Shepherd help](http://help.shepherd.vet/en/articles/4495695-comprehensive-soap-overview)
- Shepherd vendor blog claims Plan entries populate treatment plan and administered items hit the invoice; estimates convert from the treatment plan; missed small add-ons are a risk when documentation and billing are separate (marketing, unquantified). — [Shepherd blog](https://www.shepherd.vet/blog/when-the-soap-is-right-the-invoice-takes-care-of-itself/)
- Digitail SOAP 2.0: top nav bar with icons for Summary and Documents, letters S/O/A/P jumping to sections, a live "Billing Total" that jumps to Billing; right side has cloud-save icon, search, internal comments, share/export, More Actions (duplicate/delete). Status selector Draft / In Progress / Locked, optional Hospitalized toggle. — [Digitail help](http://help.digitail.io/en/articles/12111307-the-new-soap-2-0-update)
- Digitail sections: Summary; Documents (treatment plans/estimates, files, consent, certificates); Subjective; Objective (vitals: temp, pulse, resp, BCS, attitude; exam by body system; labs/diagnostics; body mapping); Assessment (provisional/final dx, notation of template vs staff origin); Plan (services/products, medications synced to Health Card and Pet Parent App, discharge instructions, staff tasks, follow-up scheduling); Billing (pulls Plan services/products/meds; discounts, extra charges, payments). Article describes no sidebar. — [Digitail help](http://help.digitail.io/en/articles/12111307-the-new-soap-2-0-update)
- Digitail invoice is created automatically; everything in Plan appears on it. — [Digitail help search result](https://help.digitail.io/en/articles/5021820-record-overview)
- Digitail SOAP 1.0 reported retiring Sept 24, 2026 (per one help page; date now past, verify). — [Digitail help](https://help.digitail.io/en/articles/12111307-soap-2-0-update-overview)
- Provet (classic consultation page) is a sequence of steps: Clinical notes (simple mode = one autosaving text box, templates/earlier notes insertable) > Diagnosis (primary/secondary, final/differential) > Diagnostics (labs/imaging) > Treatment items (procedures, medicines, food, supplies; bundles/plans; feed both record and invoice) > Discharge instructions (template or "Bring data" from notes/treatments; print/email) > Future actions (new appointments, reminders, tasks with client/patient carried over) > "Ready for discharge". Invoicing happens after that status change, at reception. Clinics can toggle between old and new consultation design. — [Provet support](https://ticketportal.provetcloud.com/hc/en-gb/articles/25124273919772)
- Provet March 2026 "Consultation Facelift": step-by-step tabs (Clinical Notes, Diagnosis, Labs, Treatment Items, etc.) to move between sections without losing place; insurance claim workflows inside the consultation. Feb 2026: invoice page shows a consultation summary in right sidebar; PDF printing of clinical notes. (Via search summary; the release-log page itself returned 404 on fetch, so details are second-hand.) — [Provet March 2026 release](https://www.provet.com/release-log/provet-release-march-2026), [Feb 2026 release](https://www.provet.com/release-log/provet-release-february-2026-deeper-invoice-categorization-forms-before-the-visit-free-unlimited-clinical-ai)
- Provet API: finalizing a consultation triggers invoice creation; all items/diagnoses/notes should be recorded before finalizing. — [Provet API docs](https://developers.provetcloud.com/restapi/howto_consultations.html)
- Provet "Clinical Agent" marketing: speak naturally, "chart, diagnosis, medication items, and invoices write themselves"; AI matches what was done to PIMS items. — [Provet changelog](https://www.provet.com/product-changelog)
- ezyVet: invoice screen has admin-configurable default columns, per-user override, V30 redesign with drag-and-drop, bulk actions, status at top right; AI-assisted notes draft SOAP from recorded consult and "Add to notes" syncs to record; can summarize history/conditions/meds/diagnostics pre-consult. — [ezyVet docs](https://docs.ezyvet.com/browse-documentation/ezyvet/invoicing/invoicing-configuration/configure-the-invoice-column-sequence-and-columns-that-invoices-automatically-show), [ezyVet AI notes](https://docs.ezyvet.com/browse-documentation/pilot-features/ezyvet-pilot-feature-ai-assisted-notes/automatically-make-notes-from-a-recorded-consultation)
- Covetrus Pulse: Treatment Board changes (meds/procedures/labs) sync to the medical record and trigger invoice generation; SOAP templates customizable (GetApp reviewers). — [Covetrus](https://covetrus.com/?p=1914), [GetApp](https://www.getapp.com/all-software/a/covetrus-pulse/)
- IDEXX Neo consult page (2023): autosave periodically (notes excluded, manual save), print rabies certs/Rx labels from the consult page, alert when another user is editing same consult. — [IDEXX](https://software.idexx.com/resources/blog/announcing-the-new-neo-consult-page)
- Covetrus Impromed: treatment plans screen, whiteboard view, tile screen; one reviewer says "too many ways to do the same thing". — [Capterra/Covetrus search results](https://www.capterra.com/p/95888/ImproMed/reviews)
- DaySmart Vet: medical note templates usable at check-in, from patient History, or when converting estimate to invoice. — [DaySmart help](https://intercom.help/daysmart-vet/en/articles/9301571-working-with-medical-note-templates)
- Indian market: no "Vetsoft" product found. Others listed: VetPMS (appointments, billing, records, inventory, follow-ups), PawConsult (records, Rx, billing, video consult), VETport (launched India 2018). No layout details found. — [Capterra India](https://www.capterra.in/software/1079235/vetPMS), [VETport](https://vetport.com/VETport-Launched-in-India)

### Inferences
- Common architecture: record sections (S/O/A/P or notes/dx/labs/treatments/discharge/follow-up) on one record; invoice is either the last section (Digitail Billing, Shepherd SOAP Charges) or a separate page reached at checkout (Provet). The "single invoice sidebar during consult" pattern was NOT confirmed for any product (Provet's right sidebar is on the invoice page, showing consult summary, i.e. the reverse).
- Treatment/Plan items as the single source for both medical record and invoice is the dominant billing pattern; tying "administered" status to charge (Shepherd) prevents billing undone work.
- Digitail's persistent top bar with live billing total is a cheap way to get invoice visibility without a sidebar.
- Provet's linear step order (notes > dx > labs > treatment > discharge > follow-up) is a good model for a guided one-page flow.

### Gaps
- Cornerstone, AVImark, Vetspire, Instinct, ezyVet consult-screen layouts (panels, sidebars) not documented in accessible sources; ImproVet likely means Impromed, only shallow info. Screenshots/demo videos not reviewed.
- Provet March 2026 facelift details are second-hand.

## 2. What do users praise or complain about?

### Takeaway
Dominant complaint across legacy and cloud PIMS is too many clicks/steps and slow screens; praise goes to customizable templates and notes/billing being connected. Evidence is anecdotal (self-selected reviews).

### Cited Findings
- Cornerstone reviewer: "Lousy organization, way too many clicks to accomplish the most simple of tasks"; another cites many steps to attach documents. — [Capterra Cornerstone](https://www.capterra.com/p/99976/Cornerstone-Practice-Management/reviews/?page=8)
- AVImark: complaints of freezing/crashing, click-heavy navigation (Provet competitor guide, biased); other reviewers praise ease of learning and customization. — [Provet guide](https://www.provet.com/blog/top-10-veterinary-software-solutions-2024), [Capterra AVImark](https://capterra.com/p/92887/AVImark/reviews/)
- ezyVet: "many clicks tiresome", too many steps/options. — [Capterra ezyVet](https://www.capterra.com/p/99977/ezyVet-Cloud-Vet-Software/reviews/)
- Covetrus Pulse: "million clicks"; history screen slow to load, inefficient for notes; constantly closing/reopening screens; invoicing has too many steps. Praise: customizable SOAP templates, can see other pets' invoice items while invoicing. — [Capterra Pulse](https://www.capterra.com/p/130107/Covetrus-Pulse/reviews/?page=2), [GetApp](https://www.getapp.com/all-software/a/covetrus-pulse/)
- IDEXX's own 2025 guide lists awkward navigation, too many clicks, some difficulty saving medical records for a competitor. — [IDEXX guide](https://software.idexx.com/node/3471)
- Instinct: praised user-friendly; complaints: ~5 clicks to reach places, cannot open multiple patient charts at once, slow with many hospitalized patients, no mobile app. Praised treatment setup and anesthesia charting. — [Capterra Instinct](https://www.capterra.com/p/234498/Instinct-EMR/reviews/)
- Impromed: "messy to look at, way too many ways to do the same thing." — [Capterra Impromed](https://www.capterra.com/p/95888/ImproMed/reviews)

### Inferences
- Design lesson: fewer clicks, one canonical path per task, no multi-chart limitation (side-by-side/ tabbed charts), fast load.
- Shepherd's user-choice of tab vs single page suggests no consensus; offering a preference toggle is a hedge.

### Gaps
- No Reddit/VIN threads retrieved; ezyVet-specific consult praise not extracted (Capterra page returned 403 on fetch).

## 3. Speed features in busy clinics (templates, clone, keyboard, autosave, quick-add)

### Takeaway
Documented speed features: templates (exam, notes, SOAP), loading previous exams, autosave with status indicator, section jump-bars, linked auto-population of discharge and invoice, AI scribe, and concurrent-edit alerts.

### Cited Findings
- Shepherd: exam templates (preloaded/custom, admin-set default values), load a past exam to reuse findings, multiple vitals sets with auto comparison table, weight-based dosing from SOAP weight, discharge instructions auto-populate from diagnosis, clinic/user shortcuts article exists. Autosave not described. — [Shepherd help](http://help.shepherd.vet/en/articles/4495695-comprehensive-soap-overview)
- Digitail: record templates (Beta in SOAP 2.0), cloud autosave indicator with manual save, S/O/A/P jump icons; no keyboard shortcuts documented; duplicate record under More Actions. V1 templates lock once record saved. — [Digitail help](http://help.digitail.io/en/articles/12111307-the-new-soap-2-0-update), [Digitail templates](https://help.digitail.io/en/articles/5042634-create-record-templates)
- Provet: simple clinical notes box autosaves; templates and prior notes insertable; "Bring data" copies notes/treatments into discharge instructions; "+" quick-add buttons for appointments/reminders/tasks carry over client/patient; treatment bundles. Free/unlimited clinical AI (Feb 2026). — [Provet support](https://ticketportal.provetcloud.com/hc/en-gb/articles/25124273919772), [Provet Feb 2026](https://www.provet.com/release-log/provet-release-february-2026-deeper-invoice-categorization-forms-before-the-visit-free-unlimited-clinical-ai)
- ezyVet and Provet both offer AI scribe/AI-generated notes tied to record (and for Provet, items/invoice). — [ezyVet](https://www.ezyvet.com/ai-assisted-notes), [Provet](https://www.provet.com/product-changelog)
- IDEXX Neo: periodic autosave, multi-user edit alert. — [IDEXX](https://software.idexx.com/resources/blog/announcing-the-new-neo-consult-page)

### Inferences
- "Clone previous visit" is only documented as "load a past exam" (Shepherd) and "duplicate record" (Digitail); a dedicated clone-last-visit flow was not found elsewhere.
- Keyboard-first flow is largely undocumented in found sources; likely a differentiator opportunity (inferred).

### Gaps
- Keyboard shortcut specifics (Shepherd shortcuts article not fetched), quick-add typeahead behavior for invoice items, and cross-product autosave behavior not verified.
