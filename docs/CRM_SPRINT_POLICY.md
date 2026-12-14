# CRM — Sprint-based delivery policy
Owner-approved 2026-12-12. Applies to subsequent project work. Existing risk-based QA, security, branch protection, ownership and production authorization rules remain in force.

## Planning hierarchy
- Roadmap: product goal, milestones, architecture and ordered sprints.
- Backlog: a prioritized repository-tracked list of tasks, with ID, outcome, dependencies, priority and state. Maintain one authoritative tracker per product track; cross-link rather than duplicate state.
- Sprint: a bounded stage with one measurable user outcome, scope, task IDs, acceptance criteria, release gate and explicit exclusions. Select work from backlog by value, criticality and dependencies, not by incidental discovery.
- Technical debt: separate repository issue register (CRM #114), not hidden in chat. Every entry has an ID, impact, priority, evidence, and suggested resolution. Link it to the relevant sprint and eventual planned fix. Defer nonblocking issues; never defer unresolved security, data-integrity or critical main-flow blockers merely to claim completion.

## Execution and completion
1. Inspect actual repository state, open claims and backlog. Record sprint goal and planned work before coding; existing owner authorization covers routine work under AGENTS.md.
2. Implement bounded tasks in a dedicated branch/PR, test proportionately according to docs/QA_POLICY.md, record changes and findings. Keep a reproducible commit history. Do not silently expand scope.
3. At each sprint boundary update documentation, task states, exact commit and PR references, CI/test results, actual publication/acceptance status, unresolved blockers and debt. A planned or implemented feature is not a deployed or accepted feature.
4. Integrate and release only under existing gates. Owner approval is needed for exceptional external/production actions, not routine internal tasks. Never claim background execution or a deployment without evidence.
5. Reprioritize the backlog after the sprint; start the next eligible sprint when dependencies permit. If an external gate blocks progress, complete safe independent work and give one precise owner action. Avoid repeated diagnostic cycles without new evidence.

## Priority convention
P0: critical blocker (security, integrity, unavailable primary workflow) — resolve before affected release.
P1: essential current sprint outcome.
P2: useful subsequent sprint improvement.
P3: optional optimization.
Technical debt may have any priority, but unresolved critical blockers are release gates rather than deferred debt.

## Current CRM track (GAS + Mini App)
- SPRINT CRM-751 — compatible working pilot. Goal: make the existing system usable by two authorized staff. Frozen source 934fa1ff2542a2224e2bb1d970a26111e9c4d998; PR #112; published Pages branch b58a00daed07746a86f7d49a69d44061fe2561a3. GAS deployment 22 verified via normalized hash; one-device handshake, hold applied, post-hold copy created; maintenance last observed on. Remaining: actual live acceptance and controlled activation; do not mark complete.
- SPRINT CRM-752 — accelerated configurable messaging. Goal: minimize actions per real customer contact, retaining explicit manual send and consent checks. PR #113, candidate 379a3ccfabeb87c972139324b63d75a740366ba6; team and contact-specific default channel, prefilled WA/TG text, MAX fallback, device preferences, explicit send confirmation, next-card display. Remaining: exact-head CI/review, synchronized deployment, physical acceptance. No fake messages or automatic recording.
- SPRINT CRM-OPS — operational automation. Goal: eliminate routine manual release and backup actions. Scope to be planned from #114; not enabled today. One-time authorization and local clasp binding exist; no remote executor yet. Preserve private recovery, deployment identity and safe rollback compatibility.
The roadmap keeps launch and main communication workflow ahead of nonblocking infrastructure polish. Existing PLAN.md Python/YCLIENTS track is preserved; do not silently conflate it with GAS CRM.

## Owner priority reset — 2026-12-14 (MVP-first, supersedes optional SCRIPT release scope)

Portfolio rule: https://github.com/Dannymor94/hq/blob/main/MVP_FIRST.md . Current pain: employees need usable sales scripts edited in the existing Google Sheets workbook and selected in the working CRM. The MVP launch is the sole current sprint objective. Analytics expansion is not a release prerequisite.

### SPRINT CRM-SCRIPT-MVP
- MVP-01 (P0): reconcile the actual PILOT version, configured workbook, maintenance and staff/access state, current release candidate and existing approved external authorization. Identify exact blockers, not speculative improvements.
- MVP-02 (P1): activate only safe minimum campaign matrix workflow in PILOT: guarded same-workbook draft creation, editable scripts, validate/publish pinned revision, assigned card recommendation and manual text, existing channel/consent guards, explicit result/history, existing day-plan continuity. Never enable DEMO-only assumptions blindly; preserve current data and legacy behavior for unassigned contacts. Reuse implemented components where safe; no additional editor or new mandatory employee inputs.
- MVP-03 (P0): targeted independent risk-surface review, synthetic regression and representative journal/permission/capacity checks; migration preview/backup, synchronized GAS/Mini App candidate and rollback. Preserve all QA and production authority gates.
- MVP-04 (P1): controlled live install/activation, verify actual sheet link and published template in authorized test card, employee acceptance of click-click workflow; enable work and release once essential gates pass. Provide only indispensable owner actions.

Acceptance: employee can edit a script in the actual existing Google workbook, publish it through the authorized workflow, use it on a permitted client card and record the result without extra steps or damaging existing contact/history/permissions. No requirement for new analytics UI or conversion analysis.

### Explicit deferrals
- SCRIPT-07B3B dashboard, dedicated matrix campaign/version filters, conversion visualization and weak-stage analysis: P2 backlog.
- SCRIPT-07B3A advanced attribution/CSV and SCRIPT-07B1/2 attribution capture: already implemented in DEMO; retain source and tests, do not enable as a launch prerequisite or introduce release coupling. If necessary isolate behind existing DEMO gate or select minimal release branch. No deleted work.
- Mature cross-period cohort analytics, comparative phrase ranking, richer reporting, generalized multi-campaign/reassignment and automation/polish: P2/P3 backlog. Record real nonblocking defects in #114; critical security, permissions, history, primary workflow and rollback cannot be deferred.

Discovery rule: document each new finding immediately and classify P0/P1 vs backlog/debt. No further optional expansion before actual MVP operation. This scope decision does not authorize an unverified production mutation or bypass an independent review.
