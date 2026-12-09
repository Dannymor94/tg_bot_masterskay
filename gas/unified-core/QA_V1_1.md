# QA-01 cumulative release gate

Status: REQUEST_CHANGES / HIGH, coordinator self-review only. Synthetic candidate, no merge/deploy. Prior PR #102 HEAD fd309cebbef97d28cdc57849d136ba6fe22d123b had a successful Python workflow only, not dedicated GAS/JS coverage.

Confirmed fixes: ordinary chat report restricted to personal scope even with analytics disabled (legacy shared-report expectation intentionally replaced); stable campaign identity survives disabled feature flag; /mini ticket rechecks current allowlist/token/secret under lock; task due list and digest share MSK dates; plan credit and campaign lookup indexed; custom dates visible outside collapsed filters, empty rejected, old API custom option hidden; CSV uses displayed date range. No raw customer data in fixtures.

New workflow runs all Node suites and syntax checks, and offline Chromium against actual synthetic GAS projection via intercepted requests. Browser/device or CI result must be verified separately; workflow definition is not evidence of passing execution.

Remaining gates: independent read-only HIGH review of authorization/replay, cross-PR aggregation, role changes, notifications/lock semantics and rollout; exact final-head Python and GAS/browser CI; representative live-demo GAS latency/lock/quota with owner authorization; real Telegram desktop/mobile and CSV download; reminder capacity one recipient per invocation and trigger frequency; backup/restore and feature-flag rollback rehearsals. No live credentials, sends or trigger installation. The entire CRM remains DEMO-only; no production readiness claim.

Before merge: verify complete effective diff, branch protection, exact HEAD CI and independent verdict. No direct main push. Prior approved synthetic-only/no-merge constraint retained.
