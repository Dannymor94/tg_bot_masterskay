# CRM V1.2 — approved package

26 tasks; GAS + Sheets + Pages; no production changes. Release 1.2.0-r1. Candidate does not imply live readiness.

| Task | Status | Scope |
|---|---|---|
| REL-01 | candidate | Release ID in requests/responses, strict mismatch on new client; legacy compatibility. |
| REL-02 | candidate | Isolated /preview-v12/ planned, no root overwrite. |
| REL-03 | partial | Explicit home refresh and clean visible home refresh after 30s; real Telegram/GAS sync pending. |
| UX-01 | candidate | Persistent status, viewport toast, copy acknowledgement. |
| UX-02 | candidate | Reduced motion respected; existing confirmed-only delight and haptic; CSS transitions. |
| UX-03 | candidate | Semantic outcome colors, contrast, channel chips. |
| UX-04 | candidate | Visible reasons for blocked send/save. |
| UX-05 | partial | Common quick channel choices, clearer action distinction; remaining card flow audit. |
| FLOW-01 | pending |  |
| FLOW-02 | pending |  |
| FLOW-03 | pending |  |
| FLOW-04 | pending |  |
| MENU-01 | pending |  |
| MENU-02 | pending |  |
| MENU-03 | pending |  |
| MENU-04 | pending |  |
| ADM-01 | pending |  |
| AN-01 | pending |  |
| AN-02 | pending |  |
| AN-03 | pending |  |
| AN-04 | pending |  |
| AN-05 | pending |  |
| QA-01 | pending |  |
| QA-02 | pending |  |
| QA-03 | pending |  |
| QA-04 | pending |  |

Source branch crm-miniapp-gas; publish isolated demos only to crm-miniapp-pages. Shared journal, roles and lock unchanged. No new services. Fixed demo day 2026-12-09; data resets on reload/role switch. Existing endpoint and deployment untouched. Mismatch blocks new client commands (old backend rejects unknown release field); old clients remain supported. Automatic refresh only in clean home on foreground, not while drafts or pending writes exist. Browser and actual GAS/device testing still required. Next FLOW-01..04. 