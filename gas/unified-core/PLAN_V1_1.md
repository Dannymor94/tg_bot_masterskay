# CRM V1.1 — approved delivery tracker
Approved by owner 2026-12-09. Synthetic only, no production deployment. Baseline design d8c1d5e. Status: AN-01 four increments awaiting cumulative HIGH review; UX-01 shell candidate in parallel without backend changes.

| Task | Status | Dependency / next step |
|---|---|---|
| AN-01 | IN_REVIEW (increments 1–4) | Versioned manual interaction facts, default-off switch, correction, period projection; stable campaign transition and structured reason/need facts; follow-up lifecycle candidate; explicit person-day credit candidate; next cumulative independent review, required CI, task coverage and UI parity |
| UX-01 | IN_REVIEW | Shared shell, local settings, day-list search and navigation; real browser QA pending |
| UX-02 | IN_REVIEW | Owned day workspace, due/current/completed groups and plan coverage; browser QA pending |
| UX-03 | IN_REVIEW | Owned/free catalog, FIO/phone search, stage filters, bounded paging and explicit claim; browser QA pending |
| UX-04 | IN_REVIEW | Grouped history, context, quick channel selection, chat scope parity; UI review pending |
| UX-05 | IN_REVIEW | Local structured outcome form, explicit inbound reply, referral continuity; CI and browser QA pending |
| UX-06 | IN_REVIEW | Local schedule and reschedule draft, task timeline and no implicit allocation; CI/browser pending |
| AN-02 | IN_REVIEW | Personal and administrator team reports; rolling MSK periods, canonical metrics and current staff breakdown, synthetic tests; required CI/browser/HIGH review pending |
| AN-03 | IN_REVIEW | First observed confirmed contact per client/campaign; ordered funnel, 7/30 MSK day horizons, maturity and direct booking; synthetic tests; CI/browser/HIGH review pending |
| AN-04 | IN_REVIEW | Actual channel activity and first-contact channel/config phase cohort attribution; no causal claims; CI/browser/HIGH review pending |
| AN-05 | IN_REVIEW | Feedback/referral and objection/not-now counts, reason/need coverage with explicit unknown and multi-label; CI/browser/HIGH review pending |
| AN-06 | IN_REVIEW | Custom 90-day MSK periods, campaign/channel/employee filters, admin aggregate CSV; synthetic checks; CI/browser/HIGH review pending |
| ADM-01 | IN_REVIEW | Explicit campaign rename/start, existing versioned goals/scripts, staff role view and staged editor-only allowlist; CI/HIGH review pending |
| TG-01 | IN_REVIEW | Compact chat shortcuts, journaled personal opt-in/out, default-off daily digest with reservation and quiet window; live trigger/CI/HIGH review pending |
| QA-01 | IN_REVIEW | QA-01A/B/C hardening and dedicated synthetic GAS/browser workflow; CI results, independent HIGH review, real GAS/device and rollback pending |

Main Python PLAN is unrelated to these owner-approved GAS tasks; track here to avoid miscounting formal tasks. No merges/deployments performed.
T-908 requires HIGH independent review of journal provenance, correction, legacy compatibility, report denominators and rollback before merge. Coordinator self-check is not independent. Required CI not run in connector runtime.