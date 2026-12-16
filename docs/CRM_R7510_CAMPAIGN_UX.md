# CRM r7.5.10 — campaign UX (issue #130)

Base: reviewed r7.5.9 872fb80a1a079845e629d8a60e5448a03cd5ee2e / crm-perf06-a. Isolated candidate only.

## Behaviour
- PILOT home displays last server-confirmed active campaign (published snapshot identity, not editable sheet row). Admin shortcut opens and loads the single campaign manager. Employees have read-only identity.
- Ready campaign selection: one explicit click obtains current preview, checks unchanged previously published content, exact expected registry sequence and next revision, then submits the existing digest-bound apply. Any new/changed draft or drift requires visible review and explicit confirmation. No new journal type or permission; existing immutable publish revision is reused for each activation. Existing R1 maintenance gate stays authoritative.
- Sheets remains editor; legacy settings are advanced, not a competing primary workflow. Explicit unavailable reasons. Active campaign label in card, explicit legacy fallback / evidence label.
- On opening/reopening current card and before copying/handoff, fresh server context is checked; changed campaign cancels a stale prepared handoff. Same-card manually edited text is retained in browser memory during context change; explicit choice required; restore only when permission/recipient context matches. No new persistent client-data storage or automatic send. Existing externally opened messenger/clipboard cannot be revoked remotely.
- No changes to daily plan, ownership, contact permission, outcome or history semantics. No polling or workbook migration.

## Evidence and gate
Targeted synthetic JS integration executed in isolated V8 with deterministic digest stub: 52 assertions pass before final version bump. Official CI must use real SHA-256; expanded Chromium covers two-click selection, changed draft, concurrent switch and manual text preservation. Require exact final CI, independent HIGH review, paired existing GAS/Pages deployment with maintenance, then controlled native UAT. This document does not authorize deployment or assert actual production state.
