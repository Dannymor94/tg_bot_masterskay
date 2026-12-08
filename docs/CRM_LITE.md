# CRM-LITE — isolated pilot (T-901 / #81)

Staff-only manual outreach. Existing application and YCLIENTS configuration remain
unchanged. No real data, tokens, deployment or customer messages in this branch.
Risk HIGH: contact PII, staff authorization and external Telegram delivery.
Independent review, CI, restart/backup restore and owner release approval required.

## Configuration and launch (after review)

Use the existing pinned dependencies (Python 3.12, uv sync --frozen). Configure
CRM_OWNER_ID, CRM_ADMIN_IDS (comma-separated Telegram numeric IDs), CRM_BOT_TOKEN
and optionally CRM_DB outside the repository in a private environment file.
Use distinct owner/admin IDs and a separate bot token; never poll an existing token
concurrently. Default DB: ~/.local/share/studio-crm-lite/crm.sqlite3.
Restrict filesystem permissions and run one service instance; owner/admin must
start the bot in private chats. Verify network access and bot credentials privately.

Import an approved, UTF-8 CSV with headers name,phone,eligible using
python -m crm_lite --import-csv /private/path/clients.csv
(eligible=yes only). Import locally on the host, never through Telegram/GitHub.
The original file remains unchanged. Existing numbers are not overwritten;
opt-outs survive. Test with synthetic data before using real client data.
Run python -m crm_lite (using uv run --frozen if appropriate).

For a native Russian-language YCLIENTS export (UTF-8 CSV, comma or semicolon),
first run python -m crm_lite --inspect-yclients /private/path/export.csv.
This reports aggregate counts only, needs no token/staff config and creates no
database. After separate owner confirmation of the consent source and live-data
release, run python -m crm_lite --import-yclients /private/path/export.csv.
Only explicit «Да» in BOTH consent columns qualifies. Any duplicate with negative
or unknown consent blocks that number. The adapter retains only first name and
normalized primary phone; it ignores birth dates, comments, email and financial
data. Conflicting consent for an existing active contact aborts the whole import;
reconcile and revoke affected contacts before any further outreach. A preview
with zero eligible contacts is a valid result, not a reason to override consent.
The source is read-only and no real export belongs in GitHub or test fixtures.

Owner: /start, /campaign (template instructions, eight fields separated by --- on
its own line, then preview and publish), /pause (stop new assignments), /report,
and /transfer CONTACT_ID ADMIN_ID. Admin: /start, /next, /find NAME_OR_PHONE,
/report (own stats), /submit (persist and queue owner report). Buttons for core
operations. Opening WhatsApp does not record a send; confirm manually.

## Report

Per staff and aggregate distinct contacts per outcome per Moscow day; current
waiting/due counts; durable submission snapshot. Reports deliberately contain
no customer names/phones. Aggregated per-staff counts can double count a
transferred customer; they are activity totals, not a global unique-person metric.
Actual sending and responses are self-reported, not verified by WhatsApp.
Owner can request live stats at any time and receives admin submissions via a
persistent report queue. Repeat identical submissions dedupe. Telegram delivery
is at least once; crash after Telegram acceptance and before DB acknowledgement
can duplicate the message, but the report ID is stable. A failed delivery is
retried. No scheduled automatic daily submission in this version.

## Boundaries and operational limitations

- Isolated entrypoint uses private-chat-only command responses and a dedicated
  durable report queue, not the legacy YCLIENTS/outbox runtime. This is a new
  security boundary requiring independent review before live data.
- One active campaign revision for new contacts; ongoing conversations retain
  their original revision. Pause stops new assignments, not existing dialogues.
  New campaigns do not automatically re-enroll closed contacts.
- Default repeat attempt after 3 days; after that manual reply/close only.
  Search currently covers assigned contacts, not the complete database.
- No WhatsApp inbound integration or automatic client messages. No raw WhatsApp
  messages or free-text client notes imported. No XLSX import (export CSV first).
  Native CSV supports the explicit Russian header/consent schema; other export
  schemas require a separately reviewed adapter.
- Owner report labels staff by configured Telegram IDs; current quota is displayed,
  not historical quota snapshots. Existing report submissions remain immutable.
- Staff cards reveal only their assigned contact to an authorized private chat.
  Telegram stores those messages; local legal/privacy review and staff device
  protection required. A revoked employee may retain previously delivered cards.
- Use only the approved outreach cohort. This MVP trusts the supplied eligibility
  flag; consent changes outside the CRM are not synced.
- Back up offline or online with python -m crm_lite --backup /private/path/backup.sqlite3.
  Verify restore into a separate directory without starting a second poller.

## Release gate

CI and independent review, test synthetic import/assignment/duplicate callbacks,
campaign versioning, report delivery/retry and restart/restore. Verify format and
eligibility of the actual source, configure credentials and host, then get owner
approval for pilot. No production launch is implied by this draft.
