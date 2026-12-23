/** Standalone anonymous demand survey. Never import into CRM Apps Script. */
const SURVEY = Object.freeze({
  title: 'Исследование спроса',
  headers: ['Дата и время (UTC)','ID ответа','Хеш ответа','ID проверки','Версия анкеты','Интересующие направления','Удобное время и формат','Что мешает посещать','Комментарий'],
  maxRows: 10000, maxBytes: 8192, perMinute: 20, perDay: 500,
  challengeMs: 300000, difficulty: 14
});
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function hex_(bytes) { return bytes.map(b => ('0' + (b & 255).toString(16)).slice(-2)).join(''); }
function digest_(s) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function signature_(s, secret) { return hex_(Utilities.computeHmacSha256Signature(s, secret, Utilities.Charset.UTF_8)); }
function equal_(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0; for (let i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i); return diff === 0;
}
function json_(value) { return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON); }
function fail_(code) { return {ok:false, code:code}; }
function config_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('SURVEY_SHEET_ID'), tab = p.getProperty('SURVEY_TAB_ID'), secret = p.getProperty('SURVEY_SECRET');
  return p.getProperty('SURVEY_ENABLED') === 'true' && id && /^\d+$/.test(tab || '') && secret && secret.length >= 32
    ? {id:id, tab:Number(tab), secret:secret} : null;
}
// Run once from the standalone editor after setting SURVEY_SHEET_ID and SURVEY_TAB_ID.
// No public route calls this function. Existing secret is preserved.
function initializeSurvey() {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const p = PropertiesService.getScriptProperties();
    const id = p.getProperty('SURVEY_SHEET_ID'), tab = p.getProperty('SURVEY_TAB_ID');
    if (!id || !/^\d+$/.test(tab || '')) throw new Error('Configure target properties first.');
    getTab_({id:id,tab:Number(tab)});
    if (!p.getProperty('SURVEY_SECRET')) p.setProperty('SURVEY_SECRET', Utilities.getUuid()+Utilities.getUuid());
    // Activation is an explicit separate owner action (SURVEY_ENABLED=true).
  } finally { lock.releaseLock(); }
}
function getTab_(cfg) {
  const tab = SpreadsheetApp.openById(cfg.id).getSheetById(cfg.tab);
  if (!tab || tab.getName() !== SURVEY.title || tab.getMaxColumns() !== SURVEY.headers.length ||
      JSON.stringify(tab.getRange(1,1,1,SURVEY.headers.length).getValues()[0]) !== JSON.stringify(SURVEY.headers)) {
    throw new Error('Invalid survey target.');
  }
  return tab;
}
function doGet(e) {
  try {
    const cfg = config_(); if (!cfg) return json_(fail_('unavailable'));
    const p = e && e.parameter || {};
    if (p.action === 'health') return json_({ok:true,schema:1});
    if (p.action !== 'challenge' || !UUID_RE.test(p.request_id || '')) return json_(fail_('invalid_request'));
    const nonce = Utilities.getUuid(), expiration = Date.now()+SURVEY.challengeMs;
    const token = nonce+'.'+expiration;
    return json_({ok:true,challenge:token+'.'+signature_(p.request_id+'.'+token,cfg.secret),difficulty:SURVEY.difficulty,expires_at:expiration});
  } catch (_) { return json_(fail_('unavailable')); }
}
function validProof_(p, secret, now) {
  const m = /^([0-9a-f-]{36})\.(\d{13})\.([0-9a-f]{64})$/.exec(p.challenge);
  if (!m || !UUID_RE.test(m[1]) || Number(m[2]) < now || Number(m[2]) > now+SURVEY.challengeMs ||
      !equal_(m[3],signature_(p.request_id+'.'+m[1]+'.'+m[2],secret))) return null;
  const h = digest_(p.challenge+':'+p.proof);
  return parseInt(h.slice(0,4),16) < (1 << (16-SURVEY.difficulty)) ? m[1] : null;
}
function plainObject_(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
function normalizedText_(x, max) {
  if (typeof x !== 'string' || x.length > max || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(x)) throw new Error('invalid');
  const v = x.trim();
  if (/^[=+@-]/.test(v.replace(/^[\s\u200b-\u200f\ufeff]+/, ''))) throw new Error('invalid');
  // No contact fields; reject obvious email/phone identifiers in optional text and choices.
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(v) || /(?:\+?\d[\s().-]*){10,}/.test(v)) throw new Error('invalid');
  return v;
}
function choices_(x) {
  if (!Array.isArray(x) || x.length > 8) throw new Error('invalid');
  const values = x.map(v => normalizedText_(v,100));
  if (values.some(v=>!v || v.includes(';')) || new Set(values).size !== values.length) throw new Error('invalid');
  return values;
}
function parse_(e) {
  const d = e && e.postData;
  if (!d || typeof d.contents !== 'string' || d.contents.length > SURVEY.maxBytes ||
      (d.length !== undefined && Number(d.length) > SURVEY.maxBytes) ||
      !/^(?:text\/plain|application\/json)(?:;|$)/i.test(d.type || '')) throw new Error('invalid');
  const p = JSON.parse(d.contents);
  const fields = ['schema','request_id','challenge','proof','website','interests','schedule','barriers','comment'];
  if (!plainObject_(p) || Object.keys(p).some(k=>!fields.includes(k)) || p.schema !== 1 ||
      !UUID_RE.test(p.request_id || '') || typeof p.request_id !== 'string' ||
      typeof p.challenge !== 'string' || p.challenge.length > 120 ||
      !Number.isInteger(p.proof) || p.proof < 0 || p.proof > 4294967295 || p.website !== '') throw new Error('invalid');
  const answers = {interests:choices_(p.interests),schedule:choices_(p.schedule),barriers:choices_(p.barriers),comment:normalizedText_(p.comment === undefined ? '' : p.comment,500)};
  if (!answers.interests.length && !answers.schedule.length && !answers.barriers.length && !answers.comment) throw new Error('invalid');
  return {request_id:p.request_id,challenge:p.challenge,proof:p.proof,answers:answers};
}
function safeCell_(text) {
  // Always encode external strings as literal text, as defense in depth after rejecting leading formula/CSV operators.
  return text === '' ? '' : "'" + text;
}
function doPost(e) {
  let p;
  try { p = parse_(e); } catch (_) { return json_(fail_('invalid_request')); }
  try {
    const cfg = config_(); if (!cfg) return json_(fail_('unavailable'));
    const nonce = validProof_(p,cfg.secret,Date.now());
    if (!nonce) return json_(fail_('invalid_challenge'));
    const hash = digest_(JSON.stringify(p.answers));
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(2000)) return json_(fail_('busy'));
    try {
      const current = config_();
      if (!current || current.id !== cfg.id || current.tab !== cfg.tab || current.secret !== cfg.secret) return json_(fail_('unavailable'));
      const now = Date.now();
      if (!validProof_(p,cfg.secret,now)) return json_(fail_('invalid_challenge'));
      const tab = getTab_(cfg), count = tab.getLastRow()-1;
      if (count < 0 || count > SURVEY.maxRows) return json_(fail_('capacity'));
      const rows = count ? tab.getRange(2,1,count,4).getValues() : [];
      let minute=0, day=0;
      for (const row of rows) {
        if (row[1] === p.request_id) return json_(row[2] === hash ? {ok:true,request_id:p.request_id,duplicate:true} : fail_('conflict'));
        if (row[3] === nonce) return json_(fail_('invalid_challenge'));
        const ts = row[0] instanceof Date ? row[0].getTime() : Date.parse(row[0]);
        if (!Number.isFinite(ts)) return json_(fail_('unavailable'));
        if (ts > now-60000) minute++;
        if (ts > now-86400000) day++;
      }
      if (count >= SURVEY.maxRows || count+2 > tab.getMaxRows()) return json_(fail_('capacity'));
      if (minute >= SURVEY.perMinute || day >= SURVEY.perDay) return json_(fail_('rate_limit'));
      const a = p.answers;
      tab.getRange(count+2,1,1,SURVEY.headers.length).setValues([[
        new Date(now).toISOString(),p.request_id,hash,nonce,1,
        safeCell_(a.interests.join('; ')),safeCell_(a.schedule.join('; ')),safeCell_(a.barriers.join('; ')),safeCell_(a.comment)
      ]]);
      SpreadsheetApp.flush();
      return json_({ok:true,request_id:p.request_id,duplicate:false});
    } finally { lock.releaseLock(); }
  } catch (_) { return json_(fail_('unavailable')); }
}
