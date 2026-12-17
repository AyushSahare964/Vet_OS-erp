# Single-page consultation + billing layout templates (React + Tailwind)

Note: web sources gave general guidance. The per-template scoring (A-E) is my own inference from that guidance and is labelled as such. No source evaluated these five templates for clinical forms.

## Q1. Which pattern fits a desktop-first clinic workflow with a running bill total?

### Takeaway
Template A (long scrolling page, sticky scrollspy nav, sticky right-rail bill) is the best fit. It is a lightly extended B: the section nav can be a slim left column or a top bar. The guidance supports it: users need most sections, desktop users tolerate scrolling, and accordions add interaction cost and hide content. C and D hide content or fragment it. E is best kept as a supplement to A.

### Cited Findings
- NN/g: accordions suit cases where users need only a few pieces of content, where steps are independent, or where the flow is step-by-step like checkout. Avoid them when users need most or all of the content, or when the hierarchy is deep. — [NN/g, Accordions on Desktop](https://www.nngroup.com/articles/accordions-on-desktop/)
- NN/g: each expansion costs scrolling, scanning, choosing, clicking and waiting. Auto-collapsing accordions prevent comparing sections and printing everything at once. Content hidden under an accordion "may be missed altogether." — [NN/g](https://www.nngroup.com/articles/accordions-on-desktop/)
- NN/g (search summary only, page not fetched): scrolling is usually fine on desktop if content is relevant and scannable. Collapsing is more valuable on small screens. Extremely long pages may need a different navigation approach. — [NN/g Accordions on desktop](https://www.nngroup.com/articles/accordions-on-desktop/), [NN/g Accordions on Mobile](https://www.nngroup.com/videos/accordions-on-mobile/)
- A List Apart's accordion-form test (search summary only): completion was fastest with the button-based accordion form. It also raised accessibility doubts for accordion forms, and called single-page and multi-page forms familiar models for keyboard and AT users. — [A List Apart, Testing Accordion Forms](https://alistapart.com/article/testing-accordion-forms/)
- Smashing Magazine (2026): "Simpler, focused, non-distracting tasks could use a modal, but long, complex flows need a page." A modal blocks reference to the underlying page, and the page is its default choice. — [Smashing, Modal vs. Separate Page](https://www.smashingmagazine.com/2026/03/modal-separate-page-ux-decision-tree/)
- NN/g: modals suit critical errors and fragmenting a complex workflow into simpler steps (wizards). They are problematic for noncritical activities. — [NN/g Modal & Nonmodal Dialogs](https://nngroup.com/articles/modal-nonmodal-dialog/)
- The EU component library advises against complex forms in modals and says they belong on a dedicated page. — [EC component library, Modal usage](https://ec.europa.eu/component-library/eu/components/modal/usage/)

### Inferences
Scores are my own judgment, not from sources.

| | A: scroll + scrollspy + sticky bill rail | B: 3-col (nav, form, bill+advice) | C: split-pane + accordions | D: card-grid dashboard w/ panels | E: command palette / quick-add |
|---|---|---|---|---|---|
| Description | One scrolling column of 10+ `<section>`s. Sticky nav (top bar or left) highlights the active section. Sticky right rail shows bill lines, total and settle button. | A with the nav as a permanent left column. Right rail holds bill and advice or Rx summary. | Left pane is documentation in accordions. Right pane is invoice and settlement. | Grid of summary cards. Each opens an inline or drawer editor. | Ctrl+K or `/` opens a palette that jumps to sections or adds items (medicine, test, fee). |
| Best for | Doctors who fill most sections in order, and a receptionist who needs the total always visible. Print and preview are easy. | Wide monitors (>=1440px). Highest information density. | Occasional visits with few sections used. | Read-mostly review or overview pages. | Power users and fast repeated-item entry. |
| Weaknesses | A long page costs scrolling. The rail needs a collapse or stack on narrow screens. Scrollspy needs care with sticky offsets. | Three columns squeeze the form width at 1024-1280px. Two sticky regions compete for height. | Hidden content, click cost, auto-collapse blocks comparison, and print needs Expand All. Fights NN/g guidance when most sections are needed. | Fragments the flow, hides empty-vs-filled state, and has the highest click count for a long form. | Poor discoverability, and the palette alone is not a form. It needs a visible fallback. |
| Accessibility | Good. Real headings, landmarks, natural tab order. Needs `aria-current` on nav, and scroll-padding for sticky offsets. | Same as A. Needs distinct `nav`/`main`/`aside` landmarks. | Accordions need correct button/aria-expanded semantics. The A List Apart test raised doubts. | Hidden panels and drawers add focus-management burden. | The palette needs a combobox/dialog pattern with focus return. It is not a primary path. |
| Mobile/tablet | Rail becomes a bottom sticky bar with total, expanding to a sheet. Nav becomes a horizontal scroll chip bar. | Collapse to A on tablet, as a 3-to-1 column responsive grid. | Accordions are the natural mobile form. | Cards stack well. | Palette is awkward on touch. |
| Performance | One long DOM. Mitigate with section memoization and lazy-mounting heavy sections. Content-visibility is one option. | Same as A. | Collapsed panels can unmount, which helps render cost but risks losing state if state is local. | Panels mount on demand. | Light. |
| Keyboard flow | Natural top-to-bottom Tab order. Add skip-to-section links and a hotkey to the bill. | Same, with the rail as a late Tab stop. Add a shortcut to jump to the bill. | Extra Enter/Space on every header. | Many context switches. | Strong for experts, weak otherwise. |
| Regression risk vs tabbed modal | Low to medium. The tab bodies become sections (mostly move-as-is). Risk lies in state, validation and focus changes. | Medium. Same as A plus layout complexity. | Medium to high. Unmount-on-collapse changes state lifetime. | High. Redesigns the interaction model. | Low as an add-on, high as the primary UI. |

Recommendation: build A. Reuse each tab body as a section component. Add a sticky bill rail, and add E as a shortcut layer later if wanted. Reach the B layout from A by pinning the nav to a left column on very wide screens.

### Gaps
- No source evaluated these five templates for clinical or billing forms. I found no EMR-specific layout teardown with citable data.
- No measured usability data for scroll vs tabs vs accordion in dense clinical forms.

## Q2. Guidance on accordions vs scroll vs tabs, sticky sidebars, scrollspy, autosave/dirty state, page vs modal

### Takeaway
For desktop use where most sections are needed, show content in scrolling sections rather than collapsing it. Use a full page for heavy workflows. Pick one save model per page and show the save status. Make sure sticky elements do not obscure focus (WCAG 2.4.11).

### Cited Findings
- NN/g: tabs/accordions comparison. Consider tabs or local navigation when the hierarchy is deep. — [NN/g, Accordions on Desktop](https://www.nngroup.com/articles/accordions-on-desktop/); related video [Tabs vs Accordions](https://www.nngroup.com/videos/tabs-vs-accordions/) (not fetched).
- NN/g: provide Expand All or auto-expand accordions at print preview. — [NN/g](https://www.nngroup.com/articles/accordions-on-desktop/)
- NN/g: collapsed panel content should be visually hidden and programmatically unreachable. — [NN/g](https://www.nngroup.com/articles/accordions-on-desktop/)
- Chrome (web guidance): a scrollspy can use CSS `scroll-target-group: auto` with `:target-current`, with feature detection via `CSS.supports`. The IntersectionObserver fallback uses `rootMargin: '-50% 0px -50% 0px'`, `threshold: 0`. `:target-current` is visual only, so a script must mirror the state to `aria-current`. Targets need `tabindex="-1"` for focus after an anchor jump. Do not rely on colour alone. The page gives no browser support matrix. — [Chrome, Build a Scrollspy Navigation](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/scrollspy)
- Sticky nav is plain CSS (`position: sticky; top; align-self: start`). — search-result summary of [CodePen example](https://codepen.io/bramus/embed/ExaEqMJ) and [Maxime Heckel, Scrollspy demystified](https://blog.maximeheckel.com/posts/scrollspy-demystified/) (not fetched)
- WCAG 2.4.11 (AA): a focused item must be at least partially visible and not hidden by sticky content. F110 is the failure technique. Sources differ on `scroll-padding-top` on the container (simpler) vs `scroll-margin-top` on elements. Test Tab and Shift+Tab. — [W3C, Focus Not Obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured), [F110](https://www.w3.org/WAI/WCAG22/Techniques/failures/F110.html), [DEV, sticky header accessibility](https://dev.to/agentkit/sticky-header-accessibility-the-skip-link-focus-and-reflow-problems-most-sites-miss-181n)
- Autosave: do not mix autosave and explicit save on one page or form. Limit autosave to low-impact changes. Make save status visible. On autosave failure, fall back to a manual Save and warn on leave. — [Grafana Saga save pattern](https://grafana.com/developers/saga/patterns/save/), [GitHub Primer, Saving](https://primer.style/ui-patterns/saving), [Procore, Autosave Protocol](https://support.procore.com/integrations/unearth/tutorials/Changes_to_Autosave_Protocol?mt-view=f1)
- Unsaved-change warnings: warn on any navigation that loses changes, and make the warning specific. `beforeunload` text cannot be customized in modern browsers. — [Grafana](https://grafana.com/developers/saga/patterns/save/), [Primer](https://primer.style/ui-patterns/saving), [SaaS UI autosave patterns](https://www.saasui.design/blog/saas-autosave-save-states-ux-patterns)
- Modal vs page: use a page for long, complex, multi-step tasks and when users need to reference the underlying screen. A modal preserves the prior screen state, such as scroll and filters. Give modals a clear exit (Close, ESC). — [Smashing 2026](https://www.smashingmagazine.com/2026/03/modal-separate-page-ux-decision-tree/)

### Inferences
- The billing and settlement step on the same page involves money and stock, which are not low-impact. Per Grafana and Primer, use explicit save for the bill and settlement. Documentation sections can use draft autosave only if it is clearly separate, for example local draft recovery. Do not mix both models silently. This is my inference.
- A route-based page fits "heavy workflow" per Smashing and the EU library. The tabbed modal retains the benefit of preserving the underlying list context, so keep the list state and return the user to it on close.
- Leaving a full page needs an unsaved-changes guard on both route navigation and `beforeunload`.

### Gaps
- Could not retrieve NN/g pages on sticky sidebars or form-length, or Material/Carbon/Atlassian/Polaris guidance for multi-section forms. Not found in a single search each.
- The Chrome scrollspy page gives no browser support data. Check webstatus.dev.
- No authoritative source on dirty-state tracking implementation was found.

## Q3. Recommended React techniques

### Takeaway
Use one form store, with section components that subscribe only to their own fields. Use CSS grid with sticky columns, an IntersectionObserver scrollspy with a feature-detected CSS path, and `@media print` to render everything expanded.

### Cited Findings
- React Hook Form: `watch` re-renders at the form root, while `useWatch` re-renders only the component that calls it. Use `useWatch` in children for large forms. — [RHF docs mirror](https://docsearch.algolia.com/mcp/docs/repo/react-hook-form/documentation), [DEV, watch vs useWatch](https://dev.to/kcsujeet/react-hook-form-understanding-watch-vs-usewatch-l54)
- Split large forms into section components via `FormProvider` / `useFormContext`, and memoize expensive children with `React.memo`. Context updates can still re-render deeply nested sections, so isolate them. — [Codefinity RHF course](https://codefinity.com/courses/v2/0d72087f-031e-4dad-8ef8-b2532008b185/2a511794-c204-46ea-82c6-949c5e5ab55a/71583600-90d3-4dff-a2ce-0810a4fca9c2), [DronaHQ, React form UI tips](https://www.dronahq.com/react-form-ui-tips/)
- Do not watch whole objects or arrays. Watch specific fields. — [DEV, RHF part 2](https://dev.to/rinidh/building-forms-with-react-hook-form-part-2-3005) (community source)
- RHF's uncontrolled-input default gives better out-of-the-box performance for large forms. — [Thoughtworks Radar](https://www.thoughtworks.com/de-de/radar/languages-and-frameworks/react-hook-form)
- Scrollspy: an observer stored in a ref and set up in `useEffect`, tuned with `rootMargin` so a sticky header does not cover the active section. — [Maxime Heckel](https://blog.maximeheckel.com/posts/scrollspy-demystified/), [Thomas Ledoux, DEV](https://dev.to/thomasledoux1/highlighting-navigation-items-on-scroll-in-react-with-intersectionobserver-29hb) (search summaries only)
- Print: expand all content in print, per NN/g. — [NN/g](https://www.nngroup.com/articles/accordions-on-desktop/)

### Inferences
My own recommendations, not sourced:
- State: if the modal already uses RHF or a store, keep it and move it to the page root. If it uses lifted `useState`, a store (Zustand-like) with selector subscriptions or RHF is lower risk than rewrapping every field.
- The bill total should be derived state: a selector over the bill lines (meds, tests, fees, discounts) rendered only in the rail. Do not store the total.
- Layout: `grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6`. The rail is `lg:sticky lg:top-[var(--header-h)] lg:self-start lg:max-h-[calc(100vh-var(--header-h))] lg:overflow-auto`. Sticky fails if an ancestor has `overflow` set, so check the page wrapper. Use `scroll-padding-top` on the scroll container, per WCAG guidance above.
- Sections: `<section id aria-labelledby>` with `scroll-mt-*`. Do not unmount sections. Use `content-visibility: auto` only if profiling shows a render cost. Virtualization is not needed for about a dozen sections. It would only matter for very long item lists such as a large medicine catalog, where it belongs in the picker.
- Lazy sections: `React.lazy` for rarely used heavy sections, but mount any section with required validation when the form loads or submits, or validation will skip it.
- Scrollspy: build a small `useScrollspy(ids)` hook with an IntersectionObserver. Set `aria-current="location"` on the active link, and make nav click do `scrollIntoView` and move focus.
- Print/preview: `print:` Tailwind variants to hide nav and rail and show the invoice. Keep the bill preview as a component reused for print and a read-only settlement review step.
- Migration order for low regression: (1) move tab bodies unchanged into sections in a vertical stack inside the page route; (2) hoist state; (3) add the rail; (4) add scrollspy; (5) add dirty guard and autosave. Keep the modal's submit and validation functions unchanged.
- Dirty-state: use RHF `formState.isDirty` or a store diff. Subscribing to `formState` at the root re-renders it, so read it only in the save bar component.

### Gaps
- No React docs or Tailwind docs were fetched for this task. Tailwind sticky and print variant syntax is from my background knowledge, so verify before use.
- The RHF issue (#13129, 300+ fields freezing with a resolver) is mentioned in a search summary only and was not verified.
- No benchmark of render cost for a 10+ section clinical form was found.
