# CRM Sales & Finance MVP — S1 candidate (r7.5.11)

Tracker: #133. Base: verified source r7.5.9, `872fb80a1a079845e629d8a60e5448a03cd5ee2e` (`crm-perf06-a`). Separate candidate: r7.5.10 / #131 was not included because its Chromium CI was failing. Reconcile both release lines before any deployment.

## Scope / decisions
- KPI dashboard in existing Analytics: fixed measures, team (admin) and personal scopes, today, rolling 7/30 days and custom range. First/repeat uses confirmed events, not card/channel opens; excludes voids and reports incomplete provenance. Missing evidence is displayed as unavailable rather than an invented zero. Paid and returned customers remain unavailable pending canonical evidence.
- Fixed team targets in existing Settings: daily, weekly, monthly; append-only version history in the existing journal, compare as of period end; no retrospective mutation. Custom ranges matching the standard lengths can use the appropriate historical goal. No forecast or financial targets.
- Demand uses existing structured reasons/needs/status and optional notes. No mandatory survey, no inference from free text; no fabricated motivation/readiness values until categories are agreed. Existing current-status and overdue metrics are snapshots, not reconstructed historical snapshots.
- No additional app, services, spreadsheet, or live writes. S2–S4 excluded.

## Verification
- 70 local Node suites, 2,148 numeric assertions passed (41 dedicated KPI assertions included); GAS/UI syntax and whitespace checks passed.
- Independent agent source review: PASS after correcting historical custom-range target matching and unknown first/repeat classification. No open blocking/high/medium findings in reviewed local diff.
- Browser scenarios added (admin goal, role scope, unavailable KPI, responsive sizes). Local Chromium binary unavailable: browser and hosted CI not asserted as passed.
- Candidate remains HOLD until exact-head GitHub Actions, paired GAS/Pages source and owner-approved pilot verification pass. No merge or deployment performed.

## Rollout / rollback
Before rollout: verify current pilot flags and authorized staff, back up journal/workbook, resolve #131 release lineage, verify a paired source/version deployment. Goal commands are gated by permissions and existing guards. New journal op `kpi_goal_set` means older readers are not compatible after the first goal event. Do not blindly roll back to an old GAS reader or delete events. Disable writes using existing maintenance/analytics safeguards; preserve all journal rows and use a compatible reader or controlled verified recovery. No production changes in S1 implementation.

## Next
S2: isolated shift reports and repeatable dry-run import/checking register. S3: payment/deal model plus read-only DDS reconciliation. S4: summaries and quality alerts only after reliable data.
