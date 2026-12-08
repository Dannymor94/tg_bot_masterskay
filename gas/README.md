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
   Anyone is required for Telegram to reach the endpoint. The URL suffix is
   an independent high-entropy secret, checked before parsing any update.
   GAS does not document request headers in its web app event object.
6. Set CRM_WEBAPP_URL in Script properties to the deployed /exec URL (without
   the secret suffix). Run registerSpikeWebhook, then send /start to the test bot privately and
   press its button. Inspect the demo journal and run inspectSpikeWebhook.
7. Test a retry of the same update, unauthorized chat and restart; stop with
   stopSpikeWebhook when the spike is finished. No real contact messages.

## Acceptance (live evidence required)
- 10 consecutive private /ping messages and button callbacks: one journal row
  per accepted update, reply received, acceptable interactive latency.
- No new webhook error timestamp, no persistent backlog.
- Duplicate update: no second journal row or second send.
- Unauthorized actor, group, wrong path secret: no journal write or reply.
- Confirm HTTP behavior; Apps Script ContentService redirects, and HtmlService
  is only an experimental alternative until actual Telegram delivery passes.
- A SEND_FAILED / RECEIVED row or retry storm is a failed spike, not a PASS.
- If direct webhook is unreliable, evaluate an authenticated external relay,
  or minute polling as a slower temporary transport. Never enable both.
- No live deployment is claimed by this commit. No production authorization.

Google web app docs: https://developers.google.com/apps-script/guides/web
ContentService: https://developers.google.com/apps-script/guides/content
Telegram Bot API: https://core.telegram.org/bots/api
