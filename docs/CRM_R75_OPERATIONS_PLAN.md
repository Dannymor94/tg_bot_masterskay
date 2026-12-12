# CRM r7.5 — approved operational readiness package

Approved 2026-12-11. Live r7.4.3 remains unchanged during development. Base candidate 6dfe7af (staff names hotfix, CI PASS); hotfix not yet deployed. No production client data or private identifiers in GitHub.

## Ordered work packages
| ID | Acceptance | Priority |
|---|---|---|
| DATA-01 | Locate current authoritative permission sources; distinguish purpose, channel, lawful basis, withdrawal and identity; unknown/negative remain restricted | P0 |
| DATA-02 | Read-only full reconciliation with aggregate counts, conflicts, no guessed approvals; exact digest and separate approval before writes | P0 |
| DATA-03 | Durable evidence lifecycle, expiration, withdrawal and channel-specific checks; no automatic outreach | P0 |
| PLAN-01 | Separate eligible communication tasks from data preparation; no preparation credited as contact | P1 |
| PLAN-02 | Disjoint personal queues, concurrency, stale tasks and reassignment with history | P1 |
| UX-01 | Simplify first contact, clear available channels and appropriate script | P1 |
| UX-02 | Atomic outcome and next task, avoid duplicate entry | P1 |
| TEAM-01 | Temporary pause, absence, return, explicit transfer and historical attribution | P1 |
| TEAM-02 | Verified names, usernames, approval confirmation and staff management | P2 |
| AN-01 | Personal and team reports, correct denominators and historical employees | P1 |
| PERF-01 | Measure concurrent requests and actual latency on controlled environment | P1 |
| PERF-02 | Capacity plan, compatible journal replay, retention and recovery without deletion | P1 |
| SYNC-01 | Verify YCLIENTS source access and reliable incremental reconciliation, no guessed visit dates | P2 |
| QA-01 | Exact-head CI, browser acceptance, two real accounts, controlled journal write and no overlap | P1 |

## Sequence
1. Stabilize r7.4.3: names hotfix, live read-only allocation audit, two-account acceptance.
2. DATA-01/02 read-only source evidence. Do not equate purchase history or membership with marketing consent. No bulk permission escalation.
3. DATA-03 and PLAN/UX synthetic implementation. Explicit review before production permission migration.
4. TEAM/AN, PERF, SYNC feasibility and acceptance.
5. Controlled rollout with backup, maintenance, compatibility and forward-fix policy.

## Known baseline and gates
Live r7.4.3 is deployed. Second employee approved and opened a card; full multi-account acceptance outstanding. Previous read-only audit: 2583 seed profiles, 2582 unknown, 1 positive seed pair (not independently verified legal basis), 1800 known visit dates, 783 missing; 24 journal events. No customer-level data copied into this document. Current daily work grant scoped to owner/day/channel, not durable evidence. Existing journal cap 10000; actual latency not measured. Current source with negative permission flags cannot be promoted. No reimport/reset. No automated messages. Do not claim production completion from synthetic tests.
