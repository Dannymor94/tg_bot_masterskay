# r7.4.3 — multi-staff operational acceptance

Approved 2026-12-11. Existing production r7.4.2 and live workbook remain unchanged until QA and controlled rollout.

## Employee administration
- MOB-01: Private /start from unlisted account offers onboarding instructions without exposing CRM data. Never automatically grant access.
- MOB-02: Administrator approves a verified Telegram identity; staff role only by default. Simple add action, no GAS editing required.
- MOB-03: Staff list in Telegram/CRM, active status, pending requests, add and revoke actions. Revoke with confirmation, preserve history; re-enrollment supported.
- MOB-04: Serialize membership mutations using existing script lock and expected-state validation. Preserve admins; ordinary staff cannot enroll or revoke; protect last admin and self-removal. Recheck membership on every web request and callback, invalidate access on revocation. No secrets in replies.
- MOB-05: Personal plans, no duplicate simultaneous client assignment. Open work of revoked staff must be available for explicit reassignment; preserve activity actors and history. No automatic attribution changes.
- MOB-06: Personal reports for staff; team reports for admin including historical activity of revoked staff.
- MOB-07: Durable membership audit with actor, target, action, timestamp; idempotent approval/revoke; bounded pending requests and abuse protection. No client data in enrollment flow.
- MOB-08: Clear denied/expired session messages.
- MOB-09: Test two authorized accounts, unlisted account, concurrent claims, revoke during session, replay, last-admin protection, request spam, re-enrollment and task transfer.
- MOB-10: Controlled rollout after synthetic tests; verify real mobile accounts with owner. No production edits during development.

## Client cards
Retain r7.4.3 channel-specific verified basis, visible restricted controls, templates, manual handoff and durable outcome recording. Do not equate employment access with authorization to contact customers. No bulk permission escalation or automated outreach. Test actual workflow under staff and admin roles.

## Current gaps
Existing staffChange_ and applyCRMStaffChange are GAS-editor only. staffSettings_ is read-only and reports orphaned contacts. parseCRM_ silently ignores unlisted actors; web session membership is checked on each request. Implement UI and safe state transitions before claiming complete. Existing channel visibility and auth wording commit 548a397 requires QA.
