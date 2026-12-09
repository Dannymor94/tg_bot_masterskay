# CRM V1.1 — channel ownership and release source
Owner direction: one CRM, two complementary interfaces, no duplicated default workflows. GAS + Sheets are the shared authoritative service and data; Pages is a presentation layer. No Python service is required.

- crm-lite-gas: preserved baseline bot (gas/Code.gs); no change.
- crm-miniapp-gas: integration development source (gas/unified-core/Code.gs, gas/unified-core/pages and tests). Prior miniapp-spike and baseline paths preserved; neither is replaced by the candidate automatically. V1.1 is successor of OLD GAS CRM bot, not the standalone performance probe.
- crm-miniapp-pages: published static artifacts; /preview-v11/ isolated synthetic demonstration. Do not copy the offline demo to the root or configure a live bot to use it.
- main: other studio project; untouched.
- historical stacked PRs #88–103 retained for traceability. Integration source imported from 5bf8cae77596cc07e468d3e8fcdd10e329fcf4af with only menu/acceptance deltas and this document. Prior CI applies to the imported snapshot, not the menu delta.

Default Telegram hub: concise today progress and due shortcut (max 5 owned cards); entry to Mini App; opt-in reminder settings; admin-only management (campaigns, goals, scripts, staff overview, reminder policy, diagnostics); legacy fallback remains explicit for outage. No separate day-list/search/report buttons in V1.1 hub; detailed reports, client lists and funnel are in Mini App. Default compact admin menu links to CRM instead of repeating analytics. Legacy commands remain backward compatible, not promoted as a second workflow.

Mini App: day plan, search, client cards, history, notes, structured outcomes, follow-up dates, detailed analytics, admin aggregate CSV; role checks server-side. No settings editor duplicates the chat administrative controls. Staff allowlist writes remain owner-only in GAS. All mutations share one lock/journal and state projection.

Release order: retain current Pages root and GAS deployment until independent HIGH review, exact-head CI, backup/mixed-journal rollback and owner-controlled live demo checks. After explicit live pilot authorization, confirm actual /exec target, flags and signed Telegram login, publish matched UI and update existing bot deployment in recoverable order. No trigger enabling, external messages, data migration, root overwrite or live GAS deployment implied by source import. Do not revert to legacy code against mixed journal.
