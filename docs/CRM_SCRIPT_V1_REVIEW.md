# SCRIPT V1 — architecture and initial review

Owner-approved: one horizontal campaign row, A–G (Кампания, Цель, Первое касание, Нет ответа, Есть интерес, Предложение, После результата). Same operational workbook; new human-facing draft matrix, preserve original seed «Скрипты» and journal «История» untouched. H–N technical columns for success criterion, delay, retry cap, status, stable ID, revision, source version. Initial migration maps only first/follow; remaining legacy templates/context defaults/help library are preserved in inventory and require explicit mapping. No invented purchase/interest criteria. Proposed default max 2 unanswered attempts, current followDays, manual success until explicit criterion selected. Multiple campaign drafts, one published active campaign V1. Draft values can be edited; publication requires validation and immutable journal snapshot. No live sheet creation or publication in this foundation.

## Review
- Current config replay uses original seed and journal; direct replacement would break historical versions. New functions are additive, legacy API unchanged.
- Lifecycle facts independent from campaign progress: booking != purchase; actual sending != acquisition. No automatic external sends, opt-out dominates. Existing authorized handoff remains unchanged.
- No reply requires recorded sent and elapsed deadline; retry cap and missing follow script terminate waiting. Unique dialogue manual. Post-result optional task, not reopened conversion.
- Published ID/revision must pin assignment; pure functions reject version mismatch. Variant attribution to be wired into actual confirmed events, not link opens.
- Remaining production blockers: journal operation/replay for campaign versions, editor-only migration with verified workbook ID and backup, conflict-safe Sheets/Mini App publication, server command/auth integration, actual task/plan and lifecycle projection, UI editor + card, analytics and full regression. Pure model is not runtime integration.
- Concurrent Sheets edits cannot be locked by GAS alone. Use snapshot digest and explicit publication; no overwriting user drafts on mismatch. Formula injection, formula cells, IDs and duplicate campaigns require validation in adapter. Existing journal capacity bounded.

Live read 2026-12-14: candidate PILOT workbook has 5 seed script rows and initial campaign «Обратная связь», goal «Узнать потребности клиентов», daily goal 10, followDays 3. Journal action column 30 rows, no admin_config row at read. Actual GAS-selected ID must be confirmed by operator before write. No customer data read.

## Acceptance
Synthetic test suite checks draft, preservation, validation, version, literal names, no-reply timing/cap, manual fallback, booking vs purchase, post-success, refusal/optout and lifecycle facts. Existing suites must pass. No production deployment until integration and migration/UAT.

## Review follow-up: guarded same-workbook initialization

Added scriptMatrixRead_ and scriptMatrixCreateDraft_, with strict headers, bounds, no formulas, no overwrite, formula-like input rejection before creation, exact value readback. Editor-only initializeCRMScriptMatrix requires maintenance, exact staged target ID matching config_(), and matching preview digest from previewCRMScriptMatrix; creates only a draft. No activation or history edits. A partial failure is left for review, not deleted automatically. Existing raw seed rows and config history remain unchanged. Review fixes: repeated premature sent events rejected while waiting; only one post-result send permitted by this pure transition model. The adapter is tested against a mocked workbook. No live init executed, because GAS-selected target ID is not independently confirmed and code is not deployed. Remaining: real journal publication, conflict compare-and-publish, UI and action integration, UAT.
