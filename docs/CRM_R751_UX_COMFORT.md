# UX-COMFORT — first implementation batch
Approved after audit PR #112 comment 7657226865. Based on 6d88d3e. No live data changes.
- Same-card selected channel retained after contact edit only when effective target unchanged; targeted 32 PASS. Fixed test mock to advance revision after successive saves, now asserts confirmed response.
- Quick result preselects existing outcome, no write before explicit save. Existing server guards and next-client operation retained. 33 targeted UI PASS, DOM refs checked.
- Preparation counts visible separately and direct basis form (WA channel preselected, no consent or evidence invented), non-credit skip to tomorrow. No new business commands.
- Scroll resets on new card; contact draft blocks outcome button.
- One-action WhatsApp copy + open after fresh existing contact_check/evidence_use, never sends or records result. Capture message and same card/rev, abort if changed, clipboard/manual fallback, plain WA and separate copy remain. Existing grant can be used without second authorization form. Browser mock tests copy and scoped grant once.
- Context/script moved above primary communication; editing placed below primary outcome. Same client and unchanged script content retains typed text through revision-changing operations, warn if actual source changes; closing confirmation includes local edited text. No localStorage PII or cross-client draft.
- Final JS syntax and 343 DOM IDs checked; full CI pending.
- Remaining: schedule continuation (existing home route unchanged), list anchor beyond first page, optional further layout collapse and physical tap/latency/clipboard tests; no live performance claim. Backup/restore gates unchanged.
