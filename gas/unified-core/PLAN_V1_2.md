# CRM V1.2 — approved package

26 tasks; GAS + Sheets + Pages; no production changes. Release 1.2.0-r7. Candidate does not imply live readiness.

| Task | Status | Scope |
|---|---|---|
| REL-01 | candidate | Release ID in requests/responses, strict mismatch on new client; legacy compatibility. |
| REL-02 | candidate | Isolated /preview-v12/ planned, no root overwrite. |
| REL-03 | partial | Explicit home refresh and clean visible home refresh after 30s; real Telegram/GAS sync pending. |
| UX-01 | candidate | Persistent status, viewport toast, copy acknowledgement. |
| UX-02 | candidate | Reduced motion respected; existing confirmed-only delight and haptic; CSS transitions. |
| UX-03 | candidate | Semantic outcome colors, contrast, channel chips. |
| UX-04 | candidate | Visible reasons for blocked send/save. |
| UX-05 | partial | Common quick channel choices, clearer action distinction; remaining card flow audit. |
| FLOW-01 | candidate | Explicit extra 1/5/10 after confirmed quota; no quota increase; journal lock/replay. |
| FLOW-02 | candidate | 10-row append with journal generation reset; day list local chunks. |
| FLOW-03 | candidate | Restore in-memory list scroll on return to tab; browser verification pending. |
| FLOW-04 | candidate | Read-only catalog refresh, reject stale revisions, reset changed journal pages; no draft auto-refresh. |
| MENU-01 | candidate | Minimal hub with due deep link, reminders, more and admin entry. |
| MENU-02 | candidate | Whitelisted hash targets due/admin/report after authorization. Real Telegram launch pending. |
| MENU-03 | candidate | 3 staff tabs / 4 admin tabs from server capability. |
| MENU-04 | candidate | Explicit more / legacy fallback; admin legacy retained. |
| ADM-01 | candidate | Versioned campaign, quota, goal and script editor, staff overview; owner-only access changes. |
| AN-01 | candidate | Personal overview, actions/quality signals, daily trend, top needs/reasons. |
| AN-02 | candidate | Team overview with existing administrator filters, cohort conversion and drilldowns. |
| AN-03 | candidate | Expanded time and practice categories, taxonomy V2; old events replay, separate denominator for expanded fields. |
| AN-04 | candidate | Equal-window activity, channel and matching version/phase comparison, CSV, partial-day disclosure; cohort conversion separate. |
| AN-05 | candidate | Data-quality coverage and plan diagnostics, explicit mature cohort denominator, mixed-journal checks and manual booking warning; independent review pending. |
| QA-01 | pending |  |
| QA-02 | pending |  |
| QA-03 | pending |  |
| QA-04 | pending |  |

Source branch crm-miniapp-gas; publish isolated demos only to crm-miniapp-pages. Shared journal, roles and lock unchanged. No new services. Fixed demo day 2026-12-09; data resets on reload/role switch. Existing endpoint and deployment untouched. Mismatch blocks new client commands (old backend rejects unknown release field); old clients remain supported. Automatic refresh only in clean home on foreground, not while drafts or pending writes exist. Browser and actual GAS/device testing still required. Next FLOW-01..04. 

R2: explicit extra clients only after confirmed person-day plan, original quota preserved. Additional allocation limited to available clients, 1/5/10, pause respected, no implicit extra free allocation by next. Legacy 20-row catalog retained. New 10-row catalog detects any journal generation change and resets first page conservatively. Day display limit grows by 10 locally. Scroll positions in memory only, reset on reload. Real browser and GAS tests pending.

R2 synthetic UI regression: append 10, preserve list/scroll on return, reset after journal change, final partial page, explicit extra confirmation. The scroll value is captured before hiding the outgoing section. Real layout verification remains pending.


R3 UX source audit: fixed redundant CTA when target reached and no work remains; lower nav already fixed, added role layout and moved toast above it; simplified chat defaults, context links contain no client data. Admin edits use existing config event, optimistic version and current admin check, same lock and receipt; owner role grants remain GAS-only. No production deploy. Real browser and Telegram validation pending.

R3 additional controller regression: prevent switching from unsaved client result into administration, reject invalid settings locally, freeze lost-response config draft, exact retry, revoke admin access and reject unsafe hash routes. The source audit confirmed bottom nav was already fixed; adjusted role layout rather than moving it. No browser claim.


R4 (ADM-01 extension / UX-05): shared optional reply guidance per 8 communication goals (includes all 5 existing follow-up goals); up to 3 variants of 400 characters per goal. TXT UTF-8 upload or paste with --- separator, explicit save, admin-only, existing config lock/version/replay. Shared latest library visible to already assigned owned nonterminal cards, separate from pinned recommended script/version; no outbound sends, no activity or script-use evidence. Staff can adapt locally and copy. Clearing a group intentionally removes variants; old versions preserved. No new storage or service. Browser and live GAS verification pending.

R4 UI tests: default task goal, variant selection, local adaptation, copy without activity/network, same card retains text, other card resets, TXT parsing into draft, invalid file preserves draft, cancel restores library. Actual browser file chooser and clipboard require device acceptance.

R5: comparison uses identical filters, previous equal disjoint MSK calendar window; current day partial, differences descriptive only. No causal inference or verified delivery claim. Dashboard uses completed 7-day cohort rates, not period activity ratios. Detailed existing reports retained. Browser/real GAS latency and exact-head CI pending.

R5 taxonomy: preserve historical V1 codes and validate against their original vocabulary; V2 adds optional time/direction tags; expanded rates use V2 clients with known needs, not historical clients. Zero denominator produces null. Export carries the correct per-category denominator. No inference from old general schedule tags. Old deployment must not read V2 rows; rollback must use compatible reader. Synthetic mixed-history tests passed; actual GAS replay and rollback gate remain.

R5 refinement: default 30-day view so mature cohorts are visible; prior period activity by actual channel and same version/phase only, not causal rates. Comparison includes partial-today warning; current and historical script versions are not treated as actual sent text. Quality panel lists unmapped activity, missing channel, plan coverage and missing verification; new categories retain separate denominators. Demo seeds fictional early replies, objections and booking marks through actual commands. No actual booking integration or message sending. Browser/real GAS latency and independent audit pending.

R6 launch audit: see LAUNCH_GATE.md. Synthetic-only contact and workbook guard is a P0 for real launch; production mode/import not implemented. Action-specific busy/confirmation feedback and accessible controls added. No live changes.

R7: unified controlled PILOT candidate, separate explicitly approved private workbook, no synthetic profiles, existing demo remains default. Owner-only source preview and empty target preparation with 1..100 contact batch and explicit eligible count, strict consent flags and duplicate suppression. Mini App exclusion actions use same journal; no automatic messages or reminders. New Pages route /crm-v12/ uses fixed existing candidate /exec; owner must confirm deployment matches before activation. Live tests and independent review remain required.

R7 launch hardening: profile-branch CI on push (no deploy), new URL assertions, sensitive view cleared on AUTH, exclusions do not trigger motivational celebration. Browser CI result and live configuration still required.

R7.1 UI-only (API stays 1.2.0-r7): compact contact shortcuts near phone, same-card channel preserved, today’s explicitly marked sent channel suggested when reopening waiting card; reset on new client, outcome channel collapses when selected, explicit override. WhatsApp and Telegram validated phone routes and tel only for eligible active PILOT card after user gesture; no external routes in DEMO; MAX manual phone search until verified profile route. No automatic sending, no network on channel selection, no contact/notes storage in browser, no new journal schema or service. Existing configured GAS workbook История is sole durable source; client seed sheet and settings stay in same selected workbook. User device navigation and exact deployed HTTPS require acceptance. API version unchanged; no GAS redeploy.

R7.2 first patch: fixed 8h session from fresh signed login, no sliding, current allowlist and signature every request, workbook/mode/secret bound, in-memory token only; hard expiry or revocation fails closed and clears PII, reopen and reconcile journal (no cross-WebView unsaved draft recovery). API r7 compatible, build r7.2. Waiting contact navigation separated from send permission; no external demo links. Other channel restored. Incompatible missed-call selection blocks channel change. Journal warning at 9000 and stops append at 10000, existing reads/replay retained; no archiving or deletion, performance/capacity follow-up. Browser and actual GAS acceptance pending.

R7.2 QA: added Chromium scenario with real pure GAS planner, fictional PILOT contacts, intercepted external links, channel change guard, actual journal append in synthetic adapter, lost-response exact retry and reopened conversation. No actual Sheets or Telegram network. QA-02 live verification remains owner acceptance.
