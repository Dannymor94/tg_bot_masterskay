// GAS-01: isolated webhook spike. Use ONLY a newly created test bot and demo sheet.
const LOG_SHEET = 'Проверка GAS';

function config_() {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty('CRM_TEST_BOT_TOKEN');
  const username = p.getProperty('CRM_TEST_BOT_USERNAME');
  const sheetId = p.getProperty('CRM_DEMO_SHEET_ID');
  const secret = p.getProperty('CRM_WEBHOOK_SECRET');
  const staff = (p.getProperty('CRM_STAFF_IDS') || '').split(',').map(s => s.trim());
  if (!token || !username || !sheetId || !secret || !/^[a-f0-9]{64}$/.test(secret) ||
      !staff.length || staff.some(s => !/^[1-9][0-9]{0,15}$/.test(s))) {
    throw new Error('Spike configuration is incomplete.');
  }
  return { token, username, sheetId, secret, staff };
}

function createSpikeSecret() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('CRM_WEBHOOK_SECRET')) {
    p.setProperty('CRM_WEBHOOK_SECRET', (Utilities.getUuid() + Utilities.getUuid())
      .replace(/-/g, '').toLowerCase());
  }
  return 'Secret configured';
}

function demoLog_(cfg) {
  const book = SpreadsheetApp.openById(cfg.sheetId);
  const settings = book.getSheetByName('Настройки');
  const sheet = book.getSheetByName(LOG_SHEET);
  if (!settings || !sheet || settings.getRange('A2').getValue() !== 'mode' ||
      settings.getRange('B2').getValue() !== 'DEMO') {
    throw new Error('Not a demo workbook.');
  }
  const header = sheet.getRange(1, 1, 1, 4).getValues()[0].join('|');
  if (header !== 'Update ID|Время UTC|Тип|Результат') {
    throw new Error('Unexpected journal schema.');
  }
  return sheet;
}

function telegram_(cfg, method, params) {
  let response;
  try {
    response = UrlFetchApp.fetch('https://api.telegram.org/bot' + cfg.token + '/' + method, {
      method: 'post', contentType: 'application/json',
      payload: JSON.stringify(params || {}), muteHttpExceptions: true,
      followRedirects: false
    });
  } catch (_) {
    throw new Error('Telegram transport failed.');
  }
  let body;
  try { body = JSON.parse(response.getContentText()); }
  catch (_) { throw new Error('Invalid Telegram response.'); }
  if (response.getResponseCode() !== 200 || !body.ok) {
    throw new Error('Telegram API rejected request.');
  }
  return body.result;
}

function assertTestBot_(cfg) {
  const bot = telegram_(cfg, 'getMe');
  if (!bot.is_bot || String(bot.username).toLowerCase() !==
      cfg.username.replace(/^@/, '').toLowerCase()) {
    throw new Error('Configured test bot identity mismatch.');
  }
}

// Run from editor after supplying private script properties.
function checkSpikeConfiguration() {
  const cfg = config_();
  demoLog_(cfg);
  assertTestBot_(cfg);
  const info = telegram_(cfg, 'getWebhookInfo');
  return { demoSheet: true, botIdentity: true, webhookPresent: !!info.url,
    pendingUpdates: info.pending_update_count || 0 };
}

// Deploy as a web app first. Never overwrite another webhook or discard updates.
function webAppUrl_() {
  const url = PropertiesService.getScriptProperties().getProperty('CRM_WEBAPP_URL');
  if (!url || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)) {
    throw new Error('Set CRM_WEBAPP_URL to the deployed /exec URL.');
  }
  return url;
}

function webhookTarget_(cfg) {
  return webAppUrl_() + '?key=' + encodeURIComponent(cfg.secret);
}

function legacyTarget_(cfg) {
  return webAppUrl_() + '/' + cfg.secret;
}

function authorizedRequest_(e, secret) {
  if (!e) return false;
  const keys = e.parameters && e.parameters.key;
  if (keys !== undefined) {
    return !e.pathInfo && Array.isArray(keys) && keys.length === 1 && keys[0] === secret;
  }
  // Accept in-flight retries during migration from the old authenticated path.
  return e.pathInfo === secret;
}

function diagnoseWebhook() {
  const cfg = config_();
  assertTestBot_(cfg);
  const info = telegram_(cfg, 'getWebhookInfo');
  const error = String(info.last_error_message || '');
  const match = error.match(/\b[345]\d{2}\b/);
  console.log(JSON.stringify({
    pending: info.pending_update_count || 0,
    expectedTarget: info.url === webhookTarget_(cfg),
    legacyTarget: info.url === legacyTarget_(cfg),
    httpCode: match ? match[0] : null,
    lastErrorAt: info.last_error_date || null,
    timeout: /timeout/i.test(error)
  }));
}

// Empty invalid update; no secrets, customer information, or Telegram messages.
function probeAnonymousPost() {
  const url = webAppUrl_();
  const result = {};
  const urls = { root: url, path: url + '/probe', query: url + '?key=probe' };
  Object.keys(urls).forEach(k => {
    try {
      const r = UrlFetchApp.fetch(urls[k], {
        method: 'post', contentType: 'application/json', payload: '{}',
        followRedirects: false, muteHttpExceptions: true
      });
      result[k] = r.getResponseCode();
    } catch (_) {
      result[k] = 'TRANSPORT_FAILED';
    }
  });
  console.log(JSON.stringify(result));
  return result;
}

function registerSpikeWebhook() {
  const cfg = config_();
  demoLog_(cfg);
  assertTestBot_(cfg);
  const url = webAppUrl_();
  if (!url || !url.endsWith('/exec')) throw new Error('Deploy web app first.');
  const target = webhookTarget_(cfg);
  const info = telegram_(cfg, 'getWebhookInfo');
  if (info.url && info.url !== target && info.url !== legacyTarget_(cfg)) {
    throw new Error('Existing unrelated webhook: stop.');
  }
  telegram_(cfg, 'setWebhook', {
    url: target, allowed_updates: ['message', 'callback_query'],
    max_connections: 1, drop_pending_updates: false
  });
  return 'Webhook registration requested. Run inspectSpikeWebhook after testing.';
}

function inspectSpikeWebhook() {
  const cfg = config_();
  assertTestBot_(cfg);
  const info = telegram_(cfg, 'getWebhookInfo');
  // Never return the webhook URL or raw error text: they may contain the secret.
  const result = {
    installed: !!info.url,
    expectedTarget: info.url === webhookTarget_(cfg),
    pendingUpdates: info.pending_update_count || 0,
    lastErrorAt: info.last_error_date || null,
    errorPresent: !!info.last_error_message
  };
  console.log(JSON.stringify(result));
  return result;
}

function stopSpikeWebhook() {
  const cfg = config_();
  assertTestBot_(cfg);
  const info = telegram_(cfg, 'getWebhookInfo');
  if (!info.url) return 'No webhook';
  if (info.url !== webhookTarget_(cfg) && info.url !== legacyTarget_(cfg)) {
    throw new Error('Refusing to remove unrelated webhook.');
  }
  telegram_(cfg, 'deleteWebhook', { drop_pending_updates: false });
  return 'Test webhook removed';
}

function parseSpikeUpdate_(u, staff) {
  if (!u || !Number.isSafeInteger(u.update_id) || u.update_id < 0) return null;
  const callback = u.callback_query;
  const msg = callback ? callback.message : u.message;
  const from = callback ? callback.from : msg && msg.from;
  if (!msg || !msg.chat || msg.chat.type !== 'private' || !from || from.is_bot ||
      !Number.isSafeInteger(from.id) || msg.chat.id !== from.id ||
      !staff.includes(String(from.id))) return null;
  if (callback) {
    if (callback.data !== 'spike:ping' || typeof callback.id !== 'string' ||
        !callback.id || callback.id.length > 128) return null;
    return { id: u.update_id, kind: 'callback', chat: from.id, callback: callback.id };
  }
  if (!['/start', '/ping'].includes(msg.text)) return null;
  return { id: u.update_id, kind: 'message', chat: from.id };
}

function ack_() {
  return HtmlService.createHtmlOutput('OK');
}

function doPost(e) {
  let cfg;
  try { cfg = config_(); } catch (_) { return ack_(); }
  if (!authorizedRequest_(e, cfg.secret) || !e.postData ||
      typeof e.postData.contents !== 'string' || e.postData.contents.length > 65536) {
    return ack_();
  }
  let update;
  try { update = JSON.parse(e.postData.contents); } catch (_) { return ack_(); }
  const event = parseSpikeUpdate_(update, cfg.staff);
  if (!event) return ack_();

  // Acknowledge only after a durable journal entry. This spike is not an outbox.
  // An ambiguous Telegram send is marked failed; no automatic resend on retries.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Spike busy.');
  try {
    const sheet = demoLog_(cfg);
    const n = sheet.getLastRow();
    const seen = n > 1 && sheet.getRange(2, 1, n - 1, 1).getValues()
      .some(r => String(r[0]) === String(event.id));
    if (seen) return ack_();
    sheet.appendRow([String(event.id), new Date().toISOString(), event.kind, 'RECEIVED']);
    SpreadsheetApp.flush();
    const row = sheet.getLastRow();
    try {
      if (event.kind === 'callback') {
        telegram_(cfg, 'answerCallbackQuery', { callback_query_id: event.callback,
          text: 'GAS: кнопка работает' });
      } else {
        telegram_(cfg, 'sendMessage', { chat_id: event.chat,
          text: 'CRM-LITE GAS: проверка связи', protect_content: true,
          reply_markup: { inline_keyboard: [[{ text: 'Проверить кнопку',
            callback_data: 'spike:ping' }]] } });
      }
      sheet.getRange(row, 4).setValue('OK');
    } catch (_) {
      sheet.getRange(row, 4).setValue('SEND_FAILED');
    }
    SpreadsheetApp.flush();
    return ack_();
  } finally { lock.releaseLock(); }
}

function selfTestSpike() {
  const staff = ['12345'];
  const message = { update_id: 1, message: { from: { id: 12345 },
    chat: { id: 12345, type: 'private' }, text: '/start' } };
  const button = { update_id: 2, callback_query: { id: 'test', data: 'spike:ping',
    from: { id: 12345 }, message: { chat: { id: 12345, type: 'private' } } } };
  const cases = [
    [message, staff, 'message'],
    [button, staff, 'callback'],
    [message, ['999'], null],
    [{...message, update_id: -1}, staff, null],
    [{...message, message: {...message.message, chat: {id: 12345, type: 'group'}}}, staff, null],
    [{...message, message: {...message.message, text: '/other'}}, staff, null],
    [{...message, message: {...message.message, from: {id: 12345, is_bot: true}}}, staff, null],
    [{...button, callback_query: {...button.callback_query, data: 'other'}}, staff, null]
  ];
  cases.forEach(([u, ids, expected], index) => {
    const actual = parseSpikeUpdate_(u, ids);
    if ((actual ? actual.kind : null) !== expected) throw new Error('Test failed: ' + index);
  });
  const auth = [
    [{parameters: {key: ['test']}}, true],
    [{parameters: {key: ['wrong']}}, false],
    [{parameters: {key: ['test', 'test']}}, false],
    [{pathInfo: 'test'}, true],
    [{pathInfo: 'test', parameters: {key: ['wrong']}}, false],
    [{}, false]
  ];
  auth.forEach(([event, expected], index) => {
    if (authorizedRequest_(event, 'test') !== expected) throw new Error('Auth test failed: ' + index);
  });
  return { passed: cases.length + auth.length, liveNetwork: false };
}
