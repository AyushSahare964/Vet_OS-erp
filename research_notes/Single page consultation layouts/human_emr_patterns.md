# Single-page / single-encounter clinical documentation UI patterns in human EMR/EHR systems

Method note: ~10 web searches plus 1 page fetch. Search-tool summaries were used for most items; only the athenahealth page was fetched in full. Items are tagged [EVIDENCE] (measured study), [VENDOR] (vendor doc or claim), or [OPINION] (guidance/blog). Epic, Practice Fusion and Oscar internals were not found in citable form (see Gaps).

## How do Epic, athenahealth, Elation, Healthie etc. structure an encounter on one screen?

### Takeaway
Vendors converge on a staged or sectioned encounter with a persistent patient banner, a chart/section navigator on the left, a central work area, and an orders/diagnoses "cart" or billing panel on the right that is finalized at sign-off. Almost all evidence here is vendor documentation, not independent evaluation.

### Cited Findings
- athenaOne runs a 5-stage encounter: Check-in, Intake, Exam, Sign-off, Checkout [VENDOR] — [athenahealth 5-Stage Encounter](https://help.athenahealth.com/Ohelp/Content/5_0Intro_A.htm)
- athenaOne Exam stage layout: chart tabs on the left, work area in the center, a Diagnoses & Orders (D&O) cart as a tab on the right, and an Exam navigation bar along the top that steps through chart review, HPI, ROS, PE, and Assessment & Plan. Signing orders in A&P completes the Exam stage [VENDOR] — [athenahealth 5-Stage Encounter](https://help.athenahealth.com/Ohelp/Content/5_0Intro_A.htm)
- athenaOne Intake is a checklist in a left panel (Reason for Visit, Vitals, Medications, Problems, screenings) that produces an Intake Summary shown in Exam. This is a staff-then-provider handoff pattern [VENDOR] — [athenahealth 5-Stage Encounter](https://help.athenahealth.com/Ohelp/Content/5_0Intro_A.htm)
- athenaOne Sign-off: the provider reviews a Sign-off Summary, enters charges on a Billing tab on the right side, then clicks Close. Amending a closed encounter needs a specific permission [VENDOR] — [athenahealth Sign-off stage](https://help.athenahealth.com/Ohelp/Content/5_4C_Sign-off_Stage_PH.htm), [5-Stage Encounter](https://help.athenahealth.com/Ohelp/Content/5_0Intro_A.htm)
- Epic Storyboard (2019-20 rollout) is a persistent patient-context strip. UNMC describes its goals as standardizing the patient story, saving clicks, cutting disruptive screen jumps, and making better use of space; a pilot included 180+ users. These are institutional or vendor claims, not independent evaluation [VENDOR] — [UNMC](https://www.unmc.edu/newsroom/2019/11/27/coming-soon-changes-to-one-chart-patient-workspace/), [Premier Health](https://www.premierhealth.com/your-health/articles/premier-pulse/epic-is-updating-its-user-experience-with-storyboard)
- A Duke paper used Storyboard to deliver best-practice advisories and explicitly states its results cannot support conclusions on the effectiveness of Storyboard in general [EVIDENCE, limited] — via [PMC7712422](https://pmc.ncbi.nlm.nih.gov/articles/PMC7712422) (identified from search listing; not fetched)
- Elation offers six visit-note formats. SOAP uses 4 text boxes; "Simple Note" is a single HPI box with order shortcut tabs; "Complete H&P 2-column" is described as giving structure for viewing everything on one screen [VENDOR] — [Elation visit note formats](https://help.elationhealth.com/articles/Visit-Note-Documentation-Guide-Visit-Note-Formats)
- Elation orders are recorded directly into the note; templates can carry billing items that attach CPT codes to the visit note; claims are built from the signed note [VENDOR] — [Elation templates](https://help.elationhealth.com/articles/elation-visit-note-templates), [Elation billing](https://discover.elationhealth.com/ehr_medical_billing)
- Healthie is appointment-centric: Create Note from the appointment's Session Details links the note to the session; a Workflows / Appointments view shows which appointments still need notes, invoices, or claims [VENDOR] — [Healthie charting](https://help.gethealthie.com/article/173-overview-charting-within-healthie), [Healthie Workflows](https://help.gethealthie.com/article/1284-healthie-workflows-feature)
- Redesigned Epic ambulatory navigator was tested via think-aloud with residents across 5 cases [EVIDENCE, small usability test] — [PMC4941856](https://pmc.ncbi.nlm.nih.gov/articles/PMC4941856) (from search listing; not fetched)

### Inferences
- Common skeleton for a one-screen encounter: persistent patient banner (Storyboard-like) / left section navigator / central SOAP work area / right-rail orders-and-billing cart / sign-off step as the commit point.
- Even "single-screen" vendors (athena) still stage the flow (intake, exam, sign-off); the single screen is per stage, with the right rail persistent. Elation's "2-column H&P" is the closest to true one-page.

### Gaps
- No citable source found on Practice Fusion or Oscar encounter layouts.
- No detailed Epic Navigator/SmartSet layout doc (Epic docs are login-gated); Epic UGM material not found.
- No independent evaluation of Storyboard.

## What does HCI/clinical UX research say about tabs vs single scrolling page vs wizard?

### Takeaway
No study directly compares tabs vs scrolling vs wizard for encounter notes. Indirect evidence says that fewer screen transitions and keeping pertinent information in one view reduce working-memory load; generic web-form guidance is mixed and mostly opinion.

### Cited Findings
- A user-composable EHR study reduced screen transitions from 43 to 14 versus a conventional EHR while clicks (including scrolling) stayed similar; authors argue screen switching forces users to hold items in working memory [EVIDENCE, small study] — [JMIR Human Factors 2020 e18484](https://humanfactors.jmir.org/2020/4/e18484)
- A review reports one EHR design with pertinent information in a single view was preferred over a multi-tab design and improved cognitive workload (original study not verified) [EVIDENCE via review] — [PMC12206486 scoping review](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12206486/)
- 2026 npj Digital Medicine: higher system usability lowers extraneous cognitive load by aligning the interface to clinical workflow and minimizing navigation effort [EVIDENCE, cross-sectional] — [doaj listing](https://doaj.org/article/e47937530f324910bd25fc8201b47eae), [PMC12864774](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12864774/)
- NN/g: grouping related fields into sections makes long forms feel manageable; wizards are one-step-per-page, often modal [OPINION/expert] — [NN/g cognitive load](https://nngroup.com/articles/4-principles-reduce-cognitive-load), [NN/g wizards](https://www.nngroup.com/articles/wizards/)
- A List Apart checkout test: accordion vs multi-page vs single page did not improve conversion, but accordions reduced completion time (e-commerce, not clinical) [EVIDENCE, non-clinical] — [A List Apart](https://alistapart.com/article/testing-accordion-forms/)
- Tabs concern: unclear whether edits on one tab apply when switching [OPINION] — [Effortmark](https://www.effortmark.co.uk/?p=2045)
- Single page for <=4 steps (Visa design system) and multi-step at ~10+ required fields (blog) are rules of thumb, not clinical evidence [OPINION] — [Visa](https://design.visa.com/patterns/wizard/usage/), [DEV](https://dev.to/137foundry/why-multi-step-forms-outperform-long-single-page-forms-for-complex-signups-4lbp)

### Inferences
- A single scrolling page with a sticky section navigator (anchor links) and collapsible sections should minimize transitions while avoiding wizard lock-in; a wizard fits only the first-pass, strictly sequential parts (e.g. intake).
- Hiding unsaved state behind tabs is a known risk; autosave across sections mitigates it.

### Gaps
- No direct tabs-vs-scroll-vs-wizard comparison in clinical documentation; no data on errors or time-per-encounter by layout.
- No NN/g article specific to clinical documentation.

## How is billing/charge capture integrated into the encounter?

### Takeaway
Dominant pattern: charges are assembled during or after documentation from codes attached to diagnoses/orders/templates/appointment types, reviewed in a billing panel at sign-off, then routed to claim creation. No source found describing a live running-total UI.

### Cited Findings
- athenaOne: billing begins in Sign-off, ideally after documentation is complete; mapped procedure codes appear as billable options; the provider ticks a "Bill?" box (auto-checked when required fields are valid; critical warnings block charge creation); charges then route to charge entry or Medical Coding [VENDOR] — [athenahealth Sign-off](https://help.athenahealth.com/Ohelp/Content/5_4C_Sign-off_Stage_PH.htm), [Charge integration](https://help.athenahealth.com/Ohelp/Content/Features/C_Charge_Integration_A.htm), [Billing tab](https://help.athenahealth.com/Ohelp/Content/C_Billing_Tab_PH.htm)
- Elation: template billing items attach CPT codes to a visit note; claims are auto-built from the signed note [VENDOR] — [Elation templates](https://help.elationhealth.com/articles/elation-visit-note-templates)
- Healthie: CPT codes link to appointment types (March 2025) for automated CMS-1500; ICD-10/CPT entered while charting carry into the superbill; provider enters units and fee per unit and the system totals the amount billed [VENDOR] — [Healthie release notes](https://help.gethealthie.com/article/1276-march-2025-release-notes), [Superbill from chart note](https://help.gethealthie.com/article/64-generating-a-superbill-from-a-chart-note)
- Healthie added mobile and group-session charge generation from individual notes [VENDOR] — [Healthie product update](https://www.gethealthie.com/blog/product-spotlight-generate-claims-for-group-sessions)

### Inferences
- Three auto-charge sources recur: appointment/visit type default, template-attached billing items, and order/procedure-to-code mapping. "Sign-and-bill" = sign-off step with a review panel and blocking validation.
- A live running total in the right rail is a straightforward extension of the Healthie units x fee model, but is not documented as a pattern in these sources.

### Gaps
- No Epic professional billing / charge-capture doc (login-gated). No evidence on charge-capture accuracy or revenue effects of the UI pattern.

## Patterns for templates/macros, favorites, copy-forward, autosave, keyboard entry

### Takeaway
Templates, order sets and favorites give modest, adoption-limited time savings; copy/paste and heavy templating drive note bloat without reducing burden. Evidence on autosave and keyboard shortcuts specifically was not found.

### Cited Findings
- JAMIA 2022, 130,079 ambulatory Epic users: 37,857 shortened notes, time-in-notes, or both (only 6,793 both). Shorter notes came mainly from less copy/paste (-18.9%) and templated text (-17.2%); less note time came from less manual typing (-27.3%) and more content from other care-team members (+21.1%) [EVIDENCE] — [PMC9846677](https://pmc.ncbi.nlm.nih.gov/articles/PMC9846677), [PubMed 36323282](https://www.pubmed.ncbi.nlm.nih.gov/36323282)
- Note bloat: Penn Medicine analysis reported 54.2% of note text duplicated from prior text by 2020 [EVIDENCE, via search summary] — [AMA](https://ama-assn.org/practice-management/digital/half-words-clinical-notes-copied-pasted-prior-visits); outpatient progress notes grew longer and more redundant over time [EVIDENCE] — [PMC10110827](https://pmc.ncbi.nlm.nih.gov/articles/PMC10110827/)
- Heavy copy/paste users spent more time on notes (about 13.1 min per visit) and heavy use of efficiency tools did not correlate with lower burden [EVIDENCE, observational; journal not verified] — [TechTarget](https://www.techtarget.com/searchhealthit/news/366579094/Growing-Length-of-EHR-Clinical-Notes-Raises-Clinician-Burnout-Concerns), [PMC12118348](https://pmc.ncbi.nlm.nih.gov/articles/PMC12118348)
- Team-based documentation (delegating content to staff) reduced physician note time [EVIDENCE, via news summary] — [TechTarget](https://www.techtarget.com/searchhealthit/news/366578418/Team-based-Clinical-Documentation-Cuts-Physician-Time-Spent-on-EHR-Notes)
- Nested order panels in primary care: time per encounter fell 14 s for high utilizers (p=0.01); adoption limited [EVIDENCE, conference abstract] — [Ann Fam Med 2024 suppl](https://www.annfammed.org/content/22/Supplement_1/6479)
- Epic SmartSets QI in GI clinic: moving SmartSets to top of screen and teaching favorites raised utilization to >20% in 7 months; target order time 3.3 to 2.8 min (outcome not seen) [EVIDENCE, QI] — [PMC11756876](https://pmc.ncbi.nlm.nih.gov/articles/PMC11756876)
- Advanced EHR training: 78% self-estimated saving 4-5+ min per hour; better order-set use for sepsis/stroke [EVIDENCE, self-report] — [PMC6160120](https://pmc.ncbi.nlm.nih.gov/articles/PMC6160120)
- AAFP: favorites useful for unusual orders; save common meds with details in a favorites folder; maximize templates and smart phrases [OPINION] — [AAFP](https://www.aafp.org/practice-operations/administrative-simplification/ehr-usability/techniques-ehr-usability-burden), [AAFP FPM 2020](https://www.aafp.org/pubs/fpm/issues/2020/0700/p5.html)
- Dot phrases: authors warn excessive use yields unwieldy notes [OPINION/single-site] — [Baylor Univ Med Cent Proc 2024](https://informahealthcare.com/doi/abs/10.1080/08998280.2024.2352993)
- SHM white paper recommends text shortcuts, macros, and speech-to-text [OPINION] — [SHM](https://hospitalmedicine.org/globalassets/membership/membership-pdf/mem-19-0016-healthcare-it-white-paper_2020.pdf)

### Inferences
- Design to favor structured, order-linked, per-visit content and delegation over wholesale copy-forward; if copy-forward exists, mark copied text and make it diff-visible (inference from bloat data).
- Put favorites/order sets at the top of the orders rail; utilization, not availability, is the bottleneck.
- Autosave is a safety necessity on a long single page (inference); no evidence either way.

### Gaps
- No peer-reviewed evidence found on autosave/draft features or keyboard shortcuts as interventions.
- Dot-phrase efficiency results (Perotte AMIA 2021; Epic Signal multi-tool study) not retrieved.
- Several figures come from search summaries of papers I did not open; verify before quoting precisely.
