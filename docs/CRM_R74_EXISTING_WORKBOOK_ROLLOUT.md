# CRM r7.4 — existing workbook rollout (NO-GO until real acceptance)

## Owner decision
Keep the existing working Google Spreadsheet; no new working workbook, no reset, no history deletion, no extra journal tabs unless demonstrated necessary. Source may be an existing private non-operational tab of that workbook or an already existing external private export. The old prepareCRMPilotWorkbook() remains fresh-bootstrap-only; do not use it for this rollout.

## Implemented
- Read-only previewCRMExistingPilotImport() returns counts and a digest, not client identifiers or phone numbers.
- Existing IDs, rows A:J, ownership, business revisions, states, plans, receipts, activities, follow-ups, settings, scripts, dictionary/menu and journal preserved. Existing visit day advances only on a verified newer date. Excluded/opted-out clients are not reactivated. New IDs above max existing ID; no duplicate normalized phone; missing dates last.
- Conflict or invalid visit date blocks apply. Consent must be explicit in both source columns. Duplicate contradictory source rows, malformed normalized duplicate phone or identity mismatch cannot silently reauthorize an existing active client. Absence from export is not proof of consent revocation; reconcile suppression separately.
- Proposed seed replay checked against current journal before mutation. Fresh digest covers exact source, seed, protected tabs, visit mapping, day and limit. Recheck source and target after bot identity check. Script lock shared with normal CRM operations.
- Apply consumes approval before a single rectangular setValues to Clients A:K, copying all existing A:J values unchanged; does not sort physical rows, overwrite history or create a workbook. Formats K and appended rows as text. Readback verifies exact seed values and protected tabs, then replays journal and compares previous business projection. Re-running a completed full batch is no-op; capped partial batches require a fresh approval for the next additions.
- Visit metadata cannot be reverted by a historical undo patch. New undo excludes lastVisitDay from its patch.

## Preconditions / owner/operator sequence
Do not run live apply as part of this PR review. First obtain exact-head CI and independent review, then separate deployment approval. Preserve existing script properties, active PILOT workbook ID and prior deployed code/Pages version. Confirm only one GAS writer and staff/direct editing paused during import; same-script lock cannot prevent a second GAS or manual sheet changes. Confirm private workbook version history / recoverability. Do not copy contact data to public repo, logs, or new public artifacts.

For a **read-only** preview after approved code deployment:
1. Set CRM_IMPORT_SOURCE_TAB to the exact private source tab name (any non-operational tab if same workbook).
2. Set CRM_IMPORT_LAST_VISIT_HEADER to actual unique column header; dates must display yyyy-MM-dd, dd.MM.yyyy, or a strict local yyyy-MM-dd HH:mm timestamp (optional seconds, no timezone suffix). Set CRM_PILOT_IMPORT_LIMIT to explicit maximum new additions (e.g. 2200). Optional CRM_IMPORT_SOURCE_ID: omit for same workbook; existing private external source is allowed, DEMO workbook forbidden.
3. Run previewCRMExistingPilotImport in the editor. Verify aggregate counts, exclusions, source eligibility, identity conflicts, invalid dates, datesUpdated, added, remainingNew, total and ready. Do not upload if already complete; do not invent dates/consents.
4. Only after owner approves exact preview and maintenance: set CRM_PILOT_EXTEND_APPROVED_DIGEST to preview digest and CRM_PILOT_EXTEND_MAINTENANCE=yes. Run applyCRMExistingPilotImport once. Both properties are consumed before write. The maintenance property is an operator attestation, NOT a pause mechanism.
5. On success: check readback, checkCRMLaunch, preview again (no-op for completed full batch), validate a controlled authorized staff operation, mobile link handling and journal receipt. Resume staff only after acceptance. No automatic outreach.
6. On error or uncertain write: stop, do not blindly retry, inspect current seed and version history, reconcile with protected journal. Restore prior client data only after confirming no new journal events reference new IDs, under maintenance. Never restore an older whole workbook over newer valid history. No automatic rollback or archive added.

## Journal capacity
Current limit remains 10000 rows; warning at 9000. One synthetic 10-client day generated 11 rows (rough first pass at same cadence 2420 rows for 2200 clients, not a forecast of total activity). Additional follow-ups, retries and navigation increase consumption. Separate tabs alone do not help because loadCRM_ replays the journal on each request. Synthetic legacy-shaped replay stress verifies 2200 seeds with 9000 and 10000 events; this is not a real GAS/Sheets latency or typed analytics workload benchmark. Before any limit/sharding change, measure real load/replay latency on an approved non-production clone or actual existing pilot read-only, and decide retention and maintenance.

## Evidence and gate
Base c91673d7: 912 JS checks and 195 Chromium checks PASS, Python CI PASS. New extension pure tests 21, mocked workbook integration 25, capacity/replay stress 6; each executed in isolated JavaScript connector runtime on candidate code. All real Sheets/GAS writes, deployed HTTPS/device checks, actual source mapping/consent review and full exact-head CI are separate acceptance gates. No live data or settings touched by this work.

## Read-only source preflight (2026-12-10)
The located candidate export has explicit negative values in both authorization columns across all its rows; current eligible count is zero. It must not be used for outreach until the owner identifies an authorized current source and resolves the discrepancy. Do not edit consent flags to pass import. Local timestamp parsing was corrected and tested against the source format; actual source dates parse, consent gate remains unchanged. No source rows, phone numbers, names, private workbook IDs or other personal data are recorded here. Existing PILOT workbook remains untouched. Final code review is coordinator self-review, not independent review.
