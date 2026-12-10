# CRM r7.4.1 — catalog-only onboarding (candidate, not deployed)

Owner decision, 2026-12-10: the legacy source's consent fields are described by owner as export defaults, not verified evidence of either consent or individual refusals. Do not copy these values as affirmative permission. No change to source spreadsheet. Keep one existing CRM workbook, history and existing contacts. Feature scope: internal catalog import only; no automatic outreach, no new CRM modules.

## Behavior
- Existing default `authorized` mode is unchanged: both source flags must be explicit yes to import a new actionable client. In explicit `catalog_only` mode all structurally valid new contacts are stored as unverified, even if source contains yes. I:J retain technical sentinel `unknown|unknown`; existing A:J values remain exact. They are not editable/displayed consent fields in Mini App.
- Catalog-only profiles are ranked by last visit, visible by name in all/unverified filters, not in available actionable scope, have no take/open action or exposed number/channel links in catalog. Telegram read-only preview has no copy or communication buttons. Server rejects direct take/open/history/outcome/schedule/resume/exclude and other write attempts. Plan creation/extra/next exclude them; replay guards prevent assigning them or writing contact activities. Normal verified profiles and existing journal semantics remain unchanged.
- Unverified is a separate stage, not optout/invalid. No automatic promotion on later source import. Activation requires a separate verified authorization workflow; no manual edits to seed/consent fields. Storage permission is not communication permission. Before actual import, owner must confirm internal storage is permitted and review access/retention. This is a technical gate, not a legal determination.
- Optional catalog-only identity conflict exclusion: default is fail-closed. With explicit CRM_PILOT_CATALOG_SKIP_CONFLICTS=yes, conflicting matches by phone are counted and skipped without changing old identity, date, status, ownership or history. Other fresh candidates can be added. In authorized mode skip is prohibited. Invalid dates and malformed/blocked existing matches still block apply.
- No new sheets/workbooks, no edits to source. Existing workbook client seed A:K only. No private IDs or personal data in GitHub.

## Read-only aggregate evidence from owner-confirmed source, 10 Dec 2026
2585 source rows; 1 invalid phone; 1 duplicate; 2583 unique structurally valid catalog candidates, 1800 dated and 783 unknown, zero eligible for communication under legacy flags. Export last modified 28 July 2026. Warmth counts as of 10 Dec: 0 in 0–90, 96 in 91–180, 361 in 181–365, 1343 in 366+, 783 unknown. These are source candidates, not a current YCLIENTS visit snapshot.
Existing target read-only replay: 1 contact and 7 total journal events. One matching normalized phone differs in name; unapproved preview has 1 identity conflict, ready=false. Expected 2582 additions and 2583 total if owner approves skipping the conflicting match; preserve existing contact. Both source and target permission metadata returned no anyone/domain grants, but named access must still be checked by owner. No writes or live GAS calls in preflight.

## Release gate
Candidate build 1.2.0-r7.4.1, wire protocol 1.2.0-r7 unchanged. Previous r7.4.0 release remains deployed. Before import: exact-head CI and review, owner confirms release. Update existing GAS deployment only (same URL), selfTestCRM 123 and checkCRMLaunch (includes catalogOnly count); publish exact index.html/workspace.js and verify Mini App. Verify private backup/recoverability, one writer, pause employee/manual writes.

Read-only preview in existing GAS, after update:
- CRM_IMPORT_SOURCE_ID: owner-confirmed private workbook ID (set in GAS only)
- CRM_IMPORT_SOURCE_TAB=Sheet1
- CRM_IMPORT_LAST_VISIT_HEADER=Последний визит
- CRM_PILOT_IMPORT_LIMIT=5000
- CRM_PILOT_IMPORT_MODE=catalog_only
- CRM_PILOT_CATALOG_SKIP_CONFLICTS=yes ONLY after owner agrees to skip matching conflicting identity without overwriting existing profile.
Run previewCRMExistingPilotImport. Verify mode, ready=true, sourceCatalogOnly, addedCatalogOnly, sourceEligible=0, matched/identityConflicts/skippedIdentityConflicts, dates, remainingNew, totals and digest. Preview is read-only. Exact actual live GAS preview may differ from connector preflight if state/source changed.

Only after explicit approval of exact digest and authorized internal storage, set CRM_PILOT_EXTEND_APPROVED_DIGEST, CRM_PILOT_EXTEND_MAINTENANCE=yes, CRM_PILOT_STORAGE_CONFIRMED=yes. Run applyCRMExistingPilotImport ONCE. Approvals and skip flag consumed before write. Recheck checkCRMLaunch, verify catalog only count, existing journal, and no new actionable clients. To verify idempotence in conflict case, set skip flag again for read-only preview; without flag the identity conflict still blocks preview. Do not blindly retry after uncertain result. Reset import mode/skip properties when finished; no automation. Never run prepareCRMPilotWorkbook.

## Rollback boundary
Old r7.4.0 GAS cannot load unknown seed flags: reverting backend alone after importing unverified profiles fails closed. Before import, ordinary code/UI rollback is safe. After import, stop writes and reconcile client IDs against journal, preserve all valid history; if reverting to old GAS is required, restore only catalog-only appended rows under maintenance after confirming no journal references, never overwrite a whole older workbook over new events. Prefer retaining new backend and reverting UI only for UI regressions. Confirm actual backup point before import.

## Regression
Existing-pilot extension 58 synthetic checks; mocked workbook 40; ranked launch 31; journal capacity 6; selfTestCRM 123 (no live network). Tests cover default no consent block, explicit mode/digest, storage attestation, duplicate/identity exclusion, old data exact preservation, no silent activation, malicious direct web/Telegram requests, journal mutation rejection, no new plan assignments, idempotence and rollback boundary. Full CI and live deployment still separate gates.
