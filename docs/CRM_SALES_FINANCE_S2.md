# CRM Sales & Finance MVP — S2 (r7.5.12 candidate)

Tracker #133. Base: S1 draft #134 at `e14c6bc09a322f788c97a6f5860e533bcb65bc1d` (exact-head CI PASS). Separate r7.5.10/#131 integration and PILOT release gates remain. No production changes or merges.

## FIN-01
- Existing Today view: collapsed Close shift, Moscow date, cash/cashless closing balances, daily received revenue, optional comment. Explicit confirm, saved message may be copied, explicit correction. Existing Analytics contains monthly daily-revenue rows; missing days are not zero and totals cover recorded days only. No balances aggregated.
- One record per studio/day, amounts as nonnegative integer kopecks, maximum 100 million rubles per field; future dates and malformed amounts rejected. Existing authorized active-admin role only, default-off `CRM_FINANCE_V1_ENABLED=yes` required. Separate from analytics flag; existing script lock, authorization recheck, maintenance, journal capacity and append/flush reused. No extra spreadsheet/service. A new journal op `shift_close_v1` stores immutable historical revisions; optimistic expected revision and request digest prevent duplicate/day races. UI shows latest 30 revisions, full journal retained. Explicit zero is valid.
- Telegram publication is NOT CONNECTED. Message preparation/copy only, not a real send. Owner must approve chat and bot rights before publication implementation/activation, which must distinguish ambiguous deliveries and surface failures. The 30-second target requires native authorized UAT; not a measured live result.
- Do not use prior incompatible readers after shift or KPI events. Before enabling: backup workbook/journal, reconcile release line, paired source checks, synthetic and actual authorized pilot; disable finance writes with feature/maintenance gate for rollback, preserve all events and use compatible GAS reader. Deployment is out of this PR.

## FIN-02
```sh
node gas/unified-core/finance-import.cjs /private/export.json /private/review-output
```
Offline, repeatable isolated verification register for 2026; no production writes. Source chat fingerprint + message IDs; strict dates, Moscow-date conversion from epoch, plain integer rubles, exact cents, conventional spaced/dotted thousands; no speculative totals, no inference from arithmetic, negative/ambiguous signed separators or unclear fields. Same source ID deduplicated; conflicting IDs marked; duplicate declared days all flagged; out-of-year/date mismatch, unclear/zero/outlier values and calendar gaps flagged. No raw messages/names in generated files. The deterministic job replaces its own candidate/dispute/gap/summary outputs only, not the working workbook; no automatic promotion. Calendar gaps are not necessarily missing working-day reports. Privately furnished historical export and actual review register are intentionally excluded from repository.

## Verification
- 16 local suites / 647 numeric assertions PASS (47 FIN-01 + 16 FIN-02), manifest, syntax and whitespace PASS; remaining complete regression in hosted CI. Local Playwright browser binary missing, so do not claim a local browser run. Responsive synthetic browser scenarios added.
- Independent read-only HIGH review PASS, including targeted rechecks after three findings: signed amount ambiguity, conflicting source IDs and fail-closed malformed/mismatched finance receipt. No open blocker/major/medium findings. Actual export reviewed offline by author, not independent reviewer; no live data checked.
- Release remains HOLD until exact-head CI and release-line/PILOT verification. S3 next: deal/payment ledger and DDS read-only, no double-counting or unverified profit.
