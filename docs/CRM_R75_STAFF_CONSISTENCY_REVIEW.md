# Staff access consistency review — 2026-12-12

## Observed production discrepancy
Operator diagnostic r7.4.3: maintenance=true, staff=1, admins=1, clients=2583, journal=24, webhook pending=0. Live audit has one APPLIED Telegram add; two distinct Telegram actors and two 10-client plans on Dec 11. All nine workbook sheets copied privately and populated values compared equal after maintenance. This does not establish current authorization or why membership changed. No GAS properties access, no current identity verification, no production mutation.

## Findings
- Access audit and script property allowlist can diverge. Old `applyCRMStaffChange()` changes membership/epochs outside access audit; direct editor edits also bypass it. Neither is proven to have caused this incident.
- `checkCRMLaunch()` previously counted staff without comparing latest recorded successful access action for tracked identities. Bootstrap/untracked staff cannot be reconstructed from the audit.
- Staff write readback previously checked target membership only, not full lists and epoch.

## Fix
`previewCRMStaffConsistency()` under lock reads audit and configuration, returns aggregate drift counts and snapshot digest, never logs IDs. Latest APPLIED action wins; ABORTED has no effect; PENDING or outstanding intent blocks repair. Unexpected active following removal is flagged, not automatically changed. `checkCRMLaunch()` now includes staffConsistency summary. Legacy unaudited editor membership/role changes blocked in PILOT (DEMO unaffected); future admin changes require separately reviewed audited procedure. Direct editor edits still possible; restrict editor access and use approved procedures.

`repairCRMStaffConsistency()` editor-only, maintenance=yes, exactly one missing tracked account, one current admin who was historical approval actor, no pending/staged change or unexpected active, explicit owner reapproval via CRM_STAFF_REPAIR_JSON with target and exact preview digest. Verify target privately in staff access sheet and confirm no deliberate access withdrawal before staging. Uses existing recoverable audited add with source editor_repair (actor is authority account reference, not authenticated Telegram action), increments epoch and consumes approval. No client data changes, no automatic re-grant. On interrupted operation, retain maintenance and reconcile pending intent via existing audit recovery under lock before any retry; do not blindly repeat. Historical audit alone is never permission.

## Acceptance
Staff security 51/51 PASS (17 new tests: aggregate detection, no implicit writes, wrong identity/digest, maintenance, new audit, epoch, latest remove, pending, duplicate, legacy bypass). Initial isolated runner lacked console; injected mock and reran. Full exact-head CI pending. Keep current r7.4.3 maintenance on; save current GAS source/deployment and private script properties before staging new source in editor. No deployment until owner confirms repair target and current state. After CI, run preview in staged r7.5.0 editor before deployment; if eligible and explicitly reapproved, stage JSON and run repair, expect staff=2/admins=1/consistent=true, verify checkCRMLaunch and audit, refresh private backup after repair. If not eligible, stop and investigate. Do not copy stale properties over current ones. No production writes from this review.
