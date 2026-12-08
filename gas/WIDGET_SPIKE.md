# GAS-WIDGET-01 / V0.8 architecture spike

Base ded2b3561b860edf5e9aac4832f842463828dd5d. Isolated synthetic experiment, not a CRM release. Official docs: https://core.telegram.org/bots/widgets and https://core.telegram.org/bots/api#sendwidget. No third-party hosting, no real data, no CRM journal changes. Existing normal menu remains available. Widget stores selections locally and sends one ASCII mask on explicit confirmation, with a session nonce. Server checks private chat, admin, message ID, nonce, expiry and mask; one property per admin records the synthetic result. Same mask retry is idempotent; different mask rejected. One request at a time; unknown result requires same-mask retry. No keyboard inside widget: optional notes remain in normal CRM; later design must preserve them. No claim of real client performance until measured.

## Live experiment (owner, DEMO only)
1. Back up current workbook and existing deployment. Use this branch's gas/Code.gs in existing demo GAS deployment, run selfTestWidgetSpike and checkCRMConfiguration. Publish new version of same /exec deployment. Do not change token, secret or URL.
2. Run enableWidgetSpike (requires exactly one allowlisted admin and existing matching webhook; adds widget_query without dropping pending events). Run sendWidgetSpike. The test only sends a synthetic widget to the admin.
3. In Telegram toggle four outcomes; verify immediate color change. Confirm once; verify status. Run inspectWidgetSpike; expect confirmed true, selected count. Test unsupported clients, restart and retry on timeout. Record client version and perceived timing. Ordinary CRM unaffected.
4. Run disableWidgetSpike to restore previous allowed_updates, clear experiment flag/session. Revert deployment if desired. No production CRM storage changes.

## Offline evidence
CRM 123, webhook 14, widget server 19, simulated DOM 8 checks passed. Four selected outcomes require zero requests until confirmation; duplicate in-flight click does not send second request. No live network calls. Actual compressed size and Telegram client support still need measurement. Do not merge until independent review and live experiment.

## Measurement preflight

The synthetic widget displays client-observed confirmation round-trip milliseconds and number of request attempts, persisted in local device storage. This measures the confirmation request, not network-free toggle rendering. UI tests now 11; simulated 250 ms delay is a fixture, not a live benchmark. UTF-8 HTML size 3500 bytes, below the 4096-byte compressed ceiling even before compression (actual Telegram validation still required). Fresh demo workbook backup contains 48 events. Normal branch unchanged. No live execution by connector: owner must use Apps Script editor.
