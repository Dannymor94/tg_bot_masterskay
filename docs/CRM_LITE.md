# CRM-LITE — isolated pilot (T-901 / #81)

Staff-only manual outreach. Existing application and YCLIENTS configuration remain
unchanged. No real data, tokens, deployment or customer messages in this branch.

This first commit contains a persistence and report foundation. It is not yet a
runnable Telegram application. The next commit must add the private staff UI,
campaign preview/publish, import CLI, report submission and persistent delivery.

Owner report: per-staff and aggregate unique contacts per outcome per Moscow day,
current pending counts, and a durable submission snapshot. Reports deliberately
contain no customer names/phones. Aggregated per-staff counts can double count a
transferred customer; they are activity totals, not a global unique-person metric.
Actual sending and responses are self-reported, not verified by WhatsApp.

Development only: use a synthetic CSV with name,phone,eligible (eligible=yes).
Keep data and secrets outside the public repository. Existing records are not
overwritten by re-import; opt-outs survive. Separate private DB and bot token
required for the pilot; no concurrent polling with the original bot.

Risk HIGH: contact PII, staff authorization and external Telegram delivery.
Independent review, CI, restart/backup restore and owner release approval required.
