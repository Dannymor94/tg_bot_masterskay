# CRM-LITE — unified menu pilot (T-901 / #81)

One private Telegram bot, one allowlist, no product roles. Every authorized
staff member can work contacts, edit shared scripts/mission and see the same
team report. There is no mandatory submission or proactive report delivery.
The original studio bot is unchanged. No real data or deployment in this branch.

## Launch after release gates

Python 3.12; uv sync --frozen. Configure CRM_STAFF_IDS (comma-separated numeric
Telegram IDs), CRM_BOT_TOKEN and optionally CRM_DB outside the repository.
Use one process, separate token and private database. Existing token must not
be polled concurrently. The default DB is ~/.local/share/studio-crm-lite/crm.sqlite3.
Use a fresh pilot database; there has been no production CRM-LITE migration.
Staff IDs are equal permissions; remove departed employees from the allowlist.
Only invite employees authorized to view aggregate reports and edit campaigns.

Inspect the original Russian YCLIENTS CSV locally:
python -m crm_lite --inspect-yclients /private/path/export.csv
This returns counts only. No token, DB, or staff configuration required.
After separate live-data/consent approval, use --import-yclients. Both Russian
consent columns must explicitly say Да; duplicates with negative or unknown
consent are blocked. Only first name and primary phone are retained. The generic
--import-csv requires name,phone,eligible (eligible=yes) and must only be used
for independently approved outreach cohorts or synthetic data; never bypass
a negative consent export with a generic CSV. No client data in GitHub or tests.

Run uv run --frozen python -m crm_lite, then /start in a private staff chat.

## UI

- Миссия дня: next card, progress bar, due work first, then new contacts. Manual
  send confirmation counts unique first attempts; repeat actions do not inflate
  the quota. Closing, opt-out and invalid do not earn points. No rankings.
- Мои диалоги: up to 30 assigned active conversations, actionable first.
- Клиенты: reply to a search prompt with name/phone; search assigned contacts.
- Скрипты: edit one template field at a time; versioned, new tasks use latest.
- Настройки задания: edit name/goal/quota, switch recent revisions, pause.
- Отчёт: same live team totals for each allowlisted staff member. Today's
  current quota, not an immutable historical target. Totals sum per-staff unique
  contacts and can double count a transferred contact. Metrics are self-reported.

The WhatsApp button opens a manual chat; there are no automatic external sends.
Only claimed or ready cards have prefilled text. Waiting clients can be marked
as replied and a new script appears. The more menu has notes, history, interest,
feedback, referral, objection, close, invalid and opt-out. Notes are limited to
400 characters; keep them factual and minimal. Never paste sensitive details.
Input prompts expire when navigating away or restarting. Existing assigned
conversations retain original campaign revisions. Re-enrollment is deferred.
No direct XLSX import, WhatsApp sync, auto daily reports or scheduled client sends.
Previously delivered Telegram cards cannot be revoked from employee devices.

## Release gate

HIGH risk (PII, equal shared permissions, recipient boundaries). Required CI,
independent risk review, synthetic Telegram walkthrough and backup/restore.
No production use before eligible source/host/token and owner release approval.
Backup with --backup /private/path/backup.sqlite3; restore into a separate path
without starting a second poller. Do not copy real PII into the public repo.
