# GAS-01 — webhook spike (DEMO only)

This is a transport experiment, not the finished CRM. Python remains untouched.
Do not place real client data, production bot tokens, staff IDs, sheet IDs or
webhook secrets in this public repository.

## One-time setup (owner in Google Apps Script editor)
1. Open the private demo spreadsheet. Extensions > Apps Script. Paste Code.gs
   into the script editor. Enable showing appsscript.json in Project Settings
   and use the provided manifest if needed.
2. Create a NEW test bot in BotFather. Do not reuse any running bot.
3. In Apps Script Project Settings > Script properties set:
   CRM_TEST_BOT_TOKEN, CRM_TEST_BOT_USERNAME, CRM_DEMO_SHEET_ID, CRM_STAFF_IDS
   (comma-separated numeric Telegram IDs, no role split). Keep them private.
4. Run createSpikeSecret, then selfTestSpike and checkSpikeConfiguration.
   Authorize the requested Google scopes. Do not print the token or secret.
5. Deploy > New deployment > Web app > execute as me > access Anyone.
   Anyone is required for Telegram to reach the endpoint. The query parameter key is
   an independent high-entropy secret, checked before parsing any update.
   The previous secret path remains accepted for in-flight migration retries.
   GAS does not document request headers in its web app event object.
6. Set CRM_WEBAPP_URL in Script properties to the deployed /exec URL (without
   any query or path suffix). Run registerSpikeWebhook, then send /start to the test bot privately and
   press its button. Inspect the demo journal and run inspectSpikeWebhook.
7. Test a retry of the same update, unauthorized chat and restart; stop with
   stopSpikeWebhook when the spike is finished. No real contact messages.

## Acceptance (live evidence required)
- 10 consecutive private /ping messages and button callbacks: one journal row
  per accepted update, reply received, acceptable interactive latency.
- No new webhook error timestamp, no persistent backlog.
- Duplicate update: no second journal row or second send.
- Unauthorized actor, group, wrong request secret: no journal write or reply.
- Confirm HTTP behavior; Apps Script ContentService redirects, and HtmlService
  is only an experimental alternative until actual Telegram delivery passes.
- A SEND_FAILED / RECEIVED row or retry storm is a failed spike, not a PASS.
- If direct webhook is unreliable, evaluate an authenticated external relay,
  or minute polling as a slower temporary transport. Never enable both.
- No live deployment is claimed by this commit. No production authorization.

Google web app docs: https://developers.google.com/apps-script/guides/web
ContentService: https://developers.google.com/apps-script/guides/content
Telegram Bot API: https://core.telegram.org/bots/api

## 401 troubleshooting

Google issue 571624233 describes a similar anonymous POST 401 before doPost.
The spike now registers `/exec?key=<secret>` instead of `/exec/<secret>`.
Update the existing deployment to a new version before registering; do not
remove or discard pending updates. The migration permits only the known prior
secret path or the new query target; unrelated webhooks are rejected.
`probeAnonymousPost` reports HTTP codes for empty unauthenticated POSTs to root,
path and query (no contact messages). `diagnoseWebhook` reports sanitized
status and the last error timestamp; old errors can persist after recovery.
If 401 persists at root, check explicit anonymous manifest and public access;
if not resolvable, consider authenticated polling or a relay after review.

## GAS-02 / V0.3 — synthetic CRM pilot

Reuse existing script properties and existing working query-parameter webhook. Replace Code.gs, run selfTestCRM and checkCRMConfiguration, then edit the existing web app deployment to a new version. Do not register another webhook. Send /start privately. Previously journaled transport-spike updates are ignored. No automatic customer sends.

Workbook seed Settings: storage=event_log_v1, mode=DEMO, follow_days=3. History A:H exact schema. Contacts only demo IDs, names beginning Демо, blank phones, initial new state. Seed settings and scripts are immutable during pilot; edits via Telegram are versioned in History. Do not manually edit/sort the history or change seed records. The journal is authoritative and reports are calculated live; seed cells are not a current-state view. Capacity is 10,000 rows per journal, then fail closed. One lock serializes read/plan/append; one journal row contains the entire state transition. Duplicate update IDs and stale revisions cannot repeat a mutation. On failed reply, reopen the menu; no automatic retry of ambiguous Telegram sends. Staff metrics are manual, distinct, Moscow day. All allowlisted staff have equal privileges. Copy-text buttons require Telegram support; synthetic cards never provide live destinations.

Pure tests validate planner/replay only, not the live Telegram UI or spreadsheet integration. Independent review, synthetic walkthrough, backup/restore and live delivery checks remain required. Do not import real client data.

## GAS-03 / V0.4 — compact daily UI

Three persistent buttons: Start communication, Clients, Report. /admin is a separate settings screen. CRM_ADMIN_IDS is an optional comma-separated subset of CRM_STAFF_IDS; for a single staff account only, absent property defaults to that account; with multiple staff accounts it defaults to no administrators. An explicitly empty value disables admin. All mutation callbacks and pending setting edits enforce the same admin check. Staff access remains in private script properties; graph and client base admin screens are read-only in this demo.

A daily plan is journaled once with reserved contacts and a quota snapshot. Existing claimed/due/queued contacts take precedence; unclaimed new contacts are reserved exclusively. The progress counter counts distinct confirmed first/follow touches within the day's plan; skips do not count. A day with insufficient eligible contacts can have fewer than the quota. Follow-up conversations can still be handled via Clients after the daily list is done. Quota changes apply to the next new daily list. Script versions are pinned on reservation. Editable scripts must fit the Telegram copy_text 256-character limit after substituting up to 80 characters for a name; existing longer scripts use manual copy. Native primary/success/danger button styles and ordinary emoji labels, no premium custom emoji. Inline callbacks edit the current message; rejected edits fall back to a new message. Existing V0.3 journal is replayed without rewriting. Reuse webhook and script properties. Run selfTestCRM and checkCRMConfiguration before publishing a new version of the same deployment. Real client import and live destination links remain disabled. Live UX and independent review remain required.

## V0.4.1 — Telegram keyboard compatibility

Normalize presentation selectors and whitespace only for recognized menu labels; preserve script text as entered. Plain persistent three-button keyboard; /start or /menu explicitly removes the prior keyboard before sending the new one. Colored inline action buttons and status icons remain. Existing journal and webhook are unchanged. Verify on the actual Telegram client after deployment; offline tests do not establish client rendering.

## V0.5 — WhatsApp-first contact cards and funnel search

Synthetic display profiles derive from immutable demo IDs and names. The phone examples are in the reserved fictional +1 202 555 0100–0199 range; never generate live URL buttons in DEMO. Names are fictional. Separate copy buttons for name, phone and script; short first name in the script. Latest action/note shown; search supports reordered full-name tokens, normalized phone or digit suffix (at least three), and ID. Contacts are grouped by funnel stage, ranked by actionable interest/replies before initial contacts; each stage is paginated. Staff see their own and unassigned contacts only. Selecting a result opens exactly that contact; an unassigned contact is a preview, a reserved contact can be explicitly taken in today's list. No opt-out copy buttons. WhatsApp demo button explains the future handoff, never opens a destination. Production import, actual phone fields and wa.me URL activation remain separate release work. All old journal events and current plans are replayable. No source sheet modifications required. Verify live client rendering after version update.

## V0.6 — universal communication workflow

Four main buttons, including direct search. Continue opens the next card; today's list remains accessible. Daily quota counts unique manually confirmed contacts, not missed calls. Replenish after skips when eligible contacts exist. Due dialogues take priority; manual new contact claim can extend daily list. First phone conversation can record outcome and initial touch atomically. Follow-up receives a due date. Preferred channel is optional and is recorded as preference, not verified delivery channel. Foreign search results show assigned employee ID only on opening; no phone/copy actions there. Current phrase can be selected explicitly. DEMO contact destinations remain disabled. Undo, customizable funnel, actual channel links and live import remain deferred. Existing journal replay compatible; plan_extend is additive and cannot be read by earlier versions after use. Deploy new version only after backup and checkCRMConfiguration. Pure tests only; live UX verification needed.

## V0.6.1 — visible contact confirmation

Use gender-neutral Отправлено. After a successful committed sent action, return the next card or completion screen prefixed with the saved contact's first name and an explicit success notice; callback toast is emitted only after journal commit. Existing stale/duplicate guards and journal schema are unchanged. Shorter navigation and demo wording. Live rendering remains to be verified after deploying a new version of the same web app.

## V0.7 — workflow polish and release preparation

Escaped HTML bold contact heading, shortened card controls. Reopen waiting conversations explicitly, schedule 1/3/7-day follow-ups. Undo is an append-only compensating event for the last eligible recorded outcome per employee, within 10 minutes and only if contact revision still matches. It never reverses opt-out or invalid flags, never recalls external messages, preserves other assignments and plans. A prior reserved next contact is returned to its queue if needed. Reports replay compensated activity records. The existing journal remains readable; after new events older binaries cannot replay new op types. 

Read-only import preview: owner may set CRM_IMPORT_SOURCE_ID and CRM_IMPORT_SOURCE_TAB, run inspectClientImport in editor. Counts only; no contact data printed, no write. Explicit yes on both flags required, duplicate contradictory/mismatched name records blocked. This is not a production importer. Pure channel URL builder is tested; not wired to live cards because the runtime remains DEMO. Phone number click/copy works subject to client OS; no unsupported tel: inline URL. Actual channel handoff and real data activation require separately approved live dataset, independent review and live device test. Existing Google Sheet and webhook unchanged. Run selfTestCRM and checkCRMConfiguration, publish new version of existing deployment after backup.

## V0.7.1 — Release hardening

REV-01: talked counts as a distinct confirmed contact even on a later day; no missed-call credit. REV-02: pause prevents new first-contact claims, including reserved queue and manual resume; already performed actions may be recorded. REV-03: Not now is a 30-day deferred follow-up (editable through schedule), not a refusal; opt-out stays terminal. REV-04: bookings/referrals count toward completed unique contacts. REV-05: context-specific follow-up phrases, editable in admin with built-in defaults for old configs. REV-06: explicit exclusion confirmation; after delivering a new screen, retire known prior inline keyboards, retry failures on next interaction. Previously issued messages without tracked IDs, already copied content, and Telegram-side failures cannot be revoked reliably; this is not a production data access guarantee. REV-07: daily list and search pagination. REV-08: next-action date, deferred stage and due filter. Existing journal format remains compatible. Actual phone/links remain disabled in DEMO; real import and independent review remain blocked. Run editor checkCRMConfiguration before updating same deployment, then smoke test. Rollback must account for new op semantics and preserve journal.

Follow-up outcome on a claimed repeat conversation also records a confirmed follow-up touch; plain incoming classifications do not. Telegram's `message is not modified` when clearing a keyboard is treated as an idempotent success. Malformed edit callbacks are safely rejected.

## V0.7.2 — multiple conversation outcomes

Outcome screen stores a per-staff draft in the existing journal pending state. Toggle multiple facts, optional note, explicit save; cancel leaves CRM outcomes unchanged. Missed call excludes other facts; booking and defer are mutually exclusive. One atomic event records all selected facts, one confirmed initial/follow-up touch as applicable, and a deterministic primary stage. Undo reverses the whole batch. Old revision and ownership checks remain. Primary precedence: booking, defer, objection, interest, feedback, referral, conversation. Earlier direct single-outcome callbacks remain for legacy cards. No source sheet changes or live activation.

## V0.7.3 — confirmation label

Selected outcomes are green with a check mark; unselected outcomes are neutral. The final button reads «✓ Подтвердить» and commits the entire draft, including an optional note. No outcome is committed before confirmation. No journal schema change.
