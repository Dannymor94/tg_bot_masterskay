// GAS-01: isolated webhook spike. Use ONLY a newly created test bot and demo sheet.
const LOG_SHEET = 'Проверка GAS';

function config_() {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty('CRM_TEST_BOT_TOKEN');
  const username = p.getProperty('CRM_TEST_BOT_USERNAME');
  const mode=p.getProperty('CRM_DATA_MODE')||'DEMO',demoId=p.getProperty('CRM_DEMO_SHEET_ID');
  if(!['DEMO','PILOT'].includes(mode))throw new Error('Invalid data mode');
  const sheetId=mode==='PILOT'?p.getProperty('CRM_PILOT_SHEET_ID'):demoId;
  if(mode==='PILOT'&&(p.getProperty('CRM_PILOT_ENABLED')!=='yes'||!demoId||sheetId===demoId||p.getProperty('CRM_REMINDERS_ENABLED')==='yes'))throw new Error('Pilot not authorized or reminders enabled');
  const secret = p.getProperty('CRM_WEBHOOK_SECRET');
  const staff = (p.getProperty('CRM_STAFF_IDS') || '').split(',').map(s => s.trim());
  if (!token || !username || !sheetId || !secret || !/^[a-f0-9]{64}$/.test(secret) ||
      !staff.length || staff.some(s => !/^[1-9][0-9]{0,15}$/.test(s))) {
    throw new Error('Spike configuration is incomplete.');
  }
  const rawAdmins = p.getProperty('CRM_ADMIN_IDS');
  const admins = rawAdmins === null ? (staff.length === 1 ? staff.slice() : []) :
    rawAdmins.split(',').map(s=>s.trim()).filter(Boolean);
  if (admins.some(id=>!staff.includes(id))) throw new Error('Admin must be allowlisted staff.');
  if(mode==='PILOT'&&(!admins.length||staff.length>100||new Set(staff).size!==staff.length||p.getProperty('CRM_WEBAPP_URL')!==CRM_EXPECTED_API_))throw new Error('Pilot staff or endpoint invalid');
  const staffEpochs=Object.fromEntries(staff.map(id=>[id,Number(p.getProperty('CRM_STAFF_EPOCH_'+id)||0)]));
  const staffPendingTarget=staffPendingTarget_(p,sheetId);
  return { token, username, sheetId, secret, staff, admins, mode, staffEpochs, staffPendingTarget };
}

function staffPendingTarget_(p,sheetId){
 const raw=p.getProperty('CRM_STAFF_ACCESS_PENDING');if(!raw)return null;
 const t=JSON.parse(raw);
 require_(t&&t.sheetId===sheetId&&typeof t.target==='string'&&/^[1-9]\d{0,15}$/.test(t.target)&&Number.isSafeInteger(Number(t.target)),'Invalid pending staff target');
 return t.target;
}
function createSpikeSecret() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('CRM_WEBHOOK_SECRET')) {
    p.setProperty('CRM_WEBHOOK_SECRET', (Utilities.getUuid() + Utilities.getUuid())
      .replace(/-/g, '').toLowerCase());
  }
  return 'Secret configured';
}

function demoLog_(cfg,book,settingsRow) {
  book=book||SpreadsheetApp.openById(cfg.sheetId);
  const settings = book.getSheetByName('Настройки');
  const sheet = book.getSheetByName(LOG_SHEET);
  const modeRow=settingsRow===undefined&&settings?settings.getRange(2,1,1,2).getValues()[0]:settingsRow;
  if (!settings || !sheet || !modeRow || modeRow[0] !== 'mode' ||
      modeRow[1] !== (cfg.mode||'DEMO')) {
    throw new Error('Workbook mode does not match configured data mode.');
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
    // Removing controls from an already cleared message is idempotent.
    if(method==='editMessageReplyMarkup'&&response.getResponseCode()===400&&/message is not modified/i.test(String(body.description||'')))return true;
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

// CRM-LITE GAS V0.7.3. Synthetic pilot only. Event journal is authoritative.
const MENU = [['Продолжить общение'],['Найти клиента'],['Клиенты','Отчёт']];
const ALIASES = {'Продолжить общение':'next','Найти клиента':'search','🔎 Найти клиента':'search','▶ Начать общение':'startday','Начать общение':'startday','Миссия дня':'startday',
  '👥 Клиенты':'clients','Клиенты':'clients','📊 Отчёт':'report','Отчёт':'report',
  'Мои диалоги':'dialogs','Скрипты':'admin:scripts','Цели':'admin:goals'};
// Telegram clients may add emoji presentation selectors to button labels.
function menuCommand_(value){
  const key=value.replace(/[\uFE0E\uFE0F]/g,'').trim().replace(/\s+/g,' ');
  return Object.prototype.hasOwnProperty.call(ALIASES,key)?ALIASES[key]:null;
}
const STATUS_ICON={new:'⚪',queued:'🔵',claimed:'🔵',waiting:'🟡',ready:'🟢',
  closed:'✅',invalid:'🔴',optout:'⛔'};
const SCRIPTS = ['first','reply','follow','referral','clarify'];
const FIELDS = {first:'Первое касание',reply:'Ответ клиенту',follow:'Повторное касание',
  referral:'Рекомендации',clarify:'Ответ на сомнения',campaign:'Название',goal:'Цель',quota:'Дневной план',followDays:'Повтор через (дней)'};
const FOLLOW_CONTEXT={interest:'{name}, добрый день! Подскажите, пожалуйста, остались ли у Вас вопросы по занятиям?',feedback:'{name}, добрый день! Спасибо за обратную связь. Если возникнут вопросы или пожелания, могу помочь.',objection:'{name}, добрый день! Подскажите, пожалуйста, удалось ли Вам определиться? Могу ли чем-то помочь?'};
const CONTEXT_FIELDS={interest:'После интереса',feedback:'После отзыва',objection:'После сомнений'};
const STATUS = {new:'Новый',queued:'Нужно написать',claimed:'В работе',waiting:'Ждём ответа',ready:'Продолжить',
  closed:'Завершён',invalid:'Неверный номер',optout:'Не беспокоить'};
const ACTION = {first_sent:'Первичное касание',follow_sent:'Продолжение',reply:'Ответ',
  interest:'Интерес',feedback:'Отзыв',referral:'Рекомендация',objection:'Сомнения',
  closed:'Завершено',invalid:'Неверный номер',optout:'Не беспокоить',skip:'Отложено',note:'Заметка',call_missed:'Не дозвонился',booked:'Записался',not_now:'Не сейчас',talked:'Поговорили'};
const HISTORY_HEADER = ['Событие','Время UTC','Сотрудник','Клиент','Действие','Версия','Данные события JSON','Доставка'];

function require_(ok,message) { if (!ok) throw new Error(message); }
function copy_(v) { return JSON.parse(JSON.stringify(v)); }
function str_(v) { return String(v == null ? '' : v).trim(); }
function day_(iso) { return new Date(Date.parse(iso)+10800000).toISOString().slice(0,10); }
function due_(iso,n) { return new Date(Date.parse(iso)+n*86400000).toISOString(); }
// Deliberately fictional display profiles. No live WhatsApp destinations in DEMO.
function demoProfile_(id,name) {
  const num=Number(id.slice(5));
  const short=name.replace(/^Демо\s+/,'');
  const female=['Анна','Мария','Ольга','Ирина','Светлана','Татьяна','Елена','Наталья','Виктория','Юлия','Екатерина'];
  const sample=female.includes(short)?{last:'Иванова',middle:'Сергеевна'}:
    short==='Сергей'?{last:'Иванов',middle:'Сергеевич'}:{last:'',middle:''};
  return {firstName:short,fullName:[sample.last,short,sample.middle].filter(Boolean).join(' '),
    phone:num>=1&&num<=100?'+1202555'+String(99+num).padStart(4,'0'):''};
}
// AN-01: additive versioned manual facts. Existing legacy projections are not evidence.
const AN_OUTCOMES_=['talked','reply','call_missed','interest','feedback','objection','booked','not_now','referral'];
const AN_ACTIONS_=['sent','multi','skip','closed','invalid','optout',...AN_OUTCOMES_];
const AN_CHANNELS_=['wa','tg','max','call','other','unknown'];
function analyticsEnabled_(){return PropertiesService.getScriptProperties().getProperty('CRM_ANALYTICS_V1_ENABLED')==='yes';}
function analyticsCheckRow_(s,ops,key,actor,receipt,replaying=false){
  const shift=ops.filter(o=>o.type==='shift_close_v1');
  if(shift.length||receipt?.action==='finance_save')require_(shift.length===1&&ops.length===1&&key==='m:'+shift[0].actor+':'+receipt?.id&&actor==='tg:'+shift[0].actor&&receipt?.actor===shift[0].actor&&receipt.action==='finance_save'&&receipt.shiftDay===shift[0].day&&receipt.shiftRevision===shift[0].revision,'Shift report provenance mismatch');
  const kpi=ops.filter(o=>o.type==='kpi_goal_v1');
  if(kpi.length||receipt?.action==='kpi_goal_set')require_(kpi.length===1&&ops.length===1&&key==='m:'+kpi[0].actor+':'+receipt?.id&&actor==='tg:'+kpi[0].actor&&receipt?.actor===kpi[0].actor&&receipt.action==='kpi_goal_set','KPI goal provenance mismatch');
  scriptAssignmentRowCheck_(ops,key,actor,receipt);
  scriptFactRowCheck_(ops,key,actor,receipt);
  followCheckRow_(s,ops,actor,receipt);
  for(const op of ops.filter(o=>o.type==='legacy_seed_hold_v1'))require_(ops.length===1&&key==='h:'+op.id+':'+op.rev&&actor==='editor:legacy_hold'&&!receipt,'Legacy hold provenance mismatch');
  for(const op of ops.filter(o=>['contact_profile_v1','contact_profile_v2','contact_profile_v3'].includes(o.type)))require_(ops.length===1&&key.startsWith('m:')&&actor==='tg:'+op.actor&&receipt?.actor===op.actor&&receipt.action==='contact_edit','Profile provenance mismatch');
  for(const op of ops.filter(o=>o.type==='staff_availability_v1'))require_(key.startsWith('m:')&&actor==='tg:'+op.actor&&receipt?.actor===op.actor&&receipt.action==='staff_availability','Availability provenance mismatch');
  for(const op of ops.filter(o=>o.type==='permission_evidence_v1'))require_(key.startsWith('m:')&&actor==='tg:'+op.actor&&receipt?.actor===op.actor&&receipt.action===(op.change?.evidence===null?'evidence_revoke':'evidence_verify'),'Evidence provenance mismatch');
  for(const op of ops.filter(o=>o.type==='staff_transfer_v1'))require_(actor==='tg:'+op.actor&&(key.startsWith('u:')&&!receipt||key.startsWith('m:')&&receipt?.actor===op.actor&&receipt.action==='staff_transfer'),'Transfer provenance mismatch');
  for(const op of ops.filter(o=>['work_permission_v1','test_archive_v1'].includes(o.type)))require_(key.startsWith('m:')&&actor==='tg:'+op.actor&&receipt?.actor===op.actor&&receipt.action===(op.type==='test_archive_v1'?'archive_test':op.grant===null?'revoke_permission':receipt.action==='evidence_use'?'evidence_use':'grant_permission'),'Work policy provenance mismatch');
  for(const op of ops.filter(o=>o.type==='reminder_pref'))require_(key.startsWith('u:')&&actor==='tg:'+op.actor,'Reminder preference provenance mismatch');
  const interactions=ops.filter(o=>['interaction_v1','interaction_v2'].includes(o.type)).map(o=>o.record);
  const tagged=ops.filter(o=>o.type==='activity'&&o.record.analyticsIntent);
  const corrections=ops.filter(o=>o.type==='interaction_void_v1');
  for(const r of interactions){
    require_(actor==='tg:'+r.actor&&r.source===(key.startsWith('m:')?'miniapp':'chat')&&
      (r.source!=='miniapp'||receipt&&receipt.action===(r.action==='multi'?'outcome':r.action))&&
      tagged.some(o=>o.record.actionKey===r.actionKey),'Interaction row provenance mismatch');
     if(r.scriptUse!==undefined){
       require_(key.startsWith('m:')&&receipt?.actor===r.actor&&receipt.channel===r.channel&&r.action==='sent','Script use receipt mismatch');
       if(replaying){const c=s.contacts[r.clientId];require_(c&&c.rev===Number(r.actionKey.split(':').pop())&&scriptUseAllowed_(s,c,r.actor,r.at,r.scriptUse),'Script use replay provenance mismatch');}
     }
  }
  for(const o of tagged)require_(interactions.filter(r=>r.actionKey===o.record.actionKey).length===1,'Missing or duplicate interaction in row');
  for(const o of ops.filter(o=>o.type==='undo_activity'&&s.interactions['i:'+o.key])){
    require_(corrections.filter(v=>v.key===o.key&&v.actor===o.actor).length===1,'Missing interaction correction in row');
  }
  for(const v of corrections)require_(actor==='tg:'+v.actor&&ops.some(o=>o.type==='undo_activity'&&o.key===v.key&&o.actor===v.actor),'Unpaired interaction correction');
}

// AN-01 increment 2. Controlled non-sensitive vocabulary; no inference from notes.
const AN_REASONS_=Object.freeze({time:'Не хватает времени',schedule:'Неудобное расписание',price:'Стоимость',location:'Расположение',format:'Формат занятий',not_relevant:'Сейчас не актуально',other:'Другое'});
const AN_NEEDS_V1_=Object.freeze({schedule:'Удобное время',format:'Другой формат занятий',beginner:'Начальный уровень',group:'Групповые занятия',individual:'Индивидуальные занятия',online:'Онлайн',other:'Другое'});
const AN_NEEDS_EXTRA_=Object.freeze({"morning":"Утро","daytime":"День","evening":"Вечер","weekdays":"Будни","weekends":"Выходные","yoga":"Йога","meditation":"Медитация","breathwork":"Дыхательные практики","relaxation":"Расслабление / восстановление"});
const AN_NEEDS_=Object.freeze({...AN_NEEDS_V1_,...AN_NEEDS_EXTRA_});

// CONFIG-DYNAMIC phase 1: pure versioned draft validation. No live reader/writer activation.
const DYN_DICT_HEADER_=Object.freeze(['ID','Группа','Название','Порядок','Активно']);
const DYN_MENU_HEADER_=Object.freeze(['ID','Название','Порядок','Активно']);
const DYN_GROUPS_=Object.freeze(['direction','format','time','need','reason']);
const DYN_MENU_=Object.freeze({
  'web.home':{label:'Сегодня',required:true,role:'staff'},
  'web.clients':{label:'Клиенты',required:false,role:'staff'},
  'web.report':{label:'Аналитика',required:false,role:'staff'},
  'web.admin':{label:'Настройки',required:true,role:'admin'},
  'chat.open':{label:'Открыть CRM',required:true,role:'staff'},
  'chat.due':{label:'Пора связаться',required:false,role:'staff'},
  'chat.reminders':{label:'Напоминания',required:false,role:'staff'},
  'chat.more':{label:'Ещё',required:true,role:'staff'},
  'chat.admin':{label:'Управление',required:true,role:'admin'}
});
function dynConfigSeed_(){
  const direction=['yoga','meditation','breathwork','relaxation'],format=['format','beginner','group','individual','online'],time=['schedule','morning','daytime','evening','weekdays','weekends'];
  const dict=Object.entries(AN_NEEDS_).map(([k,label],i)=>({id:'need.'+k,group:direction.includes(k)?'direction':format.includes(k)?'format':time.includes(k)?'time':'need',label,order:(i+1)*10,active:true}));
  Object.entries(AN_REASONS_).forEach(([k,label],i)=>dict.push({id:'reason.'+k,group:'reason',label,order:(i+1)*10,active:true}));
  const menu=Object.entries(DYN_MENU_).map(([id,m],i)=>({id,label:m.label,order:(i+1)*10,active:true}));
  return {schema:1,version:1,dictionaries:dict,menu};
}
function dynLabel_(value,max){
  return typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)&&!/^[-+=@']/.test(value);
}
function dynOrder_(v){return Number.isSafeInteger(v)&&v>=1&&v<=9999;}
function dynActive_(v){return v===true||v==='да'?true:v===false||v==='нет'?false:null;}
function dynRows_(rows,header,max){
  require_(Array.isArray(rows)&&rows.length>=1&&rows.length<=max+1&&Array.isArray(rows[0])&&rows[0].length===header.length&&rows[0].every((v,i)=>v===header[i]),'Некорректные заголовки или размер справочника');
  require_(rows.slice(1).every(r=>Array.isArray(r)&&r.length===header.length),'Некорректная строка справочника');
  return rows.slice(1).filter(r=>r.some(v=>v!==''&&v!==null));
}
function dynDraft_(dictRows,menuRows,previous){
  const prev=previous||dynConfigSeed_(),dict=[],menu=[],ids=new Set(),labels=new Set();
  require_(prev.schema===1&&Number.isSafeInteger(prev.version)&&prev.version>=1,'Некорректная версия конфигурации');
  const before=new Map(prev.dictionaries.map(x=>[x.id,x]));
  for(const r of dynRows_(dictRows,DYN_DICT_HEADER_,160)){
    require_(r.length===5,'Неверное число столбцов справочника');
    const [id,group,label,order,rawActive]=r,active=dynActive_(rawActive);
    require_(typeof id==='string'&&/^(need|reason)\.[a-z][a-z0-9_]{0,39}$/.test(id)&&DYN_GROUPS_.includes(group)&&(id.startsWith('reason.')===(group==='reason')),'Некорректный ID или группа');
    require_(!ids.has(id)&&dynLabel_(label,80)&&dynOrder_(order)&&active!==null,'Дубликат или неверное значение справочника');
    require_(!before.has(id)||before.get(id).group===group,'Нельзя менять группу существующего ID');
    const key=group+':'+label.toLocaleLowerCase('ru');require_(!active||!labels.has(key),'Повтор активного названия в группе');
    ids.add(id);if(active)labels.add(key);dict.push({id,group,label,order,active});
  }
  require_([...before.keys()].every(id=>ids.has(id)),'Старые ID нельзя удалять; снимите отметку Активно');
  const menuIds=new Set(),menuLabels=new Set();
  for(const r of dynRows_(menuRows,DYN_MENU_HEADER_,Object.keys(DYN_MENU_).length)){
    require_(r.length===4,'Неверное число столбцов меню');
    const [id,label,order,rawActive]=r,active=dynActive_(rawActive);
    require_(typeof id==='string'&&Object.prototype.hasOwnProperty.call(DYN_MENU_,id)&&!menuIds.has(id)&&dynLabel_(label,40)&&dynOrder_(order)&&active!==null,'Некорректный пункт меню');
    require_(!DYN_MENU_[id].required||active,'Обязательный пункт меню нельзя скрыть');
    const key=id.split('.')[0]+':'+label.toLocaleLowerCase('ru');require_(!active||!menuLabels.has(key),'Повтор активного названия меню');
    menuIds.add(id);if(active)menuLabels.add(key);menu.push({id,label,order,active});
  }
  require_(Object.keys(DYN_MENU_).every(id=>menuIds.has(id)),'Нельзя удалять пункты меню');
  const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
  dict.sort(byId);menu.sort(byId);
  const oldDict=prev.dictionaries.slice().sort(byId),oldMenu=prev.menu.slice().sort(byId);
  const unchanged=JSON.stringify(dict)===JSON.stringify(oldDict)&&JSON.stringify(menu)===JSON.stringify(oldMenu);
  return {schema:1,version:prev.version+(unchanged?0:1),dictionaries:dict,menu};
}
function dynConfigTables_(config){
  return {dictionaries:[DYN_DICT_HEADER_.slice(),...config.dictionaries.map(x=>[x.id,x.group,x.label,x.order,x.active])],menu:[DYN_MENU_HEADER_.slice(),...config.menu.map(x=>[x.id,x.label,x.order,x.active])]};
}
function dynConfigProjection_(config,isAdmin){
  const sort=(a,b)=>a.order-b.order||(a.id<b.id?-1:a.id>b.id?1:0);
  return {version:config.version,dictionaries:config.dictionaries.filter(x=>x.active).slice().sort(sort).map(copy_),
    menu:config.menu.filter(x=>x.active&&(DYN_MENU_[x.id].role!=='admin'||isAdmin===true)).slice().sort(sort).map(copy_)};
}

// Read only the bounded rectangular draft, reject formulas and extra columns.
function dynReadTable_(book,name,header,max){
  const sheet=book.getSheetByName(name);
  require_(!!sheet,'Отсутствует лист '+name);
  const height=sheet.getLastRow(),width=sheet.getLastColumn();
  require_(height>=1&&height<=max+1&&width===header.length,'Некорректный диапазон '+name);
  const range=sheet.getRange(1,1,height,width);
  require_(range.getFormulas().every(r=>r.every(v=>v==='')),'Формулы в настройках запрещены: '+name);
  const values=range.getValues();
  dynRows_(values,header,max);
  return values;
}
function dynReadDraft_(book,previous){
  return dynDraft_(dynReadTable_(book,'Справочники',DYN_DICT_HEADER_,160),dynReadTable_(book,'Меню',DYN_MENU_HEADER_,Object.keys(DYN_MENU_).length),previous);
}
// Validate before an accepted snapshot can enter the state. The journal, not the
// editable sheet, is authoritative. Old journal rows do not depend on these sheets.
function dynReplay_(previous,next){
  const prev=previous||dynConfigSeed_();
  require_(next&&next.schema===1&&next.version===prev.version+1&&Array.isArray(next.dictionaries)&&Array.isArray(next.menu),'Неверная ревизия справочников');
  const tables=dynConfigTables_(next),canonical=dynDraft_(tables.dictionaries,tables.menu,prev);
  require_(canonical.version===next.version&&JSON.stringify(canonical)===JSON.stringify(next),'Некорректная или неизменённая ревизия');
  return copy_(canonical);
}
function dynJournalApply_(s,key,actor,payload){
  require_(payload&&Object.keys(payload).length===1&&Array.isArray(payload.ops)&&payload.ops.length===1&&actor==='owner:config','Invalid configuration provenance');
  const op=payload.ops[0];
  require_(op&&Object.keys(op).length===2&&op.type==='dynamic_config_v1'&&key==='d:'+op.config?.version,'Invalid configuration event');
  const accepted=dynReplay_(s.dynamicConfig,op.config);
  if(!s.dynamicVersions)s.dynamicVersions={1:dynConfigSeed_()};
  require_(!Object.prototype.hasOwnProperty.call(s.dynamicVersions,accepted.version),'Duplicate configuration revision');
  s.dynamicVersions[accepted.version]=copy_(accepted);
  s.dynamicConfig=accepted;
}


// CFG-02/06: explicit editor-only DEMO setup/preview. No public activation route
// until taxonomy, clients and rollout are compatible with the new journal.
function dynEditorContext_(){
  const cfg=config_(),p=PropertiesService.getScriptProperties();
  require_(cfg.mode==='DEMO'&&p.getProperty('CRM_PILOT_ENABLED')!=='yes','Настройки пока доступны только в DEMO');
  require_(p.getProperty('CRM_DYNAMIC_CONFIG_SHEET_ID')===cfg.sheetId,'Подтвердите ID выбранной DEMO таблицы');
  return cfg;
}
function dynWithEditorLock_(fn){
  const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
  try{const cfg=dynEditorContext_();return fn(cfg,loadCRM_(cfg),SpreadsheetApp.openById(cfg.sheetId));}finally{lock.releaseLock();}
}
function dynSetupTables_(book,accepted){
  const tables=dynConfigTables_(accepted),specs=[
    {name:'Справочники',rows:tables.dictionaries,header:DYN_DICT_HEADER_,max:160},
    {name:'Меню',rows:tables.menu,header:DYN_MENU_HEADER_,max:Object.keys(DYN_MENU_).length}
  ];
  // Validate both present sheets before creating anything; never replace existing data.
  const current=specs.map(s=>book.getSheetByName(s.name)?dynReadTable_(book,s.name,s.header,s.max):s.rows);
  dynDraft_(current[0],current[1],accepted);
  const created=[];
  for(const s of specs){
    if(book.getSheetByName(s.name))continue;
    const sheet=book.insertSheet(s.name),n=s.rows.length,w=s.header.length;
    sheet.getRange(1,1,n,w).setValues(s.rows);
    sheet.setFrozenRows(1);
    // Warning-only technical ID protection; owner can explicitly add new IDs.
    sheet.getRange('A:A').protect().setDescription('CRM: постоянные ID, не переиспользовать').setWarningOnly(true);
    sheet.getRange(2,w,n-1,1).insertCheckboxes();
    // insertCheckboxes resets values; restore accepted booleans explicitly.
    sheet.getRange(2,w,n-1,1).setValues(s.rows.slice(1).map(r=>[r[w-1]]));
    created.push(s.name);
  }
  return created;
}
function setupCRMDynamicConfig(){
  return dynWithEditorLock_((cfg,loaded,book)=>{
    const current=loaded.state.dynamicConfig||dynConfigSeed_(),created=dynSetupTables_(book,current);
    SpreadsheetApp.flush();dynReadDraft_(book,current);
    const result={mode:cfg.mode,created,version:current.version,activated:false};
    console.log(JSON.stringify(result));return result;
  });
}
function dynPreview_(book,state,hash){
  const current=state.dynamicConfig||dynConfigSeed_(),next=dynReadDraft_(book,current),changed=next.version!==current.version;
  const digest=hash({base:current.version,config:next});
  require_(/^[a-f0-9]{64}$/.test(digest),'Invalid configuration digest');
  return {currentVersion:current.version,nextVersion:next.version,changed,digest,dictionaries:next.dictionaries.length,menu:next.menu.length,next};
}
function previewCRMDynamicConfig(){
  return dynWithEditorLock_((cfg,loaded,book)=>{
    const props=PropertiesService.getScriptProperties();props.deleteProperty('CRM_DYNAMIC_CONFIG_PREVIEW');
    const p=dynPreview_(book,loaded.state,webDigest_);
    props.setProperty('CRM_DYNAMIC_CONFIG_PREVIEW',JSON.stringify({sheetId:cfg.sheetId,digest:p.digest,currentVersion:p.currentVersion}));
    const {next,...safe}=p;console.log(JSON.stringify(safe));return safe;
  });
}
// Caller must have the shared lock and the exact reviewed preview digest.
function dynPrepareCommit_(book,loaded,approvedDigest,now,hash){
  const preview=dynPreview_(book,loaded.state,hash);
  if(!preview.changed)return {changed:false,version:preview.currentVersion};
  require_(typeof approvedDigest==='string'&&approvedDigest===preview.digest,'Настройки изменились после проверки');
  require_(!journalCapacity_(loaded.history.getLastRow()).full,'Журнал заполнен');
  require_(analyticsTime_(now),'Invalid configuration time');
  const next=preview.next,current=loaded.state.dynamicConfig||dynConfigSeed_();
  dynReplay_(current,next);
  const key='d:'+next.version,payload={ops:[{type:'dynamic_config_v1',config:next}]};
  require_(!loaded.state.seen.has(key),'Duplicate configuration event');
  const body=JSON.stringify(payload);require_(body.length<45000,'Event too large');
  return {changed:true,version:next.version,row:[key,now,'owner:config','','dynamic_config',loaded.state.cfg.version,body,'OK']};
}

// Dynamic tag facts use the immutable accepted dictionary revision. Legacy
// taxonomy 1/2 records and command digests retain their original semantics.
// Single append under the editor's shared ScriptLock. Never retry by creating
// a new revision blindly: reload the journal and compare the current draft.
function dynCommit_(book,loaded,approvedDigest,now,hash,flush,reload){
  const prepared=dynPrepareCommit_(book,loaded,approvedDigest,now,hash);
  if(!prepared.changed)return prepared;
  loaded.history.appendRow(prepared.row);flush();
  const actual=reload(),config=actual.state.dynamicConfig;
  require_(actual.state.seen.has(prepared.row[0])&&config?.version===prepared.version&&
    JSON.stringify(config)===JSON.stringify(JSON.parse(prepared.row[6]).ops[0].config),'Configuration readback failed; inspect journal before retry');
  return {changed:true,version:prepared.version};
}
function applyCRMDynamicConfig(){
  return dynWithEditorLock_((cfg,loaded,book)=>{
    const props=PropertiesService.getScriptProperties();
    require_(props.getProperty('CRM_DYNAMIC_CONFIG_ACTIVATION')==='yes','Сначала проверьте совместимое развёртывание r7.3 и Mini App');
    let preview;try{preview=JSON.parse(props.getProperty('CRM_DYNAMIC_CONFIG_PREVIEW')||'null');}catch(_){}
    require_(preview?.sheetId===cfg.sheetId&&/^[a-f0-9]{64}$/.test(preview.digest||''),'Сначала выполните previewCRMDynamicConfig');
    const result=dynCommit_(book,loaded,preview.digest,new Date().toISOString(),webDigest_,()=>SpreadsheetApp.flush(),()=>loadCRM_(cfg));
    props.deleteProperty('CRM_DYNAMIC_CONFIG_PREVIEW');
    console.log(JSON.stringify({...result,mode:cfg.mode}));return result;
  });
}

function dynTagShape_(selected,reasons,needs){
  const valid=xs=>Array.isArray(xs)&&xs.length<=160&&new Set(xs).size===xs.length&&xs.every(x=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,39}$/.test(x));
  return valid(reasons)&&valid(needs)&&reasons.length+needs.length<=160&&
    (!reasons.length||selected.some(x=>x==='objection'||x==='not_now'))&&
    (!needs.length||selected.some(x=>['talked','reply','interest','feedback','objection','not_now'].includes(x)))&&
    (!selected.includes('call_missed')||!reasons.length&&!needs.length);
}
function dynTagAllowed_(cfg,selected,reasons,needs){
  if(!cfg||!dynTagShape_(selected,reasons,needs))return false;
  const active=new Set(cfg.dictionaries.filter(x=>x.active).map(x=>x.id));
  return reasons.every(x=>active.has('reason.'+x))&&needs.every(x=>active.has('need.'+x));
}
function dynTaxonomy_(rows,s){
  function project(eligible,key,prefix,legacy){
    const population=new Set(eligible.map(r=>r.clientId)),knownRows=eligible.filter(r=>r.schema===2&&r[key].length),known=new Set(knownRows.map(r=>r.clientId));
    const entries=s.dynamicConfig.dictionaries.filter(x=>x.id.startsWith(prefix+'.'));
    const available=(r,x)=>{
      const code=x.id.slice(prefix.length+1);
      if(r.taxonomyVersion===3)return !!s.dynamicVersions?.[r.dictionaryVersion]?.dictionaries.some(v=>v.id===x.id&&v.active);
      return Object.prototype.hasOwnProperty.call(legacy,code)&&!(key==='needs'&&r.taxonomyVersion===1&&Object.prototype.hasOwnProperty.call(AN_NEEDS_EXTRA_,code));
    };
    return {eligibleClients:population.size,knownClients:known.size,unknownClients:population.size-known.size,coverage:population.size?known.size/population.size:null,
      byCode:Object.fromEntries(entries.map(x=>{
        const code=x.id.slice(prefix.length+1),offered=knownRows.filter(r=>available(r,x)),denominator=new Set(offered.map(r=>r.clientId)).size,
          clients=new Set(offered.filter(r=>r[key].includes(code)).map(r=>r.clientId)).size;
        return [code,{label:x.label,clients,denominator,rate:denominator?clients/denominator:null,version:3,active:x.active}];
      }))};
  }
  return {version:3,reasons:project(rows.filter(r=>r.facts.objection||r.facts.notNow),'reasons','reason',AN_REASONS_),
    needs:project(rows.filter(r=>r.facts.dialogue||r.facts.reply||r.facts.interest||r.facts.feedback||r.facts.objection||r.facts.notNow),'needs','need',AN_NEEDS_)};
}
function dynHistoricalLabel_(s,r,prefix,code,legacy){
  if(r.taxonomyVersion!==3)return legacy[code];
  const entry=s.dynamicVersions?.[r.dictionaryVersion]?.dictionaries.find(x=>x.id===prefix+'.'+code);
  require_(!!entry,'Unknown historical dictionary label');return entry.label;
}

function analyticsTags_(selected,reasons,needs,version=2){
  const valid=(xs,v)=>Array.isArray(xs)&&xs.length<=Object.keys(v).length&&new Set(xs).size===xs.length&&xs.every(x=>typeof x==='string'&&Object.prototype.hasOwnProperty.call(v,x));
  return valid(reasons,AN_REASONS_)&&valid(needs,version===1?AN_NEEDS_V1_:AN_NEEDS_)&&
    (!reasons.length||selected.some(x=>x==='objection'||x==='not_now'))&&
    (!needs.length||selected.some(x=>['talked','reply','interest','feedback','objection','not_now'].includes(x)))&&
    (!selected.includes('call_missed')||!reasons.length&&!needs.length);
}
function analyticsOrderedTags_(xs,v){return Object.keys(v).filter(k=>xs.includes(k));}
function analyticsTaxonomy_(rows,s){
  if(s?.dynamicConfig)return dynTaxonomy_(rows,s);
  function project(eligible,key,v){
    const population=new Set(eligible.map(r=>r.clientId));
    const knownRows=eligible.filter(r=>r.schema===2&&r[key].length);
    const known=new Set(knownRows.map(r=>r.clientId)),detailed=new Set(knownRows.filter(r=>r.taxonomyVersion===2).map(r=>r.clientId));
    return {eligibleClients:population.size,knownClients:known.size,unknownClients:population.size-known.size,
      coverage:population.size?known.size/population.size:null,
      byCode:Object.fromEntries(Object.keys(v).map(k=>{
        const expanded=key==='needs'&&Object.prototype.hasOwnProperty.call(AN_NEEDS_EXTRA_,k);
        const clients=new Set(knownRows.filter(r=>r[key].includes(k)&&(!expanded||r.taxonomyVersion===2)).map(r=>r.clientId)).size;
        const denominator=expanded?detailed.size:known.size;
        return [k,{clients,rate:denominator?clients/denominator:null,...(expanded?{denominator,version:2}:{})}];
      }))};
  }
  return {version:2,reasons:project(rows.filter(r=>r.facts.objection||r.facts.notNow),'reasons',AN_REASONS_),
    needs:project(rows.filter(r=>r.facts.dialogue||r.facts.reply||r.facts.interest||r.facts.feedback||r.facts.objection||r.facts.notNow),'needs',AN_NEEDS_)};
}
function analyticsConfig_(s,values,mode){
  require_(values&&typeof values==='object'&&!Object.prototype.hasOwnProperty.call(values,'campaignIdentity')&&!Object.prototype.hasOwnProperty.call(values,'version'),'Invalid config change');
  const next=Object.assign(copy_(s.cfg),values,{version:s.cfg.version+1});
  const old=analyticsCampaign_(s,s.cfg.version);
  const transition=mode||(next.campaign===s.cfg.campaign?'continue':'start');
  next.campaignIdentity={id:transition==='start'?'campaign:'+next.version:old.key,transition};
  analyticsValidateConfig_(s,next);return next;
}
function analyticsValidateConfig_(s,next){
  if(!next.campaignIdentity){require_(!s.cfg.campaignIdentity,'Campaign identity cannot disappear');return;}
  const i=next.campaignIdentity,old=analyticsCampaign_(s,s.cfg.version);
  require_(Object.keys(i).length===2&&typeof next.campaign==='string'&&next.campaign.trim()===next.campaign&&next.campaign.length>0&&next.campaign.length<=80,'Invalid campaign metadata');
  const valid=i.transition==='start'?i.id==='campaign:'+next.version:
    i.id===old.key&&(i.transition==='continue'&&next.campaign===s.cfg.campaign||i.transition==='rename'&&next.campaign!==s.cfg.campaign);
  require_(valid,'Invalid campaign identity');
}
function analyticsRecordTags_(r,s){
  if(r.schema===2&&r.taxonomyVersion===3)return r.source==='miniapp'&&r.action==='multi'&&Number.isSafeInteger(r.dictionaryVersion)&&r.dictionaryVersion===s?.dynamicConfig?.version&&dynTagAllowed_(s.dynamicConfig,r.selected,r.reasons,r.needs)&&JSON.stringify(r.reasons)===JSON.stringify(r.reasons.slice().sort())&&JSON.stringify(r.needs)===JSON.stringify(r.needs.slice().sort());
  if(Object.prototype.hasOwnProperty.call(r,'dictionaryVersion'))return false;
  if(r.schema===1)return Array.isArray(r.reasons)&&r.reasons.length===0&&!Object.prototype.hasOwnProperty.call(r,'needs')&&!Object.prototype.hasOwnProperty.call(r,'taxonomyVersion');
  return [1,2].includes(r.taxonomyVersion)&&analyticsTags_(r.selected,r.reasons,r.needs,r.taxonomyVersion)&&
    JSON.stringify(r.reasons)===JSON.stringify(analyticsOrderedTags_(r.reasons,AN_REASONS_))&&
    JSON.stringify(r.needs)===JSON.stringify(analyticsOrderedTags_(r.needs,AN_NEEDS_))&&
    (r.source==='miniapp'&&r.action==='multi'||!r.reasons.length&&!r.needs.length);
}
function analyticsTagEvidence_(intent,r){
  return r.schema===1?!Object.prototype.hasOwnProperty.call(intent,'taxonomyVersion'):
    intent.taxonomyVersion===r.taxonomyVersion&&intent.dictionaryVersion===r.dictionaryVersion&&JSON.stringify(intent.reasons)===JSON.stringify(r.reasons)&&JSON.stringify(intent.needs)===JSON.stringify(r.needs);
}

function analyticsCampaign_(s,v){
  require_(Number.isSafeInteger(v)&&v>=1&&s.versions[v],'Unknown analytics config version');
  const cfg=s.versions[v],label=cfg.campaign;if(cfg.campaignIdentity)return {key:cfg.campaignIdentity.id,label};let first=v;
  while(first>1&&s.versions[first-1]&&!s.versions[first-1].campaignIdentity&&s.versions[first-1].campaign===label)first--;
  return {key:'legacy-epoch:'+first,label};
}
function analyticsTime_(v){
  return typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)&&
    Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===(v.length===20?v.slice(0,-1)+'.000Z':v);
}
function analyticsFacts_(action,selected){
  const flags=action==='multi'?selected:AN_OUTCOMES_.includes(action)?[action]:[];
  const f={attempt:action==='sent'||flags.includes('talked')||flags.includes('call_missed'),
    sent:action==='sent',dialogue:flags.includes('talked'),reply:flags.includes('reply')||flags.includes('talked'),
    missedCall:flags.includes('call_missed'),interest:flags.includes('interest'),feedback:flags.includes('feedback'),
    objection:flags.includes('objection'),bookingReported:flags.includes('booked'),notNow:flags.includes('not_now'),
    referral:flags.includes('referral'),deferred:action==='skip',closed:action==='closed',invalid:action==='invalid',optout:action==='optout'};
  f.confirmedContact=f.sent||f.dialogue||f.reply;return f;
}
function analyticsMake_(s,event,before,after,action,selected,records,now,key){
  const v=records[0].version,campaign=analyticsCampaign_(s,v);
  const channel=event.kind==='web'&&AN_CHANNELS_.includes(event.web.channel)&&event.web.channel!=='unknown'?event.web.channel:
    (action==='call_missed'||selected.includes('call_missed'))?'call':'unknown';
  const flags=action==='multi'?AN_OUTCOMES_.filter(k=>selected.includes(k)):[];
  return {schema:2,id:'i:'+key,actionKey:key,actor:event.actor,clientId:before.id,at:now,day:day_(now),
    source:event.kind==='web'?'miniapp':'chat',verification:'manual',campaignKey:campaign.key,
    campaignLabel:campaign.label,configVersion:v,scriptPhase:before.phase,channel,action,selected:flags,
    facts:analyticsFacts_(action,flags),...(action==='sent'&&event.kind==='web'&&event.web.scriptUse?{scriptUse:copy_(event.web.scriptUse)}:{}),note:records.find(r=>r.kind==='note')?.note||'',
    reasons:event.kind==='web'&&action==='multi'?(event.web.reasons||[]):[],needs:event.kind==='web'&&action==='multi'?(event.web.needs||[]):[],
    taxonomyVersion:event.kind==='web'&&action==='multi'&&event.web.dictionaryVersion?3:2,...(event.kind==='web'&&action==='multi'&&event.web.dictionaryVersion?{dictionaryVersion:event.web.dictionaryVersion}:{}),nextDue:after.due||'',statusAfter:after.status};
}
// Invocation-local index: never persisted or shared between requests. The journal remains authoritative.
const REPLAY_ACTIVITY_INDEX_=new WeakMap();
function activityEvidence_(s,key,actor){
 const index=REPLAY_ACTIVITY_INDEX_.get(s);
 return (index?(index.get(key)||[]):s.activities).filter(x=>x.actionKey===key&&x.actor===actor);
}
function analyticsApply_(s,op){
  if(['interaction_v1','interaction_v2'].includes(op.type)){
    const r=op.record,c=r&&s.contacts[r.clientId];
    require_(r&&r.schema===(op.type==='interaction_v2'?2:1)&&typeof r.actionKey==='string'&&r.id==='i:'+r.actionKey&&
      actionKeyValid_(r.actionKey)&&r.actionKey.startsWith(r.actor+':'+r.clientId+':')&&
      c&&c.owner===r.actor&&!Object.prototype.hasOwnProperty.call(s.interactions,r.id),'Invalid interaction identity');
    require_(analyticsTime_(r.at)&&r.day===day_(r.at)&&['miniapp','chat'].includes(r.source)&&
      r.verification==='manual'&&AN_CHANNELS_.includes(r.channel)&&AN_ACTIONS_.includes(r.action)&&
      Array.isArray(r.selected)&&new Set(r.selected).size===r.selected.length&&
      (r.action==='multi'?r.selected.length>0&&r.selected.every(k=>AN_OUTCOMES_.includes(k)&&(k!=='reply'||r.schema===2&&r.source==='miniapp'))&&
        (!r.selected.includes('call_missed')||r.selected.length===1)&&!(r.selected.includes('booked')&&r.selected.includes('not_now')):r.selected.length===0),
      'Invalid interaction facts');
    const campaign=analyticsCampaign_(s,r.configVersion),f=analyticsFacts_(r.action,r.selected);
    require_(campaign.key===r.campaignKey&&campaign.label===r.campaignLabel&&r.facts&&
      Object.keys(r.facts).length===Object.keys(f).length&&Object.keys(f).every(k=>r.facts[k]===f[k])&&
      (!f.missedCall||r.channel==='call')&&(!f.sent||r.channel!=='call')&&
      typeof r.note==='string'&&r.note.length<=240&&analyticsRecordTags_(r,s)&&
      r.statusAfter===c.status&&r.nextDue===(c.due||'')&&
      ['first','follow','reply','referral','clarify'].includes(r.scriptPhase),'Invalid interaction metadata');
    const e=activityEvidence_(s,r.actionKey,r.actor).filter(x=>x.id===r.clientId);
    const kind=r.action==='sent'?['first_sent','follow_sent']:r.action==='multi'?r.selected:[r.action];
    require_(e.length>0&&e.every(x=>x.at===r.at&&x.version===r.configVersion)&&
      (r.action==='sent'?e.some(x=>kind.includes(x.kind)):kind.every(k=>e.some(x=>x.kind===k)))&&
      (e.find(x=>x.kind==='note')?.note||'')===r.note,'Interaction evidence mismatch');
    require_(e.every(x=>x.analyticsIntent&&x.analyticsIntent.action===r.action&&
      x.analyticsIntent.source===r.source&&x.analyticsIntent.phase===r.scriptPhase&&
      JSON.stringify(x.analyticsIntent.selected)===JSON.stringify(r.selected)&&analyticsTagEvidence_(x.analyticsIntent,r)),'Explicit action evidence mismatch');
    // Preferred channel must never be treated as actual. Old chat has no explicit channel except missed calls.
    require_(r.source==='chat'?(r.channel===(f.missedCall?'call':'unknown')):
      e.filter(x=>x.kind!=='note').every(x=>x.actualChannel===r.channel||(!x.actualChannel&&r.channel==='unknown')),
      'Interaction channel evidence mismatch');
    const use=r.scriptUse;
     require_(use===undefined||r.schema===2&&r.source==='miniapp'&&r.action==='sent'&&r.channel!=='call'&&scriptUsePinned_(s,c,use),'Invalid script use metadata');
     require_(e.every(x=>JSON.stringify(x.analyticsIntent.scriptUse)===JSON.stringify(use)),'Script use evidence mismatch');
     s.interactions[r.id]=copy_(r);
  }else if(op.type==='interaction_void_v1'){
    const r=s.interactions[op.id];
    require_(r&&r.actor===op.actor&&r.actionKey===op.key&&!s.interactionVoids[op.id]&&analyticsTime_(op.at)&&
      Date.parse(op.at)>=Date.parse(r.at)&&!activityEvidence_(s,op.key,op.actor).length,'Invalid interaction correction');
    s.interactionVoids[op.id]={actor:op.actor,at:op.at};
  }else throw Error('Unknown analytics operation');
}
function analyticsPeriod_(s,filter){
  const validDay=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
  require_(filter&&validDay(filter.from)&&validDay(filter.to)&&filter.from<=filter.to&&
    (!filter.channel||AN_CHANNELS_.includes(filter.channel)),'Invalid analytics period');
  const scope=r=>r.day>=filter.from&&r.day<=filter.to&&(!filter.actor||r.actor===filter.actor);
  const rows=Object.values(s.interactions).filter(r=>!s.interactionVoids[r.id]&&scope(r)&&
    (!filter.campaignKey||r.campaignKey===filter.campaignKey)&&(!filter.channel||r.channel===filter.channel));
  const distinct=(xs,p)=>new Set(xs.filter(p).map(r=>r.clientId)).size;
  const count=p=>rows.filter(p).length,metric=k=>distinct(rows,r=>r.facts[k]);
  const channels=Object.fromEntries(AN_CHANNELS_.map(k=>{
    const a=rows.filter(r=>r.channel===k);
    return [k,{interactions:a.length,attempts:a.filter(r=>r.facts.attempt).length,
      clients:distinct(a,r=>r.facts.attempt||r.facts.confirmedContact),confirmed:distinct(a,r=>r.facts.confirmedContact),
      replies:distinct(a,r=>r.facts.reply)}];
  }));
  const mapped=new Set(Object.values(s.interactions).map(r=>r.actionKey));
  const legacy=s.activities.filter(r=>scope(r)&&!mapped.has(r.actionKey)&&r.kind!=='note');
  const plans=Object.entries(s.plans).filter(([key,p])=>{
    const [actor,day]=key.split(':');return day>=filter.from&&day<=filter.to&&(!filter.actor||filter.actor===actor)&&
      (!filter.campaignKey||!p.analytics||p.analytics.campaignKey===filter.campaignKey);
  });
  const known=plans.filter(([,p])=>[1,2].includes(p.analytics?.schema)),unknown=plans.length-known.length;
  const allCampaignPlan=Object.entries(s.plans).some(([k,p])=>{const [a,d]=k.split(':');return p.analytics?.schema===2&&d>=filter.from&&d<=filter.to&&(!filter.actor||a===filter.actor);});
  const mixedBasis=known.some(([,p])=>p.analytics.schema===1)&&known.some(([,p])=>p.analytics.schema===2);
  const noQuota=!!filter.channel||!!filter.campaignKey&&allCampaignPlan;
  const knownKeys=new Map(known);
  const unmatched=new Set(rows.filter(r=>r.facts.confirmedContact&&
    (()=>{const p=knownKeys.get(r.actor+':'+r.day);return !p||p.analytics.schema===1&&p.analytics.campaignKey!==r.campaignKey;})())
    .map(r=>r.actor+':'+r.day+':'+r.clientId)).size;
  let quota=0,achieved=0;
  if(!noQuota){
    const credited=new Map();
    for(const r of rows){
      if(!r.facts.confirmedContact)continue;
      const k=r.actor+':'+r.day,p=knownKeys.get(k);if(!p||p.analytics.schema===1&&p.analytics.campaignKey!==r.campaignKey)continue;
      if(!credited.has(k))credited.set(k,new Set());credited.get(k).add(r.clientId);
    }
    for(const [key,p] of known){quota+=p.quota;achieved+=Math.min(p.quota,credited.get(key)?.size||0);}
  }
  return {schema:1,period:{from:filter.from,to:filter.to,timezone:'Europe/Moscow'},interactions:rows.length,
    attempts:count(r=>r.facts.attempt),messagesSent:count(r=>r.facts.sent),confirmedClients:metric('confirmedContact'),
    attemptedClients:metric('attempt'),repliedClients:metric('reply'),interestClients:metric('interest'),
    feedbackClients:metric('feedback'),bookingReportedClients:metric('bookingReported'),missedCallAttempts:count(r=>r.facts.missedCall),
    channels,taxonomy:analyticsTaxonomy_(rows,s),plan:noQuota?null:{quota,achieved,knownPersonDays:known.length,unknownPersonDays:unknown,
      basis:mixedBasis?'mixed':allCampaignPlan?'person_day':'campaign_epoch',unmatchedConfirmedPersonDays:unmatched,rate:quota&&!mixedBasis&&unknown===0&&legacy.length===0&&unmatched===0?achieved/quota:null},
    quality:{legacyActivityRows:filter.campaignKey||filter.channel?null:legacy.length,
      legacyClients:filter.campaignKey||filter.channel?null:new Set(legacy.map(r=>r.id)).size,
      unknownChannelInteractions:count(r=>r.channel==='unknown'),manualInteractions:rows.length,
      verifiedBookings:null,verifiedAttendance:null,structuredReasons:rows.some(r=>r.schema===2)?1:null}};
}


// AN-01 increment 3: follow-up commitments are independent of the contact queue.
// Claiming or viewing a card does not finish a task or erase its promised date.
const FU_GOALS_=Object.freeze({follow:'Вернуться к разговору',reply:'Уточнить ответ',schedule:'Подобрать занятие',feedback:'Получить обратную связь',other:'Другое'});
function followDay_(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;}
function followDate_(day,now){
  if(!followDay_(day)||day<day_(now)||day>day_(due_(now,90)))return null;
  return new Date(Date.parse(day+'T00:00:00Z')-10800000).toISOString();
}
function followGoal_(k){return typeof k==='string'&&Object.prototype.hasOwnProperty.call(FU_GOALS_,k);}
function followEq_(a,b){return JSON.stringify(a||null)===JSON.stringify(b||null);}
function followMake_(s,c,action,selected,due,goal,now,enabled,actionKey){
  const before=s.followups[c.id]||null;
  if(!before&&!enabled)return null;
  const facts=analyticsFacts_(action,selected);
  const completed=!!before&&facts.confirmedContact;
  const terminal=['closed','invalid','optout'].includes(c.status),scriptCancel=scriptBookingWait_(s,c,action,selected,due)||scriptFinalMiss_(s,c,action,selected,due);
  const disposition=before?(completed?'complete':terminal||scriptCancel?'cancel':due?'reschedule':null):due&&!terminal?'schedule':null;
  if(!disposition)return null;
  const id='f:'+c.owner+':'+c.id+':'+c.rev;
  let after=null;
  if(due&&!terminal&&(enabled||disposition==='reschedule')){
    const next={id,clientId:c.id,actor:c.owner,createdAt:now,originalDue:due,due,goal,
      campaignKey:analyticsCampaign_(s,c.version).key,configVersion:c.version,revision:1};
    after=disposition==='reschedule'?{...before,due,goal,revision:before.revision+1}:next;
  }
  return {schema:1,id,actor:c.owner,clientId:c.id,at:now,action,selected:action==='multi'?selected:[],
    actionKey:actionKey||null,contactRev:c.rev,disposition,before:before?copy_(before):null,after};
}
function followTaskValid_(s,t,r){
  return t&&typeof t.id==='string'&&t.id.startsWith('f:'+r.actor+':'+r.clientId+':')&&t.actor===r.actor&&t.clientId===r.clientId&&
    analyticsTime_(t.createdAt)&&analyticsTime_(t.originalDue)&&analyticsTime_(t.due)&&followGoal_(t.goal)&&
    Number.isSafeInteger(t.revision)&&t.revision>=1&&analyticsCampaign_(s,t.configVersion).key===t.campaignKey;
}
function followApply_(s,op){
  if(op.type==='followup_v1'){
    const r=op.record,c=r&&s.contacts[r.clientId];
    require_(r&&r.schema===1&&c&&c.owner===r.actor&&r.contactRev===c.rev&&r.id==='f:'+r.actor+':'+r.clientId+':'+r.contactRev&&
      !s.followupEvents[r.id]&&analyticsTime_(r.at)&&followEq_(r.before,s.followups[r.clientId]),'Invalid follow-up identity');
    require_(['schedule','reschedule','complete','cancel'].includes(r.disposition)&&
      ['schedule','script_fact',...AN_ACTIONS_].includes(r.action)&&Array.isArray(r.selected)&&
      (r.action==='multi'?r.selected.length>0&&r.selected.every(k=>AN_OUTCOMES_.includes(k))&&new Set(r.selected).size===r.selected.length:r.selected.length===0)&&
      (r.action==='schedule'?r.actionKey===null:typeof r.actionKey==='string'&&r.actionKey.startsWith(r.actor+':'+r.clientId+':')&&!s.followupByAction[r.actionKey]),
      'Invalid follow-up action');
    const f=analyticsFacts_(r.action,r.selected);
    require_(r.disposition==='schedule'?!r.before&&!!r.after:
      r.disposition==='reschedule'?!!r.before&&!!r.after&&!f.confirmedContact:
      r.disposition==='complete'?!!r.before&&f.confirmedContact:
      !!r.before&&!r.after&&!f.confirmedContact&&(['closed','invalid','optout'].includes(c.status)||scriptBookingWait_(s,c,r.action,r.selected,'')||scriptFinalMiss_(s,c,r.action,r.selected,'')),'Invalid follow-up transition');
    if(r.before)require_(Date.parse(r.at)>=Date.parse(r.before.createdAt),'Follow-up before creation');
    if(r.after){
      const t=r.after;
      require_(followTaskValid_(s,t,r)&&day_(t.due)>=day_(r.at)&&day_(t.due)<=day_(due_(r.at,90)),'Invalid follow-up date');
      if(r.disposition==='reschedule'){
        const expected={...r.before,due:t.due,goal:t.goal,revision:r.before.revision+1};
        require_(followEq_(expected,t),'Invalid reschedule metadata');
      }else require_(t.id===r.id&&t.revision===1&&t.createdAt===r.at&&t.originalDue===t.due&&t.configVersion===c.version,'Invalid new follow-up');
      require_(!['closed','invalid','optout'].includes(c.status),'Excluded client cannot have a task');
    }
    s.followupEvents[r.id]=copy_(r);if(r.actionKey)s.followupByAction[r.actionKey]=r.id;
    if(r.after)s.followups[r.clientId]=copy_(r.after);else delete s.followups[r.clientId];
  }else if(op.type==='followup_void_v1'){
    const r=s.followupEvents[op.id],c=r&&s.contacts[r.clientId];
    require_(r&&c&&c.owner===op.actor&&r.actor===op.actor&&r.actionKey===op.key&&!s.followupVoids[r.id]&&
      analyticsTime_(op.at)&&Date.parse(op.at)>=Date.parse(r.at)&&followEq_(r.after,s.followups[r.clientId])&&
      !activityEvidence_(s,op.key,op.actor).length,'Invalid follow-up correction');
    s.followupVoids[r.id]={actor:op.actor,at:op.at};
    if(r.before)s.followups[r.clientId]=copy_(r.before);else delete s.followups[r.clientId];
  }else throw Error('Unknown follow-up operation');
}
function followCheckRow_(s,ops,actor,receipt){
  const records=ops.filter(o=>o.type==='followup_v1');
  for(const p of ops.filter(o=>o.type==='contact'&&o.followupExpected))
    require_(records.filter(o=>o.record.id===p.followupExpected&&o.record.clientId===p.id).length===1,'Missing follow-up transition');
  for(const op of records){
    const r=op.record;
    require_(actor==='tg:'+r.actor&&ops.some(o=>o.type==='contact'&&o.id===r.clientId&&o.patch.rev===r.contactRev)&&
      ops.some(o=>o.type==='contact'&&o.id===r.clientId&&o.followupExpected===r.id),'Follow-up contact evidence missing');
    if(r.action==='script_fact'){
      const fact=ops.find(o=>o.type==='script_fact_v1')?.record;
      require_(receipt?.action==='script_fact'&&fact&&fact.actionKey===r.actionKey&&fact.clientId===r.clientId&&fact.actor===r.actor&&fact.at===r.at&&fact.taskExpected&&fact.contactRev===r.contactRev&&(r.after?r.after.due===fact.after.due:!fact.after.due),'Script fact task evidence missing');
    }else if(r.action==='schedule'){
      require_((!receipt||receipt.action==='schedule')&&r.after&&ops.some(o=>o.type==='contact'&&o.id===r.clientId&&o.patch.status==='waiting'&&o.patch.due===r.after.due),'Schedule evidence missing');
    }else{
      const a=ops.filter(o=>o.type==='activity'&&o.record.actionKey===r.actionKey&&o.record.actor===r.actor&&o.record.id===r.clientId);
      const kinds=r.action==='sent'?['first_sent','follow_sent']:r.action==='multi'?r.selected:[r.action];
      require_(a.length>0&&(r.action==='sent'?a.some(o=>kinds.includes(o.record.kind)):kinds.every(k=>a.some(o=>o.record.kind===k)))&&
        (!receipt||receipt.action===(r.action==='multi'?'outcome':r.action)),'Follow-up action evidence missing');
      if(r.after)require_(ops.some(o=>o.type==='contact'&&o.id===r.clientId&&o.patch.due===r.after.due),'Follow-up due evidence missing');
      const i=ops.find(o=>['interaction_v1','interaction_v2'].includes(o.type)&&o.record.actionKey===r.actionKey);
      if(i)require_(i.record.action===r.action&&JSON.stringify(i.record.selected)===JSON.stringify(r.selected),'Follow-up intent mismatch');
    }
  }
  for(const o of ops.filter(o=>o.type==='undo_activity'&&s.followupByAction[o.key])){
    require_(ops.filter(v=>v.type==='followup_void_v1'&&v.key===o.key&&v.id===s.followupByAction[o.key]&&v.actor===o.actor).length===1,'Missing follow-up correction');
  }
  for(const v of ops.filter(o=>o.type==='followup_void_v1'))require_(actor==='tg:'+v.actor&&ops.some(o=>o.type==='undo_activity'&&o.key===v.key&&o.actor===v.actor||o.type==='script_fact_void_v1'&&o.record.actionKey===v.key&&o.record.actor===v.actor&&o.record.taskId===v.id),'Unpaired follow-up correction');
}
function followReport_(s,filter,asOf){
  require_(filter&&followDay_(filter.from)&&followDay_(filter.to)&&filter.from<=filter.to&&analyticsTime_(asOf),'Invalid follow-up report period');
  const today=day_(asOf),scope=t=>(!filter.actor||t.actor===filter.actor)&&(!filter.campaignKey||t.campaignKey===filter.campaignKey);
  const inPeriod=day=>day>=filter.from&&day<=filter.to;
  // Replay only facts and corrections known at the requested instant. Keep journal insertion order.
  // Reports use original promise date; moving a deadline never erases a late completion.
  const cutoff=Date.parse(asOf),projected=Object.create(null);
  const transitions=Object.values(s.followupEvents).filter(r=>Date.parse(r.at)<=cutoff&&
    (!s.followupVoids[r.id]||Date.parse(s.followupVoids[r.id].at)>cutoff));
  for(const r of transitions){
    require_(followEq_(r.before,projected[r.clientId]),'Inconsistent historical follow-up projection');
    if(r.after)projected[r.clientId]=r.after;else delete projected[r.clientId];
  }
  const active=Object.values(projected).filter(scope);
  const closed=transitions.filter(r=>r.before&&['complete','cancel'].includes(r.disposition)&&scope(r.before));
  const matured=t=>inPeriod(day_(t.originalDue))&&day_(t.originalDue)<=today;
  const pendingDue=active.filter(matured),closedDue=closed.filter(r=>matured(r.before));
  const completed=closedDue.filter(r=>r.disposition==='complete'),cancelled=closedDue.filter(r=>r.disposition==='cancel');
  const onTime=completed.filter(r=>day_(r.at)<=day_(r.before.originalDue)).length;
  // Today is not fully elapsed. Unfinished tasks due today are shown but excluded from finalized rate.
  const overdueOriginal=pendingDue.filter(t=>day_(t.originalDue)<today).length;
  const denominator=completed.length+overdueOriginal;
  return {schema:1,timezone:'Europe/Moscow',asOf,period:{from:filter.from,to:filter.to},
    backlog:{open:active.length,dueToday:active.filter(t=>day_(t.due)===today).length,overdue:active.filter(t=>day_(t.due)<today).length,
      future:active.filter(t=>day_(t.due)>today).length,originalPromiseOverdue:active.filter(t=>day_(t.originalDue)<today).length},
    cohort:{originalDueTasks:pendingDue.length+closedDue.length,completed:completed.length,onTime,late:completed.length-onTime,
      pending:pendingDue.length,cancelled:cancelled.length,finalizedDenominator:denominator,rate:denominator?onTime/denominator:null},
    reschedules:transitions.filter(r=>r.disposition==='reschedule'&&scope(r.before)&&inPeriod(day_(r.at))).length,
    quality:{legacyTasksNotReconstructed:true,coverage:'tracked_only'}};
}


const PILOT_CLIENT_HEADER_=['id','name','phone','status','owner','rev','due','first_name','contact_allowed','personal_data_allowed'];
const PILOT_CLIENT_HEADER_V2_=PILOT_CLIENT_HEADER_.concat('last_visit_day');
const PILOT_INITIAL_LIMIT_=5000;
function visitDay_(raw,today){
 const v=str_(raw);if(!v)return '';
 // YCLIENTS displays local calendar timestamps as yyyy-MM-dd HH:mm.
 // Rank by the calendar day, never by timezone conversion or permissive Date.parse.
 const m=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v),
  t=/^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.exec(v),
  d=m?m[3]+'-'+m[2]+'-'+m[1]:t?t[1]:v;
 return followDay_(d)&&(!today||d<=today)?d:null;
}
function visitCompare_(a,b){return (b.lastVisitDay||'').localeCompare(a.lastVisitDay||'');}
function freeContacts_(s){
 const rows=Object.values(s.contacts).filter(c=>c.status==='new'&&!c.owner);
 return s.mode==='PILOT'&&rows.some(c=>Object.prototype.hasOwnProperty.call(c,'lastVisitDay'))?rows.sort((a,b)=>visitCompare_(a,b)||a.id.localeCompare(b.id)):rows;
}
function visitInfo_(c,today){
 if(!Object.prototype.hasOwnProperty.call(c,'lastVisitDay'))return {};
 const date=c.lastVisitDay,days=date&&followDay_(today)&&date<=today?(Date.parse(today)-Date.parse(date))/86400000:null;
 const warmth=days===null?'unknown':days<=30?'very_warm':days<=90?'warm':days<=180?'moderate':days<=365?'cool':'cold';
 return {lastVisitDay:date||'',visitAgeDays:days,warmth};
}
function clientIdValid_(id){return typeof id==='string'&&/^(?:demo-\d{2,6}|pilot-\d{6})$/.test(id);}
function actionKeyValid_(id){return typeof id==='string'&&/^[1-9]\d{0,15}:(?:demo-\d{2,6}|pilot-\d{6}):\d+$/.test(id);}
function pilotNameValid_(v,max=160){return typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v)&&!(/^[=+\-@']/.test(v));}
function pilotProfile_(r){
 const name=str_(r[1]),firstName=str_(r[7]),phone=str_(r[2]);
 const flags=[str_(r[8]).toLowerCase(),str_(r[9]).toLowerCase()],eligible=flags.every(v=>v==='да');
  require_(pilotNameValid_(name)&&pilotNameValid_(firstName,80)&&name.split(/\s+/).includes(firstName.split(/\s+/)[0])&&/^\+?[1-9]\d{7,14}$/.test(phone)&&(eligible||flags.every(v=>v==='unknown')),'Invalid pilot profile or authorization');
 const lastVisitDay=r.length>=11?str_(r[10]):undefined;require_(lastVisitDay===undefined||lastVisitDay===''||followDay_(lastVisitDay),'Invalid seed visit day');
 return {firstName,fullName:name,phone:'+'+phone.replace(/^\+/,''),eligible,...(lastVisitDay===undefined?{}:{lastVisitDay})};
}

function initial_(settings,contacts,scripts) {
  require_(['DEMO','PILOT'].includes(settings.mode)&&settings.storage==='event_log_v1','CRM schema required');
  const quota=Number(settings.daily_goal), followDays=Number(settings.follow_days||3);
  require_(Number.isInteger(quota)&&quota>=1&&quota<=50&&
    Number.isInteger(followDays)&&followDays>=1&&followDays<=30,'Invalid mission settings');
  const templates=Object.create(null);
  scripts.forEach(r=>{
    const k=str_(r[0]), text=str_(r[2]);
    require_(SCRIPTS.includes(k)&&text.length>0&&text.length<=600&&!templates[k],'Invalid seed script');
    templates[k]=text;
  });
  require_(SCRIPTS.every(k=>templates[k]),'Missing script');
  const cfg={version:1,campaign:str_(settings.campaign),goal:str_(settings.goal),quota,followDays,
    paused:false,templates};
  require_(cfg.campaign.length>0&&cfg.campaign.length<=80&&cfg.goal.length>0&&cfg.goal.length<=240,'Invalid goal');
  const state={mode:settings.mode,cfg,versions:{1:copy_(cfg)},contacts:Object.create(null),pending:Object.create(null),reminderPrefs:Object.create(null),
    activities:[],seen:new Set(),plans:Object.create(null),undo:Object.create(null),webReceipts:Object.create(null),interactions:Object.create(null),interactionVoids:Object.create(null),followups:Object.create(null),followupEvents:Object.create(null),followupVoids:Object.create(null),followupByAction:Object.create(null)};
  const phones=new Set();
  contacts.forEach(r=>{
    const id=str_(r[0]),name=str_(r[1]),pilot=settings.mode==='PILOT';
    require_((pilot?/^pilot-\d{6}$/.test(id):/^demo-[0-9]{2,6}$/.test(id)&&name.startsWith('Демо ')&&name.length<=80&&!str_(r[2]))&&
      r[3]==='new'&&!str_(r[4])&&Number(r[5])===0&&!str_(r[6])&&!state.contacts[id],'Invalid immutable CRM seed');
    const profile=pilot?pilotProfile_(r):demoProfile_(id,name);
    if(pilot){require_(!phones.has(profile.phone),'Duplicate pilot phone');phones.add(profile.phone);}
    state.contacts[id]=Object.assign({id,name,owner:'',status:'new',phase:'first',rev:0,version:0,due:''},profile);
  });
  return state;
}
function workGrantValid_(g){
 return !!g&&Object.keys(g).sort().join('|')==='actor|at|basis|channel|evidence|purpose'&&/^[1-9]\d{0,15}$/.test(g.actor)&&analyticsTime_(g.at)&&['wa','tg','max','call'].includes(g.channel)&&['request','consent'].includes(g.basis)&&typeof g.purpose==='string'&&g.purpose.trim()===g.purpose&&g.purpose.length>=8&&g.purpose.length<=120&&typeof g.evidence==='string'&&g.evidence.trim()===g.evidence&&g.evidence.length>=8&&g.evidence.length<=160;
}
// DATA-03 stage A: pure evidence lifecycle model. Not wired to live grants or API.
const PERMISSION_CHANNELS_=Object.freeze(['wa','tg','max','call']);
function permissionEvidenceValid_(e){
 return !!e&&['basis|channels|evidence|expiresDay|purpose|verifiedAt|verifiedBy','basis|channels|evidence|expiresDay|purpose|script|verifiedAt|verifiedBy'].includes(Object.keys(e).sort().join('|'))&&(!Object.prototype.hasOwnProperty.call(e,'script')||typeof e.script==='string'&&e.script.trim()===e.script&&e.script.length>=8&&e.script.length<=600)&&
 ['consent','request'].includes(e.basis)&&Array.isArray(e.channels)&&e.channels.length>0&&e.channels.length<=4&&
 new Set(e.channels).size===e.channels.length&&e.channels.every(c=>PERMISSION_CHANNELS_.includes(c))&&
 typeof e.verifiedBy==='string'&&/^[1-9]\d{0,15}$/.test(e.verifiedBy)&&analyticsTime_(e.verifiedAt)&&
 followDay_(e.expiresDay)&&e.expiresDay>=day_(e.verifiedAt)&&
 typeof e.purpose==='string'&&e.purpose.trim()===e.purpose&&e.purpose.length>=8&&e.purpose.length<=120&&
 typeof e.evidence==='string'&&e.evidence.trim()===e.evidence&&e.evidence.length>=8&&e.evidence.length<=160;
}
function permissionEvidenceTransition_(previous,change,admins){
 require_(Array.isArray(admins)&&change&&admins.includes(change.actor)&&analyticsTime_(change.at)&&
 Number.isSafeInteger(change.rev)&&change.rev===(previous?.rev||0)+1&&
 (!previous||change.at>=previous.at),'Invalid evidence transition');
 require_(Object.keys(change).sort().join('|')==='actor|at|evidence|rev','Unexpected evidence fields');
 if(change.evidence===null)return {rev:change.rev,at:change.at,actor:change.actor,evidence:null};
 require_(permissionEvidenceValid_(change.evidence)&&change.evidence.verifiedBy===change.actor&&
 change.evidence.verifiedAt===change.at,'Invalid evidence verification');
 return {rev:change.rev,at:change.at,actor:change.actor,evidence:copy_(change.evidence)};
}
// Build an event only after the caller has authenticated current administrator membership.
function permissionEvidenceOp_(s,id,rev,actor,at,evidence,admins){
 const c=s.contacts[id];
 require_(s.mode==='PILOT'&&c&&!c.testArchived&&c.rev===rev&&
 (evidence===null||!['closed','optout','invalid'].includes(c.status)),'Stale evidence target');
 const change={actor,at,rev:(c.permissionEvidence?.rev||0)+1,evidence};
 permissionEvidenceTransition_(c.permissionEvidence,change,admins);
 return {type:'permission_evidence_v1',id,actor,at,rev:rev+1,change};
}
function permissionEvidenceCurrent_(c,d,channel,purpose){
 const e=c?.permissionEvidence?.evidence;
 return !!c&&!c.testArchived&&!['optout','invalid','closed'].includes(c.status)&&
 followDay_(d)&&permissionEvidenceValid_(e)&&day_(e.verifiedAt)<=d&&d<=e.expiresDay&&
 e.channels.includes(channel)&&e.purpose===purpose?e:null;
}
function permissionEvidenceGrant_(c,actor,at,channel,purpose){
 if(!c||c.owner!==actor||!analyticsTime_(at))return null;
 const e=permissionEvidenceCurrent_(c,day_(at),channel,purpose);
 if(!e)return null;
 const g={actor,at,basis:e.basis,channel,purpose:e.purpose,evidence:e.evidence};
 return workGrantValid_(g)?g:null;
}
function currentWorkGrant_(c,d){
 const g=c?.workGrant;
 if(!(c?.eligible===false&&!c.testArchived&&!['optout','invalid','closed'].includes(c.status)&&workGrantValid_(g)&&g.actor===c.owner&&day_(g.at)===d))return null;
 if(c.permissionEvidence){const e=permissionEvidenceCurrent_(c,d,g.channel,g.purpose);if(!e||e.basis!==g.basis||e.evidence!==g.evidence)return null;}
 return g;
}
function permissionReady_(c,d,enabled=false){
 if(!c||c.testArchived||['closed','invalid','optout'].includes(c.status))return false;
 if(c.eligible!==false)return true;
 if(c.permissionEvidence&&!enabled)return false;
 const e=c.permissionEvidence?.evidence;
 return !!currentWorkGrant_(c,d)||!!(e&&e.channels.some(ch=>permissionEvidenceCurrent_(c,d,ch,e.purpose)));
}
function permissionQueueRank_(c,d,enabled=false){return permissionReady_(c,d,enabled)?0:1;}
function permissionQueueOrder_(rows,d,enabled=false){return rows.slice().sort((x,y)=>permissionQueueRank_(x,d,enabled)-permissionQueueRank_(y,d,enabled));}
// CONTACT-01–08: immutable seed plus versioned profile amendments in the authoritative journal.
const CRM_PROFILE_KEYS_=Object.freeze(['fullName','firstName','phone','wa','tg','max','lastVisitDay']);
function crmProfile_(c){
 return {fullName:c.fullName,firstName:c.firstName,phone:c.phone,wa:c.contactAddresses?.wa||'',tg:c.contactAddresses?.tg||'',max:c.contactAddresses?.max||'',lastVisitDay:c.lastVisitDay||'',...(c.preferredMessenger?{preferredMessenger:c.preferredMessenger}:{})};
}
function crmProfilePhone_(v){
 if(typeof v!=='string'||!/^\+?[0-9][0-9 ().-]{6,23}$/.test(v))return null;
 let d=v.replace(/\D/g,'');if(!v.startsWith('+')&&d.length===11&&d[0]==='8')d='7'+d.slice(1);
 return /^[1-9]\d{7,14}$/.test(d)?'+'+d:null;
}
function crmProfileNormalize_(v,today){
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const pref=Object.prototype.hasOwnProperty.call(v,'preferredMessenger'),keys=pref?[...CRM_PROFILE_KEYS_,'preferredMessenger']:CRM_PROFILE_KEYS_;
 if(Object.keys(v).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(v,k)&&typeof v[k]==='string'&&v[k].length<=240))return null;
 const x=Object.fromEntries(keys.map(k=>[k,v[k].trim()]));
 if(pref&&!['','wa','tg','max'].includes(x.preferredMessenger))return null;
 if(!pilotNameValid_(x.fullName)||!pilotNameValid_(x.firstName,80)||!x.fullName.split(/\s+/).includes(x.firstName.split(/\s+/)[0]))return null;
 x.phone=crmProfilePhone_(x.phone);if(!x.phone)return null;
 for(const k of ['wa','tg','max']){
  if(x[k]===''||x[k]==='-')continue;
  if(k==='tg'&&/^@[A-Za-z][A-Za-z0-9_]{4,31}$/.test(x[k])){x[k]=x[k].toLowerCase();continue;}
  if(k==='max'&&/^https:\/\/max\.ru\/u\/[A-Za-z0-9_-]{1,160}$/.test(x[k]))continue;
  x[k]=crmProfilePhone_(x[k]);if(!x[k])return null;
 }
 if(x.lastVisitDay&&(!followDay_(x.lastVisitDay)||today&&x.lastVisitDay>today))return null;
 return x;
}
function crmProfileTarget_(c,k){
 if(k==='call')return c.phone;
 const v=c.contactAddresses?.[k];return v==='-'?'':v||c.phone;
}
// Read-only existing contact lookup, separate from outreach permission.
function crmContactLookupChannels_(s,c,a,d){
 if(!crmProfileEditable_(s,c,a)||c.eligible!==false||c.permissionEvidence||c.workGrant===null||currentWorkGrant_(c,d)||!['claimed','ready','waiting'].includes(c.status)||s.cfg.paused&&c.phase==='first')return [];
 return ['wa','tg','max','call'].filter(k=>{
  const v=crmProfileTarget_(c,k);
  return k==='wa'||k==='call'?/^\+[1-9]\d{7,14}$/.test(v):k==='tg'?/^(?:\+[1-9]\d{7,14}|@[A-Za-z][A-Za-z0-9_]{4,31})$/.test(v):/^(?:\+[1-9]\d{7,14}|https:\/\/max\.ru\/u\/[A-Za-z0-9_-]{1,160})$/.test(v);
 });
}
function crmProfileIdentities_(x){
 return new Set([x.phone,x.wa,x.tg,x.max].filter(v=>v&&v!=='-').map(v=>v.startsWith('+')?'phone:'+digits_(v):v.startsWith('@')?'tg:'+v.toLowerCase():'max:'+v));
}
function crmProfileDuplicate_(s,id,profile){
 const keys=crmProfileIdentities_(profile);
 return Object.values(s.contacts).some(c=>c.id!==id&&[...crmProfileIdentities_(crmProfile_(c)),...(s.profileReserved?.[c.id]||[])].some(k=>keys.has(k)));
}
function crmProfileEditable_(s,c,a){
 return s.mode==='PILOT'&&!!c&&c.owner===a&&!c.testArchived&&!['optout','invalid','closed'].includes(c.status)&&!staffPaused_(s,a);
}
function crmProfileChanged_(before,after){return [...CRM_PROFILE_KEYS_.filter(k=>before[k]!==after[k]),...(Object.prototype.hasOwnProperty.call(after,'preferredMessenger')&&(before.preferredMessenger||'')!==after.preferredMessenger?['preferredMessenger']:[])];}
function crmProfileApply_(s,op){
 const c=s.contacts[op.id],profile=crmProfileNormalize_(op.profile,day_(op.at));
 require_(Object.keys(op).sort().join('|')==='actor|at|id|profile|rev|type'&&crmProfileEditable_(s,c,op.actor)&&analyticsTime_(op.at)&&op.rev===c.rev+1&&profile&&Object.prototype.hasOwnProperty.call(profile,'preferredMessenger')===(op.type==='contact_profile_v3')&&JSON.stringify(profile)===JSON.stringify(op.profile)&&!crmProfileDuplicate_(s,c.id,profile),'Invalid profile amendment');
 const previous=crmProfile_(c),changed=crmProfileChanged_(previous,profile);require_(changed.length>0,'Empty profile amendment');
 if(!s.profileSeed)s.profileSeed=Object.create(null);
 if(!s.profileSeed[c.id])s.profileSeed[c.id]={fullName:c.fullName,firstName:c.firstName,phone:c.phone};
 if(!s.profileReserved)s.profileReserved=Object.create(null);
 s.profileReserved[c.id]=[...new Set([...(s.profileReserved[c.id]||[]),...crmProfileIdentities_(previous),...crmProfileIdentities_(profile)])];
 // v1 keeps the original replay semantics. v2 can only narrow existing permissions.
 if(changed.some(k=>['phone','wa','tg','max'].includes(k))){
  if(op.type==='contact_profile_v1'||previous.phone!==profile.phone||c.eligible!==false){
   c.eligible=false;c.workGrant=null;
   if(c.permissionEvidence)c.permissionEvidence={rev:c.permissionEvidence.rev+1,at:op.at,actor:op.actor,evidence:null};
  }else{
   const effective=(x,k)=>k==='call'?x.phone:x[k]==='-'?'':x[k]||x.phone;
   const changedChannels=PERMISSION_CHANNELS_.filter(k=>effective(previous,k)!==effective(profile,k));
   if(c.workGrant&&changedChannels.includes(c.workGrant.channel))c.workGrant=null;
   const prior=c.permissionEvidence,e=prior?.evidence;
   if(e&&e.channels.some(k=>changedChannels.includes(k))){
    const channels=e.channels.filter(k=>!changedChannels.includes(k));
    require_(op.at>=prior.at,'Profile permission chronology');
    c.permissionEvidence={rev:prior.rev+1,at:op.at,actor:op.actor,evidence:channels.length?{...e,channels}:null};
   }
  }
 }
 c.fullName=profile.fullName;c.name=profile.fullName;c.firstName=profile.firstName;c.phone=profile.phone;c.lastVisitDay=profile.lastVisitDay;
 c.contactAddresses={wa:profile.wa,tg:profile.tg,max:profile.max};if(op.type==='contact_profile_v3'){if(profile.preferredMessenger)c.preferredMessenger=profile.preferredMessenger;else delete c.preferredMessenger;}c.rev=op.rev;
 if(!s.profileChanges)s.profileChanges=Object.create(null);
 (s.profileChanges[c.id]||(s.profileChanges[c.id]=[])).push({actor:op.actor,at:op.at,fields:changed,rev:op.rev});
 for(const a of Object.keys(s.undo||{}))if(s.undo[a]?.id===c.id)delete s.undo[a];
 if(s.pending[op.actor])delete s.pending[op.actor];
}
function apply_(s,op) {
  if(op.type==='contact'){
    require_(!!s.contacts[op.id],'Unknown contact');
    require_(op.patch.rev===s.contacts[op.id].rev+1,'Contact revision conflict');
    // Visit date belongs to the immutable seed profile, not historical business patches (including old undo).
    const patch=Object.assign({},op.patch);delete patch.lastVisitDay;delete patch.eligible;delete patch.workGrant;delete patch.testArchived;delete patch.historyOwners;delete patch.permissionEvidence;delete patch.preferredMessenger;
    // Legacy full-contact undo patches must not restore pre-edit identity or contact addresses.
    if(s.profileChanges?.[op.id])for(const k of ['name','fullName','firstName','phone','contactAddresses'])delete patch[k];
    if(Object.prototype.hasOwnProperty.call(patch,'owner')&&patch.owner!==s.contacts[op.id].owner&&s.contacts[op.id].workGrant)s.contacts[op.id].workGrant=null;
    Object.assign(s.contacts[op.id],patch);
  }else if(op.type==='shift_close_v1'){
    financeApply_(s,op);
  }else if(op.type==='kpi_goal_v1'){
    kpiApplyGoal_(s,op);
  }else if(op.type==='script_assignment_v1'){
    scriptAssignmentApply_(s,op);
  }else if(['script_fact_v1','script_fact_void_v1'].includes(op.type)){
    scriptFactApply_(s,op);
  }else if(op.type==='legacy_seed_hold_v1'){
    const c=s.contacts[op.id];require_(Object.keys(op).sort().join('|')==='at|id|rev|type'&&s.mode==='PILOT'&&c&&c.eligible===true&&!c.testArchived&&!['closed','invalid','optout'].includes(c.status)&&!c.permissionEvidence&&op.rev===c.rev+1&&analyticsTime_(op.at),'Invalid legacy seed hold');
    c.eligible=false;c.workGrant=null;c.rev=op.rev;
    for(const a of Object.keys(s.undo||{}))if(s.undo[a]?.id===c.id)delete s.undo[a];
    if(c.owner)delete s.pending[c.owner];
  }else if(['contact_profile_v1','contact_profile_v2','contact_profile_v3'].includes(op.type)){crmProfileApply_(s,op);
  }else if(op.type==='staff_availability_v1'){
    const valid=id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
    require_(s.mode==='PILOT'&&valid(op.actor)&&valid(op.target)&&(!op.paused||op.actor!==op.target)&&typeof op.paused==='boolean'&&op.paused!==staffPaused_(s,op.target)&&analyticsTime_(op.at)&&op.rev===(s.staffAvailability?.[op.target]?.rev||0)+1&&(!s.staffAvailability?.[op.target]||op.at>=s.staffAvailability[op.target].at),'Invalid availability event');
    if(!s.staffAvailability)s.staffAvailability=Object.create(null);
    s.staffAvailability[op.target]={paused:op.paused,rev:op.rev,at:op.at,actor:op.actor};
    delete s.pending[op.target];delete s.undo[op.target];
    // Clear scoped daily access without changing historical contact revisions; new API checks availability before any operation.
    if(op.paused)for(const c of Object.values(s.contacts))if(c.owner===op.target&&c.workGrant)c.workGrant=null;
  }else if(op.type==='staff_transfer_v1'){
    const c=s.contacts[op.id],valid=id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
    require_(c&&valid(op.actor)&&valid(op.from)&&valid(op.to)&&op.from!==op.to&&c.owner===op.from&&op.rev===c.rev+1&&!c.testArchived&&!['closed','invalid','optout'].includes(c.status)&&analyticsTime_(op.at),'Invalid transfer');
    const task=s.followups[c.id];
    c.historyOwners=[...new Set([...(c.historyOwners||[]),op.from])];c.owner=op.to;c.rev=op.rev;c.workGrant=null;
    if(c.status==='claimed')c.status=c.phase==='first'?'queued':'ready';
    if(task){require_(task.actor===op.from,'Invalid task owner');const after={...task,actor:op.to,id:'f:'+op.to+':'+c.id+':'+c.rev,revision:task.revision+1};const id='transfer:'+c.id+':'+c.rev;require_(!s.followupEvents[id],'Duplicate task transfer');s.followupEvents[id]={id,clientId:c.id,actor:op.to,at:op.at,disposition:'transfer',before:copy_(task),after:copy_(after)};s.followups[c.id]=after;}
    const old=s.plans[op.from+':'+day_(op.at)];if(old&&!touched_(s,op.from,day_(op.at)).has(c.id))old.ids=old.ids.filter(id=>id!==c.id);
    delete s.undo[op.from];delete s.pending[op.from];
  }else if(op.type==='permission_evidence_v1'){
    const c=s.contacts[op.id];
    require_(s.mode==='PILOT'&&c&&!c.testArchived&&op.rev===c.rev+1&&
      (op.change?.evidence===null||!['closed','optout','invalid'].includes(c.status))&&
      op.actor===op.change?.actor&&op.at===op.change?.at,'Invalid evidence event');
    // Historical replay validates event shape and provenance, not today's admin membership.
    c.permissionEvidence=permissionEvidenceTransition_(c.permissionEvidence,op.change,[op.actor]);
    c.workGrant=null;c.rev=op.rev;
    for(const a of Object.keys(s.undo||{}))if(s.undo[a]?.id===c.id)delete s.undo[a];
  }else if(op.type==='work_permission_v1'){
    const c=s.contacts[op.id];require_(s.mode==='PILOT'&&c&&c.eligible===false&&!c.testArchived&&c.owner===op.actor&&op.rev===c.rev+1&&!['optout','invalid','closed'].includes(c.status)&&analyticsTime_(op.at)&&(op.grant===null||workGrantValid_(op.grant)&&op.grant.actor===op.actor&&op.grant.at===op.at),'Invalid work permission event');
    if(op.grant&&c.permissionEvidence){const e=permissionEvidenceCurrent_(c,day_(op.at),op.grant.channel,op.grant.purpose);require_(e&&e.basis===op.grant.basis&&e.evidence===op.grant.evidence,'Evidence grant mismatch');}
    c.workGrant=op.grant===null?null:copy_(op.grant);c.rev=op.rev;
  }else if(op.type==='test_archive_v1'){
    const c=s.contacts[op.id];require_(s.mode==='PILOT'&&c&&c.eligible===true&&!c.testArchived&&c.owner===op.actor&&op.rev===c.rev+1&&!['optout','invalid','closed'].includes(c.status)&&!s.followups[c.id]&&analyticsTime_(op.at),'Invalid test archive');
    c.testArchived=true;c.status='closed';c.due='';c.rev=op.rev;
    const p=s.plans[op.actor+':'+day_(op.at)];if(p)p.ids=p.ids.filter(id=>id!==c.id);
  }else if(op.type==='plan'){require_(Array.isArray(op.plan.ids)&&op.plan.ids.every(id=>!!s.contacts[id])&&!s.plans[op.key],'Duplicate day plan');
    if(op.plan.analytics){const a=op.plan.analytics;require_([1,2].includes(a.schema)&&a.configVersion===s.cfg.version&&
      (a.schema===1?a.campaignKey===analyticsCampaign_(s,a.configVersion).key:a.scope==='person_day'&&!Object.prototype.hasOwnProperty.call(a,'campaignKey'))&&op.plan.quota===s.cfg.quota,'Invalid analytics plan metadata');}
    s.plans[op.key]=copy_(op.plan);}
  else if(op.type==='plan_extend'){
    const p=s.plans[op.key];require_(p&&s.contacts[op.id]&&!p.ids.includes(op.id),'Invalid plan extension');
    p.ids.push(op.id);
  }else if(op.type==='undo_set'){
    if(op.value===null)delete s.undo[op.actor];else s.undo[op.actor]=copy_(op.value);
  }else if(op.type==='undo_activity'){
    const matches=activityEvidence_(s,op.key,op.actor);
    require_(matches.length===op.count&&matches.length>0,'Undo event mismatch');
    s.activities=s.activities.filter(r=>!(r.actionKey===op.key&&r.actor===op.actor));
    const index=REPLAY_ACTIVITY_INDEX_.get(s);if(index){const remaining=(index.get(op.key)||[]).filter(r=>r.actor!==op.actor);if(remaining.length)index.set(op.key,remaining);else index.delete(op.key);}
  }else if(['followup_v1','followup_void_v1'].includes(op.type))followApply_(s,op);
  else if(['interaction_v1','interaction_v2','interaction_void_v1'].includes(op.type))analyticsApply_(s,op);
  else if(op.type==='activity'){require_(!!s.contacts[op.record.id],'Unknown contact activity');s.activities.push(op.record);const index=REPLAY_ACTIVITY_INDEX_.get(s);if(index&&op.record.actionKey){if(!index.has(op.record.actionKey))index.set(op.record.actionKey,[]);index.get(op.record.actionKey).push(op.record);}}
  else if(op.type==='config'){
    require_(op.config.version===s.cfg.version+1,'Config revision conflict');
    analyticsValidateConfig_(s,op.config);
    if(Object.prototype.hasOwnProperty.call(op.config,'defaultMessenger'))require_(['wa','tg','max'].includes(op.config.defaultMessenger),'Invalid default messenger');
    if(Object.prototype.hasOwnProperty.call(op.config,'helpTemplates'))require_(helpValid_(op.config.helpTemplates),'Invalid help library');
    s.cfg=copy_(op.config);s.versions[s.cfg.version]=copy_(s.cfg);
  }else if(op.type==='reminder_pref'){
    require_(typeof op.actor==='string'&&/^[1-9]\d{0,15}$/.test(op.actor)&&typeof op.enabled==='boolean'&&Object.keys(op).length===3,'Invalid reminder preference');
    s.reminderPrefs[op.actor]=op.enabled;
  }else if(op.type==='pending'){
    if(op.value===null)delete s.pending[op.actor];else s.pending[op.actor]=op.value;
  }else throw new Error('Unknown journal operation');
}
const CRM_JOURNAL_LIMIT_=10000;
function journalCapacity_(lastRow){const used=Math.max(0,lastRow-1);return {used,limit:CRM_JOURNAL_LIMIT_,warning:used>=9000,full:used>=CRM_JOURNAL_LIMIT_};}
function rows_(sheet,width){
  require_(!!sheet,'Missing sheet');
  const n=sheet.getLastRow();
  require_(n<=CRM_JOURNAL_LIMIT_+1,'CRM sheet capacity reached');
  return n<2?[]:sheet.getRange(2,1,n-1,width).getValues().filter(r=>r.some(v=>v!==''));
}
// Read header and payload together, preserving physical row capacity and blank-row semantics.
function boundedCRMRows_(sheet,width){
  require_(!!sheet,'Missing sheet');
  const n=sheet.getLastRow();
  require_(n<=CRM_JOURNAL_LIMIT_+1,'CRM sheet capacity reached');
  const raw=sheet.getRange(1,1,Math.max(1,n),width).getValues();
  return {header:raw[0],raw:raw.slice(1),lastRow:n};
}
function loadCRM_(cfg,seedOverride,metrics,forecastAt){
  const started=Date.now(),book=SpreadsheetApp.openById(cfg.sheetId),opened=Date.now(),settings=Object.create(null);
  const settingsData=boundedCRMRows_(book.getSheetByName('Настройки'),3),settingsRead=Date.now();
  const spike=demoLog_(cfg,book,settingsData.raw[0]||[]);
  const spikeRead=Date.now();
  settingsData.raw.filter(r=>r.some(v=>v!=='')).forEach(r=>{
    require_(!Object.prototype.hasOwnProperty.call(settings,r[0]),'Duplicate setting');
    settings[String(r[0])]=String(r[1]);
  });
  const clients=book.getSheetByName('Клиенты'),pilot=cfg.mode==='PILOT';
  require_(settings.mode===(cfg.mode||'DEMO'),'Mode mismatch');
  let clientWidth=7,seed=seedOverride;
  if(pilot){
    require_(clients,'Missing pilot clients');
    const data=seedOverride===undefined?boundedCRMRows_(clients,11):null;
    const header=data?data.header:clients.getRange(1,1,1,11).getValues()[0];
    require_(header.slice(0,10).join('|')===PILOT_CLIENT_HEADER_.join('|')&&(header[10]===''||header[10]==='last_visit_day'),'Invalid pilot client header');
    clientWidth=header[10]==='last_visit_day'?11:10;
    if(data)seed=data.raw.map(r=>r.slice(0,clientWidth)).filter(r=>r.some(v=>v!==''));
  }
  if(seed===undefined)seed=rows_(clients,clientWidth);
  const clientsRead=Date.now(),scripts=rows_(book.getSheetByName('Скрипты'),3),seedRead=Date.now();
  const state=initial_(settings,seed,scripts),initialized=Date.now();
  const history=book.getSheetByName('История');
  require_(history,'Invalid journal header');
  const data=boundedCRMRows_(history,8);
  require_(data.header.join('|')===HISTORY_HEADER.join('|'),'Invalid journal header');
  const journal=data.raw.filter(r=>r.some(v=>v!==''));
  const journalRead=Date.now();
  replayCRMJournal_(state,journal);
  if(metrics){const end=Date.now();Object.assign(metrics,{readPath:'batched-native-v1',openMs:opened-started,settingsReadMs:settingsRead-opened,spikeReadMs:spikeRead-settingsRead,clientsReadMs:clientsRead-spikeRead,scriptsReadMs:seedRead-clientsRead,seedReadMs:seedRead-started,initializeMs:initialized-seedRead,journalReadMs:journalRead-initialized,replayMs:end-journalRead,totalMs:end-started,clients:seed.length,events:journal.length,capacity:journalCapacity_(data.lastRow)});}
  if(metrics&&forecastAt)metrics.forecast=journalForecast_(journal,data.lastRow,forecastAt);
  return {state,history,spike};
}
function replayCRMJournal_(state,journal,indexed=true){
 const index=new Map();
 if(indexed){for(const r of state.activities)if(r.actionKey){if(!index.has(r.actionKey))index.set(r.actionKey,[]);index.get(r.actionKey).push(r);}REPLAY_ACTIVITY_INDEX_.set(state,index);}
 try{
  journal.forEach(r=>{
    const key=String(r[0]),payload=JSON.parse(String(r[6]));
    require_(/^(u:[0-9]+|m:[1-9]\d{0,15}:[a-f0-9]{32}|d:[1-9]\d{0,8}|h:pilot-\d{6}:[1-9]\d*|s:[1-9]\d{0,8})$/.test(key)&&!state.seen.has(key)&&Array.isArray(payload.ops),'Invalid event');
    if(key.startsWith('d:')){require_(analyticsTime_(String(r[1]))&&r[3]===''&&r[4]==='dynamic_config'&&Number(r[5])===state.cfg.version&&r[7]==='OK','Invalid configuration row metadata');dynJournalApply_(state,key,String(r[2]),payload);state.seen.add(key);return;}
    if(key.startsWith('s:')){scriptJournalApply_(state,r,payload);state.seen.add(key);return;}
    if(key.startsWith('h:'))require_(payload.ops.length===1&&payload.ops[0].type==='legacy_seed_hold_v1'&&Object.keys(payload).join('|')==='ops'&&r[3]===payload.ops[0].id&&String(r[1])===payload.ops[0].at&&r[4]==='legacy_seed_hold'&&Number(r[5])===state.cfg.version&&r[7]==='OK','Invalid legacy hold metadata');
    if(key.startsWith('m:')){
      const parts=key.split(':'),receipt=payload.receipt;
      require_(receipt&&receipt.actor===parts[1]&&receipt.id===parts[2]&&/^[a-f0-9]{64}$/.test(receipt.digest)&&typeof receipt.action==='string','Invalid web receipt');
      state.webReceipts[key]=receipt;
    }
    if(payload.ops.some(o=>o.type==='shift_close_v1'))require_(String(r[1])===payload.ops[0].at&&r[3]===''&&r[4]==='finance_save'&&Number(r[5])===state.cfg.version&&r[7]==='OK','Invalid shift row metadata');
    if(payload.ops.some(o=>o.type==='kpi_goal_v1'))require_(String(r[1])===payload.ops[0].at&&r[3]===''&&r[4]==='kpi_goal_set'&&Number(r[5])===state.cfg.version&&r[7]==='OK','Invalid KPI goal row metadata');
    analyticsCheckRow_(state,payload.ops,key,String(r[2]),payload.receipt,true);
    payload.ops.forEach(op=>apply_(state,op));state.seen.add(key);
  });
 }finally{REPLAY_ACTIVITY_INDEX_.delete(state);}
 return state;
}
// Editor-only diagnostics. Read-only and aggregate; no customer data or credentials in logs.
function journalForecast_(journal,lastRow,now){
 const today=day_(now),start=day_(due_(now,-14)),days=Object.create(null);
 let first='';
 for(const row of journal){const at=String(row[1]);if(!analyticsTime_(at))continue;const d=day_(at);if(d>today)continue;if(!first||d<first)first=d;if(d>=start&&d<today)days[d]=(days[d]||0)+1;}
 const from=first&&first>start?first:start,observed=first?Math.max(0,Math.round((Date.parse(today)-Date.parse(from))/86400000)):0;
 const completedDaysWithEvents=Object.keys(days).length,events=Object.values(days).reduce((a,b)=>a+b,0),cap=journalCapacity_(lastRow),remaining=Math.max(0,cap.limit-cap.used);
 const average=observed>=3&&completedDaysWithEvents>=3?events/observed:null;
 return {remaining,observedCalendarDays:observed,completedDaysWithEvents,eventsInWindow:events,averageEventsPerCalendarDay:average===null?null:Math.round(average*100)/100,estimatedCalendarDaysToFull:average>0?Math.floor(remaining/average):null,includesIdleDays:true};
}
function measureCRMPerformance(){
 const lock=LockService.getScriptLock(),start=Date.now();require_(lock.tryLock(5000),'CRM busy');
 const lockWaitMs=Date.now()-start;
 try{
  const cfg=config_(),metrics={},now=new Date().toISOString(),loaded=loadCRM_(cfg,undefined,metrics,now),s=loaded.state;
  const actor=cfg.admins[0]||cfg.staff[0],t=Date.now();
  webSnapshot_(s,actor,now,null,0,PropertiesService.getScriptProperties().getProperty('CRM_PERMISSION_EVIDENCE_ENABLED')==='yes');const homeProjectionMs=Date.now()-t,t2=Date.now();
  clientCatalog_(s,actor,now,{query:'',scope:'all',stage:'all',offset:0});const catalogProjectionMs=Date.now()-t2,t3=Date.now();
  reportRead_(s,actor,{scope:cfg.admins.includes(actor)?'team':'mine',period:'week'},now,cfg.staff,cfg.admins,true);const weekReportMs=Date.now()-t3;
  // Forecast uses the same authoritative journal read; no second Sheets traversal.
  const result={schema:1,readOnly:true,release:CRM_BUILD_,mode:cfg.mode,lockWaitMs,...metrics,homeProjectionMs,catalogProjectionMs,weekReportMs};
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
// PERF-05: editor-only experiment. Never used by production request handlers.
const CRM_BATCH_READ_SPECS_=Object.freeze([
 ['Настройки','C',3],['Проверка GAS','D',4],['Клиенты','K',11],['Скрипты','C',3],['История','H',8]
]);
function batchCRMReadCandidate_(cfg,fetch){
 require_(cfg.mode==='PILOT','PILOT only');
 const start=Date.now(),ranges=CRM_BATCH_READ_SPECS_.map(x=>"'"+x[0]+"'!A:"+x[1]);
 const response=fetch(cfg.sheetId,{ranges,majorDimension:'ROWS',valueRenderOption:'UNFORMATTED_VALUE',dateTimeRenderOption:'SERIAL_NUMBER'});
 const read=Date.now();
 require_(response&&response.spreadsheetId===cfg.sheetId&&Array.isArray(response.valueRanges)&&response.valueRanges.length===ranges.length,'Invalid batch response');
 const tables=response.valueRanges.map((v,i)=>{
   const [name,,width]=CRM_BATCH_READ_SPECS_[i];
   const rangeName=String(v?.range||'').split('!')[0].replace(/^'|'$/g,'');
   require_(rangeName===name&&v.majorDimension==='ROWS'&&Array.isArray(v.values)&&v.values.length>0&&v.values.length<=CRM_JOURNAL_LIMIT_+1,'Invalid batch range');
   return v.values.map(row=>{
     require_(Array.isArray(row)&&row.length<=width&&row.every(x=>x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x)),'Invalid batch values');
     return Array.from({length:width},(_,j)=>row[j]??'');
   });
 });
 const [settingRows,spikeRows,clientRows,scriptRows,historyRows]=tables;
 require_(settingRows[1]?.[0]==='mode'&&settingRows[1]?.[1]===cfg.mode,'Mode mismatch');
 require_(spikeRows[0].join('|')==='Update ID|Время UTC|Тип|Результат','Invalid journal schema');
 const populated=rows=>rows.filter(r=>r.some(v=>v!==''));
 const settings=Object.create(null);
 populated(settingRows.slice(1)).forEach(r=>{
   require_(!Object.prototype.hasOwnProperty.call(settings,r[0]),'Duplicate setting');
   settings[String(r[0])]=String(r[1]);
 });
 const header=clientRows[0];
 require_(header.slice(0,10).join('|')===PILOT_CLIENT_HEADER_.join('|')&&(header[10]===''||header[10]==='last_visit_day'),'Invalid pilot client header');
 const width=header[10]==='last_visit_day'?11:10;
 const seed=populated(clientRows.slice(1).map(r=>r.slice(0,width)));
 require_(historyRows[0].join('|')===HISTORY_HEADER.join('|'),'Invalid journal header');
 const journal=populated(historyRows.slice(1)),state=initial_(settings,seed,populated(scriptRows.slice(1)));
 replayCRMJournal_(state,journal);
 const end=Date.now();
 return {state,metrics:{readPath:'sheets-batch-experiment-v1',batchReadMs:read-start,decodeReplayMs:end-read,totalMs:end-start,clients:seed.length,events:journal.length,capacity:journalCapacity_(historyRows.length)}};
}
function compareCRMSheetsRead_(batchFirst){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
   const cfg=config_(),p=PropertiesService.getScriptProperties();
   require_(cfg.mode==='PILOT'&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes','PILOT maintenance required');
   require_(!p.getProperty('CRM_STAFF_ACCESS_PENDING'),'Resolve pending access audit first');
   const result={schema:1,readOnly:true,experimentOnly:true,order:batchFirst?'batch-native':'native-batch'};
   if(typeof Sheets==='undefined'){result.status='ENABLE_SHEETS_SERVICE';console.log(JSON.stringify(result));return result;}
   let native,batch,nativeMetrics={};
   const readNative=()=>{native=loadCRM_(cfg,undefined,nativeMetrics);};
   const readBatch=()=>{batch=batchCRMReadCandidate_(cfg,(id,options)=>Sheets.Spreadsheets.Values.batchGet(id,options));};
   try{if(batchFirst){readBatch();readNative();}else{readNative();readBatch();}}
   catch(_){result.status='READ_FAILED';console.log(JSON.stringify(result));return result;}
   result.native=nativeMetrics;result.batch=batch.metrics;
   result.stateMatches=recoveryStateFingerprint_(native.state)===recoveryStateFingerprint_(batch.state);
   result.countsMatch=nativeMetrics.clients===batch.metrics.clients&&nativeMetrics.events===batch.metrics.events;
   result.capacityMatches=JSON.stringify(nativeMetrics.capacity)===JSON.stringify(batch.metrics.capacity);
   result.equivalent=result.stateMatches&&result.countsMatch&&result.capacityMatches;
   result.status=result.equivalent?'MATCH':'MISMATCH';
   console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function measureCRMSheetsBatch(){return compareCRMSheetsRead_(false);}
function measureCRMSheetsBatchFirst(){return compareCRMSheetsRead_(true);}
// PERF-05: typed-grid diagnostic only. Rejected for production: real read took 67 seconds.
// Request full named sheets to detect out-of-schema cells and physical tails.
function crmGridValue_(cell){
 if(!cell)return '';
 require_(!cell.note,'Unsupported annotated cell');
 const u=cell.userEnteredValue,e=cell.effectiveValue;
 if(!u&&!e)return '';
 require_(u&&e,'Unsupported calculated cell');
 const k=Object.keys(u),ek=Object.keys(e);
 require_(k.length===1&&ek.length===1&&k[0]===ek[0]&&['stringValue','numberValue','boolValue'].includes(k[0])&&u[k[0]]===e[k[0]],'Unsupported formula or error');
 const v=e[k[0]];
 if(k[0]==='numberValue'){
   const type=cell.effectiveFormat?.numberFormat?.type;
   require_(typeof v==='number'&&Number.isFinite(v)&&(!type||['NUMBER','PERCENT','CURRENCY','SCIENTIFIC','TEXT','NUMBER_FORMAT_TYPE_UNSPECIFIED'].includes(type)),'Unsupported numeric cell format');
 }else if(k[0]==='stringValue'){
   require_(typeof v==='string'&&v!=='','Unsupported explicit empty text');
 }else require_(typeof v==='boolean','Invalid boolean');
 return v;
}
function crmGridCandidate_(cfg,fetch,trace){
 require_(cfg.mode==='PILOT','PILOT only');
 const start=Date.now();
 const ranges=CRM_BATCH_READ_SPECS_.map(x=>"'"+x[0]+"'");
 if(trace)trace.phase='api';
 const response=fetch(cfg.sheetId,{ranges,fields:'spreadsheetId,sheets(properties(title,sheetType,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,effectiveFormat(numberFormat(type)),note))))'});
 const read=Date.now();
 if(trace){trace.phase='response';trace.apiMs=read-start;trace.sheetCount=Array.isArray(response?.sheets)?response.sheets.length:null;}
 require_(response?.spreadsheetId===cfg.sheetId&&Array.isArray(response.sheets)&&response.sheets.length===ranges.length,'Invalid grid response');
 const valueRanges=CRM_BATCH_READ_SPECS_.map(([name,,width])=>{
   if(trace){trace.phase='sheet';trace.sheet=name;delete trace.row;delete trace.column;delete trace.shape;}
   const matches=response.sheets.filter(sh=>sh.properties?.title===name);
   require_(matches.length===1,'Missing or duplicate grid');
   const sh=matches[0],grid=sh.properties.gridProperties;
   require_(sh.properties.sheetType==='GRID'&&grid&&Number.isInteger(grid.rowCount)&&grid.rowCount>0&&grid.rowCount<=20000&&Number.isInteger(grid.columnCount)&&grid.columnCount>=width&&grid.columnCount<=100,'Unsupported grid size');
   require_(Array.isArray(sh.data)&&sh.data.length===1,'Invalid grid segments');
   const d=sh.data[0],raw=d.rowData;
   require_((d.startRow??0)===0&&(d.startColumn??0)===0&&Array.isArray(raw)&&raw.length>0&&raw.length<=grid.rowCount,'Invalid grid offsets');
   if(trace)trace.phase='cell';
   let last=0;
   const values=raw.map((row,i)=>{
     if(trace){trace.row=i+1;delete trace.column;}
     const cells=row.values??[];
     require_(Array.isArray(cells)&&cells.length<=grid.columnCount,'Invalid grid row');
     const decoded=cells.map((cell,j)=>{if(trace)trace.column=j+1;return crmGridValue_(cell);});
     if(trace)delete trace.column;
     require_(decoded.slice(width).every(v=>v===''),'Unexpected cells outside schema');
     if(decoded.some(v=>v!==''))last=i+1;
     return decoded.slice(0,width);
   });
   if(trace){trace.phase='extent';delete trace.row;delete trace.column;}
   require_(last>0&&last<=CRM_JOURNAL_LIMIT_+1,'Unsupported physical row extent');
   return {range:"'"+name+"'!A1",majorDimension:'ROWS',values:values.slice(0,last)};
 });
 if(trace){trace.phase='replay';delete trace.sheet;delete trace.row;delete trace.column;}
 const decoded=batchCRMReadCandidate_(cfg,()=>({spreadsheetId:cfg.sheetId,valueRanges}));
 return {state:decoded.state,metrics:{...decoded.metrics,readPath:'sheets-typed-grid-v1',gridReadMs:read-start,decodeReplayMs:Date.now()-read,totalMs:Date.now()-start}};
}
// Whitelisted codes only: never emit provider error text, identifiers, formulas or cell values.
function crmTypedFailure_(error,trace){
 const reasons={
  'Invalid grid response':'GRID_RESPONSE','Missing or duplicate grid':'GRID_MISSING',
  'Unsupported grid size':'GRID_SIZE','Invalid grid segments':'GRID_SEGMENTS',
  'Invalid grid offsets':'GRID_OFFSETS','Invalid grid row':'GRID_ROW',
  'Unsupported annotated cell':'CELL_NOTE','Unsupported calculated cell':'CELL_CALCULATED',
  'Unsupported formula or error':'CELL_FORMULA_OR_ERROR','Unsupported numeric cell format':'CELL_NUMBER_FORMAT',
  'Unsupported explicit empty text':'CELL_EMPTY_TEXT','Invalid boolean':'CELL_BOOLEAN',
  'Unexpected cells outside schema':'OUTSIDE_SCHEMA','Unsupported physical row extent':'ROW_EXTENT',
  'Invalid batch response':'BATCH_RESPONSE','Invalid batch range':'BATCH_RANGE','Invalid batch values':'BATCH_VALUES',
  'Mode mismatch':'MODE_MISMATCH','Invalid journal schema':'SPIKE_HEADER','Duplicate setting':'DUPLICATE_SETTING',
  'Invalid pilot client header':'CLIENT_HEADER','Invalid journal header':'HISTORY_HEADER'
 };
 const message=String(error?.message||'');
 let reason=Object.prototype.hasOwnProperty.call(reasons,message)?reasons[message]:'VALIDATION_OR_REPLAY';
 if(trace.phase==='api'){
  reason=/quota|rate.?limit|too many requests|resource.exhausted|\b429\b/i.test(message)?'API_QUOTA':
   /permission|forbidden|not authorized|access denied|insufficient|\b403\b|\b401\b/i.test(message)?'API_AUTH':
   /invalid argument|invalid field|field mask|bad request|\b400\b/i.test(message)?'API_REQUEST':
   /timeout|timed out|deadline|unavailable|\b503\b|\b504\b/i.test(message)?'API_TRANSIENT':'API_OTHER';
 }
 const result={reason,phase:trace.phase||'unknown'};
 if(CRM_BATCH_READ_SPECS_.some(x=>x[0]===trace.sheet))result.sheet=trace.sheet;
 for(const k of ['row','column','apiMs','sheetCount'])if(Number.isSafeInteger(trace[k])&&trace[k]>=0)result[k]=trace[k];
 return result;
}
function measureCRMSheetsTyped(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
   const cfg=config_(),p=PropertiesService.getScriptProperties();
   require_(cfg.mode==='PILOT'&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes','PILOT maintenance required');
   require_(!p.getProperty('CRM_STAFF_ACCESS_PENDING'),'Resolve pending access audit first');
   const result={schema:1,readOnly:true,experimentOnly:true};
   if(typeof Sheets==='undefined'){result.status='ENABLE_SHEETS_SERVICE';console.log(JSON.stringify(result));return result;}
   const nativeMetrics={},native=loadCRM_(cfg,undefined,nativeMetrics);result.native=nativeMetrics;
   const trace={};
   try{
     const candidate=crmGridCandidate_(cfg,(id,options)=>Sheets.Spreadsheets.get(id,options),trace);result.typed=candidate.metrics;
     result.stateMatches=recoveryStateFingerprint_(native.state)===recoveryStateFingerprint_(candidate.state);
     result.capacityMatches=JSON.stringify(nativeMetrics.capacity)===JSON.stringify(candidate.metrics.capacity);
     result.countsMatch=nativeMetrics.clients===candidate.metrics.clients&&nativeMetrics.events===candidate.metrics.events;
     result.equivalent=result.stateMatches&&result.capacityMatches&&result.countsMatch;
     result.status=result.equivalent?'MATCH':'MISMATCH';
   }catch(error){result.status='NATIVE_FALLBACK';result.diagnostic=crmTypedFailure_(error,trace);}
   console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function recoveryStateFingerprint_(state){
 // Compare complete replay state, including Set entries; do not log the digest or source contents.
 return webDigest_({...state,seen:[...state.seen]});
}
function recoverySheetFingerprint_(book,name){
 const sh=book.getSheetByName(name);if(!sh)return null;
 const n=sh.getLastRow(),w=sh.getLastColumn();require_(n<=CRM_JOURNAL_LIMIT_+1&&w<=100,'Recovery sheet exceeds safe bounds');
 if(!n||!w)return webDigest_([]);
 return webDigest_(sh.getRange(1,1,n,w).getValues());
}
function verifyCRMRecoveryCopy(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const cfg=config_(),p=PropertiesService.getScriptProperties(),backupId=p.getProperty('CRM_RECOVERY_COPY_ID');
  require_(cfg.mode==='PILOT'&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes','PILOT maintenance required');
  require_(backupId&&backupId!==cfg.sheetId&&backupId!==p.getProperty('CRM_DEMO_SHEET_ID'),'Set distinct private recovery copy');
  require_(!p.getProperty('CRM_STAFF_ACCESS_PENDING'),'Resolve pending access audit first');
  const start=Date.now(),main=loadCRM_(cfg),backup=loadCRM_({...cfg,sheetId:backupId});
  const stateMatches=recoveryStateFingerprint_(main.state)===recoveryStateFingerprint_(backup.state);
  const a=SpreadsheetApp.openById(cfg.sheetId),b=SpreadsheetApp.openById(backupId);
  const names=[...new Set([...a.getSheets().map(sh=>sh.getName()),...b.getSheets().map(sh=>sh.getName())])].sort();
  const sheets=names.map(name=>({name,matches:recoverySheetFingerprint_(a,name)===recoverySheetFingerprint_(b,name)}));
  const result={schema:1,readOnly:true,stateMatches,sheetCount:sheets.length,mismatchedSheets:sheets.filter(x=>!x.matches).length,contacts:Object.keys(main.state.contacts).length,events:main.state.seen.size,elapsedMs:Date.now()-start,workbookMatches:stateMatches&&sheets.every(x=>x.matches),scriptPropertiesVerified:false,restorePerformed:false};
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function checkCRMConfiguration(){
  const cfg=config_();assertTestBot_(cfg);
  const loaded=loadCRM_(cfg);
  const result={mode:loaded.state.mode,release:CRM_RELEASE_,contacts:Object.keys(loaded.state.contacts).length,
    version:loaded.state.cfg.version,events:loaded.state.seen.size,ready:true};
  console.log(JSON.stringify(result));return result;
}
function parseCRM_(u,staff){
  if(!u||!Number.isSafeInteger(u.update_id)||u.update_id<0)return null;
  const cb=u.callback_query,msg=cb?cb.message:u.message,from=cb?cb.from:msg&&msg.from;
  if(!msg||!msg.chat||msg.chat.type!=='private'||!from||from.is_bot||
    !Number.isSafeInteger(from.id)||msg.chat.id!==from.id||!staff.includes(String(from.id)))return null;
  if(cb){
    if(typeof cb.id!=='string'||!cb.id||cb.id.length>128||typeof cb.data!=='string'||cb.data.length>64)return null;
    return {id:u.update_id,actor:String(from.id),chat:from.id,kind:'callback',input:cb.data,callback:cb.id,messageId:Number.isSafeInteger(msg.message_id)?msg.message_id:null};
  }
  if(typeof msg.text!=='string'||msg.text.length>1200)return null;
  return {id:u.update_id,actor:String(from.id),chat:from.id,kind:'message',input:msg.text.trim()};
}
function btn_(text,data,style){const b={text,callback_data:data};if(style)b.style=style;return b;}
function inline_(text,rows){return {text,markup:{inline_keyboard:rows}};}
function menu_(text){return {text,markup:{keyboard:MENU.map(row=>row.map(text=>({text}))),
  resize_keyboard:true,is_persistent:true,one_time_keyboard:false,input_field_placeholder:'Выберите действие'}};}
function prompt_(text){return inline_(text,[[btn_('Отмена','cancel')]]);}
const STAGES={
  deferred:{label:'Не сейчас',icon:'🟠',rank:4},
  write:{label:'Нужно написать',icon:'🔵',rank:3},
  waiting:{label:'Ждём ответа',icon:'🟡',rank:4},
  replied:{label:'Есть ответ',icon:'🟢',rank:1},
  interest:{label:'Есть интерес',icon:'🟢',rank:0},
  feedback:{label:'Отзыв',icon:'🟣',rank:2},
  referral:{label:'Рекомендация',icon:'🟣',rank:2},
  objection:{label:'Сомнения',icon:'🟠',rank:2},
  result:{label:'Результат',icon:'✅',rank:5},
  blocked:{label:'Исключён',icon:'⛔',rank:6},
  archived:{label:'Тестовая карточка (архив)',icon:'⚪',rank:7},
  unverified:{label:'Только каталог (старый фильтр)',icon:'⚪',rank:3}
};
function stage_(s,c,index){
  if(c.testArchived)return 'archived';
  if(['optout','invalid'].includes(c.status))return 'blocked';
  if(c.status==='closed')return 'result';
  if(c.phase==='first')return 'write';
  const recent=index?index.get(c.id):s.activities.slice().reverse().find(x=>x.id===c.id&&
    ['reply','interest','feedback','objection','referral','talked','booked','not_now'].includes(x.kind));
  if(recent)return {reply:'replied',interest:'interest',feedback:'feedback',
    objection:'objection',referral:'referral',talked:'replied',booked:'result',not_now:'deferred'}[recent.kind];
  return c.status==='ready'?'replied':'waiting';
}
function displayStage_(s,c){
  const stage=STAGES[stage_(s,c)];
  return stage.icon+' '+stage.label;
}
function nameKey_(v){return str_(v).toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim();}
function digits_(v){const d=str_(v).replace(/\D/g,'');return d.length===11&&d[0]==='8'?'7'+d.slice(1):d;}
function matches_(c,q){
  const raw=str_(q);if(!raw)return true;
  if(/^[+\d\s().-]+$/.test(raw)){
    const d=digits_(raw);return d.length>=3&&[c.phone,c.contactAddresses?.wa,c.contactAddresses?.tg,c.contactAddresses?.max].some(v=>typeof v==='string'&&v.startsWith('+')&&digits_(v).includes(d));
  }
  const key=nameKey_(raw),combined=nameKey_(c.fullName+' '+c.name+' '+c.id+' '+(c.contactAddresses?.tg||'')+' '+(c.contactAddresses?.max||''));
  return !!key&&key.split(' ').every(t=>combined.includes(t));
}
function contactScope_(s,a){return Object.values(s.contacts).filter(c=>catalogScope_(c,a));}
// AN-01 increment 4: operational plan credit uses explicit confirmed facts.
// A person-day target is across campaigns; a campaign-filtered report has no quota rate.
function creditEnabled_(){return PropertiesService.getScriptProperties().getProperty('CRM_PLAN_CREDIT_V2_ENABLED')==='yes';}
function creditPlan_(s,a,d){return s.plans[a+':'+d]?.analytics?.schema===2;}
function creditTeam_(s,d){return Object.entries(s.plans).some(([k,p])=>k.endsWith(':'+d)&&p.analytics?.schema===2);}
function explicitRows_(s,d,a){return Object.values(s.interactions).filter(r=>r.day===d&&(!a||r.actor===a)&&!s.interactionVoids[r.id]);}
function explicitTouched_(s,a,d){return new Set(explicitRows_(s,d,a).filter(r=>r.facts.confirmedContact).map(r=>r.clientId));}
function creditQuality_(s,a,d){
  const mapped=new Set(Object.values(s.interactions).map(r=>r.actionKey));
  const legacy=s.activities.filter(r=>r.day===d&&(!a||r.actor===a)&&r.kind!=='note'&&!mapped.has(r.actionKey));
  return {basis:a?(creditPlan_(s,a,d)?'confirmed':'legacy'):(creditTeam_(s,d)?'confirmed':'legacy'),
    legacyActivityRows:legacy.length};
}
function explicitStats_(s,d,a){
  const rows=explicitRows_(s,d,a),n=p=>new Set(rows.filter(p).map(r=>r.clientId)).size;
  return {sent:n(r=>r.facts.confirmedContact&&r.scriptPhase==='first'),follow:n(r=>r.facts.confirmedContact&&r.scriptPhase!=='first'),
    answers:n(r=>r.facts.reply),interest:n(r=>r.facts.interest),feedback:n(r=>r.facts.feedback),referral:n(r=>r.facts.referral),
    closed:n(r=>r.facts.closed||r.facts.bookingReported),optout:n(r=>r.facts.optout),booked:n(r=>r.facts.bookingReported),missed:n(r=>r.facts.missedCall)};
}

function stats_(s,d,actor){
  if(actor?creditPlan_(s,actor,d):creditTeam_(s,d))return explicitStats_(s,d,actor);
  const a=s.activities.filter(r=>r.day===d&&(!actor||r.actor===actor));
  const n=k=>new Set(a.filter(r=>k.includes(r.kind)).map(r=>r.id)).size;
  return {sent:n(['first_sent']),follow:n(['follow_sent']),answers:n(['reply','interest','feedback','referral','objection','talked','booked']),
    interest:n(['interest']),feedback:n(['feedback']),referral:n(['referral']),closed:n(['closed','booked','referral']),optout:n(['optout']),booked:n(['booked']),missed:n(['call_missed'])};
}
function mine_(s,a){return Object.values(s.contacts).filter(c=>c.owner===a);}
function roster_(s,a,d){return s.plans[a+':'+d]||null;}
function touched_(s,a,d){
  if(creditPlan_(s,a,d))return explicitTouched_(s,a,d);
  return new Set(s.activities.filter(x=>x.actor===a&&x.day===d&&['first_sent','follow_sent','talked'].includes(x.kind)).map(x=>x.id));
}
function progress_(s,a,d){
  const plan=roster_(s,a,d),t=touched_(s,a,d);
  const n=t.size,q=plan?plan.quota:s.cfg.quota;
  const fill=Math.min(10,Math.floor(n*10/q));
  return '🌿 Сегодня · '+n+'/'+q+'\n'+'🟩'.repeat(fill)+'⬜'.repeat(10-fill)+
    (n>=q?'\nНа сегодня достаточно. Даже заботе нужен отдых.':'')+
    (s.cfg.paused?'\nНовые клиенты на паузе':'')+
    (creditPlan_(s,a,d)?(creditQuality_(s,a,d).legacyActivityRows?'\nЕсть старые отметки вне подтверждённого счёта.':''):(plan||creditQuality_(s,a,d).legacyActivityRows?'\nПрежняя методика учёта':''));
}
function mission_(s,a,d,detail){
  const v=stats_(s,d,a),p=roster_(s,a,d);
  return inline_(progress_(s,a,d)+'\n'+s.cfg.goal+
    '\nОтветы: '+v.answers+' · Интерес: '+v.interest+' · Отзывы: '+v.feedback+
    (p?'\nВ списке: '+p.ids.length:'')+(detail?'\n\n'+detail:''),
    [[btn_('📋 Список на сегодня','startday','primary')],[btn_('👥 Клиенты','clients')]]);
}
function dayList_(s,a,d,offset=0){
  const p=roster_(s,a,d),ids=p?p.ids:[],done=touched_(s,a,d);
  const lines=ids.slice(offset,offset+10).map((id,i)=>{
    const c=s.contacts[id];return (offset+i+1)+'. '+(done.has(id)?'✓ ': '')+c.firstName+' · '+displayStage_(s,c)+(c.due?' · '+day_(c.due):'');
  });
  const rows=[[btn_('▶ Продолжить','next','primary')]];
  const nav=[];if(offset>0)nav.push(btn_('Назад','dp:'+Math.max(0,offset-10)));
  if(offset+10<ids.length)nav.push(btn_('Ещё','dp:'+(offset+10)));
  if(nav.length)rows.push(nav);
  rows.push([btn_('👥 Найти клиента','search')]);
  return inline_(progress_(s,a,d)+'\n\n📋 Сегодня в работе · '+ids.length+
    '\n'+(s.mode==='PILOT'&&ids.some(id=>s.contacts[id].eligible===false)?'Внутренние задачи: '+ids.filter(id=>s.contacts[id].eligible===false).length+' · исходящие обращения требуют проверки основания.\n':'')+(lines.join('\n')||'Пока нет доступных клиентов.')+
    '\n\nПо одному, без суеты.',rows);
}
function channelStats_(s,d,actor){
 if(actor?creditPlan_(s,actor,d):creditTeam_(s,d)){
   const rs=explicitRows_(s,d,actor);
   return Object.fromEntries(AN_CHANNELS_.map(k=>[k,new Set(rs.filter(r=>r.channel===k&&(r.facts.attempt||r.facts.confirmedContact)).map(r=>r.clientId)).size]));
 }
 const keys=Object.keys(CHANNELS).concat('unknown'),sets=Object.fromEntries(keys.map(k=>[k,new Set()]));
 const kinds=['first_sent','follow_sent','reply','talked','interest','feedback','objection','booked','referral','not_now','call_missed'];
 s.activities.filter(x=>x.day===d&&(!actor||x.actor===actor)&&kinds.includes(x.kind)).forEach(x=>{
   const k=Object.prototype.hasOwnProperty.call(CHANNELS,x.actualChannel)?x.actualChannel:'unknown';sets[k].add(x.id);
 });
 return Object.fromEntries(keys.map(k=>[k,sets[k].size]));
}
function report_(s,d,staff,actor=null){
  const v=stats_(s,d,actor),lines=staff.filter(id=>!actor||id===actor).map(id=>{
    const x=stats_(s,d,id);const p=roster_(s,id,d),n=touched_(s,id,d).size;
    return id+': '+(p?n+'/'+p.quota:'план не сформирован')+(creditPlan_(s,id,d)||!p&&!creditQuality_(s,id,d).legacyActivityRows?'':' (прежний учёт)')+' · ответы '+x.answers+
      ' · интерес '+x.interest+' · отзывы '+x.feedback;
  });
  return inline_((actor?'Личный отчёт':'Отчёт')+' · '+d+' (МСК)'+((actor?creditPlan_(s,actor,d):creditTeam_(s,d))?'\nПодтверждённые взаимодействия; старые отметки не включены.':(staff.some(id=>(!actor||id===actor)&&roster_(s,id,d))||creditQuality_(s,actor,d).legacyActivityRows?'\nПрежняя методика учёта':'\nПлан ещё не сформирован'))+'\n\nПервичные касания: '+v.sent+'\nПродолжения: '+v.follow+
    '\nОтветили: '+v.answers+'\nИнтерес: '+v.interest+'\nОтзывы: '+v.feedback+'\nРекомендации: '+v.referral+
    '\nЗаписались: '+v.booked+'\nНе дозвонились: '+v.missed+'\nЗавершено: '+v.closed+'\nНе беспокоить: '+v.optout+'\n\nПо сотрудникам:\n'+lines.join('\n')+
    '\n\nКаналы · уникальные клиенты, включая попытки:\n'+Object.entries(channelStats_(s,d,actor)).map(([k,n])=>(CHANNELS[k]||'Не указан')+': '+n).join('\n')+'\nОдин клиент может быть в нескольких каналах.\n\nКасания отмечены вручную. План зафиксирован на день.',[[btn_('Обновить','report')]]);
}
function html_(v){return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function cardFormat_(text,name){
  return html_(text).replace(html_(name),'<b>'+html_(name)+'</b>')
    .replace(/\n(Первое касание|Ответ клиенту|Повторное касание|Рекомендации|Ответ на сомнения)\n/g,'\n<b>$1</b>\n');
}
function channelLinks_(c,script,mode){
  if(mode!=='LIVE'||c.eligible!==true||!['claimed','ready'].includes(c.status)||
     !/^\+[1-9]\d{7,14}$/.test(c.phone))return [];
  const n=c.phone.slice(1);
  const links=[{text:'WhatsApp',url:'https://wa.me/'+n+(script?'?text='+encodeURIComponent(script):'')}];
  if(c.telegram&&/^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(c.telegram))
    links.push({text:'Telegram',url:'https://t.me/'+c.telegram.replace(/^@/,'')});
  else links.push({text:'Telegram',url:'https://t.me/+'+n});
  if(c.maxUrl&&/^https:\/\/max\.ru\/[A-Za-z0-9_+/-]+$/.test(c.maxUrl))
    links.push({text:'MAX',url:c.maxUrl});
  return links;
}
function copyButton_(label,value,style){
  const button={text:label,copy_text:{text:value}};
  if(style)button.style=style;
  return button;
}
function templateFor_(s,c){
  const cfg=s.versions[c.version]||s.cfg;
  const context=stage_(s,c);
  if(c.phase==='follow'&&Object.prototype.hasOwnProperty.call(FOLLOW_CONTEXT,context))
    return {label:CONTEXT_FIELDS[context],text:(cfg.templates['follow_'+context]||FOLLOW_CONTEXT[context]).split('{name}').join(c.firstName)};
  return {label:FIELDS[c.phase],text:cfg.templates[c.phase].split('{name}').join(c.firstName)};
}
function nextAction_(c,d){
  if(c.eligible===false&&['claimed','queued','ready','waiting'].includes(c.status))return 'Внутренняя работа / проверка основания обращения';
  if(c.status==='waiting'&&c.due){
    const date=day_(c.due);
    return date<d?'Просрочено · '+date:date===d?'Связаться сегодня':'Связаться '+date;
  }
  if(c.status==='ready')return 'Продолжить разговор';
  if(c.status==='claimed'||c.status==='queued')return 'Связаться';
  return '';
}
function card_(s,c,a,d,more){
  if(c.testArchived){const r=inline_(c.fullName+'\nТестовая карточка в архиве. История сохранена.',[[chatOpen_()],[btn_('Назад','clients')]]);r.cardId=c.id;return r;}
  const cfg=s.versions[c.version]||s.cfg,base='a:'+c.id+':'+c.rev+':',rows=[];
  const p=roster_(s,a,d),i=p?p.ids.indexOf(c.id):-1,blocked=['invalid','optout'].includes(c.status);
  const own=c.owner===a,canRecord=own&&['claimed','ready'].includes(c.status),canSend=canRecord&&c.eligible!==false&&!(s.cfg.paused&&c.phase==='first');
  const records=s.activities.filter(x=>x.id===c.id);
  const last=records.slice().reverse().find(x=>x.kind!=='note');
  const note=records.slice().reverse().find(x=>x.kind==='note');
  let text=c.fullName+'\n'+(blocked?'Контакт исключён':c.phone||'Телефон отсутствует')+
    '\n'+displayStage_(s,c)+
    (last?'\nПоследнее: '+(ACTION[last.kind]||last.kind)+' · '+last.day:'\nКасаний пока нет')+
    (note?'\nЗаметка: '+note.note:'')+(nextAction_(c,d)?'\nСледующее действие: '+nextAction_(c,d):'')+(c.channel?'\nКанал: '+c.channel:'');
  if(canSend&&!blocked){
    const phrase=templateFor_(s,c),script=phrase.text;
    text+='\n\n'+phrase.label+'\n'+script;
    if(script.length<=256)rows.push([copyButton_('📋 Копировать текст',script,'primary')]);
    else text+='\nДлинный текст: скопируйте вручную.';
  }
  if(!blocked){
    const copies=[copyButton_('ФИО',c.fullName)];
    if(c.phone&&c.eligible!==false)copies.push(copyButton_('Номер',c.phone));
    rows.push(copies);
    // Demo numbers are fictional and must never be used for outgoing requests.
    if(s.mode!=='PILOT')text+='\n\nДЕМО · вымышленный номер.';else text+='\n\nСвязь вручную. Ничего не отправляется автоматически.';
    if(own&&c.phone&&c.eligible!==false)rows.push([btn_('📞 Связаться',base+'channels')]);
    if(c.eligible===false)text+='\nПроверьте основание исходящего обращения. Здесь можно вести внутреннюю работу и фиксировать состоявшееся общение.';
  }
  if(canRecord)rows.push([...(canSend?[btn_('✓ Отправлено',base+'sent','success')]:[]),btn_('Итог разговора',base+'outcome','primary')]);
  if(own&&c.phase!=='first'&&!blocked&&!canRecord)rows.push([btn_('💬 Есть ответ',base+'outcome','primary')]);
  if(own&&c.status==='waiting'&&!(s.cfg.paused&&c.phase==='first'))rows.push([btn_('Продолжить разговор',base+'resume','primary')]);
  if(c.status==='queued'&&own&&!(s.cfg.paused&&c.phase==='first'))rows.push([btn_('Взять в работу',base+'take','primary')]);
  if(c.status==='new'&&!s.cfg.paused){text+='\nСвободный клиент.';rows.push([btn_('Взять в работу','a:'+c.id+':'+c.rev+':take','primary')]);}
  if(own&&!blocked){
    if(more){
      if(c.phase!=='first')rows.push([btn_('Есть интерес',base+'interest'),btn_('Получен отзыв',base+'feedback')],
        [btn_('Сомнения',base+'objection'),btn_('Рекомендация',base+'referral')]);
      rows.push([btn_('Заметка',base+'note'),btn_('История',base+'history')],
        [btn_('Когда связаться?',base+'schedule'),btn_('Актуальная фраза',base+'refresh')],[btn_('Завершить',base+'closed')],[btn_('Неверный номер',base+'invalid','danger'),
        btn_('Не беспокоить',base+'optout','danger')],[btn_('Свернуть',base+'less')]);
    }else{
      const quick=[];
      if(!['closed','queued'].includes(c.status))quick.push(btn_('Отложить',base+'skip'));
      quick.push(btn_('Подробнее',base+'more'));rows.push(quick);
    }
  }
  text+='\n\n🌿 '+(i>=0?'Клиент '+(i+1)+'/'+p.ids.length+' · ':'')+
    progress_(s,a,d).split('\n')[0].replace(/^🌿 /,'');
  rows.push([btn_('↩ Сегодня','startday')]);
  const result=inline_(text,rows);result.cardName=c.fullName;result.cardId=c.id;return result;
}
function clientHub_(s,a,now){
  const all=contactScope_(s,a);
  const count=k=>all.filter(c=>stage_(s,c)===k).length;
  const rows=[[btn_('🔎 Поиск по ФИО / телефону','search','primary')],
    [btn_('Все клиенты · '+all.length,'f:all:0')]];
  const overdue=all.filter(c=>c.status==='waiting'&&c.due&&c.due<=now).length;
  if(overdue)rows.push([btn_('⏰ Пора связаться · '+overdue,'f:due:0','primary')]);
  Object.keys(STAGES).sort((a,b)=>STAGES[a].rank-STAGES[b].rank).forEach(k=>{
    if(count(k)>0)rows.push([btn_(STAGES[k].icon+' '+STAGES[k].label+' · '+count(k),'f:'+k+':0')]);
  });
  rows.push([btn_('📋 Сегодня','startday')]);
  return inline_('👥 Клиенты\nВыберите этап общения или найдите человека.',rows);
}
function list_(s,a,q,dialog,now,offset,filter='all'){
  const all=contactScope_(s,a).filter(c=>
    (!dialog||c.owner===a&&['claimed','ready','waiting','queued'].includes(c.status))&&
    (filter==='all'||(filter==='due'?c.status==='waiting'&&c.due&&c.due<=now:stage_(s,c)===filter))&&matches_(c,q));
  all.sort((a,b)=>STAGES[stage_(s,a)].rank-STAGES[stage_(s,b)].rank||
    (a.due&&a.due<=now?0:1)-(b.due&&b.due<=now?0:1)||visitCompare_(a,b)||(s.mode==='PILOT'?a.id.localeCompare(b.id):a.fullName.localeCompare(b.fullName)||a.id.localeCompare(b.id)));
  const rows=all.slice(offset,offset+8).map(c=>[btn_(c.fullName+' · '+(c.owner&&c.owner!==a?'Другой сотрудник':displayStage_(s,c)),'o:'+c.id+':'+c.rev)]);
  const page=n=>q?'q:'+n:dialog?'d:'+n:'f:'+filter+':'+n;
  if(offset>0)rows.push([btn_('Назад',page(Math.max(0,offset-8)))]);
  if(offset+8<all.length)rows.push([btn_('Ещё',page(offset+8))]);
  rows.push([btn_('🔎 Поиск','search'),btn_('↩ Этапы','clients')]);
  return inline_((q?'Результаты поиска':dialog?'Мои диалоги':filter==='all'?'Все клиенты':filter==='due'?'Пора связаться':STAGES[filter].label)+
    ' · '+all.length+(all.length>8?'\n'+(offset+1)+'–'+Math.min(offset+8,all.length)+' из '+all.length:'')+
    (!all.length?'\nНет подходящих клиентов.':''),rows);
}
const OUTCOME_LABELS={talked:'Разговор состоялся',call_missed:'Нет ответа на звонок',
  interest:'Есть интерес',booked:'Запись оформлена',feedback:'Получен отзыв',
  objection:'Сомнения',not_now:'Не сейчас',referral:'Рекомендация'};
const OUTCOME_KEYS=Object.keys(OUTCOME_LABELS);
const WEB_OUTCOME_KEYS_=OUTCOME_KEYS.concat('reply');
function outcomeLabel_(k){return k==='reply'?'Получен ответ':OUTCOME_LABELS[k];}
function outcomeSelection_(selected,k){
  if(!OUTCOME_KEYS.includes(k))return selected.slice();
  if(selected.includes(k))return selected.filter(x=>x!==k);
  let result=selected.filter(x=>x!=='call_missed');
  if(k==='call_missed')return [k];
  if(k==='booked')result=result.filter(x=>x!=='not_now');
  if(k==='not_now')result=result.filter(x=>x!=='booked');
  return result.concat(k);
}
function outcomes_(s,c,draft){
  const base='a:'+c.id+':'+c.rev+':',selected=draft?draft.selected:[],note=draft?draft.note:'';
  const button=k=>btn_((selected.includes(k)?'✓ ':'')+OUTCOME_LABELS[k],base+'sel_'+k,selected.includes(k)?'success':undefined);
  return inline_(c.fullName+'\nКак прошло общение?\nМожно выбрать несколько вариантов.'+
    '\nВыбрано: '+selected.length+(note?'\nЗаметка: '+note:'')+
    '\nНажмите «Подтвердить», чтобы сохранить.',[
    [button('talked'),button('call_missed')],[button('interest'),button('booked')],
    [button('feedback'),button('objection')],[button('not_now'),button('referral')],
    [btn_(note?'Изменить заметку':'Добавить заметку',base+'outnote')],
    [btn_('✓ Подтвердить',base+'outsave','primary')],
    [btn_('↩ Отмена',base+'less')]
  ]);
}
const CHANNELS={wa:'WhatsApp',tg:'Telegram',max:'MAX',call:'Телефон',other:'Другой канал'};
function channels_(c,mode){
  if(c.eligible===false)return inline_('Основание исходящего обращения не подтверждено. Ведите внутреннюю работу или фиксируйте состоявшееся общение.',[[btn_('К карточке','o:'+c.id+':'+c.rev)]]);
  const base='a:'+c.id+':'+c.rev+':';
  return inline_(c.fullName+'\nПредпочтительный способ связи\n'+(c.channel||'Не выбран')+
    (mode==='PILOT'?'\nСкопируйте номер и свяжитесь вручную. Выбор канала не считается касанием.':'\nДЕМО: переходы и звонки отключены. Выбор канала не считается касанием.'),[
      ...Object.keys(CHANNELS).map(k=>[btn_(CHANNELS[k],base+'ch_'+k)]),
      [btn_('↩ К карточке',base+'less')]
    ]);
}
function settings_(s,scripts){
  const c=s.cfg,keys=scripts?SCRIPTS.concat(Object.keys(FOLLOW_CONTEXT).map(k=>'follow_'+k)):['campaign','goal','quota','followDays'];
  const rows=keys.map(k=>[btn_(FIELDS[k]||CONTEXT_FIELDS[k.slice(7)],'e:'+c.version+':'+k)]);
  rows.push(scripts?[btn_('Предыдущие версии','versions')]:
    [btn_(c.paused?'Возобновить':'Пауза новых заданий','pause:'+c.version)]);
  rows.push([btn_('↩ Управление','admin')]);
  return inline_(scripts?'📝 Скрипты · версия '+c.version:'Цели · '+c.campaign+'\n'+c.goal+
    '\nПлан: '+c.quota+' касаний на сотрудника',rows);
}

// ADM-01: staff allowlist changes are editor/operator-only, never a bot privilege.
function staffChange_(cfg,change){
 const valid=x=>Array.isArray(x)&&x.length>0&&x.length<=100&&new Set(x).size===x.length&&x.every(v=>typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v)));
 require_(change&&Object.keys(change).sort().join(',')==='admins,expectedAdmins,expectedStaff,staff'&&valid(change.staff)&&valid(change.admins)&&change.admins.every(x=>change.staff.includes(x)),'Invalid staff change');
 const same=(a,b)=>Array.isArray(a)&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
 require_(same(cfg.staff,change.expectedStaff)&&same(cfg.admins,change.expectedAdmins),'Staff configuration changed');
 return {CRM_STAFF_IDS:change.staff.join(','),CRM_ADMIN_IDS:change.admins.join(',')};
}
// Run only from authorized GAS editor with explicitly staged CRM_STAFF_CHANGE_JSON.
function applyCRMStaffChange(){
 const p=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 require_(lock.tryLock(5000),'CRM busy');
 try{
   require_(p.getProperty('CRM_WORK_MAINTENANCE')!=='yes','CRM maintenance blocks staff changes');
   const raw=p.getProperty('CRM_STAFF_CHANGE_JSON');require_(raw&&raw.length<=8000,'No staged staff change');
   const cfg=config_();require_(cfg.mode!=='PILOT','Use audited staff management in PILOT');staffAuditRecover_(cfg,p);const change=JSON.parse(raw),values=staffChange_(cfg,change);
   const epochs=Object.fromEntries([...new Set([...cfg.staff,...change.staff])].filter(id=>cfg.staff.includes(id)!==change.staff.includes(id)).map(id=>['CRM_STAFF_EPOCH_'+id,String(Math.floor(Date.now()/1000)+1)]));
   p.setProperties({...values,...epochs},false);
   const next=config_();require_(next.staff.join(',')===values.CRM_STAFF_IDS&&next.admins.join(',')===values.CRM_ADMIN_IDS,'Staff readback mismatch');
   p.deleteProperty('CRM_STAFF_CHANGE_JSON');return {staff:next.staff.length,admins:next.admins.length};
 }finally{lock.releaseLock();}
}

// V1.2: administrative writes use the same config event and lock as chat.

const HELP_GOALS_=Object.freeze({"first":"Первое касание","follow":"Вернуться к разговору","reply":"Уточнить ответ","schedule":"Подобрать занятие","feedback":"Получить обратную связь","referral":"Рекомендации","clarify":"Ответить на сомнения","other":"Другая цель"});
function helpField_(k){return typeof k==='string'&&k.startsWith('help_')&&Object.prototype.hasOwnProperty.call(HELP_GOALS_,k.slice(5));}
function helpParse_(v){
 if(typeof v!=='string'||v.length>1250||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\uFFFD]/.test(v))return null;
 const clean=v.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
 if(!clean)return [];
 const rows=clean.split(/^\s*---\s*$/m).map(x=>x.trim());
 return rows.length<=3&&rows.every(x=>x.length>0&&x.length<=400)&&new Set(rows).size===rows.length?rows:null;
}
function helpValid_(v){
 return v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>Object.prototype.hasOwnProperty.call(HELP_GOALS_,k)&&Array.isArray(v[k])&&v[k].length>0&&JSON.stringify(helpParse_(v[k].join('\n---\n')))===JSON.stringify(v[k]));
}
function helpProjection_(s,c,task){
 const library=s.cfg.helpTemplates||{},goal=c.phase==='first'?'first':task&&Object.prototype.hasOwnProperty.call(HELP_GOALS_,task.goal)?task.goal:Object.prototype.hasOwnProperty.call(HELP_GOALS_,c.phase)?c.phase:'follow';
 return {version:s.cfg.version,goal,groups:Object.entries(HELP_GOALS_).filter(([k])=>library[k]?.length).map(([key,label])=>({key,label,texts:library[key].map(t=>t.split('{name}').join(c.firstName))}))};
}

function adminEdit_(w){
 if(!Number.isSafeInteger(w.version)||w.version<1||typeof w.field!=='string')return false;
 if(helpField_(w.field))return helpParse_(w.value)!==null;
 if(w.field==='defaultMessenger')return ['wa','tg','max'].includes(w.value);
 if(w.field==='quota'||w.field==='followDays')return Number.isInteger(w.value)&&w.value>=1&&w.value<=(w.field==='quota'?50:30);
 if(typeof w.value!=='string'||!w.value.trim()||w.value!==w.value.trim())return false;
 if(['campaign_rename','campaign_start'].includes(w.field))return w.value.length<=80;
 if(w.field==='goal')return w.value.length<=240;
 return (SCRIPTS.includes(w.field)||w.field.startsWith('follow_')&&Object.prototype.hasOwnProperty.call(FOLLOW_CONTEXT,w.field.slice(7)))&&w.value.split('{name}').join('X'.repeat(80)).length<=256;
}
function adminProjection_(s,staff,admins){
 const c=s.cfg,templates=Object.fromEntries(SCRIPTS.concat(Object.keys(FOLLOW_CONTEXT).map(k=>'follow_'+k)).map(k=>[k,c.templates[k]||FOLLOW_CONTEXT[k.slice(7)]||'']));
 const active=new Set(staff);
 return {version:c.version,campaign:c.campaign,campaignKey:analyticsCampaign_(s,c.version).key,goal:c.goal,quota:c.quota,followDays:c.followDays,defaultMessenger:c.defaultMessenger||'wa',paused:c.paused,templates,kpiGoals:kpiGoalProjection_(s),
  helpTemplates:copy_(c.helpTemplates||{}),staff:[...active].slice(0,100).map(id=>({id,admin:admins.includes(id)})),staffCount:active.size,
  orphaned:Object.values(s.contacts).filter(c=>c.owner&&!active.has(c.owner)&&!['closed','invalid','optout'].includes(c.status)).length};
}

function campaignSettings_(s){
 const c=analyticsCampaign_(s,s.cfg.version),rows=[
   [btn_('Переименовать текущую','admin:campaign:rename:'+s.cfg.version)],
   [btn_('Начать новую кампанию','admin:campaign:start:'+s.cfg.version)],
   [btn_('Цели и сроки','admin:goals'),btn_('Назад','admin')]];
 return inline_('Кампания · '+c.label+'\nID: '+c.key+'\nВерсия настроек: '+s.cfg.version+'\nПереименование сохраняет ID. Новая кампания получает отдельный ID; уже назначенные контакты остаются в прежней версии.',rows);
}
function staffSettings_(s,staff,admins){
 const ids=[...new Set(staff)],active=new Set(ids);
 const orphaned=Object.values(s.contacts).filter(c=>c.owner&&!active.has(c.owner)&&!['closed','invalid','optout'].includes(c.status)).length;
 const rows=ids.slice(0,60).map(id=>id+' · '+(admins.includes(id)?'Администратор':'Сотрудник'));
 return inline_('Сотрудники: '+ids.length+' · Администраторы: '+new Set(admins).size+'\n'+rows.join('\n')+(ids.length>60?'\nПоказаны первые 60.':'')+'\nОткрытые контакты без действующего сотрудника: '+orphaned+'\nДобавить: /staffadd ID. Отозвать: /staffremove ID. Новый сотрудник получает свой ID через /start. Контакты не переназначаются автоматически.',[[btn_('Назад','admin')]]);
}

function adminMenu_(analytics=false,compact=false,s=null){
  if(analytics&&compact&&s)return inline_('Управление\nКампания: '+s.cfg.campaign+'\nНовые задания: '+(s.cfg.paused?'на паузе':'активны')+'\nНастройки кампании и сценариев — в CRM.',[
    [chatOpen_('admin','Настройки CRM'),btn_('Сотрудники','admin:staff')],
    [btn_(s.cfg.paused?'Возобновить новые задания':'Пауза новых заданий','pause:'+s.cfg.version)],
    [btn_('Напоминания','admin:reminders'),btn_('Диагностика','admin:diag')],
    [btn_('Резерв управления','admin:legacy')],[btn_('К общению','home')]
  ]);
  return inline_('⚙ Управление\nНастраиваем процесс, не вмешиваясь в каждый разговор.',[
    [btn_('🎯 Цели и сроки','admin:goals','primary'),btn_('📝 Скрипты','admin:scripts')],
    ...(analytics?[[btn_('Кампании','admin:campaigns'),btn_('Напоминания','admin:reminders')]]:[]),
    [btn_('🧭 Воронка','admin:funnel'),btn_('👥 Сотрудники','admin:staff')],
    [btn_('📁 База клиентов','admin:base'),btn_('📊 Отчёты','admin:reports')],
    [btn_('🔧 Диагностика','admin:diag')],[btn_('↩ К общению','home')]
  ]);
}
// Optional compact chat hub. Never launches a reply-keyboard Web App:
 // signed initData is available from the inline web_app button and menu button.
const CRM_PAGES_URL_='https://dannymor94.github.io/tg_bot_masterskay/crm-v12/';
const CRM_EXPECTED_API_='https://script.google.com/macros/s/AKfycbxsNrbLKPw8nfgli-ZpqDexGPO7sc3eEZqkqf-ieq5wdS_A51jFZNndH7cvgCt0iekY0A/exec';
function chatCompactEnabled_(){
 const p=PropertiesService.getScriptProperties();
 return p.getProperty('CRM_WEB_DEMO_ENABLED')==='yes'&&p.getProperty('CRM_CHAT_HUB_ENABLED')==='yes';
}
function chatOpen_(section='',label='Открыть CRM'){return {text:label,web_app:{url:CRM_PAGES_URL_+(['due','admin','report'].includes(section)?'#'+section:'')}};}
function chatDueContacts_(s,a,now){
 const d=day_(now),date=c=>s.followups[c.id]?.due||c.due||'';
 return mine_(s,a).filter(c=>!['closed','invalid','optout'].includes(c.status)&&!(s.cfg.paused&&c.phase==='first')&&
   (date(c)?day_(date(c))<=d:c.status==='ready'))
  .sort((x,y)=>String(date(x)||now).localeCompare(String(date(y)||now))||x.id.localeCompare(y.id));
}

// TG-01: one personal digest per MSK day, explicitly opted in, no client sends.
function reminderPolicy_(p){
 const raw=p.getProperty('CRM_REMINDER_HOUR_MSK');
 return {enabled:p.getProperty('CRM_DATA_MODE')!=='PILOT'&&p.getProperty('CRM_REMINDERS_ENABLED')==='yes'&&p.getProperty('CRM_ANALYTICS_V1_ENABLED')==='yes'&&p.getProperty('CRM_WEB_DEMO_ENABLED')==='yes'&&p.getProperty('CRM_CHAT_HUB_ENABLED')==='yes'&&typeof raw==='string'&&/^(9|1[0-8])$/.test(raw),hour:Number(raw)};
}
function reminderSettings_(s,a,policy){
 const on=s.reminderPrefs[a]===true;
 return inline_('Личные напоминания · '+(on?'включены':'выключены')+'\nОбщие отправки: '+(policy?.enabled?'разрешены, '+policy.hour+':00 МСК':'выключены владельцем')+'\nНе более одной сводки в день при наличии задач. Имена и телефоны не отправляются.',[[btn_(on?'Отключить':'Включить',on?'chat:reminders:off':'chat:reminders:on')],[btn_('Назад','home')]]);
}
function reminderDue_(s,a,now){
 const today=day_(now);let due=0,overdue=0;
 for(const c of chatDueContacts_(s,a,now)){
   const date=s.followups[c.id]?.due||c.due||'',day=date?day_(date):'';
   if(day&&day<=today){if(day<today)overdue++;else due++;}
   else if(!date&&c.status==='ready')due++;
 }
 return {due,overdue};
}
// Called under shared lock. Reservation is written before network I/O.
// Unknown delivery is never retried the same day. One recipient per invocation.
function reminderDispatch_(s,cfg,p,now,send){
 const policy=reminderPolicy_(p),day=day_(now),hour=new Date(Date.parse(now)+10800000).getUTCHours();
 if(!policy.enabled||hour!==policy.hour||s.cfg.paused||p.getProperty('CRM_WORK_MAINTENANCE')==='yes')return {status:'skipped'};
 for(const a of [...new Set(cfg.staff)]){
   if(s.reminderPrefs[a]!==true||staffPaused_(s,a))continue;
   const counts=reminderDue_(s,a,now);if(!counts.due&&!counts.overdue)continue;
   const key='CRM_REMINDER_DAY_'+a,prior=p.getProperty(key);
   if(prior){let old;try{old=JSON.parse(prior);}catch(_){continue;}if(!old||typeof old.day!=='string'||!followDay_(old.day)||old.day>=day)continue;}
   p.setProperty(key,JSON.stringify({day,status:'reserved'}));
   let status='unknown';
   try{send(cfg,'sendMessage',{chat_id:a,text:'Мастерская · напоминание\nПора связаться сегодня: '+counts.due+'\nПросрочено: '+counts.overdue,reply_markup:{inline_keyboard:[[chatOpen_()],[btn_('Отключить напоминания','chat:reminders:off')]]},protect_content:true});status='confirmed';}catch(_){}
   try{p.setProperty(key,JSON.stringify({day,status}));}catch(_){}
   return {status};
 }
 return {status:'no_due'};
}
// Manual editor/owner-installed time trigger only; never installs or enables itself.
function runCRMReminderDigest(){
 const p=PropertiesService.getScriptProperties();
 if(!reminderPolicy_(p).enabled)return {status:'disabled'};
 const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return {status:'busy'};
 try{
   if(!reminderPolicy_(p).enabled)return {status:'disabled'};
   const cfg=config_(),s=loadCRM_(cfg).state;
   return reminderDispatch_(s,cfg,p,new Date().toISOString(),(c,m,args)=>{assertTestBot_(c);return telegram_(c,m,args);});
 }finally{lock.releaseLock();}
}

function chatHub_(s,a,now,reset,analytics=false,admin=false){
 const d=day_(now),q=chatDueContacts_(s,a,now).length,v=stats_(s,d,a);
 const text='Мастерская · Сегодня\n'+progress_(s,a,d)+'\n\nПора связаться: '+q+' · Ответы: '+v.answers+
  '\n'+(q?'Есть разговоры, к которым пора вернуться.':'Один разговор за раз.')+
  '\n\nВ приложении — карточки, заметки и быстрый выбор результатов.';
 const rows=analytics?[[chatOpen_()],[chatOpen_('due','Пора связаться · '+q)],[btn_('Напоминания','chat:reminders'),btn_('Ещё','chat:more')],...(admin?[[btn_('Управление','admin')]]:[])]:[[chatOpen_()],[btn_('Пора связаться · '+q,'chat:due'),btn_('Отчёт','report')],[btn_('Резервный режим','legacy')]];
 const configured=analytics&&s.dynamicConfig?dynConfigProjection_(s.dynamicConfig,admin).menu.filter(x=>x.id.startsWith('chat.')):null;
 const build={
   'chat.open':label=>chatOpen_('',label),'chat.due':label=>chatOpen_('due',label+' · '+q),
   'chat.reminders':label=>btn_(label,'chat:reminders'),'chat.more':label=>btn_(label,'chat:more'),
   'chat.admin':label=>btn_(label,'admin')
 };
 const actual=configured?configured.map(x=>[build[x.id](x.label)]):rows;
 const r=inline_(text,actual);
 if(reset)r.resetKeyboard=true;
 return r;
}
function chatDue_(s,a,now){
 const list=chatDueContacts_(s,a,now),rows=list.slice(0,5).map(c=>[btn_(c.firstName+' · '+STAGES[stage_(s,c)].label,'o:'+c.id+':'+c.rev)]);
 rows.push([chatOpen_()],[btn_('Назад','home')]);
 return inline_('Пора связаться · '+list.length+'\n'+(list.length?'Выберите клиента для быстрого просмотра.'+(list.length>5?' Показаны первые 5.':''):'Пока нет запланированных разговоров.'),rows);
}

function plan_(s,event,now,staff,admins){
  const evidenceEnabled=event.permissionEvidenceEnabled===true;
  const a=event.actor,d=day_(now),ops=[],raw=event.input,alias=event.kind==='message'?menuCommand_(raw):null,input=alias||raw,p=input.split(':');
  // Once a v2 plan exists, explicit fact tracking remains mandatory for that person-day
  // even when new-plan creation is disabled. Never silently switch its counting rule.
  const credit=creditPlan_(s,a,d)||(!roster_(s,a,d)&&event.analyticsEnabled===true&&event.creditEnabled===true);
  if(creditPlan_(s,a,d))event={...event,analyticsEnabled:true};
  const admin=(admins||[]).includes(a);
  const adminCommand=input==='/admin'||input==='admin'||p[0]==='admin'||
    ['e','v','pause'].includes(p[0])||input==='versions';
  function emit(op){apply_(s,op);ops.push(op);}
  function pending(value){emit({type:'pending',actor:a,value});}
  function clear(){if(s.pending[a])pending(null);}
  function patch(c,changes){
    const fresh=s.mode==='DEMO'&&event.analyticsEnabled===true&&!c.owner&&c.status==='new'&&changes.owner===a&&['queued','claimed'].includes(changes.status)&&!s.scriptAssignments?.[c.id]&&scriptRegistry_(s).active;
    emit({type:'contact',id:c.id,patch:Object.assign({},changes,{rev:c.rev+1})});
    if(fresh)emit({type:'script_assignment_v1',id:c.id,actor:a,rev:c.rev,at:now,campaignId:fresh.id,revision:fresh.revision});
  }
  let actionKey='',analyticsIntent=null;
  function activity(c,kind,note){
    const record={id:c.id,actor:a,kind,day:d,at:now,version:c.version};
    if(actionKey)record.actionKey=actionKey;
    if(analyticsIntent)record.analyticsIntent=copy_(analyticsIntent);
    if(c.channel)record.preferredChannel=c.channel;
    if(event.kind==='web'&&event.web.channel&&kind!=='note')record.actualChannel=event.web.channel;
    if(note)record.note=note;emit({type:'activity',record});
  }
  function change(values,mode){emit({type:'config',config:event.analyticsEnabled===true||s.cfg.campaignIdentity?analyticsConfig_(s,values,mode):Object.assign(copy_(s.cfg),values,{version:s.cfg.version+1})});}
  function current(){return mine_(s,a).find(c=>c.status==='claimed');}
  function isPaused(c){return s.cfg.paused&&c.phase==='first';}
  function ensureDay(){
    const key=a+':'+d;
    if(s.plans[key])return s.plans[key];
    const q=s.cfg.quota,touched=credit?explicitTouched_(s,a,d):touched_(s,a,d);
    const mine=mine_(s,a).filter(c=>!c.testArchived&&!['invalid','optout'].includes(c.status));
    const eligible=c=>scriptQueueAllowed_(s,c,now)&&(c.status==='claimed'||c.status==='queued'||c.status==='ready'||
      (c.status==='waiting'&&c.due&&c.due<=now));
    const rank=c=>c.status==='claimed'?0:c.status==='ready'?1:c.phase!=='first'?2:3;
    const chosen=mine.filter(c=>touched.has(c.id)||eligible(c)&&(!isPaused(c)||s.mode!=='PILOT'))
      .sort((x,y)=>(touched.has(y.id)?1:0)-(touched.has(x.id)?1:0)||(s.mode==='PILOT'?permissionQueueRank_(x,d,evidenceEnabled)-permissionQueueRank_(y,d,evidenceEnabled):0)||rank(x)-rank(y)||(s.mode==='PILOT'?(x.due||'9999').localeCompare(y.due||'9999'):0)||visitCompare_(x,y)||x.id.localeCompare(y.id))
      .slice(0,q);
    if(!s.cfg.paused)(s.mode==='PILOT'?permissionQueueOrder_(freeContacts_(s),d,evidenceEnabled):freeContacts_(s)).slice(0,q-chosen.length).forEach(c=>{
      patch(c,{owner:a,status:'queued',version:s.cfg.version,due:''});chosen.push(c);
    });
    const campaign=analyticsCampaign_(s,s.cfg.version);
    const plan={quota:q,ids:chosen.map(c=>c.id)};
    if(credit)plan.analytics={schema:2,scope:'person_day',configVersion:s.cfg.version};
    else if(event.analyticsEnabled===true)plan.analytics={schema:1,campaignKey:campaign.key,configVersion:s.cfg.version};
    emit({type:'plan',key,plan});return s.plans[key];
  }
  function claim(c){
    patch(c,{owner:a,status:'claimed',version:c.version||s.cfg.version,due:''});
    return card_(s,c,a,d,false);
  }
  function extendPlan(c){
    const p=ensureDay();
    if(!p.ids.includes(c.id))emit({type:'plan_extend',key:a+':'+d,id:c.id});
  }
  let advanceExclude=null;
  function refillDay(){
    const p=ensureDay();if(s.mode!=='PILOT'||s.cfg.paused||p.ids.length>=p.quota)return p;
    const known=new Set(p.ids),missing=p.quota-p.ids.length;
    const existing=mine_(s,a).filter(c=>!known.has(c.id)&&(['claimed','queued','ready'].includes(c.status)||c.status==='waiting'&&c.due&&c.due<=now));
    existing.sort((x,y)=>permissionQueueRank_(x,d,evidenceEnabled)-permissionQueueRank_(y,d,evidenceEnabled)||(x.status==='claimed'?0:x.status==='ready'?1:2)-(y.status==='claimed'?0:y.status==='ready'?1:2)||(x.due||'9999').localeCompare(y.due||'9999')||visitCompare_(x,y)||x.id.localeCompare(y.id));
    for(const c of existing.slice(0,missing))emit({type:'plan_extend',key:a+':'+d,id:c.id});
    for(const c of permissionQueueOrder_(freeContacts_(s),d,evidenceEnabled).slice(0,p.quota-p.ids.length)){patch(c,{owner:a,status:'queued',version:s.cfg.version,due:''});emit({type:'plan_extend',key:a+':'+d,id:c.id});}
    return p;
  }
  function next(){
    const plan=refillDay(),t=touched_(s,a,d);
    const active=current();if(active&&!isPaused(active)&&active.id!==advanceExclude&&scriptQueueAllowed_(s,active,now))return card_(s,active,a,d,false);
    if(active)patch(active,{status:scriptQueueAllowed_(s,active,now)?'queued':'waiting',...(scriptQueueAllowed_(s,active,now)?{}:{due:s.followups[active.id]?.due||active.due||''})});
    const skipped=new Set(s.activities.filter(x=>x.actor===a&&x.day===d&&x.kind==='skip').map(x=>x.id));
    const candidates=plan.ids.map(id=>s.contacts[id]).filter(c=>c.owner===a&&c.id!==advanceExclude&&!isPaused(c)&&scriptQueueAllowed_(s,c,now)&&!t.has(c.id)&&!skipped.has(c.id)&&
      (['queued','ready'].includes(c.status)||(c.status==='waiting'&&c.due&&c.due<=now)));
    const urgent=mine_(s,a).filter(c=>c.phase!=='first'&&c.id!==advanceExclude&&!skipped.has(c.id)&&scriptQueueAllowed_(s,c,now)&&(event.kind!=='web'||!t.has(c.id))&&
      (c.status==='ready'||(c.status==='waiting'&&c.due&&c.due<=now)));
    urgent.sort((x,y)=>(s.mode==='PILOT'?permissionQueueRank_(x,d,evidenceEnabled)-permissionQueueRank_(y,d,evidenceEnabled):0)||STAGES[stage_(s,x)].rank-STAGES[stage_(s,y)].rank||x.due.localeCompare(y.due));
    if(s.mode==='PILOT'){
      const available=permissionQueueOrder_([...urgent,...candidates],d,evidenceEnabled);if(available.length){extendPlan(available[0]);return claim(available[0]);}
    }else{if(urgent.length){extendPlan(urgent[0]);return claim(urgent[0]);}if(candidates.length)return claim(candidates[0]);}
    if(t.size<plan.quota&&!s.cfg.paused){
      const free=(s.mode==='PILOT'?permissionQueueOrder_(freeContacts_(s),d,evidenceEnabled):freeContacts_(s)).find(c=>s.mode!=='PILOT'||permissionReady_(c,d,evidenceEnabled)||plan.ids.length<plan.quota);
      if(free){extendPlan(free);return claim(free);}
    }
    return mission_(s,a,d,t.size>=plan.quota?'На сегодня достаточно. Даже заботе нужен отдых.':
      s.mode==='PILOT'&&plan.ids.length>=plan.quota&&plan.ids.some(id=>s.contacts[id]?.eligible===false)?'Внутренний список на сегодня пройден. Новые задачи можно выбрать вручную в каталоге.':'Список на сегодня пройден. У каждого свой ритм.');
  }
  function stale(){return menu_('Карточка устарела. Откройте раздел снова.');}
  function scheduleFollow(c,due,goal){
    patch(c,{status:'waiting',due});
    const transition=ops[ops.length-1];
    const r=followMake_(s,c,'schedule',[],due,goal,now,event.analyticsEnabled===true,null);
    if(r){transition.followupExpected=r.id;emit({type:'followup_v1',record:r});}
    const result=event.kind==='web'?dayList_(s,a,d):next();result.text='Следующее касание назначено: '+day_(due)+'\n\n'+result.text;return result;
  }
  function own(id,rev){
    const c=s.contacts[id];return c&&c.owner===a&&c.rev===Number(rev)&&!c.testArchived&&!['optout','invalid'].includes(c.status)?c:null;
  }
  function afterActionView(kind,c){return credit||s.mode==='DEMO'&&s.scriptAssignments?.[c.id]||event.kind==='web'&&event.web.nextDueDay?{deferredView:kind,text:''}:kind==='next'?next():card_(s,c,a,d,false);}
  // Custom scheduling is part of the same business transition, not a second write.
  function outcomePatch(c,changes){const w=event.kind==='web'?event.web:null;if(w?.nextDueDay)changes={...changes,status:'waiting',due:followDate_(w.nextDueDay,now)};patch(c,changes);}
  function actionCore(c,k,draft){
    if(k==='multi'){
      const selected=draft.selected;
      if(!['claimed','ready','waiting','closed'].includes(c.status)||!selected.length||
        selected.some(x=>!(event.kind==='web'&&event.analyticsEnabled===true?WEB_OUTCOME_KEYS_:OUTCOME_KEYS).includes(x))||new Set(selected).size!==selected.length||
        (selected.includes('call_missed')&&selected.length!==1)||(selected.includes('booked')&&selected.includes('not_now')))return stale();
      if(selected.includes('call_missed')){
        if(c.status==='closed')return stale();
        activity(c,'call_missed');if(draft.note)activity(c,'note',draft.note);
        const transition=scriptMissedTransition_(s,c,now);
        if(transition)patch(c,{...transition,...(transition.due&&event.kind==='web'&&event.web.nextDueDay?{due:followDate_(event.web.nextDueDay,now)}:{})});
        else outcomePatch(c,{status:'waiting',due:due_(now,1)});
      }else{
        if(c.phase==='first'){
          if(!['claimed','ready'].includes(c.status))return stale();
          extendPlan(c);if(!selected.includes('reply'))activity(c,'first_sent');
        }else if(!selected.includes('reply')&&(c.status==='claimed'||selected.includes('talked'))){extendPlan(c);activity(c,'follow_sent');}
        // Record all facts once, with the primary stage last for existing stage derivation.
        const primary=['booked','not_now','objection','interest','feedback','referral','talked','reply'].find(x=>selected.includes(x));
        selected.filter(x=>x!==primary).forEach(x=>activity(c,x));activity(c,primary);
        if(draft.note)activity(c,'note',draft.note);
        const transition=scriptOutcomeTransition_(s,c,selected,now);
        if(transition)patch(c,transition);
        else if(primary==='booked')outcomePatch(c,{status:'closed',phase:'reply',due:''});
        else if(primary==='not_now')outcomePatch(c,{status:'waiting',phase:'follow',due:due_(now,30)});
        else outcomePatch(c,{status:'ready',phase:primary==='feedback'?'referral':primary==='objection'?'clarify':'reply',due:now});
      }
      const result=c.status==='ready'&&(event.kind!=='web'||event.web.stay)?afterActionView('card',c):afterActionView('next',c);
      result.text='✅ '+c.firstName+' · результаты сохранены: '+selected.map(outcomeLabel_).join(', ')+'.\n\n'+result.text;
      result.callbackNotice='Результаты сохранены';return result;
    }
    if(k==='sent'){
      if(c.eligible===false&&event.kind!=='web'||!['claimed','ready'].includes(c.status))return stale();
      // Record an already completed action even if admin paused subsequent outreach.
      if(c.phase==='first'){
        extendPlan(c);
        activity(c,'first_sent');
      }else activity(c,'follow_sent');
      if(event.kind==='web'&&event.web.note)activity(c,'note',event.web.note);
      const nextScript=scriptSentTransition_(s,c,now);
      if(nextScript)patch(c,{...nextScript,...(nextScript.due&&event.kind==='web'&&event.web.nextDueDay?{due:followDate_(event.web.nextDueDay,now)}:{})});
      else outcomePatch(c,{status:'waiting',phase:'follow',due:due_(now,s.versions[c.version].followDays)});
      const result=afterActionView('next',c);
      result.text='✅ '+c.firstName+' · касание сохранено.\n\n'+result.text;
      result.callbackNotice='Касание сохранено';
      return result;
    }
    if(k==='skip'){
      if(!['claimed','ready','waiting','queued'].includes(c.status))return stale();
      activity(c,k);patch(c,{status:'waiting',due:due_(now,1)});return afterActionView('next',c);
    }
    if(k==='call_missed'){
      if(!['claimed','ready','waiting'].includes(c.status))return stale();
      activity(c,k);patch(c,scriptMissedTransition_(s,c,now)||{status:'waiting',due:due_(now,1)});return afterActionView('next',c);
    }
    if(['reply','interest','feedback','referral','objection','talked','booked','not_now'].includes(k)){
      if(!['claimed','ready','waiting','closed'].includes(c.status))return stale();
      if(c.phase==='first'){
        if(!['claimed','ready'].includes(c.status)||k==='reply')return stale();
        extendPlan(c);activity(c,'first_sent');
      }else if(k==='talked'||(c.status==='claimed'&&k!=='reply')){
        // A selected outcome on an active repeat conversation confirms a touch.
        // Classification of an incoming answer while waiting is not an outbound touch.
        extendPlan(c);activity(c,'follow_sent');
      }
      activity(c,k);
      const transition=scriptOutcomeTransition_(s,c,[k],now);
      if(transition){patch(c,transition);return afterActionView(transition.status==='ready'?'card':'next',c);}
      if(k==='booked'){patch(c,{status:'closed',phase:'reply',due:''});return afterActionView('next',c);}
      if(k==='not_now'){patch(c,{status:'waiting',phase:'follow',due:due_(now,30)});return afterActionView('next',c);}
      if(k==='referral'){patch(c,{status:'ready',phase:'reply',due:now});return afterActionView('card',c);}
      patch(c,{status:'ready',phase:k==='feedback'?'referral':k==='objection'?'clarify':'reply',due:now});
      return afterActionView('card',c);
    }
    if(['closed','invalid','optout'].includes(k)){
      activity(c,k);patch(c,{status:k,due:''});return afterActionView('next',c);
    }
    return stale();
  }
  function action(c,k,draft){
    const reversible=['multi','sent','skip','call_missed','reply','interest','feedback','referral','objection','talked','booked','not_now','closed'];
    const before=copy_(c),start=ops.length;
    actionKey=a+':'+c.id+':'+c.rev;
    if(event.analyticsEnabled===true&&AN_ACTIONS_.includes(k))analyticsIntent={action:k,source:event.kind==='web'?'miniapp':'chat',phase:before.phase,selected:k==='multi'?AN_OUTCOMES_.filter(x=>draft.selected.includes(x)):[],taxonomyVersion:event.kind==='web'&&k==='multi'&&event.web.dictionaryVersion?3:2,...(event.kind==='web'&&k==='multi'&&event.web.dictionaryVersion?{dictionaryVersion:event.web.dictionaryVersion}:{}),
      reasons:event.kind==='web'&&k==='multi'?(event.web.reasons||[]):[],needs:event.kind==='web'&&k==='multi'?(event.web.needs||[]):[],...(k==='sent'&&event.kind==='web'&&event.web.scriptUse?{scriptUse:copy_(event.web.scriptUse)}:{})};
    let result=actionCore(c,k,draft);
    const count=ops.slice(start).filter(op=>op.type==='activity'&&op.record.actionKey===actionKey).length;
    if(count&&analyticsIntent){
      const records=ops.slice(start).filter(op=>op.type==='activity'&&op.record.actionKey===actionKey).map(op=>op.record);
      emit({type:'interaction_v2',record:analyticsMake_(s,event,before,c,k,k==='multi'?draft.selected:[],records,now,actionKey)});
      if(credit&&s.interactions['i:'+actionKey].facts.confirmedContact)extendPlan(c);
    }
    if(count){
      // Use the business transition, not a subsequent navigation patch which may clear contact.due.
      const lastActivity=ops.map((o,i)=>o.type==='activity'&&o.record.actionKey===actionKey?i:-1).reduce((a,b)=>Math.max(a,b),-1);
      const business=ops.slice(lastActivity+1).find(o=>o.type==='contact'&&o.id===c.id);
      if(business){
        const outcome=Object.assign({},c,business.patch,{rev:c.rev});
        const r=followMake_(s,outcome,k,k==='multi'?AN_OUTCOMES_.filter(x=>draft.selected.includes(x)):[],
          business.patch.due||'',event.kind==='web'&&event.web.nextGoal?event.web.nextGoal:outcome.phase==='reply'?'reply':outcome.phase==='referral'?'feedback':'follow',now,event.analyticsEnabled===true,actionKey);
        if(r){business.followupExpected=r.id;emit({type:'followup_v1',record:r});}
      }
    }
    if(result.deferredView){
      const prefix=result.text,notice=result.callbackNotice,kind=result.deferredView;
      advanceExclude=c.id;
      result=kind==='next'?next():card_(s,c,a,d,false);
      advanceExclude=null;
      result.text=prefix+result.text;if(notice)result.callbackNotice=notice;
    }
    if(count&&reversible.includes(k)){
      emit({type:'undo_set',actor:a,value:{key:actionKey,id:c.id,before,rev:c.rev,count,at:now}});
      if(result.markup&&result.markup.inline_keyboard)
        result.markup.inline_keyboard.push([btn_('↶ Отменить отметку','undo:'+actionKey)]);
    }else if(count){emit({type:'undo_set',actor:a,value:null});}
    actionKey='';analyticsIntent=null;
    return result;
  }
  function undo(key){
    const u=s.undo[a],c=u&&s.contacts[u.id];
    if(!u||u.key!==key||!c||c.owner!==a||c.rev!==u.rev||
      Date.parse(now)-Date.parse(u.at)>600000||Date.parse(now)<Date.parse(u.at)||
      ['optout','invalid'].includes(c.status))
      return inline_('Отмена недоступна: прошло более 10 минут или карточка изменилась.',
        [[btn_('Продолжить','next')]]);
    if(u.before.status==='claimed'){
      const active=current();
      if(active&&active.id!==c.id)patch(active,{status:active.phase==='first'?'queued':'ready',
        due:active.phase==='first'?'':now});
    }
    const restored=copy_(u.before);
    delete restored.rev;delete restored.lastVisitDay;
    patch(c,restored);
    emit({type:'undo_activity',actor:a,key:u.key,count:u.count});
    if(s.interactions['i:'+u.key])emit({type:'interaction_void_v1',id:'i:'+u.key,actor:a,key:u.key,at:now});
    if(s.followupByAction[u.key])emit({type:'followup_void_v1',id:s.followupByAction[u.key],actor:a,key:u.key,at:now});
    emit({type:'undo_set',actor:a,value:null});
    const result=card_(s,c,a,d,false);
    result.text='Отметка отменена. Реальное сообщение или звонок не отменяется.\n\n'+result.text;
    result.callbackNotice='Отметка отменена';
    return result;
  }
  // Structured Mini App commands only, no raw Telegram callback dispatch.
  if(event.kind==='web'){
    const w=event.web;
    let r=null,code=null;
    if(w.action==='admin_config'){
      if(!admin)code='FORBIDDEN';else if(event.analyticsEnabled!==true)code='DISABLED';else if(w.version!==s.cfg.version)code='STALE';else if(!adminEdit_(w))code='REQUEST';
      else{const k=w.field,v=w.value,mode=k==='campaign_start'?'start':k==='campaign_rename'?'rename':undefined;
        if(helpField_(k)){
          const key=k.slice(5),rows=helpParse_(v),library=copy_(s.cfg.helpTemplates||{});
          if(JSON.stringify(library[key]||[])===JSON.stringify(rows))code='REQUEST';
          else{if(rows.length)library[key]=rows;else delete library[key];clear();change({helpTemplates:library});r={text:'Подсказки сохранены'};}
        }else{
          const values=mode?{campaign:v}:['goal','quota','followDays','defaultMessenger'].includes(k)?{[k]:v}:{templates:Object.assign({},s.cfg.templates,{[k]:v})};
          const old=mode?s.cfg.campaign:values.templates?s.cfg.templates[k]||FOLLOW_CONTEXT[k.slice(7)]:k==='defaultMessenger'?s.cfg[k]||'wa':s.cfg[k];
          if(mode!=='start'&&old===v)code='REQUEST';else{clear();change(values,mode);r={text:'Настройки сохранены'};}}}
    }
    else if(w.action==='next'){clear();r=next();}
    else if(w.action==='plan'){clear();refillDay();r=dayList_(s,a,d);}
    else if(w.action==='extra'){
      const p=roster_(s,a,d),t=touched_(s,a,d);
      if(!p||t.size<p.quota||s.cfg.paused||!creditPlan_(s,a,d))code='REQUEST';
      else{const free=freeContacts_(s).slice(0,w.count);
        if(!free.length)code='REQUEST';else{clear();for(const c of free){patch(c,{owner:a,status:'queued',version:s.cfg.version,due:''});extendPlan(c);}r=dayList_(s,a,d);}}
    }
    else if(['optout','invalid'].includes(w.action)){
      const c=own(w.contactId,w.rev);if(!c)code='STALE';else{clear();r=action(c,w.action);}
    }
    else if(['grant_permission','revoke_permission','archive_test','evidence_use'].includes(w.action)){
      const c=own(w.contactId,w.rev);
      if(s.mode!=='PILOT'||w.action==='archive_test'&&!admin)code='FORBIDDEN';
      else if(!c||['closed','optout','invalid'].includes(c.status))code='STALE';
      else if(w.action==='archive_test'){
        if(c.eligible!==true||s.followups[c.id]||touched_(s,a,d).has(c.id)||w.confirm!=='TEST_PROFILE')code='REQUEST';
        else{clear();emit({type:'test_archive_v1',id:c.id,actor:a,rev:c.rev+1,at:now});refillDay();r=dayList_(s,a,d);}
      }else if(c.eligible!==false)code='REQUEST';
      else if(w.action==='grant_permission'&&c.permissionEvidence)code='REQUEST';
      else if(['grant_permission','evidence_use'].includes(w.action)&&!crmProfileTarget_(c,w.channel))code='REQUEST';
      else if(w.action==='evidence_use'){
        const e=c.permissionEvidence?.evidence,grant=e&&permissionEvidenceGrant_(c,a,now,w.channel,e.purpose);
        if(event.permissionEvidenceEnabled!==true||!grant||!['claimed','ready','waiting'].includes(c.status)||isPaused(c))code='REQUEST';
        else{clear();emit({type:'work_permission_v1',id:c.id,actor:a,rev:c.rev+1,at:now,grant});r=card_(s,c,a,d,false);}
      }
      else if(w.action==='revoke_permission'){
        if(!c.workGrant)code='REQUEST';
        else{clear();emit({type:'work_permission_v1',id:c.id,actor:a,rev:c.rev+1,at:now,grant:null});r=card_(s,c,a,d,false);}
      }else{
        const grant={actor:a,at:now,channel:w.channel,basis:w.basis,purpose:w.purpose,evidence:w.evidence};
        if(!workGrantValid_(grant)||!['claimed','ready','waiting'].includes(c.status))code='REQUEST';
        else{clear();emit({type:'work_permission_v1',id:c.id,actor:a,rev:c.rev+1,at:now,grant});r=card_(s,c,a,d,false);}
      }
    }
    else if(w.action==='note'){
      const c=own(w.contactId,w.rev);if(!c||typeof w.note!=='string'||!w.note.trim()||w.note.length>240)code='STALE';else{clear();activity(c,'note',w.note.trim());patch(c,{});r=card_(s,c,a,d,false);}
    }
    else if(w.action==='schedule'){
      const c=own(w.contactId,w.rev),due=followDate_(w.dueDay,now);
      if(!c||!['claimed','ready','waiting','queued'].includes(c.status))code='STALE';
      else if(!due||!followGoal_(w.goal)||s.followups[c.id]&&day_(s.followups[c.id].due)===w.dueDay&&s.followups[c.id].goal===w.goal)code='REQUEST';
      else{clear();r=scheduleFollow(c,due,w.goal);}
    }
    else if(w.action==='take'){
      const c=s.contacts[w.contactId];
      if(!c||c.rev!==w.rev||c.owner||c.status!=='new'||isPaused(c))code='STALE';
      else{
        clear();const active=current();
        if(active)patch(active,{status:active.phase==='first'?'queued':'ready',due:active.phase==='first'?'':now});
        // Reserve explicitly chosen client before day formation to avoid claiming an extra free seed.
        patch(c,{owner:a,status:'queued',version:s.cfg.version,due:''});extendPlan(c);r=claim(c);
      }
    }
    else if(w.action==='resume'){
      const c=own(w.contactId,w.rev);
      if(!c||!['queued','waiting','ready'].includes(c.status)||isPaused(c)||!scriptQueueAllowed_(s,c,now))code='STALE';
      else{clear();const active=current();if(active&&active.id!==c.id)patch(active,{status:active.phase==='first'?'queued':'ready',due:active.phase==='first'?'':now});extendPlan(c);r=claim(c);}
    }
    else if(w.action==='undo'){
      const u=s.undo[a],c=u&&s.contacts[u.id];
      if(!u||u.key!==w.undoKey||!c||c.owner!==a||c.rev!==u.rev||
        Date.parse(now)-Date.parse(u.at)>600000||Date.parse(now)<Date.parse(u.at)||['optout','invalid'].includes(c.status))code='STALE';
      else{clear();r=undo(w.undoKey);}
    }else{
      const c=own(w.contactId,w.rev);
      if(!c||!(['claimed','ready'].includes(c.status)||w.action==='outcome'&&c.status==='waiting'&&c.phase!=='first'&&event.analyticsEnabled===true))code='STALE';
      else{
        const start=ops.length;
        // A staff member can record an already completed action even during an outreach pause.
        r=action(c,w.action==='outcome'?'multi':w.action,w.action==='outcome'?{selected:w.selected,note:w.note}:undefined);
        if(!ops.slice(start).some(x=>x.type==='activity'&&x.record.id===c.id))code='STALE';
        else clear();
      }
    }
    return {ops,response:r,code};
  }
  let r;
  const priorPending=s.pending[a];
  const isMenu=!!alias||adminCommand||input==='home'||input==='/reminders'||input.startsWith('chat:reminders');
  if(!admin&&(adminCommand||(s.pending[a]&&s.pending[a].kind==='edit'))){clear();return {ops,response:menu_('Настройки доступны администратору.')};}
  if(event.kind==='message'&&!isMenu&&!['/start','/menu','/ping','Отмена'].includes(input)&&s.pending[a]){
    const x=s.pending[a];
    if(x.kind==='search'||x.kind==='search_page'){clear();pending({kind:'search_page',query:raw});r=list_(s,a,raw,false,now,0);}
    else if(x.kind==='outcomes'&&x.editNote){
      const c=own(x.id,x.rev);
      if(!c){clear();r=stale();}
      else if(!raw||raw.length>240)r=prompt_('Введите заметку до 240 символов.');
      else{const draft=Object.assign({},x,{note:raw,editNote:false});pending(draft);r=outcomes_(s,c,draft);}
    }else if(x.kind==='outcomes'){
      const c=own(x.id,x.rev);if(!c){clear();r=stale();}else r=outcomes_(s,c,x);
    }else if(x.kind==='note'){
      const c=own(x.id,x.rev);
      if(!c){clear();r=stale();}
      else if(!input||input.length>240)r=prompt_('Введите 1–240 символов.');
      else{activity(c,'note',input);patch(c,{});clear();r=card_(s,c,a,d,false);}
    }else if(x.kind==='edit'){
      const k=x.field,max=k==='campaign'?80:k==='goal'?240:256;
      const scriptField=SCRIPTS.includes(k)||Object.prototype.hasOwnProperty.call(FOLLOW_CONTEXT,k.slice(7))&&k.startsWith('follow_');
      if(x.version!==s.cfg.version||x.campaignMode&&event.analyticsEnabled!==true&&!s.cfg.campaignIdentity){clear();r=stale();}
      else if(!input||input.length>max||(['quota','followDays'].includes(k)&&(!/^[1-9][0-9]?$/.test(input)||Number(input)>(k==='quota'?50:30)))||
        (scriptField&&input.split('{name}').join('X'.repeat(80)).length>256)){
        r=prompt_(k==='quota'?'Введите число 1–50.':k==='followDays'?'Введите число 1–30.':'Введите короткую фразу: до 256 символов после подстановки имени.');
      }else{
        const values={};
        if(scriptField)values.templates=Object.assign({},s.cfg.templates,{[k]:input});
        else values[k]=['quota','followDays'].includes(k)?Number(input):input;
        if(k==='campaign'&&x.campaignMode==='rename'&&input===s.cfg.campaign){clear();r=campaignSettings_(s);r.text='Название не изменилось.\n\n'+r.text;return {ops,response:r};}
        change(values,x.campaignMode);clear();r=x.campaignMode?campaignSettings_(s):settings_(s,scriptField);
        r.text='Сохранено. Новые клиенты используют новую версию.\n\n'+r.text;
      }
    }else{clear();r=stale();}
  }else{
    clear();
    if(input==='/start'||input==='home'||input==='/menu'){
      if(event.compact===true)r=chatHub_(s,a,now,input==='/start'||input==='/menu',event.analyticsEnabled===true,admin);
      else{r=menu_('🌿 Мастерская\n'+progress_(s,a,d)+'\nСегодня — возможности для хорошего разговора.');r.resetKeyboard=input==='/start'||input==='/menu';}
    }else if(input==='/legacy'||input==='legacy'){r=menu_('Резервный режим CRM. Чтобы вернуться к главному экрану, отправьте /menu.');}
    else if(input==='chat:due'&&event.compact===true)r=chatDue_(s,a,now);
    else if(input==='chat:more'&&event.compact===true)r=inline_('Основная работа — в CRM. Если приложение недоступно, воспользуйтесь резервным режимом.',[[btn_('Резервный режим','legacy')],[btn_('Назад','home')]]);
    else if(input==='/reminders'||input==='chat:reminders')r=reminderSettings_(s,a,event.reminderPolicy);
    else if(event.kind==='callback'&&['chat:reminders:on','chat:reminders:off'].includes(input)){
      const enabled=input.endsWith(':on');
      if(enabled&&event.analyticsEnabled!==true)r=inline_('Напоминания ещё недоступны.',[[btn_('Назад','home')]]);
      else{if((s.reminderPrefs[a]===true)!==enabled)emit({type:'reminder_pref',actor:a,enabled});r=reminderSettings_(s,a,event.reminderPolicy);}
    }
    else if(input==='admin:reminders')r=inline_('Напоминания · '+(event.reminderPolicy?.enabled?'разрешены, '+event.reminderPolicy.hour+':00 МСК':'выключены владельцем')+'\nПодписано сотрудников: '+staff.filter(id=>s.reminderPrefs[id]===true).length+'\nТриггер устанавливается только владельцем GAS. Пауза кампании останавливает сводки.',[[btn_('Назад','admin')]]);
    else if(input==='/ping')r=menu_('CRM-LITE GAS · связь работает');
    else if(input==='startday'){refillDay();r=dayList_(s,a,d);}
    else if(event.kind==='callback'&&p[0]==='dp'){const off=Number(p[1]);ensureDay();r=Number.isInteger(off)&&off>=0&&off<roster_(s,a,d).ids.length?dayList_(s,a,d,off):dayList_(s,a,d);}
    else if(event.kind==='callback'&&p[0]==='q'){const off=Number(p[1]);if(priorPending&&priorPending.kind==='search_page'&&Number.isInteger(off)&&off>=0){pending(priorPending);r=list_(s,a,priorPending.query,false,now,off);}else r=prompt_('Начните поиск заново.');}
    else if(input==='next')r=next();
    else if(event.kind==='callback'&&p[0]==='undo')r=undo(input.slice(5));
    else if(input==='dialogs'||p[0]==='d'){
      const offset=p[0]==='d'?Number(p[1]):0;
      r=list_(s,a,'',true,now,Number.isInteger(offset)&&offset>=0?offset:0);
     }else if(input==='clients')r=clientHub_(s,a,now);
    else if(event.kind==='callback'&&p[0]==='f'){
      const offset=Number(p[2]),filter=p[1];
      r=(filter==='all'||filter==='due'||Object.prototype.hasOwnProperty.call(STAGES,filter))&&Number.isInteger(offset)&&offset>=0?
        list_(s,a,'',false,now,offset,filter):stale();
    }else if(input==='search'){pending({kind:'search'});r=prompt_('Введите ФИО, имя, номер телефона (от 3 цифр) или ID.');}
    else if(input==='report'){r=report_(s,d,staff,!admin?a:null);if(event.compact===true)r.markup.inline_keyboard.push([chatOpen_()],[btn_('Назад','home')]);}
    else if(input==='/admin'||input==='admin')r=adminMenu_(event.analyticsEnabled===true,event.compact===true,s);
    else if(input==='admin:legacy')r=adminMenu_(event.analyticsEnabled===true,false);
    else if(input==='admin:scripts')r=settings_(s,true);
    else if(input==='admin:goals')r=settings_(s,false);
    else if(input==='admin:campaigns'&&(event.analyticsEnabled===true||s.cfg.campaignIdentity))r=campaignSettings_(s);
    else if(event.kind==='callback'&&p[0]==='admin'&&p[1]==='campaign'&&(event.analyticsEnabled===true||s.cfg.campaignIdentity)){
      if(p.length!==4||!['rename','start'].includes(p[2])||Number(p[3])!==s.cfg.version)r=stale();
      else{pending({kind:'edit',field:'campaign',version:s.cfg.version,campaignMode:p[2]});r=prompt_(p[2]==='rename'?'Введите новое название текущей кампании. ID останется прежним.':'Введите название новой кампании. Будет создан отдельный ID.');}
    }
    else if(input==='admin:funnel')r=inline_('🧭 Воронка\n⚪ Новый → 🔵 Нужно написать → 🟡 Ждём ответа → 🟢 Есть ответ → ✅ Результат\n\nФразы меняются в разделе «Скрипты». Переходы фиксированы.',[[btn_('↩ Управление','admin')]]);
    else if(input==='admin:staff')r=staffSettings_(s,staff,admins);
    else if(input==='admin:base'){
      const counts=Object.values(s.contacts).reduce((m,c)=>(m[c.status]=(m[c.status]||0)+1,m),{});
      r=inline_('📁 База · '+(s.mode||'DEMO')+'\n'+Object.keys(counts).map(k=>STATUS[k]+': '+counts[k]).join('\n')+'\n\nИмпорт и права доступа — только через владельца GAS.',[[btn_('↩ Управление','admin')]]);
    }else if(input==='admin:reports'){
      r=report_(s,d,staff);r.markup.inline_keyboard.push([btn_('↩ Управление','admin')]);
    }else if(input==='admin:diag')r=inline_('CRM '+CRM_RELEASE_+' · '+(s.mode||'DEMO')+'\nЗаписей журнала: '+s.seen.size+
      '\nВерсия настроек: '+s.cfg.version+'\nТранспорт: webhook',[[btn_('↩ Управление','admin')]]);
    else if(input==='Отмена'||input==='cancel')r=menu_('Отменено.');
    else if(event.kind==='callback'&&p[0]==='o'){
      const c=s.contacts[p[1]];
      if(!c||c.rev!==Number(p[2]))r=stale();
      else if(c.owner===a&&!['optout','invalid'].includes(c.status))r=card_(s,c,a,d,false);
      else if(!c.owner&&c.status==='new')r=inline_(c.fullName+'\nСвободный контакт. Номер доступен после взятия в работу.',s.cfg.paused?[[btn_('К поиску','search')]]:[[btn_('Взять в работу','a:'+c.id+':'+c.rev+':take','primary')],[btn_('К поиску','search')]]);
      else r=stale();
    }else if(event.kind==='callback'&&p[0]==='a'){
      const k=p[3],candidate=s.contacts[p[1]];
      const c=own(p[1],p[2])||(k==='take'&&candidate&&!candidate.owner&&candidate.status==='new'&&candidate.rev===Number(p[2])?candidate:null);
      if(!c)r=stale();
      else if(k==='take'){
        if(!['queued','new'].includes(c.status)||isPaused(c))r=stale();
        else{
          const active=current();
          if(active&&active.id!==c.id)patch(active,{status:active.phase==='first'?'queued':'ready',due:active.phase==='first'?'':now});
          extendPlan(c);r=claim(c);
        }
      }else if(k==='resume'){
        if(c.status!=='waiting'||isPaused(c)||!scriptQueueAllowed_(s,c,now))r=stale();
        else{
          const active=current();
          if(active&&active.id!==c.id)patch(active,{status:active.phase==='first'?'queued':'ready',due:active.phase==='first'?'':now});
          extendPlan(c);r=claim(c);
        }
      }else if(k==='schedule'){
        r=inline_(c.fullName+'\nКогда вернуться к разговору?',[
          [btn_('Завтра','a:'+c.id+':'+c.rev+':due1'),btn_('Через 3 дня','a:'+c.id+':'+c.rev+':due3')],
          [btn_('Через неделю','a:'+c.id+':'+c.rev+':due7'),btn_('Отмена','a:'+c.id+':'+c.rev+':less')]
        ]);
      }else if(['due1','due3','due7'].includes(k)){
        if(!['claimed','ready','waiting','queued'].includes(c.status))r=stale();
        else r=scheduleFollow(c,due_(now,Number(k.slice(3))),'follow');
       }else if(['optout','invalid'].includes(k)){
        r=inline_(c.fullName+'\n'+(k==='optout'?'Исключить из общения?':'Отметить номер как неверный?'),
          [[btn_('Подтвердить','a:'+c.id+':'+c.rev+':confirm_'+k,'danger')],[btn_('Назад','a:'+c.id+':'+c.rev+':less')]]);
      }else if(['confirm_optout','confirm_invalid'].includes(k))r=action(c,k.slice(8));
      else if(k==='outcome'){
        const draft={kind:'outcomes',id:c.id,rev:c.rev,selected:[],note:'',editNote:false};
        pending(draft);r=outcomes_(s,c,draft);
      }else if(k.startsWith('sel_')||k==='outnote'||k==='outsave'){
        const draft=priorPending;
        if(!draft||draft.kind!=='outcomes'||draft.id!==c.id||draft.rev!==c.rev)r=stale();
        else if(k.startsWith('sel_')){
          const nextDraft=Object.assign({},draft,{selected:outcomeSelection_(draft.selected,k.slice(4)),editNote:false});
          pending(nextDraft);r=outcomes_(s,c,nextDraft);
        }else if(k==='outnote'){
          pending(Object.assign({},draft,{editNote:true}));
          r=inline_('Введите короткую заметку (до 240 символов).',
            [[btn_('Без изменений','a:'+c.id+':'+c.rev+':outback')]]);
        }else if(!draft.selected.length){
          pending(draft);r=outcomes_(s,c,draft);r.text+='\nВыберите хотя бы один результат.';
        }else r=action(c,'multi',draft);
      }else if(k==='outback'){
        if(priorPending&&priorPending.kind==='outcomes'&&priorPending.id===c.id&&priorPending.rev===c.rev){
          const draft=Object.assign({},priorPending,{editNote:false});pending(draft);r=outcomes_(s,c,draft);
        }else r=stale();
      }
      else if(k==='channels')r=channels_(c,s.mode);
      else if(k.startsWith('ch_')&&c.eligible!==false&&Object.prototype.hasOwnProperty.call(CHANNELS,k.slice(3))){patch(c,{channel:CHANNELS[k.slice(3)]});r=card_(s,c,a,d,false);}
      else if(k==='refresh'){
        if((event.analyticsEnabled===true||s.cfg.campaignIdentity)&&analyticsCampaign_(s,c.version).key!==analyticsCampaign_(s,s.cfg.version).key){r=card_(s,c,a,d,false);r.text+='\nКонтакт относится к другой кампании; версия сохранена.';}
        else{patch(c,{version:s.cfg.version});r=card_(s,c,a,d,false);}
      }
      else if(k==='wa'){
        r=card_(s,c,a,d,false);r.text+='\nВ демо используйте кнопки копирования. Боевой переход будет включён только для проверенных контактов.';
      }else if(k==='more'||k==='less')r=card_(s,c,a,d,k==='more');
      else if(k==='note'){pending({kind:'note',id:c.id,rev:c.rev});r=prompt_('Краткая заметка по клиенту, до 240 символов.');}
      else if(k==='history'){
        const history=s.activities.filter(x=>x.id===c.id).slice(-10).reverse()
          .map(x=>x.day+' · '+ACTION[x.kind]+(x.note?' · '+x.note:''));
        r=inline_(c.name+'\nИстория\n'+(history.join('\n')||'Пока нет касаний.'),[[btn_('К карточке','o:'+c.id+':'+c.rev)]]);
      }else r=action(c,k);
    }else if(event.kind==='callback'&&p[0]==='e'){
      const k=p[2]||'';
      if(Number(p[1])!==s.cfg.version||(!Object.prototype.hasOwnProperty.call(FIELDS,k)&&!(k.startsWith('follow_')&&Object.prototype.hasOwnProperty.call(FOLLOW_CONTEXT,k.slice(7)))))r=stale();
      else if(k==='campaign'&&(event.analyticsEnabled===true||s.cfg.campaignIdentity))r=campaignSettings_(s);
      else{
        const value=SCRIPTS.includes(k)?s.cfg.templates[k]:k.startsWith('follow_')?(s.cfg.templates[k]||FOLLOW_CONTEXT[k.slice(7)]):s.cfg[k];
        pending({kind:'edit',field:k,version:s.cfg.version});
        r=prompt_((FIELDS[k]||CONTEXT_FIELDS[k.slice(7)])+'\nСейчас:\n'+value+'\n\nВведите новое значение.');
      }
    }else if(event.kind==='callback'&&input==='versions'){
      const versions=Object.keys(s.versions).map(Number).sort((a,b)=>b-a).slice(0,8);
      r=inline_('Выберите версию скриптов для новых клиентов.',versions.map(v=>[btn_('Версия '+v,'v:'+s.cfg.version+':'+v)]));
    }else if(event.kind==='callback'&&p[0]==='v'){
      const v=s.versions[Number(p[2])];
      if(Number(p[1])!==s.cfg.version||!v)r=stale();else{change({templates:copy_(v.templates)});r=settings_(s,true);}
    }else if(event.kind==='callback'&&p[0]==='pause'){
      if(Number(p[1])!==s.cfg.version)r=stale();else{change({paused:!s.cfg.paused});r=event.analyticsEnabled===true&&event.compact===true?adminMenu_(true,true,s):settings_(s,false);}
    }else if(input==='spike:ping')r={text:'',markup:null};
    else r=menu_('Выберите действие в меню.');
  }
  return {ops,response:r};
}
function retireScreens_(cfg,chat,keep,known,remove){
  const ids=Array.from(new Set(known.filter(x=>Number.isSafeInteger(x)&&x>0)));
  const failed=[];
  ids.forEach(id=>{
    if(id===keep)return;
    try{remove(cfg,'editMessageReplyMarkup',{chat_id:chat,message_id:id,reply_markup:{inline_keyboard:[]}});}
    catch(_){failed.push(id);}
  });
  return {ids:(keep?[keep]:[]).concat(failed).slice(0,20),ok:failed.length===0};
}
function syncScreen_(cfg,event,response,messageId){
  const props=PropertiesService.getScriptProperties(),key='CRM_SCREEN_'+event.actor;
  const stored=JSON.parse(props.getProperty(key)||'[]');
  const known=Array.isArray(stored)?stored:[];
  if(event.messageId)known.push(event.messageId);
  const keep=response.markup&&response.markup.inline_keyboard&&Number.isSafeInteger(messageId)?messageId:null;
  const result=retireScreens_(cfg,event.chat,keep,known,telegram_);
  if(result.ids.length)props.setProperty(key,JSON.stringify(result.ids));else props.deleteProperty(key);
  return result.ok;
}
// MOB: private-chat enrollment by verified numeric Telegram identity.
function staffPaused_(s,id){return s.staffAvailability?.[id]?.paused===true;}
function staffAvailabilityOp_(s,actor,target,paused,staff,admins,at){
 require_(s.mode==='PILOT'&&admins.includes(actor)&&staff.includes(target)&&(!paused||!admins.includes(target))&&typeof paused==='boolean'&&paused!==staffPaused_(s,target)&&analyticsTime_(at),'Invalid staff availability');
 return {type:'staff_availability_v1',actor,target,paused,at,rev:(s.staffAvailability?.[target]?.rev||0)+1};
}
function staffTransferOps_(s,actor,from,to,staff,admins,now){
 require_(admins.includes(actor)&&staff.includes(to)&&!staffPaused_(s,to)&&(!staff.includes(from)||staffPaused_(s,from))&&from!==to,'Invalid transfer participants');
 return Object.values(s.contacts).filter(c=>c.owner===from&&!c.testArchived&&!['closed','invalid','optout'].includes(c.status)).slice(0,20).map(c=>({type:'staff_transfer_v1',id:c.id,actor,from,to,rev:c.rev+1,at:now}));
}
function staffTransferCommand_(event,cfg){
 const m=event.kind==='message'?/^\/stafftransfer ([1-9]\d{0,15}) ([1-9]\d{0,15})$/.exec(event.input):null;
 if(!m)return false;
 if(!cfg.admins.includes(event.actor))return true;
 const lock=LockService.getScriptLock();if(!lock.tryLock(5000))return true;
 let result='Переназначение не подтверждено.';
 try{
   cfg=config_();const p=PropertiesService.getScriptProperties();
   require_(p.getProperty('CRM_WORK_MAINTENANCE')!=='yes','Maintenance');
   const loaded=loadCRM_(cfg),s=loaded.state,key='u:'+event.id,now=new Date().toISOString();
   if(s.seen.has(key))result='Операция уже выполнена.';
   else{
     const ops=staffTransferOps_(s,event.actor,m[1],m[2],cfg.staff,cfg.admins,now);
     if(!ops.length)result='Нет открытых задач для переназначения.';
     else{
       require_(!journalCapacity_(loaded.history.getLastRow()).full,'Journal full');
       analyticsCheckRow_(s,ops,key,'tg:'+event.actor,null);ops.forEach(op=>apply_(s,op));
       const payload=JSON.stringify({ops});require_(payload.length<45000,'Event too large');
       loaded.history.appendRow([key,now,'tg:'+event.actor,'','staff_transfer',s.cfg.version,payload,'OK']);SpreadsheetApp.flush();
       result='Переназначено задач: '+ops.length+'. Осталось: '+Object.values(s.contacts).filter(c=>c.owner===m[1]&&!c.testArchived&&!['closed','invalid','optout'].includes(c.status)).length+'.';
     }
   }
 }catch(_){}finally{lock.releaseLock();}
 telegram_(cfg,'sendMessage',{chat_id:event.chat,text:result,protect_content:true});return true;
}
function staffDisplayName_(v){
 return typeof v==='string'?v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,80):'';
}
function staffRequests_(p,now){
 const stored=JSON.parse(p.getProperty('CRM_STAFF_REQUESTS')||'{}');
 require_(stored&&typeof stored==='object'&&!Array.isArray(stored),'Invalid requests');
 return Object.fromEntries(Object.entries(stored).filter(([id,r])=>/^[1-9]\d{0,15}$/.test(id)&&r&&Number.isFinite(r.expires)&&r.expires>now).slice(0,25));
}
function staffRequest_(event,cfg){
 const p=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 if(!lock.tryLock(5000))return 'CRM занята. Повторите позже.';
 try{
  const current=config_();if(current.staff.includes(event.actor))return 'Доступ уже открыт. Нажмите /start.';
  if(p.getProperty('CRM_WORK_MAINTENANCE')==='yes')return 'CRM на обслуживании. Повторите позже.';
  const requests=staffRequests_(p,Date.now());
  if(requests[event.actor])return 'Заявка уже ожидает подтверждения.';
  if(Object.keys(requests).length>=25)return 'Очередь заявок заполнена. Обратитесь к администратору.';
  requests[event.actor]={name:staffDisplayName_(event.displayName)||'',username:staffUsername_(event.profile?.username),expires:Date.now()+86400000};
  const raw=JSON.stringify(requests);require_(raw.length<=8000,'Request capacity');p.setProperty('CRM_STAFF_REQUESTS',raw);
  return 'Заявка отправлена. Попросите администратора подтвердить её в разделе «Сотрудники».';
 }finally{lock.releaseLock();}
}
function staffAdminCommand_(event,cfg){
 const input=event.input;
 if(event.kind==='callback'&&input==='staff:request'){
  const msg=staffRequest_(event,cfg);telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:msg,show_alert:true});return true;
 }
 if(staffTransferCommand_(event,cfg))return true;
 if(event.kind==='message'&&!cfg.staff.includes(event.actor)){
   if(!/^\/start(?:\s|$)/.test(input))return false;
   telegram_(cfg,'sendMessage',{chat_id:event.chat,text:'Ваш аккаунт не подключён к CRM. Нажмите «Запросить доступ». После подтверждения снова нажмите /start.',reply_markup:{inline_keyboard:[[btn_('Запросить доступ','staff:request')]]},protect_content:true});
   return true;
 }
 const list=event.kind==='callback'&&(/^(?:admin:staff|staff:list:[0-9]{1,2}|staff:guide|staff:requests)$/.test(input));
 if(list){
   if(!cfg.admins.includes(event.actor)){
     telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:'Недостаточно прав.'});return true;
   }
   const current=config_();if(!current.admins.includes(event.actor))return true;
   const props=PropertiesService.getScriptProperties(),requests=staffRequests_(props,Date.now());
   if(input==='staff:requests'){
    const pending=Object.entries(requests).filter(([id])=>!current.staff.includes(id));
    const rows=pending.map(([id,r])=>[btn_('Подключить · '+staffProfileLabel_(r.name,r.username,id),'staff:prepare:add:'+id)]);
    rows.push([btn_('Назад','admin:staff')]);
    telegram_(current,'answerCallbackQuery',{callback_query_id:event.callback});
    telegram_(current,'sendMessage',{chat_id:event.chat,text:pending.length?'Заявки: '+pending.length+'. Проверьте личность сотрудника перед подтверждением.':'Нет активных заявок.',reply_markup:{inline_keyboard:rows},protect_content:true});return true;
   }
   const page=Math.min(Math.floor((current.staff.length-1)/10),Number(input.split(':')[2])||0);
   const ids=current.staff.slice(page*10,page*10+10);
   const rows=ids.filter(id=>!current.admins.includes(id)).map(id=>[btn_('Отозвать · '+staffName_(props,id),'staff:prepare:remove:'+id)]);
   const nav=[];if(page>0)nav.push(btn_('←','staff:list:'+(page-1)));if((page+1)*10<current.staff.length)nav.push(btn_('→','staff:list:'+(page+1)));
   if(nav.length)rows.push(nav);
   rows.push([btn_('Заявки на доступ','staff:requests'),btn_('Добавить сотрудника','staff:guide')],[btn_('Назад','admin')]);
   const text=input==='staff:guide'?'Попросите сотрудника открыть бота, нажать /start и «Запросить доступ». Затем откройте «Заявки на доступ» и подтвердите знакомого сотрудника.': 'Сотрудники: '+current.staff.length+' · Администраторы: '+current.admins.length+'\n'+ids.map(id=>staffName_(props,id)+' · '+(current.admins.includes(id)?'Администратор':'Сотрудник')).join('\n')+'\nСтраница '+(page+1)+'/'+Math.ceil(current.staff.length/10);
   telegram_(current,'answerCallbackQuery',{callback_query_id:event.callback});
   telegram_(current,'sendMessage',{chat_id:event.chat,text,reply_markup:{inline_keyboard:rows},protect_content:true});return true;
 }
 const prepare=event.kind==='callback'?/^staff:prepare:(add|remove):([1-9]\d{0,15})$/.exec(input):null;
 const match=prepare||(event.kind==='message'?/^\/staff(add|remove) ([1-9]\d{0,15})$/.exec(input):/^staff:(add|remove):([1-9]\d{0,15}):([a-f0-9]{16})$/.exec(input));
 if(!match)return false;
 const action=match[1],target=match[2];
 if(!cfg.admins.includes(event.actor))return true;
 const send=(text,markup)=>telegram_(cfg,'sendMessage',{chat_id:event.chat,text,reply_markup:markup,protect_content:true});
 if(event.kind==='message'||prepare){
   if(prepare)telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback});
   const nonce=Utilities.getUuid().replace(/-/g,'').slice(0,16);
   const p=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
   if(!lock.tryLock(5000)){send('CRM занята. Повторите позже.');return true;}
   try{
     if(!config_().admins.includes(event.actor))return true;
     const request=prepare&&action==='add'?staffRequests_(p,Date.now())[target]:null;
     if(prepare&&action==='add'&&!request){send('Заявка устарела.');return true;}
     p.setProperty('CRM_STAFF_PENDING_'+event.actor,JSON.stringify({action,target,nonce,expires:Date.now()+300000,requestExpires:request?request.expires:null}));
   }finally{lock.releaseLock();}
   send((action==='add'?'Подключить сотрудника ':'Отозвать доступ сотрудника ')+staffProfileLabel_(staffRequests_(PropertiesService.getScriptProperties(),Date.now())[target]?.name||staffName_(PropertiesService.getScriptProperties(),target),'',target)+'?',{inline_keyboard:[[btn_('Подтвердить','staff:'+action+':'+target+':'+nonce)]]});return true;
 }
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(5000)){telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:'CRM занята. Повторите позже.'});return true;}
 let result='Операция отклонена.';
 try{
   cfg=config_();
   if(!cfg.admins.includes(event.actor))return true;
   const p=PropertiesService.getScriptProperties();
   const pendingKey='CRM_STAFF_PENDING_'+event.actor;
   const pending=JSON.parse(p.getProperty(pendingKey)||'null');
   if(!pending||pending.action!==action||pending.target!==target||pending.nonce!==match[3]||pending.expires<Date.now()){
     result='Подтверждение устарело. Повторите команду.';
   }else{
   p.deleteProperty(pendingKey);
   if(pending.requestExpires&&staffRequests_(p,Date.now())[target]?.expires!==pending.requestExpires)result='Заявка устарела.';
   else if(p.getProperty('CRM_WORK_MAINTENANCE')==='yes')result='CRM на обслуживании.';
   else if(cfg.admins.includes(target))result='Администраторов можно менять только через защищённые настройки владельца.';
   else if(!Number.isSafeInteger(Number(target)))result='Некорректный Telegram ID.';
   else {
     const exists=cfg.staff.includes(target);
     if((action==='add')===exists)result=exists?'Сотрудник уже подключён.':'Доступ уже отозван.';
     else {
       staffAccessCommit_(cfg,p,event.actor,target,action,Date.now(),'telegram',String(event.id));
       result=action==='add'?'Сотрудник подключён.':'Доступ отозван. История сохранена; открытые задачи требуют переназначения.';
     }
   }
   }
 }catch(_){result='Изменение не подтверждено. Проверьте список сотрудников перед повтором.';}finally{lock.releaseLock();}
 telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:'Проверка завершена'});
 send(result);return true;
}
function doPost(e){
  let cfg;try{cfg=config_();}catch(_){return ack_();}
  if(e&&e.postData&&/^text\/plain(?:\s*;|$)/i.test(String(e.postData.type||''))&&!e.pathInfo&&!(e.parameters&&e.parameters.key!==undefined))return webCRM_(e,cfg);
  if(!authorizedRequest_(e,cfg.secret)||!e.postData||typeof e.postData.contents!=='string'||
    e.postData.contents.length>65536)return ack_();
  let u;try{u=JSON.parse(e.postData.contents);}catch(_){return ack_();}
  const candidate=u?.callback_query?.from||u?.message?.from;
  if(cfg.staffPendingTarget&&String(candidate?.id)===cfg.staffPendingTarget)return ack_();
  const onboarding=Number.isSafeInteger(candidate?.id)&&candidate.id>0?parseCRM_(u,[String(candidate.id)]):null;
  if(onboarding){onboarding.profile=staffProfile_(candidate);onboarding.displayName=onboarding.profile.name;try{staffRememberChatProfile_(onboarding,cfg);}catch(_){/* Profile metadata must not block CRM. */}}
  if(onboarding)try{if(staffAdminCommand_(onboarding,cfg))return ack_();}catch(_){return ack_();}
  const event=parseCRM_(u,cfg.staff);if(!event)return ack_();
  event.permissionEvidenceEnabled=PropertiesService.getScriptProperties().getProperty('CRM_PERMISSION_EVIDENCE_ENABLED')==='yes';event.compact=chatCompactEnabled_();event.analyticsEnabled=analyticsEnabled_();event.creditEnabled=creditEnabled_();event.reminderPolicy=reminderPolicy_(PropertiesService.getScriptProperties());
  if(event.kind==='message'&&event.input==='/mini')return miniIssue_(cfg,event);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(5000))throw new Error('CRM busy');
  let history,row,response;
  try{
    cfg=config_();if(!authorizedRequest_(e,cfg.secret)||!cfg.staff.includes(event.actor)||cfg.staffPendingTarget===event.actor)return ack_();
    const loaded=loadCRM_(cfg),s=loaded.state;history=loaded.history;
    if(staffPaused_(s,event.actor)){
      const msg='Ваш рабочий доступ временно на паузе. История сохранена. Для возобновления обратитесь к администратору.';
      try{if(event.kind==='callback')telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:msg,show_alert:true});else telegram_(cfg,'sendMessage',{chat_id:event.chat,text:msg,reply_markup:{inline_keyboard:[[chatOpen_()]]},protect_content:true});}catch(_){}return ack_();
    }
    if(cfg.mode==='PILOT'&&(PropertiesService.getScriptProperties().getProperty('CRM_WORK_MAINTENANCE')==='yes'||legacySeedHoldCandidates_(s).length)){
      if(event.kind==='callback')try{telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:'CRM на обслуживании. Запись остановлена.',show_alert:true});}catch(_){}
      else try{telegram_(cfg,'sendMessage',{chat_id:event.chat,text:'CRM на обслуживании. Запись остановлена.',protect_content:true});}catch(_){}return ack_();
    }
    const id='u:'+event.id;
    if(s.seen.has(id)||rows_(loaded.spike,4).some(r=>String(r[0])===String(event.id)))return ack_();
    if(journalCapacity_(history.getLastRow()).full){
      if(event.kind==='callback')try{telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:'Журнал заполнен. Обратитесь к администратору.',show_alert:true});}catch(_){}
      else try{telegram_(cfg,'sendMessage',{chat_id:event.chat,text:'Журнал заполнен. Новые действия остановлены; обратитесь к администратору.',protect_content:true});}catch(_){}
      return ack_();
    }
    const now=new Date().toISOString(),plan=plan_(s,event,now,cfg.staff,cfg.admins);
    response=plan.response;
    const activity=plan.ops.find(x=>x.type==='activity'),change=plan.ops.find(x=>x.type==='contact');
    const kind=activity?activity.record.kind:change?'claim':plan.ops.some(x=>x.type==='config')?'config':'view';
    const contact=activity?activity.record.id:change?change.id:'';
    analyticsCheckRow_(s,plan.ops,id,'tg:'+event.actor,null);
    const payload=JSON.stringify({ops:plan.ops});
    require_(payload.length<45000,'Event too large');
    history.appendRow([id,now,'tg:'+event.actor,contact,kind,s.cfg.version,payload,'RECEIVED']);
    SpreadsheetApp.flush();row=history.getLastRow();
  }finally{lock.releaseLock();}
  let delivered=true;
  if(event.kind==='callback'){
    try{telegram_(cfg,'answerCallbackQuery',{callback_query_id:event.callback,text:response.callbackNotice||undefined});}catch(_){delivered=false;}
  }
  if(response.text){
    try{
      let messageId=null;
      if(response.resetKeyboard){
        telegram_(cfg,'sendMessage',{chat_id:event.chat,text:'Обновляем меню.',
          reply_markup:{remove_keyboard:true},protect_content:true});
      }
      const payload={chat_id:event.chat,text:response.text.slice(0,4000),
        reply_markup:response.markup||undefined};
      if(response.cardName&&response.text.length<=3000){payload.text=cardFormat_(response.text,response.cardName);payload.parse_mode='HTML';}
      if(event.kind==='callback'&&event.messageId&&response.markup&&response.markup.inline_keyboard){
        // Callback screens replace the current bot message. If editing is rejected,
        // show the committed result as a new message; the mutation is never repeated.
        try{telegram_(cfg,'editMessageText',Object.assign({},payload,{message_id:event.messageId}));messageId=event.messageId;}
        catch(_){const sent=telegram_(cfg,'sendMessage',Object.assign({},payload,{protect_content:true}));messageId=sent&&sent.message_id;}
      }else {const sent=telegram_(cfg,'sendMessage',Object.assign({},payload,{protect_content:true}));messageId=sent&&sent.message_id;}
      if(!syncScreen_(cfg,event,response,messageId))delivered=false;
    }catch(_){delivered=false;}
  }
  history.getRange(row,8).setValue(delivered?'OK':'SEND_FAILED');SpreadsheetApp.flush();
  return ack_();
}
function importPreview_(rows){
  require_(Array.isArray(rows)&&rows.length>=1,'Missing export');
  const required=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных'];
  const header=rows[0].map(str_);
  const ix=required.map(k=>header.indexOf(k));
  require_(ix.every((i,j)=>i>=0&&header.lastIndexOf(required[j])===i),'Invalid export headers');
  const groups=Object.create(null),summary={rows:0,invalid:0,deniedRows:0,duplicates:0,eligible:0,blockedNumbers:0};
  rows.slice(1).forEach(r=>{
    if(!r.some(v=>str_(v)))return;
    summary.rows++;
    const raw=str_(r[ix[3]]),phone=digits_(raw),valid=/^[+\d\s().-]+$/.test(raw)&&/^[1-9]\d{7,14}$/.test(phone);
    const yes=v=>str_(v).toLowerCase()==='да';
    const allowed=yes(r[ix[4]])&&yes(r[ix[5]]);
    if(!allowed)summary.deniedRows++;
    if(!valid){summary.invalid++;return;}
    const name=[r[ix[1]],r[ix[0]],r[ix[2]]].map(str_).filter(Boolean).join(' ');
    const entry=groups[phone];
    if(entry){summary.duplicates++;entry.ok=entry.ok&&allowed&&!!name&&name===entry.name;}
    else groups[phone]={ok:allowed&&!!name,name};
  });
  Object.values(groups).forEach(g=>{if(g.ok)summary.eligible++;else summary.blockedNumbers++;});
  return summary;
}
function inspectClientImport(){
  const p=PropertiesService.getScriptProperties(),id=p.getProperty('CRM_IMPORT_SOURCE_ID');
  require_(!!id&&id!==config_().sheetId,'Set separate CRM_IMPORT_SOURCE_ID');
  const book=SpreadsheetApp.openById(id),sheet=book.getSheetByName(p.getProperty('CRM_IMPORT_SOURCE_TAB')||'Sheet1');
  require_(!!sheet&&sheet.getLastRow()<=20000,'Source sheet unavailable or too large');
  const summary=importPreview_(sheet.getDataRange().getDisplayValues());
  console.log(JSON.stringify(summary));return summary;
}

// Editor-only. No doGet or public RPC. Prepare a NEW private workbook, never overwrite a journal.
function pilotSource_(rows,options={}){
 require_(Array.isArray(rows)&&rows.length>=1,'Missing source');
 const required=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных'],header=rows[0].map(str_),ix=required.map(k=>header.indexOf(k));
 require_(ix.every((i,j)=>i>=0&&header.lastIndexOf(required[j])===i),'Invalid source headers');
 const ranked=typeof options.visitHeader==='string'&&options.visitHeader.length>0,visitIndex=ranked?header.indexOf(options.visitHeader):-1;
 const catalogOnly=options.catalogOnly===true;require_(!catalogOnly||ranked&&options.strict===true,'Catalog-only requires strict ranked source');
 if(ranked)require_(followDay_(options.today)&&visitIndex>=0&&header.lastIndexOf(options.visitHeader)===visitIndex&&!required.includes(options.visitHeader),'Invalid last-visit source column');
 const groups=Object.create(null),malformed=new Set(),summary={rows:0,invalid:0,deniedRows:0,duplicates:0,blockedNumbers:0,eligible:0,...(ranked?{invalidVisitRows:0,unknownVisitEligible:0,knownVisitEligible:0}:{})};
 for(const r of rows.slice(1)){
  if(!r.some(v=>str_(v)))continue;summary.rows++;
  const raw=str_(r[ix[3]]),phone=digits_(raw),first=str_(r[ix[0]]),name=[r[ix[1]],r[ix[0]],r[ix[2]]].map(str_).filter(Boolean).join(' ');
  const allowed=str_(r[ix[4]]).toLowerCase()==='да'&&str_(r[ix[5]]).toLowerCase()==='да';if(!allowed)summary.deniedRows++;
  if(!/^[+\d\s().-]+$/.test(raw)||!/^[1-9]\d{7,14}$/.test(phone)){summary.invalid++;if(options.strict&&/^[1-9]\d{7,14}$/.test(phone))malformed.add(phone);continue;}
  const lastVisitDay=ranked?visitDay_(r[visitIndex],options.today):undefined;if(ranked&&lastVisitDay===null)summary.invalidVisitRows++;
  const ok=(allowed||catalogOnly)&&lastVisitDay!==null&&pilotNameValid_(first,80)&&pilotNameValid_(name)&&[str_(r[ix[1]]),str_(r[ix[2]])].every(v=>!v||pilotNameValid_(v,80));
  const g=groups[phone];if(g){summary.duplicates++;g.ok=g.ok&&ok&&g.name===name&&g.first===first;if(ranked&&lastVisitDay&&(lastVisitDay>(g.lastVisitDay||'')))g.lastVisitDay=lastVisitDay;}else groups[phone]={ok,name,first,phone,...(ranked?{lastVisitDay:lastVisitDay||''}:{})};
 }
 const candidates=Object.values(groups).filter(g=>g.ok&&!malformed.has(g.phone)),eligible=catalogOnly?[]:candidates;summary.eligible=eligible.length;summary.blockedNumbers=new Set([...Object.keys(groups).filter(k=>!groups[k].ok),...malformed]).size;
 if(ranked){candidates.sort((a,b)=>visitCompare_(a,b)||a.phone.localeCompare(b.phone));summary.knownVisitEligible=eligible.filter(x=>x.lastVisitDay).length;summary.unknownVisitEligible=eligible.length-summary.knownVisitEligible;}
 if(catalogOnly){summary.catalogOnly=candidates.length;summary.knownVisitCatalogOnly=candidates.filter(c=>c.lastVisitDay).length;summary.unknownVisitCatalogOnly=candidates.length-summary.knownVisitCatalogOnly;}
 return {summary,eligible,ranked,...(catalogOnly?{catalogCandidates:candidates,catalogOnly:true}:{}),...(options.strict?{blockedPhones:[...new Set([...Object.keys(groups).filter(k=>!groups[k].ok),...malformed])]}:{})};
}
// r7.4 existing-workbook extension: editor-only; no fresh workbook, no history rewrite.
// Source remains read-only. Only Clients A:K may change, with stable IDs and exact old A:J.
function pilotExtendPlan_(rows,x,state,limit,today,skipCatalogConflicts=false){
 require_(!skipCatalogConflicts||x.catalogOnly===true,'Identity conflict skip only for catalog-only mode');
 require_(x.ranked&&Array.isArray(x.blockedPhones)&&followDay_(today)&&Number.isSafeInteger(limit)&&limit>=1&&limit<=PILOT_INITIAL_LIMIT_,'Ranked extension requires explicit limit and source mapping');
 require_(Array.isArray(rows)&&rows.length>1&&rows.length<=PILOT_INITIAL_LIMIT_+1&&rows.every(r=>Array.isArray(r)&&r.length===11),'Invalid existing seed dimensions');
 require_(rows[0].slice(0,10).join('|')===PILOT_CLIENT_HEADER_.join('|')&&['','last_visit_day'].includes(rows[0][10]),'Invalid existing seed header');
 require_(rows[0][10]!==''||rows.slice(1).every(r=>r[10]===''),'Unmapped existing visit column');
 require_(state.mode==='PILOT'&&Object.keys(state.contacts).length===rows.length-1,'Existing seed/state mismatch');

 const candidates=x.catalogOnly?x.catalogCandidates:x.eligible;
 const out=[PILOT_CLIENT_HEADER_V2_.slice()],byPhone=new Map(),blocked=new Set(x.blockedPhones),source=new Map(candidates.map(c=>[c.phone,c]));
 const summary={existing:rows.length-1,sourceRows:x.summary.rows,sourceEligible:x.summary.eligible,sourceDeniedRows:x.summary.deniedRows,sourceInvalidRows:x.summary.invalid,sourceDuplicates:x.summary.duplicates,sourceBlockedNumbers:x.summary.blockedNumbers,sourceUnknownVisit:x.summary.unknownVisitEligible,matched:0,datesUpdated:0,added:0,excludedExisting:0,blockedExisting:0,identityConflicts:0,invalidVisitRows:x.summary.invalidVisitRows,headerUpgrade:rows[0][10]==='',remainingNew:0};
 if(x.catalogOnly)Object.assign(summary,{importMode:'catalog_only',sourceCatalogOnly:x.summary.catalogOnly,sourceUnknownVisit:x.summary.unknownVisitCatalogOnly,addedCatalogOnly:0,skippedIdentityConflicts:0});
 let maxId=0;
 for(const row of rows.slice(1)){
  const id=str_(row[0]),c=state.contacts[id],profile=pilotProfile_(row),phone=digits_(profile.phone);
  const identity=state.profileSeed?.[id]||c;
  require_(c&&identity&&/^pilot-\d{6}$/.test(id)&&!byPhone.has(phone)&&identity.phone===profile.phone&&identity.fullName===profile.fullName&&identity.firstName===profile.firstName,'Existing seed identity conflict');
  require_(row.every(v=>typeof v==='string'||typeof v==='number')&&row.every(v=>typeof v!=='string'||!v.startsWith('=')),'Unsafe existing seed value');
  require_(visitDay_(row[10],today)!==null&&str_(row[10])===visitDay_(row[10],today),'Invalid existing visit date');
  byPhone.set(phone,id);maxId=Math.max(maxId,Number(id.slice(6)));
  const next=row.slice(),match=source.get(phone);
  if(['optout','invalid'].includes(c.status)){summary.excludedExisting++;}
  else if(blocked.has(phone)){summary.blockedExisting++;}
  else if(match){
   summary.matched++;
   const amended=!!state.profileChanges?.[id];
   if(!(match.name===profile.fullName&&match.first===profile.firstName||amended&&match.name===c.fullName&&match.first===c.firstName)){summary.identityConflicts++;if(skipCatalogConflicts)summary.skippedIdentityConflicts++;}
   else if(!amended&&match.lastVisitDay>row[10]){next[10]=match.lastVisitDay;summary.datesUpdated++;}
  }
  out.push(next);
 }
 // Reserve every edited phone (original/current/secondary) before extending the immutable seed.
 // Do not guess whether a historical number now belongs to a different person.
 const reserved=new Map();
 for(const c of Object.values(state.contacts))for(const k of [...crmProfileIdentities_(crmProfile_(c)),...(state.profileReserved?.[c.id]||[])])if(k.startsWith('phone:')){
   const n=k.slice(6);require_(!reserved.has(n)||reserved.get(n)===c.id,'Ambiguous historical phone reservation');reserved.set(n,c.id);
 }
 for(const [n,id] of reserved)if(!byPhone.has(n)&&blocked.has(n)&&!['optout','invalid'].includes(state.contacts[id].status))summary.blockedExisting++;
 const reservedMatches=candidates.filter(c=>!byPhone.has(c.phone)&&reserved.has(c.phone));
 if(reservedMatches.length){summary.reservedPhoneMatches=reservedMatches.length;for(const m of reservedMatches){const c=state.contacts[reserved.get(m.phone)],seed=state.profileSeed?.[c.id]||c;if(!(m.name===c.fullName&&m.first===c.firstName||m.name===seed.fullName&&m.first===seed.firstName)){summary.identityConflicts++;if(skipCatalogConflicts)summary.skippedIdentityConflicts++;}}}
 const fresh=candidates.filter(c=>!byPhone.has(c.phone)&&!reserved.has(c.phone));
 const count=Math.min(limit,fresh.length,PILOT_INITIAL_LIMIT_-summary.existing);
 require_(maxId+count<=999999,'Client ID range exhausted');
 for(const c of fresh.slice(0,count)){
  out.push(['pilot-'+String(++maxId).padStart(6,'0'),c.name,c.phone,'new','',0,'',c.first,x.catalogOnly?'unknown':'да',x.catalogOnly?'unknown':'да',c.lastVisitDay]);
 }
 summary.added=count;if(x.catalogOnly)summary.addedCatalogOnly=count;summary.remainingNew=fresh.length-count;
 summary.total=summary.existing+count;
 // No valid candidates in the explicitly selected mode means no mutation, even a header-only change.
 summary.ready=candidates.length>0&&summary.invalidVisitRows===0&&summary.blockedExisting===0&&summary.identityConflicts===(summary.skippedIdentityConflicts||0)&&!(fresh.length&&count===0);
 if(candidates.length===0){summary.headerUpgrade=false;summary.changed=false;return {rows:rows.map(r=>r.slice()),summary};}
 summary.changed=summary.headerUpgrade||summary.datesUpdated>0||count>0;
 return {rows:out,summary};
}
function pilotExtendRead_(cfg,p,syncMeta=null){
 require_(cfg.mode==='PILOT','Existing extension requires the current PILOT workbook');
 const book=SpreadsheetApp.openById(cfg.sheetId),client=book.getSheetByName('Клиенты');
 require_(client&&client.getLastColumn()<=11&&client.getMaxColumns()>=11&&client.getLastRow()>=2&&client.getLastRow()<=PILOT_INITIAL_LIMIT_+1,'Unexpected client sheet dimensions');
 const range=client.getRange(1,1,client.getLastRow(),11);
 require_(range.getFormulas().every(r=>r.every(v=>v==='')),'Client seed formulas are not allowed');
 const rows=range.getValues(),protectedDigest=pilotExtendProtectedDigest_(book),loaded=loadCRM_(cfg);
 const sourceId=p.getProperty('CRM_IMPORT_SOURCE_ID')||cfg.sheetId,tabName=str_(p.getProperty('CRM_IMPORT_SOURCE_TAB')),visitHeader=str_(p.getProperty('CRM_IMPORT_LAST_VISIT_HEADER'));
 require_(sourceId!==p.getProperty('CRM_DEMO_SHEET_ID')&&tabName&&visitHeader,'Set explicit private source tab and visit column');
 // An explicitly mapped source can be an existing non-operational tab of the SAME workbook.
 if(sourceId===cfg.sheetId)require_(!['Клиенты','Настройки','Скрипты','История',LOG_SHEET,'Справочники','Меню','Доступ сотрудников'].includes(tabName),'Use a dedicated non-operational import source tab');
 const tab=SpreadsheetApp.openById(sourceId).getSheetByName(tabName);
 require_(tab&&tab.getLastRow()<=20000&&tab.getLastColumn()<=100,'Source unavailable or too large');
 const raw=tab.getDataRange().getDisplayValues(),today=day_(new Date().toISOString());
 const limit=Number(p.getProperty('CRM_PILOT_IMPORT_LIMIT'));
 const importMode=p.getProperty('CRM_PILOT_IMPORT_MODE')||'authorized';require_(['authorized','catalog_only'].includes(importMode),'Invalid import mode');
 const skipCatalogConflicts=p.getProperty('CRM_PILOT_CATALOG_SKIP_CONFLICTS')==='yes';
 const x=pilotSource_(raw,{visitHeader,today,strict:true,catalogOnly:importMode==='catalog_only'}),plan=pilotExtendPlan_(rows,x,loaded.state,limit,today,skipCatalogConflicts);
 if(plan.summary.ready)pilotExtendStateCheck_(loaded.state,loadCRM_(cfg,plan.rows.slice(1)).state,plan.rows);
 require_(pilotExtendProtectedDigest_(book)===protectedDigest,'Protected sheets changed during preview');
 const digest=webDigest_({type:'existing-pilot-extension-v1',...(syncMeta?{syncMeta}:{}),importMode,skipCatalogConflicts,target:cfg.sheetId,sourceId,tabName,visitHeader,limit,today,raw,rows,protectedDigest});
 return {book,client,rows,loaded,plan,protectedDigest,digest,sourceTab:tab,sourceDigest:webDigest_(raw),importMode,skipCatalogConflicts};
}
function pilotExtendProtectedDigest_(book){
 const names=['Настройки','Скрипты','История',LOG_SHEET,'Справочники','Меню','Доступ сотрудников'];
 return webDigest_(names.map((n,i)=>{const sh=book.getSheetByName(n);if(i>=4&&!sh)return [n,null];require_(sh,'Missing protected CRM sheet');const range=sh.getDataRange();return [n,range.getValues(),range.getFormulas()];}));
}
function pilotExtendStateCheck_(before,after,rows){
 const oldKeys=Object.keys(before.contacts),nextKeys=Object.keys(after.contacts);
 require_(nextKeys.length===rows.length-1&&oldKeys.every(id=>after.contacts[id]),'Client count/identity readback failed');
 const strip=c=>{const x=Object.assign({},c);delete x.lastVisitDay;return x;};
 require_(oldKeys.every(id=>JSON.stringify(strip(before.contacts[id]))===JSON.stringify(strip(after.contacts[id]))),'Existing client state changed');
 require_(rows.slice(1).every(r=>after.contacts[r[0]]?.lastVisitDay===(before.profileChanges?.[r[0]]?before.contacts[r[0]].lastVisitDay:r[10])),'Visit date readback failed');
 const rest=s=>{const x=Object.assign({},s,{seen:[...s.seen]});delete x.contacts;return x;};
 require_(JSON.stringify(rest(before))===JSON.stringify(rest(after)),'Existing journal projection changed');
}
// DATA-02: editor-only permission reconciliation, read-only by construction.
// Neither a phone match nor a positive source flag is authorization.
function permissionPhone_(v){
 const raw=String(v??'').trim();if(!/^[+\d\s().-]+$/.test(raw))return '';
 let n=raw.replace(/\D/g,'');if(n.length===11&&n[0]==='8'&&!raw.startsWith('+'))n='7'+n.slice(1);
 return /^[1-9]\d{7,14}$/.test(n)?n:'';
}
function permissionIdentity_(v){return String(v??'').normalize('NFC').trim().toLowerCase().replace(/\s+/g,' ');}
function permissionFlag_(v){const x=permissionIdentity_(v);return ['да','true','yes'].includes(x)?'positive':['нет','false','no'].includes(x)?'negative':'unknown';}
function permissionSource_(rows,kind){
 require_(Array.isArray(rows)&&rows.length>=1&&['export','tracker'].includes(kind),'Invalid permission source');
 const header=rows[0].map(v=>String(v??'').trim());
 const col=k=>{const i=header.indexOf(k);require_(i>=0&&header.lastIndexOf(k)===i,'Missing/duplicate permission column');return i;};
 const phone=col('Телефон'),first=col('Имя'),last=col('Фамилия'),middle=col(kind==='export'?'Отчество':'Отчевство');
 const contact=col(kind==='export'?'Согласен на получение рассылок':'Согласие на рассылку');
 const personal=kind==='export'?col('Согласен на обработку персональных данных'):-1;
 const date=kind==='tracker'?col('Дата согласия'):-1,method=kind==='tracker'?col('Как получено'):-1;
 const groups=new Map(),stats={rows:0,invalidPhone:0,duplicates:0,positive:0,negative:0,unknown:0,withEvidenceFields:0};
 for(const row of rows.slice(1)){
  if(!row.some(v=>String(v??'').trim()))continue;stats.rows++;
  const n=permissionPhone_(row[phone]);if(!n){stats.invalidPhone++;continue;}
  const entry={kind,identity:permissionIdentity_([row[last],row[first],row[middle]].map(v=>String(v??'').trim()).filter(Boolean).join(' ')),contact:permissionFlag_(row[contact]),personal:personal<0?'unknown':permissionFlag_(row[personal]),date:date<0?'':String(row[date]??'').trim(),method:method<0?'':String(row[method]??'').trim()};
  stats[entry.contact]++;if(entry.date&&entry.method)stats.withEvidenceFields++;
  if(groups.has(n))stats.duplicates++;else groups.set(n,[]);groups.get(n).push(entry);
 }
 return {groups,stats};
}
function permissionPreview_(seed,sources){
 require_(Array.isArray(seed)&&seed.length>0&&Array.isArray(sources)&&sources.length>0,'Missing reconciliation inputs');
 const header=seed[0].map(v=>String(v??'').trim());
 const col=k=>{const i=header.indexOf(k);require_(i>=0&&header.lastIndexOf(k)===i,'Invalid CRM seed header');return i;};
 const id=col('id'),phone=col('phone'),name=col('name'),contact=col('contact_allowed'),personal=col('personal_data_allowed');
 const groups=new Map(),ids=new Set(),parsed=sources.map(x=>permissionSource_(x.rows,x.kind));
 const counts={clients:0,invalidPhone:0,duplicatePhone:0,unmatched:0,identityConflict:0,sourceConflict:0,negativeEvidence:0,positiveNeedsReview:0,unknownEvidence:0,seedPositive:0,seedPositiveNeedsReview:0,automaticallyApproved:0};
 for(const row of seed.slice(1)){
  if(!row.some(v=>String(v??'').trim()))continue;
  const key=String(row[id]??'').trim();require_(key&&!ids.has(key),'Invalid CRM identity');ids.add(key);counts.clients++;
  const n=permissionPhone_(row[phone]),positive=permissionFlag_(row[contact])==='positive'&&permissionFlag_(row[personal])==='positive';
  if(positive)counts.seedPositive++;
  if(!n){counts.invalidPhone++;if(positive)counts.seedPositiveNeedsReview++;continue;}
  if(!groups.has(n))groups.set(n,[]);groups.get(n).push({identity:permissionIdentity_(row[name]),positive});
 }
 const matched=parsed.map(()=>new Set());
 for(const [n,clients] of groups){
  const found=[];parsed.forEach((source,i)=>{const a=source.groups.get(n);if(a){matched[i].add(n);found.push(...a);}});
  if(clients.length!==1){counts.duplicatePhone+=clients.length;counts.seedPositiveNeedsReview+=clients.filter(c=>c.positive).length;continue;}
  const c=clients[0];if(c.positive)counts.seedPositiveNeedsReview++;
  if(!found.length){counts.unmatched++;continue;}
  if(!c.identity||found.some(x=>!x.identity||x.identity!==c.identity)){counts.identityConflict++;continue;}
  const positive=found.some(x=>x.contact==='positive'),negative=found.some(x=>x.contact==='negative'||x.personal==='negative');
  if(positive&&negative){counts.sourceConflict++;continue;}
  if(negative){counts.negativeEvidence++;continue;}
  if(positive){counts.positiveNeedsReview++;continue;}
  counts.unknownEvidence++;
 }
 return {schema:1,readOnly:true,readyToApply:false,counts,sources:parsed.map((x,i)=>({kind:sources[i].kind,...x.stats,uniquePhones:x.groups.size,matchedPhones:matched[i].size,unmatchedPhones:x.groups.size-matched[i].size}))};
}
// No apply counterpart. Only aggregate counts/digest are returned or logged.
function previewCRMPermissionReconciliation(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const cfg=config_(),p=PropertiesService.getScriptProperties();require_(cfg.mode==='PILOT','PILOT required');
  const raw=p.getProperty('CRM_PERMISSION_SOURCES_JSON');require_(raw&&raw.length<=8000,'Set explicit permission sources');
  const specs=JSON.parse(raw);require_(Array.isArray(specs)&&specs.length>=1&&specs.length<=5,'Invalid source list');
  const seen=new Set(),sources=specs.map(x=>{
   require_(x&&Object.keys(x).sort().join(',')==='id,kind,tab'&&typeof x.id==='string'&&typeof x.tab==='string'&&x.tab&&['export','tracker'].includes(x.kind)&&x.id!==cfg.sheetId&&x.id!==p.getProperty('CRM_DEMO_SHEET_ID'),'Invalid permission source mapping');
   const key=x.id+'\n'+x.tab;require_(!seen.has(key),'Duplicate source mapping');seen.add(key);
   const sh=SpreadsheetApp.openById(x.id).getSheetByName(x.tab);
   require_(sh&&sh.getLastRow()>=1&&sh.getLastRow()<=20000&&sh.getLastColumn()<=100,'Permission source unavailable or too large');
   return {kind:x.kind,rows:sh.getDataRange().getDisplayValues()};
  });
  const book=SpreadsheetApp.openById(cfg.sheetId),sh=book.getSheetByName('Клиенты');
  require_(sh&&sh.getLastRow()>=2&&sh.getLastRow()<=PILOT_INITIAL_LIMIT_+1&&sh.getLastColumn()<=11,'Invalid CRM seed dimensions');
  const seed=sh.getRange(1,1,sh.getLastRow(),11).getDisplayValues();
  const result=permissionPreview_(seed,sources);
  result.digest=webDigest_({type:'permission-preview-v1',target:cfg.sheetId,specs,seed,sources});
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}

function previewCRMExistingPilotImport(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{const p=PropertiesService.getScriptProperties(),cfg=config_();const x=pilotExtendRead_(cfg,p);
  const result={...x.plan.summary,digest:x.digest};console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
// Explicit editor-only apply. Operator must pause staff activity and direct sheet edits,
// confirm version history/recovery, and approve a fresh preview. No automatic retries of writes.
function applyCRMExistingPilotImport(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const p=PropertiesService.getScriptProperties(),cfg=config_(),x=pilotExtendRead_(cfg,p);
  return pilotExtendApplyLocked_(cfg,p,x);
 }finally{lock.releaseLock();}
}
function pilotExtendApplyLocked_(cfg,p,x){
  require_(p.getProperty('CRM_WORK_MAINTENANCE')==='yes','Approve exact preview: CRM maintenance required');
  require_(x.plan.summary.ready,'Resolve import conflicts before applying');
  if(!x.plan.summary.changed){const result={...x.plan.summary,applied:false,noop:true};console.log(JSON.stringify(result));return result;}
  require_(p.getProperty('CRM_PILOT_EXTEND_APPROVED_DIGEST')===x.digest&&p.getProperty('CRM_PILOT_EXTEND_MAINTENANCE')==='yes','Approve exact preview and maintenance window');
  if(x.importMode==='catalog_only')require_(p.getProperty('CRM_PILOT_STORAGE_CONFIRMED')==='yes','Confirm authorized internal storage separately');
  assertTestBot_(cfg);
  const unchanged=x.client.getRange(1,1,x.rows.length,11);
  require_(x.client.getLastRow()===x.rows.length&&x.client.getLastColumn()<=11&&unchanged.getFormulas().every(r=>r.every(v=>v===''))&&JSON.stringify(unchanged.getValues())===JSON.stringify(x.rows)&&pilotExtendProtectedDigest_(x.book)===x.protectedDigest,'Workbook changed after preview; refresh and approve again');
  require_(x.sourceTab.getLastRow()<=20000&&x.sourceTab.getLastColumn()<=100&&webDigest_(x.sourceTab.getDataRange().getDisplayValues())===x.sourceDigest,'Import source changed after preview; refresh and approve again');
  // Consume the approval before any write. Uncertain results require a fresh read-only preview.
  p.deleteProperty('CRM_PILOT_EXTEND_APPROVED_DIGEST');p.deleteProperty('CRM_PILOT_EXTEND_MAINTENANCE');
  if(x.importMode==='catalog_only'){p.deleteProperty('CRM_PILOT_STORAGE_CONFIRMED');if(x.skipCatalogConflicts)p.deleteProperty('CRM_PILOT_CATALOG_SKIP_CONFLICTS');}
  const sh=x.client,rows=x.plan.rows,extra=rows.length-sh.getMaxRows();
  if(extra>0)sh.insertRowsAfter(sh.getMaxRows(),extra);
  sh.getRange(1,11,rows.length,1).setNumberFormat('@');
  if(rows.length>x.rows.length)sh.getRange(x.rows.length+1,1,rows.length-x.rows.length,11).setNumberFormat('@');
  // One rectangular value write; old A:J values are copied unchanged. Do not clear, sort or rewrite history.
  sh.getRange(1,1,rows.length,11).setValues(rows);SpreadsheetApp.flush();
  require_(sh.getLastRow()===rows.length&&JSON.stringify(sh.getRange(1,1,rows.length,11).getValues())===JSON.stringify(rows),'Client seed readback failed; stop and inspect version history');
  require_(pilotExtendProtectedDigest_(x.book)===x.protectedDigest,'Protected sheets changed; stop and reconcile');
  pilotExtendStateCheck_(x.loaded.state,loadCRM_(cfg).state,rows);
  const result={...x.plan.summary,applied:true};console.log(JSON.stringify(result));return result;
}
// SYNC-01: manually exported, private, explicitly mapped source; no automated outreach or API token.
function visitSyncMeta_(p,cfg,today){
 const sourceId=p.getProperty('CRM_IMPORT_SOURCE_ID'),tab=str_(p.getProperty('CRM_IMPORT_SOURCE_TAB')),visitHeader=str_(p.getProperty('CRM_IMPORT_LAST_VISIT_HEADER')),exportedDay=str_(p.getProperty('CRM_SYNC_SOURCE_EXPORTED_DAY'));
 require_(cfg.mode==='PILOT'&&sourceId&&sourceId!==cfg.sheetId&&sourceId!==p.getProperty('CRM_DEMO_SHEET_ID')&&tab&&visitHeader,'Set distinct private export source and explicit columns');
 require_(followDay_(today)&&followDay_(exportedDay)&&exportedDay<=today&&(Date.parse(today)-Date.parse(exportedDay))/86400000<=7,'Export day missing, future or older than 7 days');
 require_(p.getProperty('CRM_PILOT_IMPORT_MODE')==='catalog_only','Sync must be catalog_only');
 return {schema:1,sourceId,tab,visitHeader,exportedDay};
}
function visitSyncRead_(cfg,p){
 const meta=visitSyncMeta_(p,cfg,day_(new Date().toISOString()));
 const x=pilotExtendRead_(cfg,p,meta);
 require_(x.importMode==='catalog_only','Unexpected sync mode');
 require_(x.plan.rows.slice(x.rows.length).every(r=>r[8]==='unknown'&&r[9]==='unknown'),'Sync cannot grant new permissions');
 return x;
}
function previewCRMVisitSync(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const p=PropertiesService.getScriptProperties(),cfg=config_(),x=visitSyncRead_(cfg,p);
  const result={schema:1,readOnly:true,sourceFreshness:'operator_attested',...x.plan.summary,digest:x.digest,automaticallyApproved:0};
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function applyCRMVisitSync(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const p=PropertiesService.getScriptProperties(),cfg=config_();
  require_(p.getProperty('CRM_WORK_MAINTENANCE')==='yes','CRM maintenance required');
  require_(!p.getProperty('CRM_STAFF_ACCESS_PENDING'),'Resolve pending staff access first');
  const x=visitSyncRead_(cfg,p);
  if(!x.plan.summary.changed)return pilotExtendApplyLocked_(cfg,p,x);
  // An exact fresh backup must agree with the live journal and protected seed before any write.
  const backupId=p.getProperty('CRM_RECOVERY_COPY_ID');
  require_(backupId&&backupId!==cfg.sheetId&&backupId!==p.getProperty('CRM_DEMO_SHEET_ID')&&backupId!==p.getProperty('CRM_IMPORT_SOURCE_ID'),'Set distinct private recovery copy');
  const b=SpreadsheetApp.openById(backupId);
  require_(recoveryStateFingerprint_(x.loaded.state)===recoveryStateFingerprint_(loadCRM_({...cfg,sheetId:backupId}).state)&&
    pilotExtendProtectedDigest_(b)===x.protectedDigest&&
    recoverySheetFingerprint_(b,'Клиенты')===recoverySheetFingerprint_(x.book,'Клиенты'),'Recovery copy differs from current CRM');
  return pilotExtendApplyLocked_(cfg,p,x);
 }finally{lock.releaseLock();}
}

function pilotSourceRead_(){
 const p=PropertiesService.getScriptProperties(),source=p.getProperty('CRM_IMPORT_SOURCE_ID'),target=p.getProperty('CRM_PILOT_SHEET_ID'),demo=p.getProperty('CRM_DEMO_SHEET_ID');
 require_(source&&target&&demo&&new Set([source,target,demo]).size===3,'Set distinct source, pilot and demo workbooks');
 const tab=SpreadsheetApp.openById(source).getSheetByName(p.getProperty('CRM_IMPORT_SOURCE_TAB')||'Sheet1');
 require_(tab&&tab.getLastRow()<=20000&&tab.getLastColumn()<=100,'Source unavailable or too large');
 const rows=tab.getDataRange().getDisplayValues(),visitHeader=str_(p.getProperty('CRM_IMPORT_LAST_VISIT_HEADER')),today=day_(new Date().toISOString());
 const x=pilotSource_(rows,{visitHeader,today});if(x.ranked)x.summary.digest=webDigest_({source,target,tab:tab.getName(),visitHeader,rows});return x;
}
function previewCRMPilotImport(){
 const x=pilotSourceRead_();console.log(JSON.stringify(x.summary));return x.summary;
}
// A fresh PILOT has no client history. Carry only the last accepted dictionary
// and menu, rebased against the default seed; never read editable DEMO drafts.
function dynPilotBootstrap_(sourceState,now){
 const accepted=sourceState.dynamicConfig;
 if(!accepted)return {config:dynConfigSeed_(),rows:[]};
 const seed=dynConfigSeed_(),tables=dynConfigTables_(accepted);
 const next=dynDraft_(tables.dictionaries,tables.menu,seed);
 if(next.version===seed.version)return {config:seed,rows:[]};
 require_(analyticsTime_(now),'Invalid pilot configuration time');
 dynReplay_(seed,next);
 const body=JSON.stringify({ops:[{type:'dynamic_config_v1',config:next}]});
 require_(body.length<45000,'Event too large');
 return {config:next,rows:[['d:'+next.version,now,'owner:config','','dynamic_config',1,body,'OK']]};
}
function prepareCRMPilotWorkbook(){
 const p=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 require_(lock.tryLock(5000),'CRM busy');
 try{
  require_((p.getProperty('CRM_DATA_MODE')||'DEMO')==='DEMO'&&p.getProperty('CRM_PILOT_ENABLED')!=='yes','Pilot preparation must not run while active');
  require_(p.getProperty('CRM_PILOT_IMPORT_APPROVED')==='yes','Owner must approve authorized source and suppression list');
  const limit=Number(p.getProperty('CRM_PILOT_IMPORT_LIMIT'));require_(Number.isSafeInteger(limit)&&limit>=1&&limit<=PILOT_INITIAL_LIMIT_,'Explicit initial batch 1..5000 required');
  const x=pilotSourceRead_(),expected=Number(p.getProperty('CRM_PILOT_EXPECTED_ELIGIBLE'));
  require_(Number.isSafeInteger(expected)&&expected>0&&expected===x.summary.eligible,'Review the latest eligible count first');
  require_(limit<=100||x.ranked,'Large initial import requires explicitly mapped visit dates');
  if(x.ranked)require_(x.summary.invalidVisitRows===0&&/^[a-f0-9]{64}$/.test(x.summary.digest)&&p.getProperty('CRM_PILOT_APPROVED_DIGEST')===x.summary.digest,'Correct invalid dates and approve exact preview digest first');
  const cfg=config_();assertTestBot_(cfg);
  const target=p.getProperty('CRM_PILOT_SHEET_ID'),book=SpreadsheetApp.openById(target);
  require_(book.getSheets().every(s=>s.getLastRow()===0),'Target must be a NEW empty private workbook');
  const bootstrap=dynPilotBootstrap_(loadCRM_(cfg).state,new Date().toISOString());
  const source=SpreadsheetApp.openById(cfg.sheetId),settings=rows_(source.getSheetByName('Настройки'),3).map(r=>[str_(r[0]),str_(r[0])==='mode'?'PILOT':str_(r[1]),str_(r[2])]);
  require_(settings[0]?.[0]==='mode'&&settings[0]?.[1]==='PILOT','Expected settings ordering');
  const scripts=rows_(source.getSheetByName('Скрипты'),3);
  const selected=x.eligible.slice(0,limit),clients=selected.map((r,i)=>['pilot-'+String(i+1).padStart(6,'0'),r.name,r.phone,'new','',0,'',r.first,'да','да',...(x.ranked?[r.lastVisitDay]:[])]);
  require_(clients.length>0,'No eligible contacts');
  // Validate fully before writing. Text-formatted seed cells; no user-controlled formula prefixes.
  const settingMap=Object.fromEntries(settings.map(r=>[r[0],r[1]]));initial_(settingMap,clients,scripts);
  const safe=v=>typeof v!=='string'||!v.startsWith('=');
  require_(settings.flat().every(safe)&&scripts.flat().every(safe),'Unsafe settings or script formula');
  const write=(name,rows)=>{const sh=book.getSheetByName(name)||book.insertSheet(name);const extra=rows.length-sh.getMaxRows();if(extra>0)sh.insertRowsAfter(sh.getMaxRows(),extra);const cols=rows[0].length-sh.getMaxColumns();if(cols>0)sh.insertColumnsAfter(sh.getMaxColumns(),cols);const range=sh.getRange(1,1,rows.length,rows[0].length);range.setNumberFormat('@');range.setValues(rows);};
  write('Настройки',[['Ключ','Значение','Описание'],...settings]);write('Клиенты',[x.ranked?PILOT_CLIENT_HEADER_V2_:PILOT_CLIENT_HEADER_,...clients]);
  write('Скрипты',[['key','version','text'],...scripts]);write('История',[HISTORY_HEADER,...bootstrap.rows]);write(LOG_SHEET,[['Update ID','Время UTC','Тип','Результат']]);
  dynSetupTables_(book,bootstrap.config);
  SpreadsheetApp.flush();
  const checked=loadCRM_({...cfg,sheetId:target,mode:'PILOT'}).state;
  require_(Object.keys(checked.contacts).length===clients.length&&checked.seen.size===bootstrap.rows.length&&Object.keys(checked.interactions).length===0&&JSON.stringify(checked.dynamicConfig||dynConfigSeed_())===JSON.stringify(bootstrap.config),'Pilot readback failed; do not activate');
  const draftCheck=dynReadDraft_(book,bootstrap.config);require_(draftCheck.version===bootstrap.config.version,'Pilot dictionary readback failed');
  require_(clients.every(r=>{const c=checked.contacts[r[0]];return c?.phone==='+'+r[2]&&c.fullName===r[1]&&c.firstName===r[7]&&(!x.ranked||c.lastVisitDay===r[10]);}),'Pilot identity/visit readback failed');
  p.deleteProperty('CRM_PILOT_IMPORT_APPROVED');p.deleteProperty('CRM_PILOT_APPROVED_DIGEST');
  const result={prepared:true,imported:clients.length,eligible:x.summary.eligible,remaining:x.summary.eligible-clients.length,...(x.ranked?{ranked:true,knownVisit:clients.filter(r=>r[10]).length,unknownVisit:clients.filter(r=>!r[10]).length}:{}),events:checked.seen.size,dynamicConfig:{version:bootstrap.config.version,active:!!checked.dynamicConfig},mode:'PILOT'};
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
// RELEASE-01: legacy positive seed is not proof of permission. Editor-only, explicit and journaled.
function legacySeedHoldCandidates_(s){
 return s.mode==='PILOT'?Object.values(s.contacts).filter(c=>c.eligible===true&&!c.testArchived&&!['closed','invalid','optout'].includes(c.status)):[];
}
function legacySeedHoldPreview_(s,hash){
 const rows=legacySeedHoldCandidates_(s).map(c=>({id:c.id,rev:c.rev})).sort((a,b)=>a.id.localeCompare(b.id));
 return {pending:rows.length,digest:hash({type:'legacy_seed_hold_v1',rows,state:hash({...s,seen:[...s.seen]})})};
}
function legacySeedHoldRow_(s,now){
 const rows=legacySeedHoldCandidates_(s);require_(rows.length===1&&!rows[0].permissionEvidence&&analyticsTime_(now),'Expected exactly one legacy positive profile');
 const c=rows[0],op={type:'legacy_seed_hold_v1',id:c.id,rev:c.rev+1,at:now},key='h:'+c.id+':'+op.rev;
 require_(!s.seen.has(key),'Legacy hold already recorded');analyticsCheckRow_(s,[op],key,'editor:legacy_hold',null);
 return [key,now,'editor:legacy_hold',c.id,'legacy_seed_hold',s.cfg.version,JSON.stringify({ops:[op]}),'OK'];
}
function previewCRMLegacySeedHold(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{const cfg=config_(),p=PropertiesService.getScriptProperties();require_(cfg.mode==='PILOT'&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes','PILOT maintenance required');
  const s=loadCRM_(cfg).state,result={readOnly:true,...legacySeedHoldPreview_(s,webDigest_)};console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function applyCRMLegacySeedHold(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const cfg=config_(),p=PropertiesService.getScriptProperties(),backupId=p.getProperty('CRM_RECOVERY_COPY_ID');
  require_(cfg.mode==='PILOT'&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes'&&!p.getProperty('CRM_STAFF_ACCESS_PENDING'),'PILOT maintenance and settled staff required');
  require_(staffConsistencyRead_(cfg,p).summary.consistent,'Resolve staff access audit first');
  const loaded=loadCRM_(cfg),s=loaded.state,preview=legacySeedHoldPreview_(s,webDigest_);
  if(!preview.pending){p.deleteProperty('CRM_LEGACY_HOLD_APPROVED_DIGEST');const result={applied:false,noop:true,pending:0};console.log(JSON.stringify(result));return result;}
  require_(preview.pending===1&&p.getProperty('CRM_LEGACY_HOLD_APPROVED_DIGEST')===preview.digest,'Approve exact one-profile preview');
  require_(backupId&&backupId!==cfg.sheetId&&backupId!==p.getProperty('CRM_DEMO_SHEET_ID'),'Set distinct private recovery copy');
  const backup=loadCRM_({...cfg,sheetId:backupId});
  require_(recoveryStateFingerprint_(s)===recoveryStateFingerprint_(backup.state),'Recovery state mismatch');
  const a=SpreadsheetApp.openById(cfg.sheetId),b=SpreadsheetApp.openById(backupId);
  const names=[...new Set([...a.getSheets().map(sh=>sh.getName()),...b.getSheets().map(sh=>sh.getName())])];
  require_(names.every(name=>recoverySheetFingerprint_(a,name)===recoverySheetFingerprint_(b,name)),'Recovery workbook mismatch');
  require_(!journalCapacity_(loaded.history.getLastRow()).full,'Journal full');
  const row=legacySeedHoldRow_(s,new Date().toISOString());
  p.deleteProperty('CRM_LEGACY_HOLD_APPROVED_DIGEST');
  replayCRMJournal_(s,[row]);loaded.history.appendRow(row);SpreadsheetApp.flush();
  const after=loadCRM_(cfg).state;require_(recoveryStateFingerprint_(after)===recoveryStateFingerprint_(s)&&!legacySeedHoldCandidates_(after).length,'Hold readback failed; stop and inspect');
  const result={applied:true,pending:0,contacts:Object.keys(after.contacts).length,events:after.seen.size};console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function checkCRMLaunch(){
 const cfg=config_();assertTestBot_(cfg);
 const loaded=loadCRM_(cfg),p=PropertiesService.getScriptProperties(),info=telegram_(cfg,'getWebhookInfo');
 const result={release:CRM_BUILD_,apiRelease:CRM_RELEASE_,journal:journalCapacity_(loaded.history.getLastRow()),dynamicConfig:{version:loaded.state.dynamicConfig?.version||1,active:!!loaded.state.dynamicConfig},mode:cfg.mode,contacts:Object.keys(loaded.state.contacts).length,catalogOnly:Object.values(loaded.state.contacts).filter(c=>c.eligible===false).length,internalWork:Object.values(loaded.state.contacts).filter(c=>!['optout','invalid','closed'].includes(c.status)).length,communicationUnverified:Object.values(loaded.state.contacts).filter(c=>c.eligible===false).length,testArchived:Object.values(loaded.state.contacts).filter(c=>c.testArchived).length,activeWorkPermissions:Object.values(loaded.state.contacts).filter(c=>!!currentWorkGrant_(c,day_(new Date().toISOString()))).length,excluded:Object.values(loaded.state.contacts).filter(c=>['optout','invalid'].includes(c.status)).length,workMaintenance:p.getProperty('CRM_WORK_MAINTENANCE')==='yes',legacySeedHoldPending:legacySeedHoldCandidates_(loaded.state).length,events:loaded.state.seen.size,staff:cfg.staff.length,admins:cfg.admins.length,
  endpointMatches:p.getProperty('CRM_WEBAPP_URL')===CRM_EXPECTED_API_,webhookMatches:info.url===webhookTarget_(cfg)||info.url===legacyTarget_(cfg),
  staffConsistency:staffConsistencyRead_(cfg,p).summary,pendingUpdates:info.pending_update_count||0,web:p.getProperty('CRM_WEB_DEMO_ENABLED')==='yes',hub:chatCompactEnabled_(),analytics:analyticsEnabled_(),credit:creditEnabled_(),reminders:reminderPolicy_(p).enabled};
 if(cfg.mode==='PILOT'){
  const d=day_(new Date().toISOString()),contacts=Object.values(loaded.state.contacts);
  result.permissionReview={unknown:0,expired:0,revoked:0,verified:0,temporary:0,excluded:0};
  for(const c of contacts)if(c.eligible===false&&!c.testArchived)result.permissionReview[permissionReviewState_(c,d)]++;
  result.contactLookup={enabled:p.getProperty('CRM_CONTACT_LOOKUP_ENABLED')==='yes',ownedCandidates:contacts.filter(c=>cfg.staff.includes(c.owner)&&crmContactLookupChannels_(loaded.state,c,c.owner,d).length>0).length};
 }
 console.log(JSON.stringify(result));return result;
}

function selfTestCRM(){
  const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'};
  const contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']);
  const scripts=SCRIPTS.map(k=>[k,1,k+' {name}']);
  const s=initial_(settings,contacts,scripts),staff=['101','202'],admins=['101'],journal=[],now='2026-12-08T08:00:00.000Z';
  let passed=0;
  function check(v,label){require_(v,'Test failed: '+label);passed++;}
  function run(actor,input,kind='callback',at=now){
    const p=plan_(s,{actor,input,kind},at,staff,admins);journal.push(p.ops);return p.response;
  }
  function b(c,k){return 'a:'+c.id+':'+c.rev+':'+k;}
  const d=day_(now);
  const home=run('101','/start','message');
  check(home.markup.keyboard.flat().length===4,'four buttons');
  check(home.resetKeyboard===true,'start explicitly resets stale keyboard');
  check(home.markup.keyboard.flat().every(b=>!b.style),'compatible reply keyboard');
  check(menuCommand_('▶️ Начать общение')==='startday','emoji variation selector');
  check(menuCommand_('▶︎ Начать  общение')==='startday','text variation and spacing');
  check(menuCommand_('Начать общение')==='startday','plain label');
  check(menuCommand_('👥 Клиенты')==='clients'&&menuCommand_('📊 Отчёт')==='report','previous labels');
  check(menuCommand_('toString')===null,'own alias only');
  check(run('101','/menu','message').resetKeyboard===true,'manual menu refresh');
  const list=run('101','▶️ Начать общение','message');check(list.text.includes('Сегодня в работе · 3'),'daily list');
  check(roster_(s,'101',d).ids.length===3&&s.contacts['demo-01'].status==='queued','reserve plan');
  const fixed=JSON.stringify(roster_(s,'101',d));run('101','startday');check(JSON.stringify(roster_(s,'101',d))===fixed,'stable list');
  run('202','startday');check(roster_(s,'202',d).ids.every(id=>!roster_(s,'101',d).ids.includes(id)),'distinct plans');
  const card=run('101','next'),a=s.contacts['demo-01'];
  check(a.status==='claimed'&&card.markup.inline_keyboard[0][0].copy_text.text.includes(a.firstName),'card and copy');
  check(card.markup.inline_keyboard.flat().some(b=>b.style==='success'),'green confirmation');
  check(card.markup.inline_keyboard.flat().some(b=>b.text==='Номер'&&b.copy_text.text===a.phone),'copy phone');
  check(card.markup.inline_keyboard.flat().some(b=>b.text==='ФИО'&&b.copy_text.text===a.fullName),'copy name');
  check(card.markup.inline_keyboard.flat().every(b=>!b.url),'demo has no live links');
  check(matches_(a,a.phone)&&matches_(a,a.phone.slice(-4)),'phone lookup');
  check(matches_({fullName:'Иванова Мария Сергеевна',name:'Мария',id:'demo-99',phone:'+79000000000'},'мария иванова'),'unordered FIO');
  check(matches_({fullName:'Тест',name:'Тест',id:'demo-99',phone:'+79000000000'},'8 (900) 000-00-00'),'Russian phone normalization');
  const preview=run('101','o:demo-10:0');
  check(preview.text.includes(s.contacts['demo-10'].fullName)&&s.contacts['demo-10'].status==='new'&&!preview.text.includes(s.contacts['demo-10'].phone)&&!(preview.markup?.inline_keyboard||[]).flat().some(b=>b.copy_text),'minimal preview no assignment');
  check(run('101','clients').markup.inline_keyboard.flat().some(b=>b.callback_data==='f:all:0'),'stage hub');
  run('101','search');const found=run('101',a.phone,'message');
  check(found.markup.inline_keyboard.flat().some(b=>b.callback_data==='o:'+a.id+':'+a.rev),'search result exact');
  const other=run('202','o:'+a.id+':'+a.rev);
  check(!other.text.includes(a.fullName)&&!(other.markup?.inline_keyboard||[]).flat().some(b=>b.copy_text),'foreign read denied');
  run('202',b(a,'sent'));check(a.status==='claimed','ownership');
  run('101',b(a,'reply'));check(a.phase==='first','no pre-send reply');
  const old=b(a,'sent'),confirmed=run('101',old);check(a.status==='waiting'&&a.phase==='follow','first sent');
  check(confirmed.callbackNotice==='Касание сохранено'&&confirmed.text.startsWith('✅ '+a.firstName+' · касание сохранено.'),'visible confirmation');
  check(confirmed.text.includes(s.contacts['demo-02'].fullName),'next contact shown');
  check(card.markup.inline_keyboard.flat().some(b=>b.text==='✓ Отправлено'),'gender-neutral button');
  check(progress_(s,'101',d).includes('1/3'),'progress');
  const count=s.activities.length;run('101',old);check(s.activities.length===count,'stale callback');
  const c=s.contacts['demo-02'];check(c.status==='claimed','auto next');
  run('101',b(c,'skip'));check(s.contacts['demo-03'].status==='claimed','skip advances');
  run('101',b(s.contacts['demo-03'],'sent'));check(progress_(s,'101',d).includes('2/3'),'skip no credit');
  const replacement=mine_(s,'101').find(x=>x.status==='claimed');check(!!replacement&&!['demo-01','demo-02','demo-03'].includes(replacement.id),'replacement after skip');
  run('101',b(replacement,'sent'));check(progress_(s,'101',d).includes('3/3'),'replacement fills goal');
  run('101',b(a,'reply'));check(a.status==='ready','late reply');
  run('101',b(a,'feedback'));check(a.phase==='referral','referral script');
  check(stage_(s,a)==='feedback','feedback stage');
  check(run('101','f:feedback:0').markup.inline_keyboard.flat().some(b=>b.callback_data==='o:'+a.id+':'+a.rev),'stage filter');
  run('101',b(a,'note'));run('101','Synthetic note','message');check(s.activities.some(x=>x.note==='Synthetic note'),'note');
  run('101',b(a,'sent'));check(touched_(s,'101',d).size===3,'unique daily contact');
  run('101',b(a,'optout'));check(a.status!=='optout','optout confirmation');run('101',b(a,'confirm_optout'));check(a.status==='optout','optout');
  const blocked=run('101','o:'+a.id+':'+a.rev);check(!blocked.text.includes(a.phone)&&!(blocked.markup?.inline_keyboard||[]).flat().some(b=>b.copy_text||b.url),'blocked card no contact copy');
  run('101',b(a,'reply'));check(a.status==='optout','blocked reopen');
  check(run('202','/admin','message').text.includes('доступны администратору'),'admin restricted');
  run('202','e:1:quota');run('202','50','message');check(s.cfg.quota===3,'forged edit rejected');
  check(run('101','/admin','message').markup.inline_keyboard.length>=5,'admin menu');
  run('101','e:1:first');run('101','Updated {name}','message');check(s.cfg.version===2&&s.cfg.templates.first==='Updated {name}','edit');
  check(s.versions[s.contacts['demo-04'].version].templates.first==='first {name}','pinned script');
  run('101','e:2:quota');run('101','4','message');check(s.cfg.quota===4&&roster_(s,'101',d).quota===3,'next day quota');
  run('101','e:3:followDays');run('101','5','message');check(s.cfg.followDays===5,'follow interval');
  run('202','pause:4');check(!s.cfg.paused,'non-admin pause denied');
  run('101','pause:4');check(s.cfg.paused,'admin pause');
  run('101','pause:5');check(!s.cfg.paused,'resume');
  const report=run('101','report').text;check(report.includes('Первичные касания: 3')&&!run('202','report').text.includes('101:'),'admin team and employee personal report');
  const nextDay='2026-12-09T08:01:00.000Z';run('101','startday','callback',nextDay);
  check(roster_(s,'101',day_(nextDay)).ids.includes(c.id),'deferred carried forward');
  check(roster_(s,'101',day_(nextDay)).quota===4,'new quota');
  const testState=initial_(settings,contacts,scripts);
  const go=(input,kind='callback',actor='101')=>plan_(testState,{actor,input,kind},now,staff,admins).response;
  go('next');let x=testState.contacts['demo-01'];
  go(b(x,'channels'));go(b(x,'ch_call'));check(x.channel==='Телефон','preferred channel');
  go(b(x,'outcome'));go(b(x,'interest'));
  check(x.phase==='reply'&&x.status==='ready'&&stats_(testState,d,'101').sent===1,'first call interest counts once');
  go(b(x,'sent'));check(x.due!==''&&x.status==='waiting','follow-up deadline');
  let active=mine_(testState,'101').find(c=>c.status==='claimed');
  go(b(active,'call_missed'));check(stats_(testState,d,'101').missed===1&&stats_(testState,d,'101').sent===1,'missed not counted');
  active=mine_(testState,'101').find(c=>c.status==='claimed');
  go(b(active,'booked'));check(stage_(testState,active)==='result'&&stats_(testState,d,'101').booked===1,'first-call booking');
  const free=Object.values(testState.contacts).find(c=>c.status==='new');
  go('o:'+free.id+':'+free.rev);go(b(free,'take'));
  check(free.owner==='101'&&free.status==='claimed','manual claim from search');
  go('search','message','202');const foreign=go(x.phone,'message','202');
  check(foreign.text.includes(' · 0')&&!(foreign.markup?.inline_keyboard||[]).flat().some(b=>b.text.includes(x.fullName)),'foreign lookup denied');
  const undoState=initial_(settings,contacts,scripts);
  const uj=[],uGo=(input,actor='101',at=now)=>{
    const p=plan_(undoState,{actor,input,kind:'callback'},at,staff,admins);uj.push(...p.ops);return p.response;
  };
  uGo('next');const uc=undoState.contacts['demo-01'];
  const sentResponse=uGo(b(uc,'sent')),token=sentResponse.markup.inline_keyboard.flat().find(b=>String(b.callback_data||'').startsWith('undo:')).callback_data;
  check(touched_(undoState,'101',d).size===1,'undo original touch');
  uGo(token,'202');check(touched_(undoState,'101',d).size===1,'undo foreign denied');
  uGo(token);check(touched_(undoState,'101',d).size===0&&uc.status==='claimed','undo restores touch and card');
  uGo(token);check(touched_(undoState,'101',d).size===0,'undo duplicate denied');
  const u2=uGo(b(uc,'sent')).markup.inline_keyboard.flat().find(b=>String(b.callback_data||'').startsWith('undo:')).callback_data;
  uGo(u2,'101','2026-12-08T08:11:00.000Z');check(touched_(undoState,'101',d).size===1,'undo expiry');
  uGo(b(uc,'resume'));check(uc.status==='claimed','resume waiting');
  uGo(b(uc,'due7'));check(uc.status==='waiting'&&uc.due===due_(now,7),'schedule next touch');
  const uReplay=initial_(settings,contacts,scripts);uj.forEach(op=>apply_(uReplay,op));
  check(JSON.stringify(uReplay.activities)===JSON.stringify(undoState.activities)&&JSON.stringify(uReplay.contacts)===JSON.stringify(undoState.contacts),'undo replay');
  check(cardFormat_('<x>\nПервое касание\n<a>','<x>')==='<b>&lt;x&gt;</b>\n<b>Первое касание</b>\n&lt;a&gt;','safe HTML');
  const linkContact={phone:'+12025550100',status:'claimed',eligible:true,telegram:'@example_user'};
  check(channelLinks_(linkContact,'a & b','DEMO').length===0,'demo no live channel');
  const urls=channelLinks_(linkContact,'a & b','LIVE');
  check(urls[0].url==='https://wa.me/12025550100?text=a%20%26%20b'&&urls[1].url==='https://t.me/example_user','channel URL encoding');
  check(channelLinks_({...linkContact,status:'optout'},'x','LIVE').length===0,'blocked no link');
  const h=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных'];
  const summary=importPreview_([h,['Демо','А','','+12025550100','да','да'],['Демо','А','','+12025550100','нет','да'],['Демо','Б','','+12025550101','да','да'],['Демо','В','','bad','да','да']]);
  check(summary.rows===4&&summary.eligible===1&&summary.blockedNumbers===1&&summary.duplicates===1&&summary.invalid===1,'import fail-closed duplicate');
  check(importPreview_([h,['Демо','А','','+12025550100','нет','нет']]).eligible===0,'no consent no candidate');
  const hard=initial_(settings,contacts,scripts);
  const hGo=(input,at=now,actor='101',kind='callback')=>plan_(hard,{actor,input,kind},at,staff,admins).response;
  hGo('next');const hc=hard.contacts['demo-01'];
  hGo(b(hc,'sent'));hGo('pause:1');
  hGo('next');check(!mine_(hard,'101').some(c=>c.status==='claimed'&&c.phase==='first'),'pause reserved');
  const queued=hard.contacts['demo-02'];hGo(b(queued,'take'));check(queued.status==='queued','pause manual claim');
  hGo('pause:2');hGo('next');check(queued.status==='claimed','resume queue');
  const tomorrow='2026-12-09T08:01:00Z';
  hGo(b(hc,'resume'),tomorrow);hGo(b(hc,'talked'),tomorrow);
  check(touched_(hard,'101',day_(tomorrow)).has(hc.id),'repeat call daily credit');
  hGo(b(hc,'interest'),tomorrow);hGo(b(hc,'sent'),tomorrow);
  check(templateFor_(hard,hc).label===CONTEXT_FIELDS.interest,'interest follow context');
  hGo(b(hc,'feedback'),tomorrow);hGo(b(hc,'sent'),tomorrow);
  check(templateFor_(hard,hc).label===CONTEXT_FIELDS.feedback,'feedback follow context');
  hGo(b(hc,'not_now'),tomorrow);check(hc.status==='waiting'&&stage_(hard,hc)==='deferred'&&hc.due===due_(tomorrow,30),'not now scheduled');
  check(clientHub_(hard,'101',due_(tomorrow,31)).markup.inline_keyboard.flat().some(b=>b.callback_data==='f:due:0'),'due filter');
  hGo(b(hc,'resume'),tomorrow);hGo(b(hc,'booked'),tomorrow);
  check(stats_(hard,day_(tomorrow),'101').closed===1,'booked included completed');
  const repeat=initial_(settings,contacts,scripts);
  const rrGo=(input,at=now)=>plan_(repeat,{actor:'101',input,kind:'callback'},at,staff,admins).response;
  rrGo('next');const rc=repeat.contacts['demo-01'];rrGo(b(rc,'sent'));
  rrGo(b(rc,'resume'),tomorrow);rrGo(b(rc,'booked'),tomorrow);
  check(touched_(repeat,'101',day_(tomorrow)).has(rc.id)&&stats_(repeat,day_(tomorrow),'101').follow===1,'repeat booking counts contact');
  rrGo('e:1');check(repeat.cfg.version===1,'malformed edit rejected');
  hGo('search',now,'101','message');const page=hGo('Демо',now,'101','message');
  check(page.markup.inline_keyboard.flat().some(b=>b.callback_data==='q:8'),'search pagination');
  const page2=hGo('q:8');check(page2.text.includes('9–12 из 12'),'search next page');
  const long=initial_({...settings,daily_goal:'12'},contacts,scripts);
  plan_(long,{actor:'101',input:'startday',kind:'callback'},now,staff,admins);
  check(dayList_(long,'101',d).markup.inline_keyboard.flat().some(b=>b.callback_data==='dp:10'),'day pagination');
  check(dayList_(long,'101',d,10).text.includes('11.'),'day page two');
  const retired=[];
  const rr=retireScreens_({},101,5,[3,4,5,3],(_c,_m,p)=>{retired.push(p.message_id);if(p.message_id===4)throw Error('test');});
  check(retired.join(',')==='3,4'&&rr.ids.join(',')==='5,4'&&!rr.ok,'retire old screens and retry failures');
  check(retireScreens_({},101,5,[5],()=>{throw Error('should not run');}).ok,'keep current screen');
  const ms=initial_(settings,contacts,scripts),mj=[];
  const mg=(input,actor='101',kind='callback')=>{const p=plan_(ms,{actor,input,kind},now,staff,admins);mj.push(...p.ops);return p.response;};
  mg('next');const mc=ms.contacts['demo-01'];
  const emptyScreen=mg(b(mc,'outcome'));const initialRev=mc.rev;
  check(emptyScreen.markup.inline_keyboard.flat().some(x=>x.text==='✓ Подтвердить'&&x.callback_data===b(mc,'outsave')),'confirm button saves');
  check(emptyScreen.markup.inline_keyboard.flat().some(x=>x.text==='Добавить заметку'),'optional note retained');
  check(emptyScreen.markup.inline_keyboard.flat().filter(x=>String(x.callback_data||'').includes(':sel_')).every(x=>!x.style),'unselected neutral');
  mg(b(mc,'outsave'));check(mc.rev===initialRev&&ms.activities.length===0,'empty selection not saved');
  mg(b(mc,'sel_talked'));mg(b(mc,'sel_interest'));const selectedScreen=mg(b(mc,'sel_feedback'));
  check(selectedScreen.markup.inline_keyboard.flat().filter(x=>String(x.callback_data||'').includes(':sel_')&&x.style==='success'&&x.text.startsWith('✓ ')).length===3,'selected green');
  check(selectedScreen.markup.inline_keyboard.flat().filter(x=>String(x.callback_data||'').includes(':sel_')&&!x.style).length===5,'remaining neutral');
  check(ms.pending['101'].selected.length===3&&mc.rev===initialRev&&ms.activities.length===0,'multi draft no mutation');
  mg(b(mc,'sel_feedback'));check(ms.pending['101'].selected.length===2,'deselect');
  mg(b(mc,'sel_feedback'));mg(b(mc,'outnote'));mg('Synthetic context','101','message');
  check(ms.pending['101'].note==='Synthetic context','optional note');
  mg(b(mc,'outsave'),'202');check(ms.activities.length===0,'foreign save denied');
  const saved=mg(b(mc,'outsave'));
  check(stats_(ms,d,'101').sent===1&&stats_(ms,d,'101').interest===1&&stats_(ms,d,'101').feedback===1&&touched_(ms,'101',d).size===1,'multiple outcomes one touch');
  check(stage_(ms,mc)==='interest'&&mc.status==='ready','deterministic primary stage');
  check(ms.activities.some(x=>x.note==='Synthetic context')&&saved.callbackNotice==='Результаты сохранены','note and confirmation');
  mg('a:'+mc.id+':'+initialRev+':outsave');check(stats_(ms,d,'101').feedback===1&&ms.activities.filter(x=>x.kind==='feedback').length===1,'stale save ignored');
  const mt=saved.markup.inline_keyboard.flat().find(x=>String(x.callback_data||'').startsWith('undo:')).callback_data;
  mg(mt);check(ms.activities.length===0&&mc.status==='claimed','whole batch undo');
  mg(b(mc,'outcome'));mg(b(mc,'sel_interest'));mg(b(mc,'sel_call_missed'));
  check(ms.pending['101'].selected.join(',')==='call_missed','missed exclusive');
  mg(b(mc,'sel_booked'));mg(b(mc,'sel_not_now'));check(ms.pending['101'].selected.join(',')==='not_now','booking deferred exclusive');
  mg(b(mc,'less'));check(!ms.pending['101']&&ms.activities.length===0,'cancel no mutation');
  mg(b(mc,'outsave'));check(ms.activities.length===0,'cancelled draft cannot save');
  const mr=initial_(settings,contacts,scripts);mj.forEach(op=>apply_(mr,op));
  check(JSON.stringify(mr.contacts)===JSON.stringify(ms.contacts)&&JSON.stringify(mr.activities)===JSON.stringify(ms.activities),'multi replay');
  const replay=initial_(settings,contacts,scripts);journal.flat().forEach(op=>apply_(replay,op));
  check(JSON.stringify(replay.contacts)===JSON.stringify(s.contacts)&&JSON.stringify(replay.plans)===JSON.stringify(s.plans)&&
    JSON.stringify(replay.activities)===JSON.stringify(s.activities)&&JSON.stringify(replay.cfg)===JSON.stringify(s.cfg),'journal replay');
  const fake={update_id:1,message:{text:'/start',from:{id:101},chat:{id:101,type:'private'}}};
  check(!!parseCRM_(fake,staff)&&!parseCRM_(fake,['999']),'allowlist');
  check(!parseCRM_({...fake,message:{...fake.message,chat:{id:101,type:'group'}}},staff),'private');
  let denied=false;try{initial_(settings,[['demo-01','Демо 1','70000000000','new','',0,'']],scripts);}catch(_){denied=true;}
  check(denied,'no real destination');
  console.log(JSON.stringify({passed,liveNetwork:false}));return {passed,liveNetwork:false};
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

// Domain-separated signed login ticket. Never log ticket, nonce or signature.
function miniTicketSign_(body,token){
 const bytes=s=>Utilities.newBlob(s).getBytes();
 return Utilities.computeHmacSha256Signature(bytes('CRM-MINIAPP-PERF-01\n'+body),bytes(token))
   .map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}

function miniIssue_(cfg,event){
 // Called only after webhook secret and private-chat allowlist checks.
 const lock=LockService.getScriptLock();if(!lock.tryLock(1500))throw Error('Login busy');
 try{
   const current=config_();if(current.secret!==cfg.secret||current.token!==cfg.token||!current.staff.includes(event.actor))return ack_();cfg=current;
   const p=PropertiesService.getScriptProperties(),key='MINIAPP_ISSUE_'+event.actor;
   const now=Math.floor(Date.now()/1000),last=JSON.parse(p.getProperty(key)||'null');
   if(last&&last.updateId===event.id)return ack_();
   if(last&&now-last.at<3)return ack_();
   const nonce=Utilities.getUuid().replace(/-/g,'').toLowerCase();
   if(!/^[a-f0-9]{32}$/.test(nonce))throw Error('Invalid nonce');
   const body=event.actor+'.'+(now+300)+'.'+nonce;
   const ticket='m9.'+body+'.'+miniTicketSign_(body,cfg.token);
   // No journal entry, no ticket stored by the issuer. Deduplication metadata only.
   p.setProperty(key,JSON.stringify({updateId:event.id,at:now}));
   telegram_(cfg,'sendMessage',{chat_id:event.chat,text:'Код входа в тестовую CRM (5 минут). Не пересылайте его.\n\n'+ticket,
     reply_markup:{inline_keyboard:[[copyButton_('Копировать код',ticket)]]},protect_content:true});
   return ack_();
 }finally{lock.releaseLock();}
}

function miniParse_(raw){
 if(typeof raw!=='string'||raw.length<1||raw.length>8192)return null;
 const fields=Object.create(null);
 try{for(const part of raw.split('&')){const i=part.indexOf('=');if(i<=0)return null;const k=decodeURIComponent(part.slice(0,i).replace(/\+/g,' ')),v=decodeURIComponent(part.slice(i+1).replace(/\+/g,' '));if(!/^[a-z_]+$/.test(k)||Object.prototype.hasOwnProperty.call(fields,k))return null;fields[k]=v;}}catch(_){return null;}
 if(!/^[a-f0-9]{64}$/.test(fields.hash||'')||!/^\d{1,12}$/.test(fields.auth_date||'')||!fields.user)return null;
 return {fields,check:Object.keys(fields).filter(k=>k!=='hash').sort().map(k=>k+'='+fields[k]).join('\n')};
}
function miniEqual_(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function webActor_(raw,now,staff,sign){
 const parsed=miniParse_(raw);if(!parsed)return false;
 const f=parsed.fields,age=now-Number(f.auth_date);
 if(!Number.isFinite(age)||age< -30||age>600||!miniEqual_(f.hash,sign(parsed.check)))return false;
 try{const u=JSON.parse(f.user);return Number.isSafeInteger(u.id)&&u.id>0&&!u.is_bot&&staff.includes(String(u.id))?String(u.id):null;}catch(_){return false;}
}
function miniSign_(check,token){
 const bytes=s=>Utilities.newBlob(s).getBytes();
 const secret=Utilities.computeHmacSha256Signature(bytes(token),bytes('WebAppData'));
 return Utilities.computeHmacSha256Signature(bytes(check),secret).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}


// Session is fixed at 8h from the verified Telegram login, not sliding.
// HMAC domain separated, bound to signed initData, current workbook/mode and webhook secret.
// Token alone is insufficient; every request rechecks Telegram signature and staff membership.
const CRM_SESSION_SECONDS_=8*60*60;
function sessionIdentity_(raw,now,cfg,sign){
 const p=miniParse_(raw);if(!p)return null;
 const f=p.fields,issued=Number(f.auth_date);
 if(!Number.isSafeInteger(issued)||issued>now+30||!miniEqual_(f.hash,sign(p.check)))return null;
 try{const u=JSON.parse(f.user);if(!Number.isSafeInteger(u.id)||u.id<=0||u.is_bot||!cfg.staff.includes(String(u.id)))return null;
 const actor=String(u.id),epoch=cfg.staffEpochs?.[actor]||0;if(cfg.staffPendingTarget===actor||issued<epoch)return null;
 return {actor,issued,hash:f.hash,profile:staffProfile_(u)};}catch(_){return null;}
}
function sessionToken_(i,cfg,sign){
 const expires=i.issued+CRM_SESSION_SECONDS_,head='v1.'+expires;
 return head+'.'+sign(JSON.stringify(['crm-session-v1',head,i.actor,i.hash,cfg.mode,cfg.sheetId,cfg.secret,cfg.staffEpochs?.[i.actor]||0]));
}
function sessionAuth_(req,now,cfg,sign){
 const i=sessionIdentity_(req.initData,now,cfg,sign);if(!i)return null;
 const expires=i.issued+CRM_SESSION_SECONDS_,fresh=now-i.issued<=600;
 const expected=sessionToken_(i,cfg,sign);
 if(req.session&&(!miniEqual_(req.session,expected)||now>=expires))return null;
 if(!fresh&&!req.session)return null;
 return {actor:i.actor,session:expected,expires,profile:i.profile};
}

// Shared-core API. Disabled by default. No doGet or public HTML RPC.
const WEB_PROTOCOL_='crm-demo-v1',CRM_RELEASE_='1.2.0-r7',CRM_BUILD_='1.2.0-r7.5.12';
function webParse_(raw){
 if(typeof raw!=='string'||raw.length>14000)return null;
 let v;try{v=JSON.parse(raw);}catch(_){return null;}
 if(!v||typeof v!=='object'||Array.isArray(v)||v.protocol!==WEB_PROTOCOL_||
   typeof v.initData!=='string'||!v.initData||v.initData.length>8192||
   typeof v.requestId!=='string'||!/^[a-f0-9]{32}$/.test(v.requestId))return null;
 const fields={home:[],next:[],plan:[],evidence_search:['query'],evidence_view:['contactId','rev'],evidence_verify:['contactId','rev','basis','channels','purpose','evidence','expiresDay'],evidence_revoke:['contactId','rev'],staff_view:[],staff_availability:['target','operation','expected'],staff_access:['target','operation','expected'],staff_transfer:['target','recipient','expected'],admin_config:['version','field','value'],finance_read:['day'],finance_save:['day','expected','cash','cashless','revenue','comment'],kpi_goal_set:['expected','metric','period','value'],script_matrix_view:[],script_matrix_create:['name','goal'],script_matrix_preview:['campaignId','operation'],script_matrix_apply:['campaignId','operation','approval'],extra:['count'],report:['scope','period'],report_export:['scope','period'],catalog:['query','scope','stage','offset'],history:['contactId','rev','offset'],take:['contactId','rev'],open:['contactId','rev'],resume:['contactId','rev'],schedule:['contactId','rev','dueDay','goal'],note:['contactId','rev','note'],contact_edit:['contactId','rev','profile'],contact_check:['contactId','rev','channel'],contact_lookup:['contactId','rev','channel'],evidence_use:['contactId','rev','channel'],grant_permission:['contactId','rev','channel','basis','purpose','evidence'],revoke_permission:['contactId','rev'],archive_test:['contactId','rev','confirm'],optout:['contactId','rev'],invalid:['contactId','rev'],sent:['contactId','rev','channel'],skip:['contactId','rev'],
   outcome:['contactId','rev','selected','note','stay','channel'],script_fact:['contactId','rev','fact'],script_fact_undo:['contactId','rev','factId'],undo:['undoKey']};
 if(typeof v.action!=='string'||!Object.prototype.hasOwnProperty.call(fields,v.action))return null;
 const extras=(v.action==='evidence_verify'?['script']:v.action==='evidence_search'?['filter','offset']:v.action==='catalog'?['pageSize','generation']:v.action==='outcome'?['reasons','needs','dictionaryVersion','nextDueDay','nextGoal']:v.action==='sent'?['note','nextDueDay','nextGoal','scriptUse']:['report','report_export'].includes(v.action)?['from','to','campaignKey','channel','employee']:[]).filter(k=>Object.prototype.hasOwnProperty.call(v,k));
 const hasRelease=Object.prototype.hasOwnProperty.call(v,'release');
 if(hasRelease&&v.release!==CRM_RELEASE_)return null;
 const hasBuild=Object.prototype.hasOwnProperty.call(v,'clientBuild');if(hasBuild&&(typeof v.clientBuild!=='string'||!/^r7\.(?:4|5)\.\d+$/.test(v.clientBuild)))return null;
 const hasSession=Object.prototype.hasOwnProperty.call(v,'session');
 if(hasSession&&(typeof v.session!=='string'||!/^v1\.\d{1,12}\.[a-f0-9]{64}$/.test(v.session)))return null;
 const keys=['protocol','initData','requestId','action'].concat(fields[v.action],extras,hasRelease?['release']:[],hasSession?['session']:[],hasBuild?['clientBuild']:[]);
 if(Object.keys(v).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(v,k)))return null;
 if(fields[v.action].includes('contactId')&&(typeof v.contactId!=='string'||!clientIdValid_(v.contactId)||!Number.isSafeInteger(v.rev)||v.rev<0))return null;
 if(v.action==='undo'&&(typeof v.undoKey!=='string'||!actionKeyValid_(v.undoKey)))return null;
 if(v.action==='script_fact'&&!SCRIPT_EXPLICIT_FACTS_.includes(v.fact))return null;
 if(v.action==='script_fact_undo'&&(typeof v.factId!=='string'||!v.factId.startsWith('sf:')||!actionKeyValid_(v.factId.slice(3))))return null;
 if(['sent','outcome'].includes(v.action)&&(typeof v.channel!=='string'||!Object.prototype.hasOwnProperty.call(CHANNELS,v.channel)))return null;
 if(v.action==='sent'&&(v.channel==='call'||extras.includes('note')&&(typeof v.note!=='string'||v.note.length>240)))return null;
 if(extras.includes('scriptUse')&&!scriptUseShape_(v.scriptUse))return null;
  const custom=extras.includes('nextDueDay')||extras.includes('nextGoal');
 if(custom&&(!followDay_(v.nextDueDay)||!followGoal_(v.nextGoal)))return null;
 if(v.action==='catalog'&&!catalogQuery_(v))return null;
 if(v.action==='extra'&&![1,5,10].includes(v.count))return null;
 if(['staff_access','staff_transfer','staff_availability'].includes(v.action)){
   const valid=id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
   if(!valid(v.target)||typeof v.expected!=='string'||!/^[a-f0-9]{64}$/.test(v.expected))return null;
   if(v.action==='staff_availability'&&!['pause','resume'].includes(v.operation)||v.action==='staff_access'&&!['add','remove'].includes(v.operation)||v.action==='staff_transfer'&&(!valid(v.recipient)||v.recipient===v.target))return null;
 }
 if(v.action==='admin_config'&&!adminEdit_(v))return null;
 if(v.action==='finance_read'&&!financeDay_(v.day)||v.action==='finance_save'&&!financeCommand_(v))return null;
 if(v.action==='kpi_goal_set'&&!kpiGoalCommand_(v))return null;
 if(v.action==='script_matrix_create'&&!scriptStarterFields_(v.name,v.goal))return null;
 if(['script_matrix_preview','script_matrix_apply'].includes(v.action)&&(typeof v.campaignId!=='string'||!/^sc-[a-z0-9-]{1,60}$/.test(v.campaignId)||!['publish','archive'].includes(v.operation)||v.action==='script_matrix_apply'&&(typeof v.approval!=='string'||!/^[a-f0-9]{64}$/.test(v.approval))))return null;
 if(['report','report_export'].includes(v.action)&&!reportQuery_(v))return null;
 if(v.action==='history'&&(!Number.isSafeInteger(v.offset)||v.offset<0||v.offset>200000||v.offset%20!==0))return null;
 if(v.action==='schedule'&&(!followDay_(v.dueDay)||!followGoal_(v.goal)))return null;
 if(v.action==='contact_edit'&&!crmProfileNormalize_(v.profile))return null;
 if(v.action==='note'&&(typeof v.note!=='string'||!v.note.trim()||v.note.length>240))return null;
 if(v.action==='grant_permission'&&!workGrantValid_({actor:'1',at:'2026-01-01T00:00:00Z',channel:v.channel,basis:v.basis,purpose:v.purpose,evidence:v.evidence}))return null;
 if(['evidence_use','contact_check'].includes(v.action)&&!PERMISSION_CHANNELS_.includes(v.channel))return null;
 if(v.action==='contact_lookup'&&!['wa','tg','max','call'].includes(v.channel))return null;
 if(v.action==='evidence_search'){
  const scoped=extras.includes('filter')&&extras.includes('offset');
  if(typeof v.query!=='string'||v.query.trim()!==v.query||v.query.length>80||/[\x00-\x1f\x7f]/.test(v.query)||v.query.length<3&&!(scoped&&v.query==='')||extras.length&&!scoped||scoped&&(!['all','review','unknown','expired','revoked','verified','temporary','excluded'].includes(v.filter)||!Number.isSafeInteger(v.offset)||v.offset<0||v.offset>200000||v.offset%20!==0))return null;
 }
 if(v.action==='evidence_verify'&&(!permissionEvidenceValid_({basis:v.basis,channels:v.channels,purpose:v.purpose,evidence:v.evidence,expiresDay:v.expiresDay,verifiedAt:'2000-01-01T00:00:00Z',verifiedBy:'1',...(extras.includes('script')?{script:v.script}:{})})))return null;
 if(v.action==='archive_test'&&v.confirm!=='TEST_PROFILE')return null;
 if(v.action==='outcome'){
   if(!Array.isArray(v.selected)||!v.selected.length||v.selected.length>WEB_OUTCOME_KEYS_.length||new Set(v.selected).size!==v.selected.length||
     v.selected.some(x=>!WEB_OUTCOME_KEYS_.includes(x))||(v.selected.includes('call_missed')&&(v.selected.length!==1||v.channel!=='call'))||
     (v.selected.includes('booked')&&v.selected.includes('not_now'))||custom&&(v.selected.includes('booked')||v.stay)||typeof v.note!=='string'||v.note.length>240||typeof v.stay!=='boolean'||
     !(extras.includes('dictionaryVersion')?Number.isSafeInteger(v.dictionaryVersion)&&v.dictionaryVersion>=2&&v.dictionaryVersion<=999999999&&dynTagShape_(v.selected,extras.includes('reasons')?v.reasons:[],extras.includes('needs')?v.needs:[]):analyticsTags_(v.selected,extras.includes('reasons')?v.reasons:[],extras.includes('needs')?v.needs:[])))return null;
 }
 // Canonical operation identity excludes short-lived authentication; selected order is semantically irrelevant.
 const command={action:v.action};fields[v.action].forEach(k=>command[k]=k==='selected'?WEB_OUTCOME_KEYS_.filter(x=>v.selected.includes(x)):k==='channels'?PERMISSION_CHANNELS_.filter(x=>v.channels.includes(x)):v[k]);
 if(v.action==='outcome'){if(v.dictionaryVersion)command.dictionaryVersion=v.dictionaryVersion;if(v.reasons?.length)command.reasons=v.dictionaryVersion?v.reasons.slice().sort():analyticsOrderedTags_(v.reasons,AN_REASONS_);if(v.needs?.length)command.needs=v.dictionaryVersion?v.needs.slice().sort():analyticsOrderedTags_(v.needs,AN_NEEDS_);}
 if(v.action==='contact_edit')command.profile=crmProfileNormalize_(v.profile);
 if(v.action==='sent'&&v.note)command.note=v.note;
  if(extras.includes('scriptUse')){const u=v.scriptUse;command.scriptUse={campaignId:u.campaignId,revision:u.revision,kind:u.kind,...(u.kind==='manual'?{}:{role:u.role,variant:u.variant})};}
 if(v.action==='evidence_verify'&&extras.includes('script'))command.script=v.script;
 if(custom){command.nextDueDay=v.nextDueDay;command.nextGoal=v.nextGoal;}
 if(['catalog','report','report_export','evidence_search'].includes(v.action))extras.forEach(k=>command[k]=v[k]);
 return {requestId:v.requestId,initData:v.initData,command,release:v.release||'',session:v.session||'',clientBuild:v.clientBuild||''};
}
function webDigest_(command){
 return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(command),Utilities.Charset.UTF_8)
   .map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}
// UX-02: authorized read-only day workspace. No task mutation or implicit allocation.
// PERF-06B0: reuse pure, invocation-local indexes for a single snapshot only.
function recentStageIndex_(s){
 const recent=new Map();
 for(const r of s.activities)if(['reply','interest','feedback','objection','referral','talked','booked','not_now'].includes(r.kind))recent.set(r.id,r);
 return recent;
}
function dayWorkspace_(s,a,now,evidenceEnabled=false,projection){
 const d=day_(now),p=roster_(s,a,d),ids=new Set(p?p.ids:[]),touched=projection?projection.touched:touched_(s,a,d);
 const rows=[],summary={active:0,overdue:0,today:0,remaining:0,done:0,waiting:0,deferred:0,excluded:0},recent=projection?projection.recent:recentStageIndex_(s);
 for(const c of mine_(s,a)){
  if(c.testArchived)continue;
  const inPlan=ids.has(c.id),done=touched.has(c.id),excluded=['invalid','optout'].includes(c.status),closed=c.status==='closed';
  const task=s.followups[c.id],due=task?.due||c.due||'',dueDay=due?day_(due):'';
  const actionable=!excluded&&!closed&&scriptQueueAllowed_(s,c,now),paused=s.cfg.paused&&c.phase==='first';
  const dueNow=actionable&&!paused&&(dueDay?dueDay<=d:c.status==='ready');
  if(!inPlan&&!done&&!(actionable&&(c.status==='claimed'||dueNow)))continue;
  // A contacted person can still have an open task today. Completion and workload are separate.
  const group=excluded?'excluded':closed?(done?'done':'excluded'):paused?'deferred':c.status==='claimed'?'active':dueNow&&dueDay&&dueDay<d?'overdue':
    dueNow?'today':done?'done':dueDay>d?'deferred':c.status==='waiting'?'waiting':'remaining';
  rows.push({id:c.id,rev:c.rev,name:c.fullName,stage:STAGES[stage_(s,c,recent)].label,status:c.status,
    group,inPlan,done,canOpen:!excluded,...(s.mode==='PILOT'?{workLane:permissionReady_(c,d,evidenceEnabled)?'communication':'preparation'}:{}),...(c.eligible===false?{communicationUnverified:true}:{}),dueDay,goal:task?FU_GOALS_[task.goal]:'',tracked:!!task,paused,...visitInfo_(c,d)});
  summary[group]++;
 }
 const order=['active','overdue','today','remaining','done','waiting','deferred','excluded'];
 rows.sort((x,y)=>order.indexOf(x.group)-order.indexOf(y.group)||
   (x.dueDay||'9999').localeCompare(y.dueDay||'9999')||visitCompare_(x,y)||x.id.localeCompare(y.id));
 // Fixed upper bound for off-plan display; never truncate the assigned plan or contacted rows.
 const priority=rows.filter(r=>r.inPlan||r.done),extra=rows.filter(r=>!r.inPlan&&!r.done);
 const shown=new Set([...priority,...extra.slice(0,100)].map(r=>r.id));
 return {schema:1,day:d,planCreated:!!p,planSize:priority.filter(r=>r.inPlan).length,
  planDone:priority.filter(r=>r.inPlan&&r.done).length,contacted:touched.size,...(s.mode==='PILOT'?{communicationReady:priority.filter(r=>r.inPlan&&r.workLane==='communication'&&!r.done&&!['excluded','done','deferred'].includes(r.group)).length,internalOnly:priority.filter(r=>r.inPlan&&r.workLane==='preparation'&&!['excluded','done'].includes(r.group)).length,internalAutoLimitReached:!!p&&p.ids.length>=p.quota&&!rows.some(r=>!r.paused&&['active','overdue','today','remaining'].includes(r.group)&&(!r.done||r.group==='active'))&&!Object.values(s.contacts).some(c=>c.status==='new'&&!c.owner&&permissionReady_(c,d,evidenceEnabled))}:{}),
  groups:summary,activeId:rows.find(r=>r.group==='active')?.id||null,rows:rows.filter(r=>shown.has(r.id)),hiddenOffPlan:Math.max(0,extra.length-100)};
}

// UX-03: current relationship-stage distribution, not historical conversion.
const CATALOG_PAGE_=20;
const CATALOG_SCOPES_=['all','mine','available'];
function catalogScope_(c,a){return c.owner===a||(!c.owner&&c.status==='new');}
function catalogQuery_(w){
 return typeof w.query==='string'&&w.query.length<=80&&w.query.trim()===w.query&&
   !/[\u0000-\u001f\u007f]/.test(w.query)&&CATALOG_SCOPES_.includes(w.scope)&&
   (['all','due'].includes(w.stage)||Object.prototype.hasOwnProperty.call(STAGES,w.stage))&&
   Number.isSafeInteger(w.offset)&&w.offset>=0&&w.offset<=10000&&w.offset%(w.pageSize??CATALOG_PAGE_)===0&&
   (w.pageSize===undefined?w.generation===undefined:w.pageSize===10&&(w.offset===0?w.generation===undefined:typeof w.generation==='string'&&/^\d{4}-\d{2}-\d{2}:\d+$/.test(w.generation)));
}
// The journal revision alone cannot detect an in-place seed import or a visit-date change.
// Fingerprint the actual ordered page set; two independent 32-bit accumulators are used
// as a non-security change detector. Keep the existing day:digits wire grammar so that
// old clients AND a rolled-back GAS can accept a stale token and safely reset pagination.
function catalogGeneration_(s,d,rows){
 const base=d+':'+s.seen.size;
 if(s.mode!=='PILOT')return base;
 const input=JSON.stringify(rows.map(r=>[r.id,r.lastVisitDay||'']));
 let a=2166136261,b=5381;
 for(let i=0;i<input.length;i++){const c=input.charCodeAt(i);a=Math.imul(a^c,16777619)>>>0;b=(Math.imul(b,33)^c)>>>0;}
 return base+'9'+String(a).padStart(10,'0')+String(b).padStart(10,'0');
}
function clientCatalog_(s,a,now,w){
 require_(catalogQuery_(w),'Invalid catalog query');
 const d=day_(now),recent=new Map();
 for(const r of s.activities)if(['reply','interest','feedback','objection','referral','talked','booked','not_now'].includes(r.kind))recent.set(r.id,r);
 const all=Object.values(s.contacts).filter(c=>catalogScope_(c,a)&&
   (w.scope==='all'||w.scope==='mine'&&c.owner===a||w.scope==='available'&&!c.owner)&&matches_(c,w.query));
 const counts=Object.fromEntries(['all','due',...Object.keys(STAGES)].map(k=>[k,0])),rows=[];
 for(const c of all){
   const stage=stage_(s,c,recent),own=c.owner===a,blocked=['invalid','optout'].includes(c.status),closed=c.status==='closed';
   const due=s.followups[c.id]?.due||c.due||'',dueDay=due?day_(due):'';
   const paused=s.cfg.paused&&c.phase==='first';
   const isDue=own&&!blocked&&!closed&&!paused&&scriptQueueAllowed_(s,c,now)&&(dueDay?dueDay<=d:c.status==='ready');
   counts.all++;counts[stage]++;if(isDue)counts.due++;
   if(w.stage!=='all'&&(w.stage==='due'?!isDue:stage!==w.stage))continue;
   rows.push({id:c.id,rev:c.rev,name:c.fullName,stage:STAGES[stage].label,stageKey:stage,status:c.status,
     scope:own?'mine':'available',dueDay:own?dueDay:'',isDue,paused,...visitInfo_(c,d),
     canOpen:own&&!blocked,canTake:!own&&!paused&&c.status==='new'&&!c.owner});
 }
 rows.sort((x,y)=>Number(y.isDue)-Number(x.isDue)||STAGES[x.stageKey].rank-STAGES[y.stageKey].rank||visitCompare_(x,y)||
   (s.mode==='PILOT'?x.id.localeCompare(y.id):x.name.localeCompare(y.name,'ru')||x.id.localeCompare(y.id)));
 const pageSize=w.pageSize??CATALOG_PAGE_,generation=catalogGeneration_(s,d,rows),reset=pageSize===10&&w.offset>0&&w.generation!==generation;
 const offset=reset?0:Math.min(w.offset,Math.max(0,Math.floor((rows.length-1)/pageSize)*pageSize));
 return {schema:1,query:w.query,scope:w.scope,stage:w.stage,offset,pageSize,total:rows.length,
   ...(pageSize===10?{generation,reset}:{}),counts,rows:rows.slice(offset,offset+pageSize),hasPrevious:offset>0,hasNext:offset+pageSize<rows.length};
}

// UX-04: explicit grouped history, legacy records labeled separately.
function cardHistory_(s,c,a,offset=0){
 require_(c.owner===a&&!['optout','invalid'].includes(c.status)&&Number.isSafeInteger(offset)&&offset>=0&&offset<=200000&&offset%20===0,'Invalid history scope');
 const rows=[],mapped=new Set(Object.values(s.interactions).map(r=>r.actionKey));
 for(const r of Object.values(s.interactions)){
   if(r.clientId!==c.id||r.actor!==a&&!(c.historyOwners||[]).includes(r.actor))continue;
   rows.push({day:r.day,at:r.at,label:r.action==='sent'?'Отправка отмечена':r.action==='multi'?r.selected.map(outcomeLabel_).join(' · '):ACTION[r.action]||r.action,
     note:r.note||'',channel:CHANNELS[r.channel]||'Не указан',basis:'explicit',corrected:!!s.interactionVoids[r.id],confirmedContact:r.facts.confirmedContact,version:r.configVersion,
     reasons:(r.reasons||[]).map(k=>dynHistoricalLabel_(s,r,'reason',k,AN_REASONS_)),needs:(r.needs||[]).map(k=>dynHistoricalLabel_(s,r,'need',k,AN_NEEDS_)),key:r.id});
 }
 for(const [i,r] of s.activities.entries()){
   if(r.id!==c.id||r.actor!==a&&!(c.historyOwners||[]).includes(r.actor)||mapped.has(r.actionKey))continue;
   rows.push({day:r.day,at:r.at,label:ACTION[r.kind]||r.kind,note:r.note||'',channel:CHANNELS[r.actualChannel]||'Не указан',
     basis:'legacy',corrected:false,confirmedContact:null,version:r.version,reasons:[],needs:[],key:'legacy:'+String(i).padStart(8,'0')});
 }
 rows.sort((x,y)=>Date.parse(y.at)-Date.parse(x.at)||y.key.localeCompare(x.key,'en',{numeric:true}));
 const page=rows.slice(offset,offset+20).map(({key,...r})=>r),last=rows.find(r=>!r.corrected&&r.label!=='Заметка');
 return {offset,pageSize:20,total:rows.length,hasNext:offset+page.length<rows.length,rows:page,
   latestNote:rows.find(r=>!r.corrected&&r.note)?.note||'',last:last?{day:last.day,label:last.label,channel:last.channel,basis:last.basis}:null};
}

// UX-06: recent task transitions, separate from communication history.
function taskTimeline_(s,c,a){
 const rows=Object.values(s.followupEvents).filter(r=>r.clientId===c.id&&(r.actor===a||(c.historyOwners||[]).includes(r.actor)));
 return rows.slice(-10).reverse().map(r=>({day:day_(r.at),kind:r.disposition,from:r.before?day_(r.before.due):'',to:r.after?day_(r.after.due):'',goal:r.after?FU_GOALS_[r.after.goal]:'',corrected:!!s.followupVoids[r.id]}));
}
// Internal template preparation is not an outreach authorization.
function crmDraftPreviewAllowed_(s,c,a,d){
 return crmProfileEditable_(s,c,a)&&c.eligible===false&&!c.permissionEvidence&&c.workGrant!==null&&!currentWorkGrant_(c,d)&&['claimed','ready','waiting'].includes(c.status)&&!(s.cfg.paused&&c.phase==='first');
}
function webSnapshot_(s,a,now,cardId,historyOffset=0,evidenceEnabled=false){
 const d=day_(now),p=roster_(s,a,d),mine=mine_(s,a),active=mine.find(c=>c.status==='claimed'),v=stats_(s,d,a);
 const touched=touched_(s,a,d),quality=creditQuality_(s,a,d),recent=recentStageIndex_(s);
 const c=cardId?s.contacts[cardId]:active;
 const own=c&&c.owner===a&&!['optout','invalid'].includes(c.status)?c:null;
 let card=null;
 if(own){
   const canRecord=['claimed','ready'].includes(own.status),canSend=canRecord&&own.eligible!==false&&!(s.cfg.paused&&own.phase==='first');
   const history=cardHistory_(s,own,a,historyOffset),task=s.followups[own.id],due=task?.due||own.due||'',grant=own.permissionEvidence&&!evidenceEnabled?null:currentWorkGrant_(own,d);
   card={id:own.id,rev:own.rev,name:own.fullName,phone:own.phone,stage:STAGES[stage_(s,own,recent)].label,...visitInfo_(own,d),
     status:own.status,phase:own.phase,...(own.eligible===false?{communicationUnverified:true,canRecordSent:canRecord,...(grant?{allowedChannel:grant.channel,permissionPurpose:grant.purpose,permissionDay:d}:{})}:{}),...(own.testArchived?{testArchived:true}:{}),canContact:!own.testArchived&&(own.eligible!==false||!!grant)&&['claimed','ready','waiting'].includes(own.status)&&!(s.cfg.paused&&own.phase==='first'),due:own.due,followup:s.followups[own.id]?copy_(s.followups[own.id]):null,canRecord,canSend,canResume:['queued','waiting','ready'].includes(own.status)&&!(s.cfg.paused&&own.phase==='first'),
     script:own.permissionEvidence?(permissionReady_(own,d,evidenceEnabled)&&!(s.cfg.paused&&own.phase==='first')?String(own.permissionEvidence.evidence?.script||'').split('{name}').join(own.firstName):''):(canSend||grant&&!own.testArchived&&!(s.cfg.paused&&own.phase==='first'))?templateFor_(s,own).text:'',scriptVersion:own.version,...(!own.permissionEvidence&&(own.eligible!==false||grant)&&!own.testArchived&&!['closed','invalid','optout'].includes(own.status)&&!(s.cfg.paused&&own.phase==='first')?{help:helpProjection_(s,own,task)}:{}),nextDueDay:due?day_(due):'',nextGoal:task?FU_GOALS_[task.goal]:'',lastNote:history.latestNote,lastInteraction:history.last,taskTimeline:taskTimeline_(s,own,a),
     ...(s.mode==='PILOT'?{contactProfile:crmProfile_(own),canEditContact:crmProfileEditable_(s,own,a),profileHistory:(s.profileChanges?.[own.id]||[]).slice(-10).reverse()}:{}),
     history:history.rows,historyPage:{schema:1,offset:history.offset,pageSize:history.pageSize,total:history.total,hasNext:history.hasNext},...(crmDraftPreviewAllowed_(s,own,a,d)?{draftScript:templateFor_(s,own).text,draftHelp:helpProjection_(s,own,task)}:{})};
 }
 if(card&&s.mode==='DEMO'&&s.scriptAssignments?.[own.id])scriptCardMessages_(s,own,card,now);
 const u=s.undo[a],uc=u&&s.contacts[u.id];
 return {mode:s.mode||'DEMO',day:d,goal:s.cfg.goal,defaultMessenger:s.cfg.defaultMessenger||'wa',paused:s.cfg.paused,capabilities:{catalog:1,cardHistory:1},
   progress:{count:touched.size,quota:p?p.quota:s.cfg.quota,basis:quality.basis,legacyActivityRows:quality.legacyActivityRows,planCreated:!!p,
     creditedSlots:p?Math.min(p.quota,touched.size):null,
     quotaRate:p&&creditPlan_(s,a,d)&&!quality.legacyActivityRows?Math.min(p.quota,touched.size)/p.quota:null},
   planCreated:!!p,plan:(p?p.ids:[]).map(id=>s.contacts[id]).filter(c=>c&&c.owner===a).map(c=>({id:c.id,rev:c.rev,name:c.fullName,stage:STAGES[stage_(s,c,recent)].label,status:c.status,due:c.due,done:touched.has(c.id),canOpen:!['optout','invalid'].includes(c.status)})),
   dayWorkspace:dayWorkspace_(s,a,now,evidenceEnabled,{touched,recent}),
   followupSummary:followReport_(s,{from:d,to:d,actor:a},now).backlog,
   due:mine.filter(x=>scriptQueueAllowed_(s,x,now)&&(x.status==='ready'||x.status==='waiting'&&x.due&&x.due<=now)).length,
   report:{sent:v.sent,follow:v.follow,answers:v.answers,interest:v.interest,feedback:v.feedback,booked:v.booked,missed:v.missed,channels:channelStats_(s,d,a)},
   card,undoKey:u&&uc&&uc.owner===a&&uc.rev===u.rev&&Date.parse(now)-Date.parse(u.at)>=0&&Date.parse(now)-Date.parse(u.at)<=600000&&!['optout','invalid'].includes(uc.status)?u.key:null};
}

// AN-02: bounded read-only reports. Reuse AN-01 facts and plan denominators.
const REPORT_DAYS_=Object.freeze({today:1,week:7,month:30});
function reportQuery_(w){
 if(!w||!['mine','team'].includes(w.scope)||typeof w.period!=='string')return false;
 const has=k=>Object.prototype.hasOwnProperty.call(w,k);
 if(w.period==='custom'){
   if(!followDay_(w.from)||!followDay_(w.to)||w.from>w.to||(Date.parse(w.to)-Date.parse(w.from))/86400000>=90)return false;
 }else if(!Object.prototype.hasOwnProperty.call(REPORT_DAYS_,w.period)||has('from')||has('to'))return false;
 return (!has('campaignKey')||typeof w.campaignKey==='string'&&/^(campaign|legacy-epoch):[1-9][0-9]{0,15}$/.test(w.campaignKey))&&
   (!has('channel')||AN_CHANNELS_.includes(w.channel))&&(!has('employee')||w.scope==='team'&&typeof w.employee==='string'&&/^[1-9][0-9]{0,15}$/.test(w.employee));
}
function reportSummary_(v){
 return {interactions:v.interactions,attempts:v.attempts,messagesSent:v.messagesSent,confirmedClients:v.confirmedClients,
   attemptedClients:v.attemptedClients,repliedClients:v.repliedClients,interestClients:v.interestClients,
   feedbackClients:v.feedbackClients,bookingReportedClients:v.bookingReportedClients,missedCallAttempts:v.missedCallAttempts,
   plan:v.plan,quality:{legacyActivityRows:v.quality.legacyActivityRows,unknownChannelInteractions:v.quality.unknownChannelInteractions,
   verifiedBookings:v.quality.verifiedBookings,verifiedAttendance:v.quality.verifiedAttendance}};
}

// AN-03: first observed confirmed contact; client/campaign unit, scoped journal.
function cohortReport_(s,filter,asOf){
 require_(filter&&followDay_(filter.from)&&followDay_(filter.to)&&filter.from<=filter.to&&analyticsTime_(asOf)&&filter.to<=day_(asOf),'Invalid cohort window');
 const cutoff=Date.parse(asOf),today=day_(asOf),scope=r=>!filter.actor||r.actor===filter.actor;
 const known=Object.values(s.interactions),mapped=new Set(known.map(r=>r.actionKey)),groups=new Map(),legacy=new Map();
 const key=(campaign,client)=>JSON.stringify([campaign,client]);
 for(const r of s.activities)if(scope(r)&&r.kind!=='note'&&!mapped.has(r.actionKey)&&Date.parse(r.at)<=cutoff){
   const k=key(analyticsCampaign_(s,r.version).key,r.id),at=Date.parse(r.at);
   if(!legacy.has(k)||legacy.get(k)>at)legacy.set(k,at);
 }
 for(const r of known){
   if(!scope(r)||Date.parse(r.at)>cutoff||s.interactionVoids[r.id]&&Date.parse(s.interactionVoids[r.id].at)<=cutoff)continue;
   const k=key(r.campaignKey,r.clientId);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);
 }
 const entries=[];let priorLegacyExcluded=0;
 for(const [k,rows] of groups){
   // Stable timestamp sort preserves journal order for ties.
   rows.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
   const i=rows.findIndex(r=>r.facts.confirmedContact);if(i<0)continue;
   const first=rows[i];if(first.day<filter.from||first.day>filter.to||filter.campaignKey&&first.campaignKey!==filter.campaignKey||filter.channel&&first.channel!==filter.channel)continue;
   if(legacy.has(k)&&legacy.get(k)<=Date.parse(first.at)){priorLegacyExcluded++;continue;}
   // An explicit exclusion preceding entry is not an eligible first contact.
   if(rows.slice(0,i).some(r=>r.facts.invalid||r.facts.optout))continue;
   entries.push({first,rows:rows.slice(i)});
 }
 const blank=()=>({entered:0,replied:0,interest:0,booked:0,allBookings:0,withoutInterest:0,withoutOrderedPath:0,excludedAfterEntry:0});
 function add(v,f){for(const k of Object.keys(v))v[k]+=f[k];}
 function result(v){return {...v,rates:Object.fromEntries(['replied','interest','booked','allBookings'].map(k=>[k,v.entered?v[k]/v.entered:null])),
   transitions:{replyToInterest:v.replied?v.interest/v.replied:null,interestToBooking:v.interest?v.booked/v.interest:null}};}
 function horizon(n){
   const observed=blank(),mature=blank(),days=new Map(),campaigns=new Map(),channels=new Map(),scripts=new Map();
   for(const e of entries){
     // N MSK calendar days including entry; mature after the last day ends.
     const end=day_(due_(e.first.at,n-1)),isMature=end<today,f=blank();f.entered=1;
     let reply=false,interest=false,anyInterest=false,booked=false,allBookings=false,withoutInterest=false,withoutPath=false;
     for(const r of e.rows){
       if(r.day>end)break;
       const x=r.facts;
       if(x.invalid||x.optout){f.excludedAfterEntry=1;break;}
       if(x.reply)reply=true;
       if(x.interest){anyInterest=true;if(reply)interest=true;}
       if(x.bookingReported){allBookings=true;if(!anyInterest)withoutInterest=true;if(interest)booked=true;else withoutPath=true;}
     }
     f.replied=Number(reply);f.interest=Number(interest);f.booked=Number(booked);f.allBookings=Number(allBookings);
     f.withoutInterest=Number(withoutInterest);f.withoutOrderedPath=Number(withoutPath);
     add(observed,f);if(isMature)add(mature,f);
     const d=e.first.day;if(!days.has(d))days.set(d,{observed:blank(),mature:blank()});const day=days.get(d);add(day.observed,f);if(isMature)add(day.mature,f);
     // Attribution is to the first recorded contact, not causal credit or outcome channel.
     const channel=AN_CHANNELS_.includes(e.first.channel)?e.first.channel:'unknown';
     if(!channels.has(channel))channels.set(channel,{observed:blank(),mature:blank()});const ch=channels.get(channel);add(ch.observed,f);if(isMature)add(ch.mature,f);
     const version=Number.isSafeInteger(e.first.configVersion)?e.first.configVersion:null,phase=SCRIPTS.includes(e.first.scriptPhase)?e.first.scriptPhase:'unknown',sk=JSON.stringify([version,phase]);
     if(!scripts.has(sk))scripts.set(sk,{version,phase,observed:blank(),mature:blank()});const sg=scripts.get(sk);add(sg.observed,f);if(isMature)add(sg.mature,f);
     const c=e.first.campaignKey;if(!campaigns.has(c))campaigns.set(c,{key:c,label:e.first.campaignLabel,at:e.first.at,observed:blank(),mature:blank()});
     const campaign=campaigns.get(c);if(e.first.at>campaign.at){campaign.at=e.first.at;campaign.label=e.first.campaignLabel;}add(campaign.observed,f);if(isMature)add(campaign.mature,f);
   }
   const sorted=[...campaigns.values()].sort((a,b)=>b.observed.entered-a.observed.entered||a.key.localeCompare(b.key));
   const scriptRows=[...scripts.values()].sort((a,b)=>(b.version??0)-(a.version??0)||a.phase.localeCompare(b.phase));
   return {days:n,observed:result(observed),mature:result(mature),stillObserving:observed.entered-mature.entered,
     firstChannels:AN_CHANNELS_.map(channel=>({channel,observed:result(channels.get(channel)?.observed||blank()),mature:result(channels.get(channel)?.mature||blank())})),
     firstScripts:scriptRows.slice(0,20).map(g=>({version:g.version,phase:g.phase,observed:result(g.observed),mature:result(g.mature)})),omittedFirstScripts:Math.max(0,scriptRows.length-20),
     byDay:[...days.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([day,v])=>({day,observed:result(v.observed),mature:result(v.mature)})),
     campaigns:sorted.slice(0,10).map(c=>({key:c.key,label:c.label,observed:result(c.observed),mature:result(c.mature)})),omittedCampaigns:Math.max(0,sorted.length-10)};
 }
 return {schema:1,unit:'client_campaign',basis:'first_observed_confirmed',scope:filter.actor?'mine':'team',
   entryPeriod:{from:filter.from,to:filter.to},quality:{priorLegacyExcluded,legacyNotReconstructed:true,manualOnly:true},horizons:{7:horizon(7),30:horizon(30)}};
}


// AN-04/05: period activity is not a conversion denominator. No note/text inference.
function reportInsights_(s,filter,period){
 const rows=Object.values(s.interactions).filter(r=>!s.interactionVoids[r.id]&&r.day>=filter.from&&r.day<=filter.to&&(!filter.actor||r.actor===filter.actor)&&(!filter.campaignKey||r.campaignKey===filter.campaignKey)&&(!filter.channel||r.channel===filter.channel));
 const unique=(rs,k)=>new Set(rs.filter(r=>r.facts[k]).map(r=>r.clientId)).size;
 function activity(rs){
   return {interactions:rs.length,attempts:rs.filter(r=>r.facts.attempt).length,sent:rs.filter(r=>r.facts.sent).length,
     missed:rs.filter(r=>r.facts.missedCall).length,dialogue:unique(rs,'dialogue'),confirmed:unique(rs,'confirmedContact'),
     replies:unique(rs,'reply'),interest:unique(rs,'interest'),bookings:unique(rs,'bookingReported')};
 }
 const scripts=new Map();
 for(const r of rows){
   const key=JSON.stringify([r.configVersion,r.scriptPhase]);
   if(!scripts.has(key))scripts.set(key,{version:r.configVersion,phase:r.scriptPhase,rows:[]});
   scripts.get(key).rows.push(r);
 }
 const groups=[...scripts.values()].sort((a,b)=>b.version-a.version||a.phase.localeCompare(b.phase));
 const taxonomy=period.taxonomy,withLabels=(t,labels,prefix)=>({...t,byCode:Object.fromEntries(Object.entries(t.byCode).map(([k,v])=>[k,{label:labels[k],...v,...(prefix==='need'?{group:s.dynamicConfig?.dictionaries.find(x=>x.id==='need.'+k)?.group||(['yoga','meditation','breathwork','relaxation'].includes(k)?'direction':['morning','daytime','evening','weekdays','weekends','schedule'].includes(k)?'time':['format','group','individual','online'].includes(k)?'format':'need')}: {})}]))});
 const feedback={feedbackClients:unique(rows,'feedback'),referralClients:unique(rows,'referral'),
   objectionClients:unique(rows,'objection'),notNowClients:unique(rows,'notNow'),
   optoutClients:unique(rows,'optout'),invalidClients:unique(rows,'invalid'),missedCallAttempts:rows.filter(r=>r.facts.missedCall).length};
 return {schema:1,channels:AN_CHANNELS_.map(channel=>({channel,...activity(rows.filter(r=>r.channel===channel))})),
   total:activity(rows),scripts:groups.slice(0,20).map(g=>({version:g.version,phase:g.phase,...activity(g.rows)})),
   omittedScriptGroups:Math.max(0,groups.length-20),feedback,
   reasons:withLabels(taxonomy.reasons,AN_REASONS_),needs:withLabels(taxonomy.needs,AN_NEEDS_,'need'),
   quality:{unknownChannelInteractions:period.quality.unknownChannelInteractions,legacyActivityRows:period.quality.legacyActivityRows,
     scriptExposureVerified:false,sentTextVerified:false,feedbackSentimentMeasured:false}};
}


// AN-06: bounded, authorized filters; campaign identifiers are stable, not labels.
function reportEmployees_(s,staff){
 const ids=new Set(staff),valid=id=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));
 for(const r of s.activities||[])if(valid(r.actor))ids.add(r.actor);
 for(const r of Object.values(s.interactions||{}))if(valid(r.actor))ids.add(r.actor);
 for(const k of Object.keys(s.plans||{})){const id=k.split(':')[0];if(valid(id))ids.add(id);}
 return [...ids];
}
function reportOptions_(s,a,staff,admins){
 const admin=admins.includes(a),seen=new Set(),campaigns=[];
 const own=new Set(Object.values(s.interactions).filter(r=>r.actor===a).map(r=>r.campaignKey));
 const versions=Object.keys(s.versions).map(Number).sort((a,b)=>a-b),index=new Map();let previous=null,prevVersion=0,prevExplicit=false;
 for(const v of versions){const cfg=s.versions[v],c={key:cfg.campaignIdentity?.id||(!prevExplicit&&previous&&prevVersion===v-1&&previous.label===cfg.campaign?previous.key:'legacy-epoch:'+v),label:cfg.campaign};index.set(v,c);previous=c;prevVersion=v;prevExplicit=!!cfg.campaignIdentity;}
 for(const r of s.activities)if(r.actor===a&&index.has(r.version))own.add(index.get(r.version).key);
 const current=index.get(s.cfg.version).key;
 for(const v of versions.reverse()){
   const c=index.get(v);
   if(seen.has(c.key)||!admin&&c.key!==current&&!own.has(c.key))continue;
   seen.add(c.key);if(campaigns.length<100)campaigns.push(c);
 }
 return {campaigns,omittedCampaigns:Math.max(0,seen.size-100),employees:admin?reportEmployees_(s,staff):[]};
}
function reportCsv_(r){
 const rows=[['section','metric','value','denominator'],['metadata','scope',r.scope,''],['metadata','from',r.period.from,''],['metadata','to',r.period.to,''],['metadata','timezone',r.period.timezone,''],['metadata','as_of',r.asOf,'']];
 for(const [k,v] of Object.entries(r.filters))rows.push(['filter',k,v,'']);
 for(const [k,v] of Object.entries(r.summary))if(typeof v==='number')rows.push(['summary',k,v,'']);
 if(r.comparison){rows.push(['comparison','from',r.comparison.period.from,''],['comparison','to',r.comparison.period.to,''],['comparison','partial_today',r.comparison.partialToday,'']);for(const [k,v] of Object.entries(r.comparison.summary))if(typeof v==='number')rows.push(['previous_summary',k,v,'']);for(const a of r.comparison.channels||[])for(const k of ['confirmed','replies'])rows.push(['previous_channel_'+a.channel,k,a[k],'']);for(const a of r.comparison.scripts||[])for(const k of ['confirmed','replies'])rows.push(['previous_script_'+a.version+'_'+a.phase,k,a[k],'']);}
 if(r.summary.plan)for(const k of ['quota','achieved','knownPersonDays','unknownPersonDays','rate'])rows.push(['plan',k,r.summary.plan[k],k==='rate'?r.summary.plan.quota:'']);
 for(const [k,v] of Object.entries(r.summary.quality))rows.push(['quality',k,v,'']);
 for(const d of r.trend)rows.push(['day',d.day,d.confirmedClients,'']);
 for(const h of Object.values(r.funnel.horizons))for(const basis of ['observed','mature']){
   const v=h[basis];for(const k of ['entered','replied','interest','booked','allBookings','withoutInterest','withoutOrderedPath','excludedAfterEntry'])rows.push(['cohort_'+h.days+'_'+basis,k,v[k],v.entered]);
 }
 for(const a of r.insights.channels)for(const k of ['interactions','attempts','sent','missed','dialogue','confirmed','replies','interest','bookings'])rows.push(['channel_'+a.channel,k,a[k],'']);
 for(const a of r.insights.scripts)for(const k of ['interactions','attempts','confirmed','replies','bookings'])rows.push(['script_'+a.version+'_'+a.phase,k,a[k],'']);
 for(const [k,v] of Object.entries(r.insights.feedback))rows.push(['feedback',k,v,'']);
 for(const kind of ['reasons','needs']){
   const t=r.insights[kind];rows.push([kind,'known',t.knownClients,t.eligibleClients],[kind,'unknown',t.unknownClients,t.eligibleClients]);
   for(const [k,v] of Object.entries(t.byCode))rows.push([kind,k,v.clients,v.denominator??t.knownClients]);
 }
 if(r.followup){for(const [k,v] of Object.entries(r.followup.backlog))rows.push(['followup_backlog',k,v,'']);for(const [k,v] of Object.entries(r.followup.cohort))rows.push(['followup_cohort',k,v,k==='rate'?r.followup.cohort.finalizedDenominator:'']);}
 if(r.scriptUse){const p=r.scriptUse;rows.push(['template_meta','basis',p.basis,''],['template_meta','window',p.window,''],['template_meta','unknown_sends',p.unknownSends,p.summary.sends],['template_meta','omitted_groups',p.omittedGroups,'']);for(const g of [p.summary,...p.groups]){const section=g.campaignId?'template_'+[g.campaignId,g.revision,g.channel,g.kind,g.role,g.variant??''].join('_'):'template_total';for(const [k,v] of Object.entries(g))if(typeof v==='number'&&k!=='revision'&&k!=='variant')rows.push([section,k,v,k==='sends'||k==='recipients'?'':g.recipients]);}}
  const escape=v=>{let s=v==null?'':String(v);if(typeof v==='string'&&/^[\s]*[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 return {schema:1,filename:'crm-report-'+r.period.from+'-'+r.period.to+'.csv',csv:rows.map(row=>row.map(escape).join(',')).join('\r\n'),asOf:r.asOf};
}

// SCRIPT-07B3A: period-bounded last-text-touch association, not causal conversion.
// Process all eligible assigned history before applying scope/channel filters so a
// later unknown or out-of-scope send cannot be skipped to credit an older template.
function scriptUseReport_(s,filter,asOf){
 const metrics=['reply','interest','feedback','booking','purchase','attendance','return','referral','goal','refused'];
 const groups=new Map(),totals={sends:0,recipients:new Set(),...Object.fromEntries(metrics.map(k=>[k,0]))};
 const events=new Map(),assignments=s.scriptAssignments||{};
 function add(r,kind){
  const a=assignments[r.clientId],rev=Number(r.actionKey.split(':').pop());
  if(!a||rev<a.rev||Date.parse(r.at)<Date.parse(a.at)||Date.parse(r.at)>Date.parse(asOf)||day_(r.at)>filter.to)return;
  if(kind==='fact'&&(r.campaignId!==a.campaignId||r.revision!==a.revision))return;
  if(!events.has(r.clientId))events.set(r.clientId,[]);
  events.get(r.clientId).push({r,kind,rev});
 }
 for(const r of Object.values(s.interactions))if(!s.interactionVoids[r.id])add(r,'interaction');
 for(const r of Object.values(s.scriptFacts||{}))if(!s.scriptFactVoids?.[r.id])add(r,'fact');
 let unknownSends=0,unassociated=0;
 for(const [client,rows] of events){
  const a=assignments[client],campaign=scriptRegistryVersion_(s,a.campaignId,a.revision);
  if(!campaign)continue;
  rows.sort((x,y)=>Date.parse(x.r.at)-Date.parse(y.r.at)||x.rev-y.rev);
  let last=null,ended=false;const seen=new Set();
  for(const e of rows){
   const r=e.r,day=day_(r.at),scoped=!filter.actor||r.actor===filter.actor,within=day>=filter.from&&day<=filter.to;
   if(e.kind==='interaction'&&r.facts.sent){
    const u=r.scriptUse,kind=u?.kind||'unknown',role=u?.role||'',variant=u?.variant??null;
    const key=JSON.stringify([a.campaignId,a.revision,r.channel,kind,role,variant]);
    const included=within&&scoped&&(!filter.campaignKey||r.campaignKey===filter.campaignKey)&&(!filter.channel||r.channel===filter.channel);
    last={key,included};
    if(included){
     if(!groups.has(key))groups.set(key,{campaignId:a.campaignId,revision:a.revision,campaign:campaign.name,channel:r.channel,kind,role,variant,sends:0,recipients:new Set(),...Object.fromEntries(metrics.map(k=>[k,0]))});
     const g=groups.get(key);g.sends++;g.recipients.add(client);totals.sends++;totals.recipients.add(client);if(kind==='unknown')unknownSends++;
    }
    continue;
   }
   const kinds=e.kind==='fact'?[r.kind]:scriptFactKinds_(r);
   const stop=kinds.includes('optout')||kinds.includes('invalid')||kinds.includes('refused')||e.kind==='interaction'&&r.facts.closed;
   if(!ended&&!stop&&(kinds.includes(campaign.criterion)||campaign.criterion==='manual'&&kinds.includes('manual_success'))){kinds.push('goal');ended=true;}
   if(stop)ended=true;
   for(const k of kinds){
    if(!metrics.includes(k)||seen.has(k))continue;
    seen.add(k);
    if(!within||!scoped)continue;
    if(!last?.included){if(!filter.channel&&!filter.campaignKey)unassociated++;continue;}
    const g=groups.get(last.key);g[k]++;totals[k]++;
   }
   if(stop)last=null;
  }
 }
 const finalize=g=>({...g,recipients:g.recipients.size,rates:Object.fromEntries(metrics.map(k=>[k,g.recipients.size?g[k]/g.recipients.size:null]))});
 const all=[...groups.values()].sort((x,y)=>y.sends-x.sends||x.campaignId.localeCompare(y.campaignId)||x.revision-y.revision||x.channel.localeCompare(y.channel)||x.kind.localeCompare(y.kind)||x.role.localeCompare(y.role)||(x.variant??-1)-(y.variant??-1));
 return {schema:1,basis:'staff_reported_last_text_touch',window:'same_period_first_milestone',summary:finalize(totals),unknownSends,unassociatedMilestones:filter.channel||filter.campaignKey?null:unassociated,groups:all.slice(0,100).map(finalize),omittedGroups:Math.max(0,all.length-100)};
}
// SALES S1: fixed team management targets; effective on the MSK day edited, never backdated.
// FIN-01: one daily closing report, immutable revisions; balances are never summed.
const FINANCE_AMOUNTS_=['cash','cashless','revenue'];
function financeDay_(day){return followDay_(day)&&day>='2000-01-01';}
function financeMoney_(v){return Number.isSafeInteger(v)&&v>=0&&v<=10000000000;}
function financeCommand_(w){return financeDay_(w.day)&&Number.isSafeInteger(w.expected)&&w.expected>=0&&FINANCE_AMOUNTS_.every(k=>financeMoney_(w[k]))&&typeof w.comment==='string'&&w.comment.length<=240&&!/[\x00-\x1f\x7f]/.test(w.comment);}
function financeSame_(a,b){return !!a&&FINANCE_AMOUNTS_.every(k=>a[k]===b[k])&&a.comment===b.comment;}
function financeApply_(s,op){
 const list=s.shiftReports?.[op.day]||[],prior=list[list.length-1];
 require_(Object.keys(op).sort().join('|')==='actor|at|cash|cashless|comment|day|revenue|revision|type'&&typeof op.actor==='string'&&/^[1-9]\d{0,15}$/.test(op.actor)&&analyticsTime_(op.at)&&financeCommand_({...op,expected:list.length})&&op.day<=day_(op.at)&&op.revision===list.length+1&&(!prior||op.at>=prior.at)&&!financeSame_(prior,op),'Invalid shift revision');
 if(!s.shiftReports)s.shiftReports=Object.create(null);
 (s.shiftReports[op.day]||(s.shiftReports[op.day]=[])).push(copy_(op));
}
function financeRubles_(minor){return String(Math.floor(minor/100))+(minor%100?','+String(minor%100).padStart(2,'0'):'')+' ₽';}
function financeMessage_(r){return r.day.slice(8)+'.'+r.day.slice(5,7)+'\nНал: '+financeRubles_(r.cash)+'\nБезнал: '+financeRubles_(r.cashless)+'\nВыручка: '+financeRubles_(r.revenue);}
function financeProjection_(s,day,now){
 const month=day.slice(0,7),history=s.shiftReports?.[day]||[],current=history.length?history[history.length-1]:null;
 const end=month===day_(now).slice(0,7)?day_(now):new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
 const rows=Object.entries(s.shiftReports||{}).filter(([d])=>d.startsWith(month+'-')&&d<=end).map(([d,h])=>({day:d,revenue:h[h.length-1].revenue,revision:h.length})).sort((a,b)=>a.day.localeCompare(b.day));
 return {schema:1,day,month,report:current?copy_(current):null,history:history.slice(-30).reverse().map(copy_),historyCount:history.length,message:current?financeMessage_(current):null,publication:'not_connected',rows,total:rows.length?rows.reduce((n,r)=>n+r.revenue,0):null,reportedDays:rows.length,calendarDays:Number(end.slice(8))};
}
function financeWeb_(s,a,w,request,now,key,digest){
 if(!financeDay_(w.day)||w.day>day_(now))return {ok:false,code:'REQUEST'};
 if(s.seen.has(key)){
  const r=s.webReceipts[key];if(w.action!=='finance_save'||!r||r.digest!==digest||r.action!==w.action||r.shiftDay!==w.day)return {ok:false,code:'CONFLICT'};
  return {ok:true,replayed:true,finance:financeProjection_(s,w.day,now),financeSaved:{id:r.id,revision:r.shiftRevision}};
 }
 if(w.action==='finance_read')return {ok:true,finance:financeProjection_(s,w.day,now)};
 if(!financeCommand_(w))return {ok:false,code:'REQUEST'};
 const history=s.shiftReports?.[w.day]||[],prior=history[history.length-1];
 if(w.expected!==history.length)return {ok:false,code:'STALE'};
 if(financeSame_(prior,w))return {ok:false,code:'REQUEST'};
 const op={type:'shift_close_v1',actor:a,at:now,day:w.day,revision:w.expected+1,cash:w.cash,cashless:w.cashless,revenue:w.revenue,comment:w.comment};
 const receipt={actor:a,id:request.requestId,digest,action:w.action,shiftDay:w.day,shiftRevision:op.revision};
 analyticsCheckRow_(s,[op],key,'tg:'+a,receipt);financeApply_(s,op);
 return {ok:true,finance:financeProjection_(s,w.day,now),financeSaved:{id:request.requestId,revision:op.revision},row:[key,now,'tg:'+a,'',w.action,s.cfg.version,JSON.stringify({ops:[op],receipt}),'OK']};
}
const KPI_TARGETS_=['first','repeat','unique','replies','feedback','reasons','needs','interest','bookings','overdue'];
const KPI_METRICS_=KPI_TARGETS_.slice(0,-1).concat(['paid','returned','overdue']);
const KPI_PERIODS_=['today','week','month'];
function kpiGoalCommand_(w){
 return !!w&&Number.isSafeInteger(w.expected)&&w.expected>=0&&KPI_TARGETS_.includes(w.metric)&&KPI_PERIODS_.includes(w.period)&&(w.value===null||Number.isSafeInteger(w.value)&&w.value>=0&&w.value<=100000);
}
function kpiGoalAt_(s,metric,period,to){
 const key=metric+':'+period,history=s.kpiGoals||[];
 for(let i=history.length-1;i>=0;i--){const x=history[i];if(x.metric+':'+x.period===key&&day_(x.at)<=to)return x.value;}
 return null;
}
function kpiGoalProjection_(s){
 const history=s.kpiGoals||[],values={};
 for(const x of history)values[x.metric+':'+x.period]=x.value;
 return {revision:history.length,values,history:history.slice(-15).reverse().map(x=>({revision:x.revision,at:x.at,metric:x.metric,period:x.period,value:x.value}))};
}
function kpiApplyGoal_(s,op){
 const history=s.kpiGoals||[],last=history[history.length-1];
 require_(Object.keys(op).sort().join('|')==='actor|at|metric|period|revision|type|value'&&
  typeof op.actor==='string'&&/^[1-9]\d{0,15}$/.test(op.actor)&&analyticsTime_(op.at)&&(!last||Date.parse(op.at)>=Date.parse(last.at))&&
  op.revision===history.length+1&&kpiGoalCommand_({...op,expected:history.length})&&
  kpiGoalAt_(s,op.metric,op.period,day_(op.at))!==op.value,'Invalid KPI goal revision');
 if(!s.kpiGoals)s.kpiGoals=[];
 s.kpiGoals.push(copy_(op));
}
function kpiFacts_(s,filter,period,follow,now){
 // Classification is global before personal/campaign/channel filters. Journal order breaks equal timestamps.
 const within=r=>r.day>=filter.from&&r.day<=filter.to&&(!filter.actor||r.actor===filter.actor)&&(!filter.campaignKey||r.campaignKey===filter.campaignKey)&&(!filter.channel||filter.channel===r.channel);
 const all=Object.values(s.interactions),mapped=new Set(all.map(r=>r.actionKey)),legacyBefore=new Map();
 for(const r of s.activities)if(r.kind!=='note'&&!mapped.has(r.actionKey)){const at=Date.parse(r.at);if(!legacyBefore.has(r.id)||at<legacyBefore.get(r.id))legacyBefore.set(r.id,at);}
 const prior=new Set(),rows=all.filter(r=>!s.interactionVoids[r.id]&&Date.parse(r.at)<=Date.parse(now)).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 let first=0,repeat=0,unclassified=0;
 for(const r of rows)if(r.facts.confirmedContact){
   if(within(r)){if(prior.has(r.clientId))repeat++;else if(legacyBefore.has(r.clientId)&&legacyBefore.get(r.clientId)<=Date.parse(r.at))unclassified++;else first++;}
   prior.add(r.clientId);
 }
 const observed=rows.filter(within),known=observed.length>0,quality=period.quality.legacyActivityRows;
 const complete=known&&quality===0;
 const knownTags=k=>{const t=period.taxonomy[k];return t.knownClients||(!t.eligibleClients&&known?0:null);};
 const followKnown=!!follow&&Object.values(s.followupEvents).some(r=>Date.parse(r.at)<=Date.parse(now)&&[r.before,r.after].some(t=>t&&(!filter.actor||t.actor===filter.actor)&&(!filter.campaignKey||t.campaignKey===filter.campaignKey)));
 const v={first:known?(unclassified&&first===0?null:first):null,repeat:known?(unclassified&&repeat===0?null:repeat):null,unique:known?period.confirmedClients:null,replies:known?period.repliedClients:null,feedback:known?period.feedbackClients:null,
  reasons:known?knownTags('reasons'):null,needs:known?knownTags('needs'):null,interest:known?period.interestClients:null,bookings:known?period.bookingReportedClients:null,paid:null,returned:null,overdue:followKnown?follow.backlog.overdue:null};
 return {values:v,complete,unclassified,known,quality};
}
function kpiReport_(s,w,filter,period,previousFilter,previousPeriod,follow,now){
 const current=kpiFacts_(s,filter,period,follow,now),prev=kpiFacts_(s,previousFilter,previousPeriod,null,now);
 // Team targets are not personal, channel or campaign quotas. Custom windows of exactly 1/7/30 days use the matching target cadence; other lengths have no target.
 const days=(Date.parse(filter.to)-Date.parse(filter.from))/86400000+1, cadence=w.period==='custom'?({1:'today',7:'week',30:'month'})[days]:w.period;
 const team=w.scope==='team'&&!filter.actor&&!filter.channel&&!filter.campaignKey&&KPI_PERIODS_.includes(cadence);
 const rows=KPI_METRICS_.map(metric=>{
   const fact=current.values[metric],previous=prev.values[metric],plan=team&&KPI_TARGETS_.includes(metric)&&(metric!=='overdue'||filter.to===day_(now))?kpiGoalAt_(s,metric,cadence,filter.to):null;
   const comparable=current.complete&&prev.complete&&fact!==null&&previous!==null&&(metric!=='first'&&metric!=='repeat'||!current.unclassified&&!prev.unclassified)&&(!['reasons','needs'].includes(metric)||(period.taxonomy[metric].unknownClients===0&&previousPeriod.taxonomy[metric].unknownClients===0));
   const tag=metric==='reasons'||metric==='needs'?period.taxonomy[metric]:null;
   const qualified=current.complete&&(metric!=='first'&&metric!=='repeat'||!current.unclassified)&&(!tag||tag.unknownClients===0);
   return {metric,plan,fact,rate:qualified&&metric!=='overdue'&&plan>0&&fact!==null?fact/plan:null,delta:comparable?fact-previous:null,
    partial:fact!==null&&(metric==='overdue'||!qualified)};
 });
 // Current statuses of contacted/recorded clients only, restricted to currently permitted ownership.
 const ids=new Set(Object.values(s.interactions).filter(r=>!s.interactionVoids[r.id]&&r.day>=filter.from&&r.day<=filter.to&&(!filter.actor||r.actor===filter.actor)&&(!filter.campaignKey||filter.campaignKey===r.campaignKey)&&(!filter.channel||filter.channel===r.channel)).map(r=>r.clientId));
 const statuses={};
 for(const id of ids){const c=s.contacts[id];if(c&&!c.testArchived&&(!filter.actor||c.owner===filter.actor))statuses[c.status]=(statuses[c.status]||0)+1;}
 return {schema:1,rows,teamTargets:team,targetCadence:team?cadence:null,unclassified:current.unclassified,observed:current.known,legacyRows:current.quality,
  research:{statuses,coveredClients:Object.values(statuses).reduce((a,b)=>a+b,0),motivation:null,readiness:null}};
}
function reportRead_(s,a,w,now,staff,admins,enabled){
 if(!staff.includes(a))return {ok:false,code:'AUTH'};
 if(!reportQuery_(w))return {ok:false,code:'REQUEST'};
 if(w.scope==='team'&&!admins.includes(a))return {ok:false,code:'FORBIDDEN'};
 if(enabled!==true)return {ok:false,code:'DISABLED'};
 const today=day_(now),to=w.period==='custom'?w.to:today,from=w.period==='custom'?w.from:day_(due_(now,1-REPORT_DAYS_[w.period]));
 if(to>today)return {ok:false,code:'REQUEST'};
 const options=reportOptions_(s,a,staff,admins);
 if(w.employee&&!options.employees.includes(w.employee))return {ok:false,code:'FORBIDDEN'};
 if(w.campaignKey&&!options.campaigns.some(c=>c.key===w.campaignKey))return {ok:false,code:'REQUEST'};
 const days=(Date.parse(to)-Date.parse(from))/86400000+1;
 const filter={from,to,...(w.scope==='mine'?{actor:a}:w.employee?{actor:w.employee}:{}),...(w.campaignKey?{campaignKey:w.campaignKey}:{}),...(w.channel?{channel:w.channel}:{})};
 const period=analyticsPeriod_(s,filter),summary=reportSummary_(period),follow=w.channel?null:followReport_(s,filter,now);
 // Same filters, previous nonoverlapping calendar window. A current partial day is disclosed.
 const prevTo=new Date(Date.parse(from)-86400000).toISOString().slice(0,10),prevFrom=new Date(Date.parse(from)-days*86400000).toISOString().slice(0,10);
 const previousFilter={...filter,from:prevFrom,to:prevTo},previousPeriod=analyticsPeriod_(s,previousFilter),previous=reportSummary_(previousPeriod);
 const previousInsights=reportInsights_(s,previousFilter,previousPeriod);
 const comparison={schema:1,period:{from:prevFrom,to:prevTo},summary:previous,partialToday:to===today,
   channels:previousInsights.channels.map(x=>({channel:x.channel,confirmed:x.confirmed,replies:x.replies})),
   scripts:previousInsights.scripts.map(x=>({version:x.version,phase:x.phase,confirmed:x.confirmed,replies:x.replies})),
   omittedScriptGroups:previousInsights.omittedScriptGroups,
   comparablePlan:summary.plan?.rate!=null&&previous.plan?.rate!=null&&summary.plan.basis===previous.plan.basis};

 // Partition once for daily projections. Full journal mapping is preserved for legacy detection.
 const daily=Object.create(null),mapped=new Set(Object.values(s.interactions).map(r=>r.actionKey));
 for(let i=days-1;i>=0;i--){const d=new Date(Date.parse(to)-i*86400000).toISOString().slice(0,10);daily[d]={interactions:Object.create(null),interactionVoids:s.interactionVoids,activities:[],plans:Object.create(null)};}
 for(const [id,r] of Object.entries(s.interactions))if(daily[r.day]&&(!filter.actor||r.actor===filter.actor))daily[r.day].interactions[id]=r;
 for(const r of s.activities)if(daily[r.day]&&(!filter.actor||r.actor===filter.actor)&&!mapped.has(r.actionKey))daily[r.day].activities.push(r);
 for(const [k,p] of Object.entries(s.plans)){const [actor,d]=k.split(':');if(daily[d]&&(!filter.actor||actor===filter.actor))daily[d].plans[k]=p;}
 const trend=Object.entries(daily).map(([d,ds])=>{const v=analyticsPeriod_(ds,{...filter,from:d,to:d});return {day:d,confirmedClients:v.confirmedClients,plan:v.plan};});
 // Team total includes historical actors; breakdown is explicitly current authorized staff.
 const members=w.scope==='team'?(w.employee?[w.employee]:options.employees).map(actor=>({actor,summary:reportSummary_(analyticsPeriod_(s,{...filter,actor}))})): [];
 return {ok:true,report:{schema:1,scope:w.scope,periodKey:w.period,period:{from,to,timezone:'Europe/Moscow'},asOf:now,
   summary,comparison,trend,kpi:kpiReport_(s,w,filter,period,previousFilter,previousPeriod,follow,now),filters:{campaignKey:w.campaignKey||'',channel:w.channel||'',employee:w.employee||''},funnel:cohortReport_(s,filter,now),insights:reportInsights_(s,filter,period),...(s.mode==='DEMO'?{scriptUse:scriptUseReport_(s,filter,now)}:{}),followup:follow?{backlog:follow.backlog,cohort:follow.cohort,reschedules:follow.reschedules,quality:follow.quality}:null,members}};
}

function webPlan_(loaded,a,request,now,staff,admins,digest,analyticsEnabled=false,creditEnabled=false,permissionEvidenceEnabled=false,contactLookupEnabled=false,pilotMatrixEnabled=false,financeEnabled=false){
 const s=loaded.state,w=request.command,key='m:'+a+':'+request.requestId;
 const absent=staffPaused_(s,a);if(absent&&!['home','catalog','open','history','report','report_export'].includes(w.action))return {ok:false,code:'DISABLED',staffPaused:true};
 if(['finance_read','finance_save'].includes(w.action)){
  if(!staff.includes(a)||!admins.includes(a))return {ok:false,code:'FORBIDDEN'};
  if(!financeEnabled)return {ok:false,code:'DISABLED'};
  return financeWeb_(s,a,w,request,now,key,digest);
 }
 if(['admin_config','archive_test','kpi_goal_set'].includes(w.action)&&(!staff.includes(a)||!admins.includes(a)))return {ok:false,code:'FORBIDDEN'};
 if(['admin_config','kpi_goal_set'].includes(w.action)&&!analyticsEnabled)return {ok:false,code:'DISABLED'};
 if(['report','report_export'].includes(w.action)){if(s.seen.has(key))return {ok:false,code:'CONFLICT'};if(w.action==='report_export'&&!admins.includes(a))return {ok:false,code:'FORBIDDEN'};const r=reportRead_(s,a,w,now,staff,admins,analyticsEnabled);return w.action==='report_export'&&r.ok?{ok:true,reportExport:reportCsv_(r.report)}:r;}
 const snap=(id,offset=0)=>{const x=webSnapshot_(s,a,now,id,offset,permissionEvidenceEnabled);if(pilotMatrixEnabled&&x.card&&s.mode==='PILOT')scriptPilotCardText_(s,s.contacts[x.card.id],x.card,now);if(s.dynamicConfig)x.dynamicConfig=dynConfigProjection_(s.dynamicConfig,admins.includes(a));if(financeEnabled===true&&staff.includes(a)&&admins.includes(a)&&!absent)x.capabilities.finance=1;x.capabilities.adminSettings=analyticsEnabled===true&&admins.includes(a)?1:0;if(x.capabilities.adminSettings)x.admin=adminProjection_(s,staff,admins);x.capabilities.catalogMore=1;x.capabilities.internalWork=1;x.capabilities.extraClients=creditEnabled===true&&creditPlan_(s,a,day_(now))?1:0;x.extra={available:s.cfg.paused?0:freeContacts_(s).length,aboveGoal:Math.max(0,x.progress.count-x.progress.quota)};x.capabilities.structuredOutcomes=analyticsEnabled===true?1:0;x.capabilities.scheduling=analyticsEnabled===true?1:0;x.capabilities.atomicOutcome=analyticsEnabled===true?1:0;x.capabilities.reports=analyticsEnabled===true?1:0;x.capabilities.teamReports=analyticsEnabled===true&&admins.includes(a)?1:0;x.capabilities.reportFilters=analyticsEnabled===true?1:0;x.capabilities.reportExport=analyticsEnabled===true&&admins.includes(a)?1:0;if(analyticsEnabled===true)x.reportOptions=reportOptions_(s,a,staff,admins);if(x.card){const c=s.contacts[x.card.id];x.card.canExclude=!c.testArchived;x.card.canNote=!c.testArchived;if(s.mode==='PILOT'&&c.owner===a&&!c.testArchived&&!['closed','optout','invalid'].includes(c.status)){if(c.eligible===false){x.card.canGrantPermission=!c.permissionEvidence&&['claimed','ready','waiting'].includes(c.status);x.card.canRevokePermission=!!c.workGrant;}else if(admins.includes(a)&&!s.followups[c.id]&&!touched_(s,a,day_(now)).has(c.id))x.card.canArchiveTest=true;}}if(s.mode==='PILOT'&&permissionEvidenceEnabled&&admins.includes(a))x.capabilities.permissionAdmin=1;if(x.card&&s.mode==='PILOT'){const c=s.contacts[x.card.id],e=c.permissionEvidence?.evidence,day=day_(now);x.card.workLane=permissionReady_(c,day,permissionEvidenceEnabled)?'communication':'preparation';if(c.permissionEvidence&&!permissionEvidenceEnabled){x.card.workLane='preparation';x.card.canContact=false;x.card.script='';delete x.card.help;delete x.card.allowedChannel;delete x.card.permissionPurpose;delete x.card.permissionDay;}if(permissionEvidenceEnabled&&c.eligible===false&&!c.testArchived){x.card.canVerifyEvidence=admins.includes(a)&&!['closed','optout','invalid'].includes(c.status);x.card.evidenceState=c.permissionEvidence?(e?(e.expiresDay<day?'expired':'verified'):'revoked'):'unknown';x.card.evidenceSummary=e?{basis:e.basis,channels:e.channels,purpose:e.purpose,expiresDay:e.expiresDay}:null;x.card.canUseEvidence=!!e&&e.channels.some(ch=>permissionEvidenceCurrent_(c,day,ch,e.purpose))&&['claimed','ready','waiting'].includes(c.status)&&!(s.cfg.paused&&c.phase==='first');}}if(x.card&&contactLookupEnabled)x.card.lookupChannels=crmContactLookupChannels_(s,s.contacts[x.card.id],a,day_(now));if(x.card)x.card.canSchedule=analyticsEnabled===true&&['claimed','ready','waiting','queued'].includes(x.card.status);if(analyticsEnabled===true&&x.card?.status==='waiting'&&x.card.phase!=='first')x.card.canRecord=true;if(absent){maintenanceProjection_({snapshot:x},true);x.workMaintenance=false;x.staffPaused=true;if(x.card){delete x.card.phone;delete x.card.contactProfile;x.card.canEditContact=false;delete x.card.allowedChannel;delete x.card.permissionPurpose;delete x.card.permissionDay;}x.capabilities.extraClients=0;x.capabilities.permissionAdmin=0;}return x;};
 if(s.seen.has(key)){
   const r=s.webReceipts[key];
   if(!r||r.digest!==digest||r.action!==w.action)return {ok:false,code:'CONFLICT'};
   const c=r.cardId&&s.contacts[r.cardId],active=mine_(s,a).find(x=>x.status==='claimed');
   const retained=c&&c.owner===a&&c.rev===r.cardRev&&(!active||active.id===c.id)?c.id:null;
   return {ok:true,replayed:true,receipt:r,snapshot:snap(retained)};
 }
 if(w.action==='kpi_goal_set'){
   const history=s.kpiGoals||[];
   if(!kpiGoalCommand_(w))return {ok:false,code:'REQUEST'};
   if(w.expected!==history.length)return {ok:false,code:'STALE',snapshot:snap(null)};
   if(kpiGoalAt_(s,w.metric,w.period,day_(now))===w.value)return {ok:false,code:'REQUEST'};
   const op={type:'kpi_goal_v1',revision:history.length+1,actor:a,at:now,metric:w.metric,period:w.period,value:w.value};
   const count=touched_(s,a,day_(now)).size,p=roster_(s,a,day_(now));
   const receipt={actor:a,id:request.requestId,digest,action:w.action,before:count,after:count,quota:p?p.quota:s.cfg.quota,outcomes:[],channel:null,cardId:null,cardRev:null};
   analyticsCheckRow_(s,[op],key,'tg:'+a,receipt);kpiApplyGoal_(s,op);
   return {ok:true,receipt,snapshot:snap(null),row:[key,now,'tg:'+a,'',w.action,s.cfg.version,JSON.stringify({ops:[op],receipt}),'OK']};
 }
 if(w.scriptUse!==undefined){
   if(s.mode!=='DEMO'||analyticsEnabled!==true)return {ok:false,code:'DISABLED'};
   const c=s.contacts[w.contactId];if(!c||c.owner!==a||c.rev!==w.rev)return {ok:false,code:'STALE'};
   if(w.action!=='sent'||w.channel==='call'||!scriptUseAllowed_(s,c,a,now,w.scriptUse))return {ok:false,code:'REQUEST'};
 }
 if(['script_fact','script_fact_undo'].includes(w.action)){
  if(s.mode!=='DEMO'||!analyticsEnabled)return {ok:false,code:'DISABLED'};
  const c=s.contacts[w.contactId];if(!c||c.owner!==a||c.rev!==w.rev||c.testArchived||['optout','invalid'].includes(c.status)||!s.scriptAssignments?.[c.id])return {ok:false,code:'STALE'};
  const prepared=scriptFactPrepare_(s,c,a,w,now);if(!prepared)return {ok:false,code:'REQUEST',snapshot:snap(c.id)};
  const count=touched_(s,a,day_(now)).size,p=roster_(s,a,day_(now));
  const receipt={actor:a,id:request.requestId,digest,action:w.action,before:count,after:count,quota:p?p.quota:s.cfg.quota,outcomes:[],channel:null,cardId:c.id,cardRev:c.rev+1};
  const ops=scriptFactCommit_(s,prepared,now);analyticsCheckRow_(s,ops,key,'tg:'+a,receipt);
  return {ok:true,receipt,snapshot:snap(c.id),row:[key,now,'tg:'+a,c.id,w.action,s.cfg.version,JSON.stringify({ops,receipt}),'OK']};
 }
 if(w.action==='extra'&&(!creditEnabled||!creditPlan_(s,a,day_(now))))return {ok:false,code:'DISABLED'};
 if((w.dictionaryVersion||w.reasons?.length||w.needs?.length||w.selected?.includes('reply')||w.action==='schedule'||w.nextDueDay||w.action==='sent'&&w.note)&&analyticsEnabled!==true)return {ok:false,code:'DISABLED'};
 if(w.nextDueDay&&!followDate_(w.nextDueDay,now))return {ok:false,code:'REQUEST'};
 if(w.action==='outcome'){
   if(w.dictionaryVersion){if(w.dictionaryVersion!==s.dynamicConfig?.version)return {ok:false,code:'CONFIG_STALE',snapshot:snap(w.contactId)};if(!dynTagAllowed_(s.dynamicConfig,w.selected,w.reasons||[],w.needs||[]))return {ok:false,code:'REQUEST'};}
   else if(s.dynamicConfig&&(w.reasons?.length||w.needs?.length))return {ok:false,code:'CONFIG_STALE',snapshot:snap(w.contactId)};
 }
 if(w.action==='home')return {ok:true,snapshot:snap(null)};
 if(w.action==='catalog'){const catalog=clientCatalog_(s,a,now,w);if(absent)for(const row of catalog.rows)row.canTake=false;return {ok:true,snapshot:snap(null),catalog};}
 if(w.action==='contact_edit'){
   const c=s.contacts[w.contactId],profile=crmProfileNormalize_(w.profile,day_(now));
   if(!crmProfileEditable_(s,c,a)||c.rev!==w.rev)return {ok:false,code:'STALE'};
   if(!profile||!crmProfileChanged_(crmProfile_(c),profile).length)return {ok:false,code:'REQUEST'};
   if(crmProfileDuplicate_(s,c.id,profile))return {ok:false,code:'DUPLICATE_CONTACT'};
   const op={type:Object.prototype.hasOwnProperty.call(profile,'preferredMessenger')?'contact_profile_v3':'contact_profile_v2',id:c.id,actor:a,at:now,rev:c.rev+1,profile};
   const count=touched_(s,a,day_(now)).size,p=roster_(s,a,day_(now));
   const receipt={actor:a,id:request.requestId,digest,action:w.action,before:count,after:count,quota:p?p.quota:s.cfg.quota,outcomes:[],channel:null,cardId:c.id,cardRev:op.rev};
   analyticsCheckRow_(s,[op],key,'tg:'+a,receipt);apply_(s,op);
   return {ok:true,receipt,snapshot:snap(c.id),row:[key,now,'tg:'+a,c.id,w.action,s.cfg.version,JSON.stringify({ops:[op],receipt}),'OK']};
 }
 if(w.action==='contact_lookup'){
   if(!contactLookupEnabled)return {ok:false,code:'DISABLED'};
   const c=s.contacts[w.contactId];
   if(!c||c.rev!==w.rev||!crmContactLookupChannels_(s,c,a,day_(now)).includes(w.channel))return {ok:false,code:'STALE'};
   return {ok:true,snapshot:snap(c.id)}; // read-only, no grant, receipt, row or outcome
 }
 if(w.action==='contact_check'){
   const c=s.contacts[w.contactId],g=c&&currentWorkGrant_(c,day_(now));
   if(s.mode!=='PILOT'||!c||c.owner!==a||c.rev!==w.rev||c.testArchived||!crmProfileTarget_(c,w.channel)||c.permissionEvidence&&!permissionEvidenceEnabled||c.eligible===false&&(!g||g.channel!==w.channel)||!['claimed','ready','waiting'].includes(c.status)||s.cfg.paused&&c.phase==='first')return {ok:false,code:'STALE'};
   return {ok:true,snapshot:snap(c.id)};
 }
 if(w.action==='open'||w.action==='history'){
   const c=s.contacts[w.contactId];if(!c||c.owner!==a||c.rev!==w.rev||['optout','invalid'].includes(c.status))return {ok:false,code:'STALE'};
   return {ok:true,snapshot:snap(c.id,w.action==='history'?w.offset:0)};
 }
 if(s.mode==='DEMO'&&s.scriptAssignments?.[w.contactId]&&w.nextDueDay&&['sent','outcome'].includes(w.action)){
  const c=s.contacts[w.contactId];if(c&&c.owner===a&&c.rev===w.rev){const next=w.action==='sent'?scriptSentTransition_(s,c,now):w.selected.includes('call_missed')?scriptMissedTransition_(s,c,now):scriptOutcomeTransition_(s,c,w.selected,now);if(next&&(!next.due||w.action==='outcome'&&!w.selected.includes('call_missed')))return {ok:false,code:'REQUEST',snapshot:snap(c.id)};}
 }
 const day=day_(now),newCredit=creditPlan_(s,a,day)||(!roster_(s,a,day)&&analyticsEnabled&&creditEnabled);
 const before=(newCredit?explicitTouched_(s,a,day):touched_(s,a,day)).size;
 const plan=plan_(s,{actor:a,kind:'web',input:'',web:w,analyticsEnabled,creditEnabled,permissionEvidenceEnabled},now,staff,admins);
 if(plan.code)return {ok:false,code:plan.code,snapshot:snap(null)};
 const after=touched_(s,a,day_(now)).size,p=roster_(s,a,day_(now));
 const receipt={actor:a,id:request.requestId,digest,action:w.action,before,after,quota:p?p.quota:s.cfg.quota,
   outcomes:w.action==='outcome'?w.selected:[],channel:w.channel||null,cardId:plan.response?.cardId||null,
   cardRev:plan.response?.cardId?s.contacts[plan.response.cardId].rev:null};
 const activity=plan.ops.find(x=>x.type==='activity'),change=plan.ops.find(x=>x.type==='contact');
 analyticsCheckRow_(s,plan.ops,key,'tg:'+a,receipt);
 const payload=JSON.stringify({ops:plan.ops,receipt});
 require_(payload.length<45000,'Event too large');
 // Single authoritative append under the same script lock as Telegram callbacks.
 const row=[key,now,'tg:'+a,activity?activity.record.id:change?change.id:'',w.action,s.cfg.version,payload,'OK'];
 return {ok:true,receipt,snapshot:snap(plan.response&&plan.response.cardId),row};
}
function workTransportGate_(cfg,req,p){
 if(cfg.mode!=='PILOT')return null;
 if(req.clientBuild!=='r7.5.12')return 'VERSION';
 if(p.getProperty('CRM_WORK_MAINTENANCE')==='yes'&&!['home','catalog','open','history','report','report_export','finance_read','evidence_search','evidence_view'].includes(req.command.action))return 'DISABLED';
 return null;
}
function maintenanceProjection_(result,maintenance){
 if(!result.snapshot)return result;
 const snap=result.snapshot;snap.workMaintenance=maintenance;if(!maintenance)return result;
 snap.undoKey=null;snap.capabilities.extraClients=0;
 if(snap.card){for(const k of ['canEditContact','canNote','canSchedule','canExclude','canRecord','canRecordSent','canSend','canContact','canResume','canGrantPermission','canRevokePermission','canArchiveTest','canVerifyEvidence','canUseEvidence'])snap.card[k]=false;snap.card.script='';delete snap.card.help;delete snap.card.lookupChannels;delete snap.card.draftScript;delete snap.card.draftHelp;delete snap.card.campaignPreview;}
 if(result.catalog)for(const r of result.catalog.rows)r.canTake=false;
 return result;
}
// Staff management is a separately authorized web operation under the existing script lock.
function staffWebProjection_(s,cfg,p,now){
 const requests=staffRequests_(p,now),active=new Set(cfg.staff),orphans=Object.create(null),loads=Object.create(null),d=day_(new Date(now).toISOString());const evidenceEnabled=p.getProperty('CRM_PERMISSION_EVIDENCE_ENABLED')==='yes';
 for(const c of Object.values(s.contacts))if(c.owner&&!c.testArchived&&!['closed','invalid','optout'].includes(c.status)){
  const l=loads[c.owner]||(loads[c.owner]={open:0,due:0,ready:0});l.open++;if(c.due&&day_(c.due)<=d)l.due++;if(permissionReady_(c,d,evidenceEnabled))l.ready++;
  if(!active.has(c.owner)||staffPaused_(s,c.owner))orphans[c.owner]=(orphans[c.owner]||0)+1;
 }
 const pending=Object.entries(requests).filter(([id])=>!active.has(id)).map(([id,r])=>({id,name:staffProfileLabel_(r.name,r.username,id),expires:r.expires}));
 const staff=cfg.staff.map(id=>({id,name:staffName_(p,id),admin:cfg.admins.includes(id),paused:staffPaused_(s,id),availabilityRev:s.staffAvailability?.[id]?.rev||0,load:loads[id]||{open:0,due:0,ready:0},today:s.plans&&s.activities?touched_(s,id,d).size:0}));
 const orphaned=Object.entries(orphans).map(([id,count])=>({id,name:staffName_(p,id),count,...(active.has(id)?{paused:true}:{})}));
 const expected=webDigest_({staff,pending,orphaned});
 return {schema:1,staff,pending,orphaned,expected};
}
// Caller holds the script lock. Separate durable audit from the client event journal.
// Preserve legacy property audit; new entries are written to the workbook.
function staffUsername_(v){return typeof v==='string'&&/^[A-Za-z0-9_]{1,32}$/.test(v)?v:'';}
function staffProfile_(u){return {name:staffDisplayName_([u?.first_name,u?.last_name].filter(x=>typeof x==='string').join(' ')),username:staffUsername_(u?.username)};}
function staffProfileLabel_(name,username,id){const n=staffDisplayName_(name||''),u=staffUsername_(username);return n+(n&&u?' · ':'')+(u?'@'+u:'')||id;}
function staffName_(p,id){return staffProfileLabel_(p.getProperty('CRM_STAFF_NAME_'+id),p.getProperty('CRM_STAFF_USERNAME_'+id),id);}
// Caller holds the script lock and has verified Telegram identity.
function staffRememberProfile_(cfg,p,id,profile){
 if(!cfg.staff.includes(id)||p.getProperty('CRM_WORK_MAINTENANCE')==='yes'||!profile)return false;
 const name=staffDisplayName_(profile.name||''),username=staffUsername_(profile.username);
 if(!name&&!username)return false;
 const nk='CRM_STAFF_NAME_'+id,uk='CRM_STAFF_USERNAME_'+id,updates={};
 if(name!==(p.getProperty(nk)||''))updates[nk]=name;
 if(username!==(p.getProperty(uk)||''))updates[uk]=username;
 if(Object.keys(updates).length)p.setProperties(updates,false);
 return true;
}
function staffRememberChatProfile_(event,cfg){
 if(!cfg.staff.includes(event.actor)||!event.profile)return;
 const lock=LockService.getScriptLock();if(!lock.tryLock(500))return;
 try{staffRememberProfile_(config_(),PropertiesService.getScriptProperties(),event.actor,event.profile);}finally{lock.releaseLock();}
}
// All callers must hold the existing script lock.
function staffAuditSheet_(cfg,create){
 const book=SpreadsheetApp.openById(cfg.sheetId),header=['UTC','Actor','Target','Action','Source','Request','Status'];
 let sheet=book.getSheetByName('Доступ сотрудников');
 if(!sheet&&create){sheet=book.insertSheet('Доступ сотрудников');sheet.appendRow(header);sheet.setFrozenRows(1);SpreadsheetApp.flush();}
 if(sheet)require_(sheet.getRange(1,1,1,header.length).getValues()[0].join('|')===header.join('|'),'Invalid staff audit header');
 return sheet;
}
function staffAuditFind_(sheet,source,key){
 if(!sheet||sheet.getLastRow()<2)return null;
 const matches=sheet.getRange(2,6,sheet.getLastRow()-1,1).createTextFinder(source+':'+key).matchEntireCell(true).findAll();
 require_(matches.length<=1,'Duplicate staff audit request');
 if(!matches.length)return null;
 const row=matches[0].getRow();return {row,values:sheet.getRange(row,1,1,7).getValues()[0]};
}
function staffAuditRecover_(cfg,p){
 const raw=p.getProperty('CRM_STAFF_ACCESS_PENDING');if(!raw)return;
 const t=JSON.parse(raw);
 require_(t.sheetId===cfg.sheetId&&['add','remove'].includes(t.action)&&/^[1-9]\d{0,15}$/.test(t.target),'Invalid staff recovery');
 const sheet=staffAuditSheet_(cfg,true);let entry=staffAuditFind_(sheet,t.source,t.key);
 if(!entry){sheet.appendRow([t.at,'tg:'+t.actor,'tg:'+t.target,t.action,t.source,t.source+':'+t.key,'PENDING']);SpreadsheetApp.flush();entry=staffAuditFind_(sheet,t.source,t.key);}
 require_(entry&&entry.values[1]==='tg:'+t.actor&&entry.values[2]==='tg:'+t.target&&entry.values[3]===t.action,'Audit identity mismatch');
 // Never re-grant access on recovery. Compare the durable epoch and membership.
 const membershipMatches=cfg.staff.includes(t.target)===(t.action==='add');
 const epochMatches=String(p.getProperty('CRM_STAFF_EPOCH_'+t.target))===t.epoch;
 // A mixed write is neither success nor a clean abort. Preserve the intent.
 require_(membershipMatches===epochMatches,'Partial staff access write; manual review required');
 const applied=membershipMatches&&epochMatches;
 const status=applied?'APPLIED':'ABORTED';
 require_(entry.values[6]==='PENDING'||entry.values[6]===status,'Audit status mismatch');
 sheet.getRange(entry.row,7).setValue(status);SpreadsheetApp.flush();
 if(applied&&t.action==='add'){const requests=staffRequests_(p,Date.now());delete requests[t.target];p.setProperty('CRM_STAFF_REQUESTS',JSON.stringify(requests));}
 p.deleteProperty('CRM_STAFF_ACCESS_PENDING');
}
function staffAccessCommit_(cfg,p,actor,target,action,now,source,key,editorRepair=false){
 require_(cfg.admins.includes(actor)&&!cfg.admins.includes(target)&&['add','remove'].includes(action),'Invalid staff access');
 require_(editorRepair?source==='editor_repair'&&action==='add'&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes':source!=='editor_repair'&&p.getProperty('CRM_WORK_MAINTENANCE')!=='yes','Maintenance');
 staffAuditRecover_(cfg,p);cfg=config_();
 require_(cfg.admins.includes(actor)&&!cfg.admins.includes(target),'Staff authority changed');
 const exists=cfg.staff.includes(target);require_(exists!==(action==='add'),'Stale staff access');
 const requests=staffRequests_(p,now),profile=requests[target];
 const staff=action==='add'?[...cfg.staff,target]:cfg.staff.filter(id=>id!==target);
 const values=staffChange_(cfg,{staff,admins:cfg.admins,expectedStaff:cfg.staff,expectedAdmins:cfg.admins});
 const sheet=staffAuditSheet_(cfg,true);require_(!staffAuditFind_(sheet,source,key),'Duplicate staff request');
 const epoch=String(Math.max(Math.floor(now/1000)+1,Number(p.getProperty('CRM_STAFF_EPOCH_'+target)||0)+1));
 const t={sheetId:cfg.sheetId,actor,target,action,source,key,epoch,at:new Date(now).toISOString()};
 p.setProperty('CRM_STAFF_ACCESS_PENDING',JSON.stringify(t));
 sheet.appendRow([t.at,'tg:'+actor,'tg:'+target,action,source,source+':'+key,'PENDING']);SpreadsheetApp.flush();
 const extras={['CRM_STAFF_EPOCH_'+target]:epoch,...(action==='add'&&profile?{['CRM_STAFF_NAME_'+target]:staffDisplayName_(profile.name||''),['CRM_STAFF_USERNAME_'+target]:staffUsername_(profile.username)}:{})};
 p.setProperties({...values,...extras},false);
 const next=config_();require_(next.staff.join(',')===values.CRM_STAFF_IDS&&next.admins.join(',')===values.CRM_ADMIN_IDS&&String(p.getProperty('CRM_STAFF_EPOCH_'+target))===epoch,'Staff readback mismatch');
 staffAuditRecover_(next,p);
 return next;
}
// Compare only identities explicitly tracked by the access audit. Initial/bootstrap staff
// cannot be inferred from this journal. A past add is not current authorization.
function staffConsistency_(cfg,p,rows){
 const last=new Map(),keys=new Set();let pending=0,applied=0;
 const identity=x=>typeof x==='string'&&/^tg:[1-9]\d{0,15}$/.test(x)&&Number.isSafeInteger(Number(x.slice(3)));
 for(const r of rows){
   require_(r.length===7&&identity(r[1])&&identity(r[2])&&r[1]!==r[2]&&['add','remove'].includes(r[3])&&['telegram','web','editor_repair'].includes(r[4])&&typeof r[5]==='string'&&r[5].startsWith(r[4]+':')&&r[5].length>r[4].length+1&&!keys.has(r[5])&&['APPLIED','ABORTED','PENDING'].includes(r[6]),'Invalid staff audit row');
   keys.add(r[5]);if(r[6]==='PENDING')pending++;if(r[6]!=='APPLIED')continue;
   applied++;last.set(r[2].slice(3),{id:r[2].slice(3),actor:r[1].slice(3),action:r[3],key:r[5]});
 }
 const missing=[...last.values()].filter(x=>x.action==='add'&&!cfg.staff.includes(x.id));
 const unexpected=[...last.values()].filter(x=>x.action==='remove'&&cfg.staff.includes(x.id));
 const intent=!!p.getProperty('CRM_STAFF_ACCESS_PENDING'),staged=!!p.getProperty('CRM_STAFF_CHANGE_JSON');
 const canRepair=cfg.mode==='PILOT'&&cfg.admins.length===1&&cfg.staff.length<100&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes'&&missing.length===1&&!unexpected.length&&!pending&&!intent&&!staged&&cfg.admins.includes(missing[0].actor);
 const digest=webDigest_({type:'staff-consistency-v1',sheetId:cfg.sheetId,staff:cfg.staff,admins:cfg.admins,rows,epochs:[...new Set([...cfg.staff,...last.keys()])].sort().map(id=>[id,p.getProperty('CRM_STAFF_EPOCH_'+id)]),intent,staged,maintenance:p.getProperty('CRM_WORK_MAINTENANCE')==='yes'});
 return {missing,unexpected,digest,summary:{schema:1,staff:cfg.staff.length,admins:cfg.admins.length,auditRows:rows.length,applied,tracked:last.size,missingApproved:missing.length,unexpectedActive:unexpected.length,pendingRows:pending,pendingIntent:intent,stagedLegacyChange:staged,consistent:!missing.length&&!unexpected.length&&!pending&&!intent&&!staged,repairEligible:canRepair}};
}
function staffConsistencyRead_(cfg,p){
 const sh=staffAuditSheet_(cfg,false),n=sh?sh.getLastRow():0;
 require_(n<=10001,'Staff audit exceeds review limit');
 return staffConsistency_(cfg,p,n>1?sh.getRange(2,1,n-1,7).getValues():[]);
}
// Editor-only reconciliation of a clean pending intent during maintenance.
function recoverCRMStaffAudit(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const cfg=config_(),p=PropertiesService.getScriptProperties();
  require_(cfg.mode==='PILOT'&&p.getProperty('CRM_WORK_MAINTENANCE')==='yes','Maintenance required');
  staffAuditRecover_(cfg,p);
  const result={...staffConsistencyRead_(config_(),p).summary,maintenance:true};
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function previewCRMStaffConsistency(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{const cfg=config_(),p=PropertiesService.getScriptProperties(),x=staffConsistencyRead_(cfg,p),result={...x.summary,readOnly:true,digest:x.digest};console.log(JSON.stringify(result));return result;}finally{lock.releaseLock();}
}
// Editor only: explicit owner reapproval of ONE target, exact current snapshot,
// under maintenance. Never restore access automatically from a historical row.
function repairCRMStaffConsistency(){
 const lock=LockService.getScriptLock();require_(lock.tryLock(5000),'CRM busy');
 try{
  const cfg=config_(),p=PropertiesService.getScriptProperties(),x=staffConsistencyRead_(cfg,p);
  require_(x.summary.repairEligible,'Staff repair not eligible');
  const raw=p.getProperty('CRM_STAFF_REPAIR_JSON');require_(raw&&raw.length<=1000,'Stage explicit owner approval');
  const a=JSON.parse(raw);
  require_(a&&Object.keys(a).sort().join(',')==='digest,target'&&a.digest===x.digest&&a.target===x.missing[0].id,'Repair approval differs from current audit');
  // Consume before mutation. Existing pending-intent recovery covers partial failure.
  p.deleteProperty('CRM_STAFF_REPAIR_JSON');
  const next=staffAccessCommit_(cfg,p,x.missing[0].actor,a.target,'add',Date.now(),'editor_repair',x.digest,true);
  const result={...staffConsistencyRead_(next,p).summary,repaired:true,maintenance:true};
  require_(result.consistent,'Staff repair readback mismatch');console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}
function staffWebAccess_(cfg,p,actor,target,operation,now,requestId){
 require_(operation!=='add'||!!staffRequests_(p,now)[target],'Missing request');
 return staffAccessCommit_(cfg,p,actor,target,operation,now,'web',requestId);
}
function staffWeb_(loaded,cfg,p,a,req,maintenance){
 if(!cfg.admins.includes(a))return {ok:false,code:'FORBIDDEN'};
 const w=req.command,now=Date.now(),s=loaded.state;
 if(staffPaused_(s,a)&&!['staff_view','staff_availability'].includes(w.action))return {ok:false,code:'DISABLED'};
 if(staffPaused_(s,a)&&w.action==='staff_availability'&&(w.target!==a||w.operation!=='resume'))return {ok:false,code:'DISABLED'};
 staffAuditRecover_(cfg,p);cfg=config_();
 let projection=staffWebProjection_(s,cfg,p,now);
 if(w.action==='staff_access'){
   const prior=staffAuditFind_(staffAuditSheet_(cfg,false),'web',req.requestId);
   if(prior){
     const v=prior.values;
     if(v[1]!=='tg:'+a||v[2]!=='tg:'+w.target||v[3]!==w.operation)return {ok:false,code:'CONFLICT'};
     if(v[6]==='APPLIED')return {ok:true,replayed:true,staffManagement:projection};
     return {ok:false,code:'STALE'};
   }
 }
 if(['staff_transfer','staff_availability'].includes(w.action)){
   const prior=s.webReceipts['m:'+a+':'+req.requestId];
   if(prior)return prior.action===w.action&&prior.digest===webDigest_(w)?{ok:true,replayed:true,staffManagement:projection}:{ok:false,code:'CONFLICT'};
 }
 if(w.action==='staff_view')return {ok:true,staffManagement:projection};
 if(maintenance)return {ok:false,code:'DISABLED',maintenance:true};
 if(w.expected!==projection.expected)return {ok:false,code:'STALE'};
 if(w.action==='staff_access'){
   if(cfg.admins.includes(w.target)||w.operation==='add'&&!projection.pending.some(x=>x.id===w.target)||w.operation==='remove'&&!projection.staff.some(x=>x.id===w.target))return {ok:false,code:'REQUEST'};
   cfg=staffWebAccess_(cfg,p,a,w.target,w.operation,now,req.requestId);
 }else if(w.action==='staff_availability'){
   const key='m:'+a+':'+req.requestId,at=new Date(now).toISOString();let op;
   if(s.seen.has(key))return {ok:false,code:'CONFLICT'};
   try{op=staffAvailabilityOp_(s,a,w.target,w.operation==='pause',cfg.staff,cfg.admins,at);}catch(_){return {ok:false,code:'REQUEST'};}
   if(journalCapacity_(loaded.history.getLastRow()).full)return {ok:false,code:'CAPACITY'};
   const receipt={actor:a,id:req.requestId,digest:webDigest_(w),action:w.action};
   analyticsCheckRow_(s,[op],key,'tg:'+a,receipt);apply_(s,op);
   loaded.history.appendRow([key,at,'tg:'+a,'',w.action,s.cfg.version,JSON.stringify({ops:[op],receipt}),'OK']);SpreadsheetApp.flush();
 }else{
   const key='m:'+a+':'+req.requestId;
   // Use a dedicated chat-style journal key for web transfer only via a new validated provenance branch.
   if(s.seen.has(key))return {ok:false,code:'CONFLICT'};
   if(!projection.orphaned.some(x=>x.id===w.target)||!cfg.staff.includes(w.recipient)||staffPaused_(s,w.recipient)||w.target===w.recipient)return {ok:false,code:'REQUEST'};
   const at=new Date(now).toISOString(),ops=staffTransferOps_(s,a,w.target,w.recipient,cfg.staff,cfg.admins,at);
   if(!ops.length)return {ok:false,code:'STALE'};
   if(journalCapacity_(loaded.history.getLastRow()).full)return {ok:false,code:'CAPACITY'};
   const receipt={actor:a,id:req.requestId,digest:webDigest_(w),action:'staff_transfer'};
   analyticsCheckRow_(s,ops,key,'tg:'+a,receipt);ops.forEach(op=>apply_(s,op));
   const payload=JSON.stringify({ops,receipt});require_(payload.length<45000,'Event too large');
   loaded.history.appendRow([key,at,'tg:'+a,'','staff_transfer',s.cfg.version,payload,'OK']);SpreadsheetApp.flush();
 }
 return {ok:true,staffManagement:staffWebProjection_(s,cfg,p,Date.now())};
}
// CRM-755 administrative queue: classification only, never grants or assignments.
function permissionReviewState_(c,d){
 if(c.testArchived||['closed','optout','invalid'].includes(c.status))return 'excluded';
 const e=c.permissionEvidence?.evidence;
 if(e)return permissionEvidenceValid_(e)&&e.channels.some(ch=>permissionEvidenceCurrent_(c,d,ch,e.purpose))?'verified':'expired';
 if(c.permissionEvidence)return 'revoked';
 return currentWorkGrant_(c,d)?'temporary':'unknown';
}
function permissionReviewSearch_(s,w,d){
 const counts={unknown:0,expired:0,revoked:0,verified:0,temporary:0,excluded:0},rows=[];
 for(const c of Object.values(s.contacts)){
  if(c.eligible!==false||c.testArchived)continue;
  const permission=permissionReviewState_(c,d);counts[permission]++;
  if(!matches_(c,w.query))continue;
  if(w.filter&&w.filter!=='all'&&(w.filter==='review'?!['unknown','expired'].includes(permission):permission!==w.filter))continue;
  rows.push({id:c.id,rev:c.rev,name:c.fullName,phoneSuffix:String(c.phone||'').slice(-4),status:c.status,permission});
 }
 rows.sort((a,b)=>a.id.localeCompare(b.id));
 const offset=Math.min(w.offset||0,Math.max(0,Math.floor((rows.length-1)/20)*20));
 return {schema:1,query:w.query,total:rows.length,rows:rows.slice(offset,offset+20),...(w.filter?{filter:w.filter,offset,counts}: {})};
}
// DATA-03 administrative endpoint, disabled by default; no outreach activation.
function permissionEvidenceWeb_(loaded,cfg,p,a,req,now,maintenance,digest){
 if(cfg.mode!=='PILOT'||!cfg.admins.includes(a))return {ok:false,code:'FORBIDDEN'};
 if(staffPaused_(loaded.state,a))return {ok:false,code:'DISABLED'};
 if(p.getProperty('CRM_PERMISSION_EVIDENCE_ENABLED')!=='yes')return {ok:false,code:'DISABLED'};
 const s=loaded.state,w=req.command,key='m:'+a+':'+req.requestId,c=s.contacts[w.contactId];
 if(w.action==='evidence_search'){
  return {ok:true,permissionSearch:permissionReviewSearch_(s,w,day_(now))};
 }
 // Existing positive seed profiles use legacy paths; do not activate evidence on them yet.
 if(!c||c.eligible!==false||c.testArchived)return {ok:false,code:'STALE'};
 const projection=()=>({id:c.id,rev:c.rev,name:c.fullName,status:c.status,evidence:c.permissionEvidence?copy_(c.permissionEvidence):null});
 if(s.seen.has(key)){
  const prior=s.webReceipts[key];return prior&&prior.digest===digest&&prior.action===w.action?{ok:true,replayed:true,permission:projection()}:{ok:false,code:'CONFLICT'};
 }
 if(c.rev!==w.rev)return {ok:false,code:'STALE'};
 if(w.action==='evidence_view')return {ok:true,permission:projection()};
 if(maintenance)return {ok:false,code:'DISABLED'};
 if(w.action==='evidence_revoke'&&!c.permissionEvidence?.evidence)return {ok:false,code:'REQUEST'};
 if(!['evidence_verify','evidence_revoke'].includes(w.action))return {ok:false,code:'REQUEST'};
 const evidence=w.action==='evidence_revoke'?null:{basis:w.basis,channels:w.channels,purpose:w.purpose,evidence:w.evidence,expiresDay:w.expiresDay,verifiedAt:now,verifiedBy:a,...(Object.prototype.hasOwnProperty.call(w,'script')?{script:w.script}:{})};
 let op;try{op=permissionEvidenceOp_(s,c.id,c.rev,a,now,evidence,cfg.admins);}catch(_){return {ok:false,code:'REQUEST'};}
 const receipt={actor:a,id:req.requestId,digest,action:w.action};
 analyticsCheckRow_(s,[op],key,'tg:'+a,receipt);apply_(s,op);
 const payload=JSON.stringify({ops:[op],receipt});require_(payload.length<45000,'Event too large');
 return {ok:true,permission:projection(),row:[key,now,'tg:'+a,c.id,w.action,s.cfg.version,payload,'OK']};
}
function webCRM_(e,cfg){
 const respond=x=>ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
 const req=webParse_(e.postData.contents);
 const reply=x=>respond(Object.assign({protocol:WEB_PROTOCOL_,release:CRM_RELEASE_,requestId:req?req.requestId:null},x));
 if(!req)return reply({ok:false,code:'REQUEST'});
 if(PropertiesService.getScriptProperties().getProperty('CRM_WEB_DEMO_ENABLED')!=='yes')return reply({ok:false,code:'DISABLED'});
 let lock,locked=false;
 try{
   const initialAuth=sessionAuth_(req,Math.floor(Date.now()/1000),cfg,c=>miniSign_(c,cfg.token));
   if(!initialAuth)return reply({ok:false,code:'AUTH'});const a=initialAuth.actor;
   lock=LockService.getScriptLock();locked=lock.tryLock(1500);
   if(!locked)return reply({ok:false,code:'BUSY'});
   cfg=config_();const auth=sessionAuth_(req,Math.floor(Date.now()/1000),cfg,c=>miniSign_(c,cfg.token));if(auth?.actor!==a)return reply({ok:false,code:'AUTH'});
   if(PropertiesService.getScriptProperties().getProperty('CRM_WEB_DEMO_ENABLED')!=='yes')return reply({ok:false,code:'DISABLED'});
   if(cfg.mode==='PILOT'&&req.release!==CRM_RELEASE_)return reply({ok:false,code:'VERSION'});
   const props=PropertiesService.getScriptProperties();let maintenance=cfg.mode==='PILOT'&&props.getProperty('CRM_WORK_MAINTENANCE')==='yes';
   try{staffRememberProfile_(cfg,props,a,auth.profile);}catch(_){/* Metadata must not block CRM. */}
   let gate=workTransportGate_(cfg,req,props);if(gate&&gate!=='DISABLED')return reply({ok:false,code:gate});
   const loaded=loadCRM_(cfg);
   if(legacySeedHoldCandidates_(loaded.state).length){maintenance=true;if(!['home','catalog','open','history','report','report_export','finance_read','evidence_search','evidence_view'].includes(req.command.action))gate='DISABLED';}
   if(['staff_view','staff_access','staff_transfer','staff_availability'].includes(req.command.action)){
     const result=staffWeb_(loaded,cfg,props,a,req,maintenance);return reply({...result,session:auth.session,sessionExpires:auth.expires,build:CRM_BUILD_});
   }
   if(SCRIPT_MATRIX_ACTIONS_.includes(req.command.action)){
     const result=scriptMatrixWeb_(loaded,cfg,props,a,req,new Date().toISOString(),webDigest_,()=>SpreadsheetApp.openById(cfg.sheetId),()=>SpreadsheetApp.flush(),()=>loadCRM_(cfg));
     return reply({...result,session:auth.session,sessionExpires:auth.expires,build:CRM_BUILD_});
   }
   if(gate==='DISABLED'&&!loaded.state.seen.has('m:'+a+':'+req.requestId))return reply({ok:false,code:'DISABLED',maintenance:true});
   const result=['evidence_search','evidence_view','evidence_verify','evidence_revoke'].includes(req.command.action)?
     permissionEvidenceWeb_(loaded,cfg,props,a,req,new Date().toISOString(),maintenance,webDigest_(req.command)):
     webPlan_(loaded,a,req,new Date().toISOString(),cfg.staff,cfg.admins,webDigest_(req.command),analyticsEnabled_(),creditEnabled_(),props.getProperty('CRM_PERMISSION_EVIDENCE_ENABLED')==='yes',props.getProperty('CRM_CONTACT_LOOKUP_ENABLED')==='yes',scriptMatrixPilotEnabled_(cfg,props),props.getProperty('CRM_FINANCE_V1_ENABLED')==='yes');
   if(result.row){if(maintenance)return reply({ok:false,code:'DISABLED',maintenance:true});if(journalCapacity_(loaded.history.getLastRow()).full)return reply({ok:false,code:'CAPACITY'});loaded.history.appendRow(result.row);SpreadsheetApp.flush();}
   if(result.snapshot){result.snapshot.journal=journalCapacity_(loaded.history.getLastRow());maintenanceProjection_(result,maintenance);if(scriptMatrixWebAllowed_(loaded.state,cfg,props,a))result.snapshot.capabilities.scriptMatrixAdmin=1;}
   delete result.row;
   if(cfg.admins.includes(a)){if(result.snapshot?.reportOptions)result.snapshot.reportOptions.employeeLabels=Object.fromEntries(result.snapshot.reportOptions.employees.map(id=>[id,staffName_(props,id)+(cfg.staff.includes(id)?staffPaused_(loaded.state,id)?' · на паузе':'':' · бывший сотрудник')]));if(result.report?.members)for(const m of result.report.members)m.name=staffName_(props,m.actor)+(cfg.staff.includes(m.actor)?'':' · бывший сотрудник');}
   if(result.receipt){const r=result.receipt;result.receipt={id:r.id,action:r.action,before:r.before,after:r.after,quota:r.quota,outcomes:r.outcomes,channel:r.channel||null};}
   return reply({...result,session:auth.session,sessionExpires:auth.expires,build:CRM_BUILD_});
 }catch(_){return reply({ok:false,code:'SERVER'});}
 finally{if(locked)lock.releaseLock();}
}


// SCRIPT V1 / foundation. Additive only: legacy seed, replay and web behavior unchanged.
// The matrix is a draft editor; published records must be immutable journal snapshots.
const SCRIPT_MATRIX_SHEET_='Кампании и скрипты';
const SCRIPT_MATRIX_HEADERS_=Object.freeze(['Кампания','Цель','Первое касание','Нет ответа','Есть интерес','Предложение','После результата','Критерий успеха','Интервал (дни)','Максимум касаний без ответа','Статус','ID кампании','Версия','Исходная версия CRM']);
const SCRIPT_ROLES_=Object.freeze(['first','no_reply','interest','offer','after_result']);
const SCRIPT_SUCCESS_=Object.freeze(['feedback','booking','purchase','return','referral','manual']);
const SCRIPT_FACTS_=Object.freeze(['sent','reply','interest','feedback','offer','booking','purchase','attendance','return','referral','later','refused','optout','invalid','manual_success','no_reply_due']);
function scriptText_(value,max){
 require_(typeof value==='string'&&value.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\uFFFD]/.test(value),'Invalid script text');
 return value.replace(/\r\n?/g,'\n').trim();
}
function scriptVariants_(value){
 const v=scriptText_(value,3500);if(!v)return [];
 const rows=v.split(/^\s*---\s*$/m).map(x=>x.trim());
 require_(rows.length<=5&&rows.every(x=>x.length>0&&x.length<=600)&&new Set(rows).size===rows.length,'Invalid script variants');
 return rows;
}
function scriptMatrixRow_(row){
 require_(Array.isArray(row)&&row.length===SCRIPT_MATRIX_HEADERS_.length,'Invalid matrix width');
 const name=scriptText_(row[0],80),goal=scriptText_(row[1],240),roles=Object.fromEntries(SCRIPT_ROLES_.map((k,i)=>[k,scriptVariants_(row[i+2])]));
 const criterion=row[7],delay=row[8],cap=row[9],status=row[10],id=row[11],revision=row[12],sourceVersion=row[13];
 require_(name&&goal&&SCRIPT_SUCCESS_.includes(criterion)&&Number.isSafeInteger(delay)&&delay>=1&&delay<=30&&Number.isSafeInteger(cap)&&cap>=1&&cap<=5,'Invalid campaign fields');
 require_(['draft','active','archived'].includes(status)&&typeof id==='string'&&/^sc-[a-z0-9-]{1,60}$/.test(id)&&Number.isSafeInteger(revision)&&revision>=0&&Number.isSafeInteger(sourceVersion)&&sourceVersion>=1,'Invalid campaign identity');
 return {id,revision,sourceVersion,name,goal,roles,criterion,delay,cap,status};
}
function scriptMatrixValidate_(rows){
 require_(Array.isArray(rows)&&rows.length<=100,'Too many campaigns');
 const records=rows.map(scriptMatrixRow_),ids=new Set();
 for(const x of records){require_(!ids.has(x.id),'Duplicate campaign ID');ids.add(x.id);}
 require_(records.filter(x=>x.status==='active').length<=1,'Only one active campaign in V1');
 for(const x of records)if(x.status==='active')require_(x.revision>=1&&x.roles.first.length>0,'Published campaign requires first script');
 return records;
}
// Read-only migration projection. Never infer that a reply or referral is an offer.
function scriptMigrationDraft_(state){
 require_(state&&state.cfg&&Number.isSafeInteger(state.cfg.version),'Invalid migration state');
 const c=state.cfg,t=c.templates||{},h=c.helpTemplates||{},legacy=analyticsCampaign_(state,c.version);
 const row=[c.campaign,c.goal,t.first||'',t.follow||'','','','','manual',c.followDays,2,'draft','sc-legacy-'+c.version,0,c.version];
 // Keep the entire effective source in the manifest, not just mapped cells.
 const inventory={campaign:legacy.key,version:c.version,templates:copy_(t),helpTemplates:copy_(h),contextDefaults:copy_(FOLLOW_CONTEXT)};
 scriptMatrixValidate_([row]);
 return {row,inventory,unmapped:Object.keys(t).filter(k=>!['first','follow'].includes(k)),helpGroups:Object.keys(h)};
}
function scriptPublishCandidate_(row,expectedRevision,sourceVersion){
 const x=scriptMatrixRow_(row);
 require_(x.status==='draft'&&x.revision===expectedRevision&&x.sourceVersion===sourceVersion,'Stale draft');
 require_(x.roles.first.length>0,'First contact required');
 return {...x,revision:x.revision+1,status:'active'};
}
function scriptRender_(text,firstName){
 require_(typeof firstName==='string'&&firstName.length<=80,'Invalid first name');
 // Literal replacement, not a regular-expression replacement string.
 return text.split('{name}').join(firstName);
}
function scriptSuggest_(campaign,role,firstName,index=0){
 require_(SCRIPT_ROLES_.includes(role)&&Number.isSafeInteger(index)&&index>=0,'Invalid template selection');
 const variants=campaign.roles[role]||[];
 if(!variants.length)return null;
 require_(index<variants.length,'Invalid variant');
 return {campaignId:campaign.id,revision:campaign.revision,role,variant:index,text:scriptRender_(variants[index],firstName)};
}
// Independent campaign progress and lifecycle facts. Caller must authenticate and record
// actual actions; opening a messenger is not a fact. No external sends here.
function scriptProgress_(campaign,progress,event){
 require_(campaign.status==='active'&&progress&&progress.campaignId===campaign.id&&progress.revision===campaign.revision,'Campaign assignment version mismatch');
 require_(event&&SCRIPT_FACTS_.includes(event.kind)&&analyticsTime_(event.at),'Invalid campaign event');
 require_(['open','success','refused','exhausted','blocked'].includes(progress.status)&&Number.isSafeInteger(progress.attempts)&&progress.attempts>=0&&progress.attempts<=campaign.cap&&Number.isSafeInteger(progress.totalAttempts)&&progress.totalAttempts>=progress.attempts,'Invalid progress');
 require_(!progress.lastAt||analyticsTime_(progress.lastAt)&&Date.parse(event.at)>=Date.parse(progress.lastAt),'Out-of-order fact');
 const p=copy_(progress),kind=event.kind,day=day_(event.at);
 p.lastAt=event.at;
 if(kind==='optout'||kind==='invalid'){p.status='blocked';p.due='';p.next='none';return p;}
 require_(p.status!=='blocked','Blocked contact');
 // Post-result communication is a distinct optional task, not a renewed conversion.
 if(p.status==='success'){require_(p.next==='after_result'&&kind==='sent'||['reply','attendance','feedback','referral'].includes(kind),'Closed campaign');if(kind==='sent')p.next='none';p.due='';return p;}
 require_(p.status==='open','Closed campaign');
 if(kind==='refused'){p.status='refused';p.due='';p.next='none';return p;}
 if(kind==='sent'){
  require_(p.attempts<campaign.cap&&p.next!=='wait'&&(!p.due||day>=p.due),'Attempt not due or limit reached');
  p.attempts++;p.totalAttempts++;p.due=addDaysScript_(day,campaign.delay);p.next='wait';return p;
 }
 if(kind==='no_reply_due'){
  require_(p.next==='wait'&&p.attempts>0&&p.due&&day>=p.due,'No reply not established');
  p.due='';if(p.attempts>=campaign.cap||!campaign.roles.no_reply.length){p.status='exhausted';p.next='none';}else p.next='no_reply';return p;
 }
 if(kind==='later'){
  require_(followDay_(event.due)&&event.due>=day,'Invalid agreed date');
  p.due=event.due;p.next='manual';p.attempts=0;return p;
 }
 const success=campaign.criterion==='manual'?kind==='manual_success':kind===campaign.criterion;
 if(success){p.status='success';p.due='';p.next=campaign.roles.after_result.length?'after_result':'none';return p;}
 p.attempts=0;p.due='';p.next=kind==='interest'&&campaign.roles.interest.length?'interest':'manual';return p;
}
function addDaysScript_(day,n){return new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);}
function scriptNewProgress_(campaign){
 require_(campaign.status==='active','Campaign not published');
 return {campaignId:campaign.id,revision:campaign.revision,status:'open',attempts:0,totalAttempts:0,due:'',next:'first',lastAt:''};
}
// Lifecycle is evidence, not a forced funnel position. Keep independent dates/facts.
function scriptLifecycle_(prior,event){
 require_(event&&SCRIPT_FACTS_.includes(event.kind)&&analyticsTime_(event.at),'Invalid lifecycle event');
 const out=copy_(prior||{});
 if(['reply','interest','booking','purchase','attendance','return','feedback','referral','optout','invalid'].includes(event.kind)){
  const old=out[event.kind];if(!old||Date.parse(event.at)>=Date.parse(old))out[event.kind]=event.at;
 }
 return out;
}
// Editor-only diagnostic against GAS-selected book; never logs scripts, IDs or customer data.
function previewCRMScriptMatrix(){
 const cfg=config_(),lock=LockService.getScriptLock();
 require_(lock.tryLock(5000),'CRM busy');
 try{
  const loaded=loadCRM_(cfg),book=SpreadsheetApp.openById(cfg.sheetId),draft=scriptMigrationDraft_(loaded.state);
  const existing=book.getSheetByName(SCRIPT_MATRIX_SHEET_);
  const result={readOnly:true,mode:cfg.mode,sourceVersion:loaded.state.cfg.version,legacyTemplates:Object.keys(draft.inventory.templates).length,legacyHelpGroups:draft.helpGroups.length,unmappedKeys:draft.unmapped,matrixExists:!!existing,clientCount:Object.keys(loaded.state.contacts).length,previewDigest:scriptMigrationDigest_(cfg,draft)};
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}

// Exact workbook and source-bound preview; no client or script text leaves GAS.
function scriptMigrationDigest_(cfg,draft){return webDigest_({schema:1,book:cfg.sheetId,row:draft.row,inventory:draft.inventory});}
function scriptMatrixRead_(sheet){
 require_(sheet&&sheet.getLastRow()>=1&&sheet.getLastRow()<=101&&sheet.getLastColumn()===SCRIPT_MATRIX_HEADERS_.length,'Invalid matrix dimensions');
 const range=sheet.getRange(1,1,sheet.getLastRow(),SCRIPT_MATRIX_HEADERS_.length),rows=range.getValues();
 require_(range.getFormulas().every(r=>r.every(v=>v==='')),'Formulas not allowed in script matrix');
 require_(JSON.stringify(rows[0])===JSON.stringify(SCRIPT_MATRIX_HEADERS_),'Invalid matrix header');
 const body=rows.slice(1).filter(r=>r.some(v=>v!==''));
 return {rows:body,records:scriptMatrixValidate_(body)};
}
function scriptMatrixCreateDraft_(book,draft){
 require_(!book.getSheetByName(SCRIPT_MATRIX_SHEET_),'Matrix already exists; no overwrite');
 scriptMatrixValidate_([draft.row]);
 const rows=[SCRIPT_MATRIX_HEADERS_.slice(),draft.row.slice()];
 // setValues interprets "=" as a formula; refuse such input before creating a tab.
 require_(rows.every(r=>r.every(v=>typeof v!=='string'||!v.trimStart().startsWith('='))),'Formula-like input requires manual review');
 const sheet=book.insertSheet(SCRIPT_MATRIX_SHEET_);
 sheet.getRange(1,1,2,SCRIPT_MATRIX_HEADERS_.length).setValues(rows);
 SpreadsheetApp.flush();
 const checked=scriptMatrixRead_(sheet);
 require_(JSON.stringify(checked.rows)===JSON.stringify([draft.row]),'Matrix readback mismatch');
 sheet.setFrozenRows(1);sheet.setFrozenColumns(2);
 sheet.getRange(1,1,1,7).setFontWeight('bold');
 sheet.getRange(2,3,1,5).setWrap(true).setVerticalAlignment('top');
 sheet.setColumnWidths(1,2,200);sheet.setColumnWidths(3,5,320);
 // H–N remain visible until the owner reviews technical publication parameters.
 return checked.records[0];
}
// Editor-only, explicit staged deployment gate. Existing clients, seed and history
// are untouched; no publication, new tab is DRAFT. Partial creation is never auto-deleted.
function initializeCRMScriptMatrix(){
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 require_(lock.tryLock(5000),'CRM busy');
 try{
  const cfg=config_();
  require_(props.getProperty('CRM_WORK_MAINTENANCE')==='yes','Maintenance required');
  require_(props.getProperty('CRM_SCRIPT_MATRIX_TARGET_ID')===cfg.sheetId,'Explicit target workbook required');
  const draft=scriptMigrationDraft_(loadCRM_(cfg).state);
  require_(props.getProperty('CRM_SCRIPT_MATRIX_PREVIEW_DIGEST')===scriptMigrationDigest_(cfg,draft),'Preview changed or not approved');
  const book=SpreadsheetApp.openById(cfg.sheetId),record=scriptMatrixCreateDraft_(book,draft);
  props.deleteProperty('CRM_SCRIPT_MATRIX_PREVIEW_DIGEST');props.deleteProperty('CRM_SCRIPT_MATRIX_TARGET_ID');
  const result={created:true,mode:cfg.mode,status:record.status,sourceVersion:record.sourceVersion,legacyRetained:true,unmappedKeys:draft.unmapped,helpGroups:draft.helpGroups.length};
  console.log(JSON.stringify(result));return result;
 }finally{lock.releaseLock();}
}

// SCRIPT-03/04: immutable campaign registry, independent of legacy cfg versions.
// Only the explicit owner/editor DEMO gate can append these events in this increment.
function scriptRegistry_(state){return state.scriptRegistry||{seq:0,active:null,latest:{},versions:{}};}
function scriptSnapshot_(record){
 require_(record&&record.roles&&SCRIPT_ROLES_.every(k=>Array.isArray(record.roles[k])),'Invalid campaign snapshot');
 const row=[record.name,record.goal,...SCRIPT_ROLES_.map(k=>record.roles[k].join('\n---\n')),record.criterion,record.delay,record.cap,record.status,record.id,record.revision,record.sourceVersion];
 const normalized=scriptMatrixValidate_([row])[0];
 require_(normalized.status==='active'&&JSON.stringify(normalized)===JSON.stringify(record),'Noncanonical published snapshot');
 return normalized;
}
function scriptRegistryVersion_(state,id,revision){
 const r=scriptRegistry_(state),v=r.versions[id]?.[revision];
 return v?copy_(v):null;
}
function scriptRegistryApply_(state,event){
 const reg=scriptRegistry_(state);
 require_(event&&Object.keys(event).sort().join('|')==='action|base|id|revision|snapshot|type'&&event.type==='script_registry_v1'&&event.base===reg.seq&&Number.isSafeInteger(event.base)&&event.base>=0&&event.base<999999999,'Invalid registry event');
 require_(typeof event.id==='string'&&/^sc-[a-z0-9-]{1,60}$/.test(event.id)&&Number.isSafeInteger(event.revision)&&event.revision>=1,'Invalid registry identity');
 if(event.action==='publish'){
  const snapshot=scriptSnapshot_(event.snapshot);
  require_(snapshot.id===event.id&&snapshot.revision===event.revision&&snapshot.revision===(reg.latest[event.id]||0)+1&&snapshot.sourceVersion===state.cfg.version,'Invalid publication revision');
  if(!reg.versions[event.id])reg.versions[event.id]={};
  require_(!reg.versions[event.id][event.revision],'Duplicate snapshot');
  reg.versions[event.id][event.revision]=copy_(snapshot);
  reg.latest[event.id]=event.revision;reg.active={id:event.id,revision:event.revision};
 }else{
  require_(event.action==='archive'&&event.snapshot===null&&reg.active?.id===event.id&&reg.active.revision===event.revision,'Invalid archive transition');
  reg.active=null;
 }
 reg.seq++;state.scriptRegistry=reg;return reg;
}
function scriptJournalApply_(state,row,payload){
 const key=String(row[0]),reg=scriptRegistry_(state);
 require_(key==='s:'+(reg.seq+1)&&analyticsTime_(String(row[1]))&&row[3]===''&&row[4]==='script_registry'&&Number(row[5])===state.cfg.version&&row[7]==='OK','Invalid script journal provenance');
 require_(payload&&Array.isArray(payload.ops)&&payload.ops.length===1,'Invalid script journal payload');
 const r=payload.receipt;let alias='';
 if(r){
  require_(['DEMO','PILOT'].includes(state.mode)&&Object.keys(payload).sort().join('|')==='ops|receipt'&&Object.keys(r).sort().join('|')==='action|actor|campaignId|digest|id|operation'&&typeof r.actor==='string'&&/^[1-9]\d{0,15}$/.test(r.actor)&&row[2]==='tg:'+r.actor&&/^[a-f0-9]{32}$/.test(r.id)&&/^[a-f0-9]{64}$/.test(r.digest)&&r.action==='script_matrix_apply'&&r.campaignId===payload.ops[0].id&&r.operation===payload.ops[0].action,'Invalid publication receipt');
  alias='m:'+r.actor+':'+r.id;require_(!state.seen.has(alias),'Duplicate publication request');
 }else require_(row[2]==='owner:script'&&Object.keys(payload).join('|')==='ops','Invalid owner publication');
 scriptRegistryApply_(state,payload.ops[0]);
 if(alias){state.seen.add(alias);state.webReceipts[alias]=copy_(r);}
}
function scriptContent_(x){return {id:x.id,sourceVersion:x.sourceVersion,name:x.name,goal:x.goal,roles:x.roles,criterion:x.criterion,delay:x.delay,cap:x.cap};}
function scriptRegistryPreview_(book,state,id,action,hash){
 require_(typeof id==='string'&&/^sc-[a-z0-9-]{1,60}$/.test(id)&&['publish','archive'].includes(action),'Select campaign and action');
 const reg=scriptRegistry_(state),matrix=scriptMatrixRead_(book.getSheetByName(SCRIPT_MATRIX_SHEET_));
 const draft=matrix.records.find(x=>x.id===id),latest=reg.latest[id]||0;
 let event=null;
 if(action==='publish'){
  require_(draft&&draft.status==='draft'&&(draft.revision===0||draft.revision===latest)&&draft.sourceVersion===state.cfg.version,'Invalid or stale draft baseline');
  require_(draft.roles.first.length>0,'First contact required');
  const current=reg.active?.id===id?reg.versions[id][reg.active.revision]:null;
  if(!current||JSON.stringify(scriptContent_(current))!==JSON.stringify(scriptContent_(draft))){
   const snapshot=scriptSnapshot_({...draft,revision:latest+1,status:'active'});
   event={type:'script_registry_v1',action:'publish',base:reg.seq,id,revision:snapshot.revision,snapshot};
  }
 }else{
  require_(reg.active?.id===id,'Only the active campaign may be archived');
  event={type:'script_registry_v1',action:'archive',base:reg.seq,id,revision:reg.active.revision,snapshot:null};
 }
 // Digest binds all draft cells, current legacy revision, active selection and registry seq.
 // A direct Sheets edit after final read remains an unpublished draft, not an overwrite.
 const digest=hash({schema:1,bookId:book.getId(),sourceVersion:state.cfg.version,seq:reg.seq,active:reg.active,id,action,rows:matrix.rows,event});
 require_(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest),'Invalid publication digest');
 return {changed:!!event,digest,base:reg.seq,active:copy_(reg.active),id,action,revision:event?.revision||latest,event};
}
function scriptRegistryPrepare_(book,loaded,id,action,approvedDigest,now,hash,receipt=null){
 const preview=scriptRegistryPreview_(book,loaded.state,id,action,hash);
 require_(approvedDigest===preview.digest,'Draft or published state changed after preview');
 if(!preview.changed)return {changed:false,revision:preview.revision};
 require_(analyticsTime_(now)&&!journalCapacity_(loaded.history.getLastRow()).full,'Journal full or invalid time');
 const key='s:'+(preview.base+1),payload={ops:[preview.event],...(receipt?{receipt}:{})},body=JSON.stringify(payload);
 require_(!loaded.state.seen.has(key)&&body.length<45000,'Invalid or oversized publication event');
 // Verify on detached state before the only append. Never mutate the loaded state in preview.
 const trial={mode:loaded.state.mode,cfg:loaded.state.cfg,scriptRegistry:copy_(scriptRegistry_(loaded.state)),seen:new Set(loaded.state.seen),webReceipts:{}};
 const row=[key,now,receipt?'tg:'+receipt.actor:'owner:script','','script_registry',loaded.state.cfg.version,body,'OK'];
 scriptJournalApply_(trial,row,payload);
 return {changed:true,revision:preview.revision,row,expectedActive:copy_(trial.scriptRegistry.active)};
}
function scriptRegistryCommit_(book,loaded,id,action,approvedDigest,now,hash,flush,reload,receipt=null){
 const p=scriptRegistryPrepare_(book,loaded,id,action,approvedDigest,now,hash,receipt);
 if(!p.changed)return p;
 // If values changed since preparation, do not append. Later direct Sheet edits are new drafts.
 const check=scriptRegistryPreview_(book,loaded.state,id,action,hash);
 require_(check.digest===approvedDigest,'Draft changed before append');
 loaded.history.appendRow(p.row);flush();
 const readback=reload().state,actual=scriptRegistry_(readback),event=JSON.parse(p.row[6]).ops[0];
 require_(readback.seen.has(p.row[0])&&actual.seq===event.base+1&&JSON.stringify(actual.active)===JSON.stringify(p.expectedActive),'Publication readback failed; inspect journal before retry');
 if(event.action==='publish')require_(JSON.stringify(scriptRegistryVersion_(readback,id,event.revision))===JSON.stringify(event.snapshot),'Snapshot readback failed; inspect journal before retry');
 if(receipt)require_(JSON.stringify(readback.webReceipts['m:'+receipt.actor+':'+receipt.id])===JSON.stringify(receipt),'Publication receipt readback failed');
 return {changed:true,revision:p.revision,seq:actual.seq,active:copy_(actual.active)};
}
// Owner-only editor rehearsal. Production gate deliberately closed until the
// runtime recognizes the registry, tasks and new release build.
function scriptRegistryEditor_(fn){
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 require_(lock.tryLock(5000),'CRM busy');
 try{
  const cfg=config_();
  require_(cfg.mode==='DEMO'&&props.getProperty('CRM_PILOT_ENABLED')!=='yes','Script registry publication is DEMO only');
  require_(props.getProperty('CRM_SCRIPT_MATRIX_TARGET_ID')===cfg.sheetId,'Explicit target workbook required');
  require_(props.getProperty('CRM_WORK_MAINTENANCE')==='yes','Maintenance required');
  return fn(cfg,props,loadCRM_(cfg),SpreadsheetApp.openById(cfg.sheetId));
 }finally{lock.releaseLock();}
}
function previewCRMScriptPublication(){
 return scriptRegistryEditor_((cfg,props,loaded,book)=>{
  const id=props.getProperty('CRM_SCRIPT_CAMPAIGN_ID'),action=props.getProperty('CRM_SCRIPT_PUBLICATION_ACTION')||'publish';
  props.deleteProperty('CRM_SCRIPT_PUBLICATION_APPROVAL');
  const p=scriptRegistryPreview_(book,loaded.state,id,action,webDigest_);
  const {event,...safe}=p;console.log(JSON.stringify(safe));return safe;
 });
}
function applyCRMScriptPublication(){
 return scriptRegistryEditor_((cfg,props,loaded,book)=>{
  require_(props.getProperty('CRM_SCRIPT_PUBLICATION_REHEARSAL')==='yes','Explicit rehearsal gate required');
  const id=props.getProperty('CRM_SCRIPT_CAMPAIGN_ID'),action=props.getProperty('CRM_SCRIPT_PUBLICATION_ACTION')||'publish',digest=props.getProperty('CRM_SCRIPT_PUBLICATION_APPROVAL');
  const result=scriptRegistryCommit_(book,loaded,id,action,digest,new Date().toISOString(),webDigest_,()=>SpreadsheetApp.flush(),()=>loadCRM_(cfg));
  props.deleteProperty('CRM_SCRIPT_PUBLICATION_APPROVAL');
  console.log(JSON.stringify(result));return result;
 });
}

// SCRIPT-05/06 increment A: real allocation + replay, read-only shadow projection.
// DEMO only. Existing operational scheduling, script and permission guards stay authoritative.
function scriptAssignmentRowCheck_(ops,key,actor,receipt){
 const assignments=ops.filter(o=>o.type==='script_assignment_v1');
 for(const op of assignments){
  const at=ops.indexOf(op),prev=ops[at-1];
  require_(actor==='tg:'+op.actor&&(key.startsWith('u:')&&!receipt||key.startsWith('m:')&&receipt?.actor===op.actor)&&prev?.type==='contact'&&prev.id===op.id&&prev.patch.owner===op.actor&&prev.patch.rev===op.rev&&['queued','claimed'].includes(prev.patch.status)&&assignments.filter(x=>x.id===op.id).length===1,'Invalid campaign assignment provenance');
 }
}
function scriptAssignmentApply_(s,op){
 const c=s.contacts[op.id],active=scriptRegistry_(s).active;
 require_(s.mode==='DEMO'&&Object.keys(op).sort().join('|')==='actor|at|campaignId|id|rev|revision|type'&&c&&c.owner===op.actor&&c.rev===op.rev&&Number.isSafeInteger(op.rev)&&op.rev>=1&&['queued','claimed'].includes(c.status)&&c.phase==='first'&&analyticsTime_(op.at)&&active?.id===op.campaignId&&active.revision===op.revision&&scriptRegistryVersion_(s,op.campaignId,op.revision)&&!s.scriptAssignments?.[op.id],'Invalid campaign assignment');
 if(!s.scriptAssignments)s.scriptAssignments=Object.create(null);
 s.scriptAssignments[op.id]={campaignId:op.campaignId,revision:op.revision,at:op.at,rev:op.rev};
}
function scriptConfirmedRows_(s,c,now){
 return [...Object.values(s.interactions).filter(r=>r.clientId===c.id&&!s.interactionVoids[r.id]),...Object.values(s.scriptFacts||{}).filter(r=>r.clientId===c.id&&!s.scriptFactVoids?.[r.id]).map(r=>({...r,explicitKind:r.kind,facts:{},nextDue:r.after.due}))].filter(r=>Date.parse(r.at)<=Date.parse(now)).sort((a,b)=>a.at.localeCompare(b.at)||Number(a.actionKey.split(':').pop())-Number(b.actionKey.split(':').pop()));
}
function scriptFactKinds_(r){
 if(r.explicitKind)return [r.explicitKind];
 const f=r.facts,ks=[];
 if(f.sent)ks.push('sent');
 if(f.reply)ks.push('reply');
 if(f.interest)ks.push('interest');
 if(f.feedback)ks.push('feedback');
 if(f.bookingReported)ks.push('booking');
 if(f.referral)ks.push('referral');
 if(f.optout)ks.push('optout');
 if(f.invalid)ks.push('invalid');
 return ks;
}
function scriptCardProjection_(s,c,now,allowText){
 const a=s.scriptAssignments?.[c.id];if(!a)return null;
 const campaign=scriptRegistryVersion_(s,a.campaignId,a.revision);
 require_(campaign,'Missing assigned campaign snapshot');
 const rows=scriptConfirmedRows_(s,c,now),all=rows.reduce((life,r)=>scriptFactKinds_(r).reduce((out,kind)=>scriptLifecycle_(out,{kind,at:r.at}),life),{});
 // Assignment is pinned by contact revision and time. Old facts inform lifecycle,
 // but do not count as a new campaign result. Void events remove corrected facts.
 const assigned=rows.filter(r=>Date.parse(r.at)>=Date.parse(a.at)&&Number(r.actionKey.split(':').pop())>=a.rev);
 let attempts=0,totalAttempts=0,lastSent='',lastAttempt='',role='first',status='open',due='',dueAt='',achievedAt='',noAutoRetry=false;
 for(const r of assigned){
  const f=r.facts,kinds=scriptFactKinds_(r);
  if(f.optout||f.invalid){status='blocked';role='manual';due='';break;}
  if(status==='success'){if(f.sent)role='manual';continue;}
  if(status==='refused'||status==='closed_unspecified')continue;
  if(kinds.includes('refused')){status='refused';role='manual';due='';dueAt='';continue;}
  if(kinds.includes(campaign.criterion)||campaign.criterion==='manual'&&kinds.includes('manual_success')){status='success';achievedAt=r.at;role=campaign.roles.after_result.length?'after_result':'manual';due='';dueAt='';continue;}
  if(f.sent||f.missedCall){attempts++;totalAttempts++;lastAttempt=f.sent?'message':'call';if(f.sent)lastSent=r.at;role='wait';noAutoRetry=!r.nextDue;dueAt=r.nextDue||due_(r.at,campaign.delay);due=day_(dueAt);}
  if(f.reply||f.interest||f.feedback||f.bookingReported||f.referral||f.objection||f.notNow){attempts=0;due='';dueAt='';role=f.interest&&campaign.roles.interest.length?'interest':'manual';}
  if(f.deferred&&role==='wait'&&r.nextDue&&attempts<campaign.cap){dueAt=r.nextDue;due=day_(dueAt);}
  // Legacy closed is ambiguous, not a confirmed refusal or purchase.
  if(f.closed){status='closed_unspecified';role='manual';due='';dueAt='';}
 }
 if(status==='open'&&role==='wait'&&Date.parse(now)>=Date.parse(dueAt)){
  if(noAutoRetry||attempts>=campaign.cap||lastAttempt==='message'&&!campaign.roles.no_reply.length){status='exhausted';role='manual';due='';}
  else role=lastAttempt==='call'?'manual':'no_reply';
 }
 const manualTask=scriptManualTask_(s,c);
 const manualOverride=!!manualTask&&['open','exhausted'].includes(status);
 if(manualOverride){role='manual';dueAt=manualTask.due;due=day_(dueAt);}
 if(c.status==='optout'||c.status==='invalid'||c.testArchived){status='blocked';role='manual';due='';dueAt='';}
 // The existing schedule/closure model has not yet been replaced; never expose
 // a send suggestion for a closed card or missing communication permission.
 const suggestion=allowText&&['claimed','ready'].includes(c.status)&&SCRIPT_ROLES_.includes(role)?scriptSuggest_(campaign,role,c.firstName):null;
 return {advisory:true,campaignId:a.campaignId,revision:a.revision,name:campaign.name,goal:campaign.goal,criterion:campaign.criterion,status,role,attempts,totalAttempts,lastSent,lastAttempt,due,dueAt,manualOverride,achievedAt,lifecycle:all,suggestion};
}

// SCRIPT-05 increment B: the same approved DEMO card editor consumes the pinned
// campaign. No new send action, no permission widening, no legacy library mixing.
// SCRIPT-07B1: bounded staff-reported draft attribution. No message bodies or delivery claim.
function scriptUseShape_(u){
 if(!u||typeof u!=='object'||Array.isArray(u)||typeof u.campaignId!=='string'||!/^sc-[a-z0-9-]{1,60}$/.test(u.campaignId)||!Number.isSafeInteger(u.revision)||u.revision<1)return false;
 const keys=Object.keys(u).sort().join('|');
 return u.kind==='manual'?keys==='campaignId|kind|revision':['template','edited'].includes(u.kind)&&keys==='campaignId|kind|revision|role|variant'&&SCRIPT_ROLES_.includes(u.role)&&Number.isSafeInteger(u.variant)&&u.variant>=0&&u.variant<5;
}
function scriptUsePinned_(s,c,u){
 if(s.mode!=='DEMO'||!scriptUseShape_(u))return false;
 const a=s.scriptAssignments?.[c.id];if(!a||a.campaignId!==u.campaignId||a.revision!==u.revision)return false;
 const v=scriptRegistryVersion_(s,a.campaignId,a.revision);
 return !!v&&(u.kind==='manual'||u.variant<v.roles[u.role].length);
}
function scriptEditorRoles_(p){return p.manualOverride?[]:p.role==='interest'?['interest','offer']:p.role==='manual'?['offer']:SCRIPT_ROLES_.includes(p.role)?[p.role]:[];}
function scriptUseAllowed_(s,c,actor,now,u){
 if(c.owner!==actor||c.testArchived||c.eligible===false||c.permissionEvidence||!['claimed','ready'].includes(c.status)||s.cfg.paused&&c.phase==='first'||!scriptUsePinned_(s,c,u)||!scriptQueueAllowed_(s,c,now))return false;
 const p=scriptCardProjection_(s,c,now,false),editor=p.manualOverride||p.status==='open'&&p.role!=='wait'||p.status==='success'&&p.role==='after_result';
 return editor&&(u.kind==='manual'||scriptEditorRoles_(p).includes(u.role));
}
const SCRIPT_ROLE_LABELS_=Object.freeze({first:'Первое касание',no_reply:'Нет ответа',interest:'Есть интерес',offer:'Предложение',after_result:'После результата'});
// PILOT MVP: text-only projection of the current immutable publication.
 // No assignment, schedule/status/permission mutation, attribution or lifecycle effects.
function scriptPilotCardText_(s,c,card,now){
 if(s.mode!=='PILOT'||!c||c.testArchived||c.permissionEvidence||!['claimed','ready','waiting'].includes(c.status)||s.cfg.paused&&c.phase==='first'||staffPaused_(s,c.owner))return card;
 const active=scriptRegistry_(s).active,v=active&&scriptRegistryVersion_(s,active.id,active.revision);
 if(!v)return card;
 const approved=card.canContact===true&&!!(card.script||card.help),draft=!approved&&!!(card.draftScript||card.draftHelp);
 if(!approved&&!draft)return card;
 const stage=stage_(s,c),last=Object.values(s.interactions).filter(r=>r.clientId===c.id&&!s.interactionVoids[r.id]&&Date.parse(r.at)<=Date.parse(now)).sort((a,b)=>a.at.localeCompare(b.at)||Number(a.actionKey.split(':').pop())-Number(b.actionKey.split(':').pop())).at(-1);
 const role=c.phase==='first'?'first':stage==='interest'?'interest':c.phase==='follow'&&last?.facts?.sent&&last.nextDue&&Date.parse(last.nextDue)<=Date.parse(now)?'no_reply':'';
 const suggestion=role?scriptSuggest_(v,role,c.firstName):null;
 const groups=SCRIPT_ROLES_.filter(k=>v.roles[k].length).map(k=>({key:k,label:SCRIPT_ROLE_LABELS_[k],texts:v.roles[k].map(t=>scriptRender_(t,c.firstName))}));
 const prior=approved?card.help:card.draftHelp,legacyText=approved?card.script:card.draftScript;
 // Keep unmapped legacy content available, explicitly labelled; no inference of purchase.
 const fallback=!suggestion&&!!legacyText;
 if(legacyText&&fallback)groups.push({key:'legacy_current',label:'Прежний текст · резерв',texts:[legacyText]});
 for(const g of prior?.groups||[])groups.push({key:'legacy_'+g.key,label:'Прежние · '+g.label,texts:g.texts});
 const help={version:v.revision,goal:suggestion?.role||(fallback?'legacy_current':''),groups};
 card.campaignPreview={campaignId:v.id,revision:v.revision,name:v.name,goal:v.goal,role:role||'manual',suggestion,editorAllowed:approved,pilotTextOnly:true,legacyFallback:fallback,scriptUseEnabled:false};
 if(approved){card.script=suggestion?.text||legacyText||'';card.help=help;}
 else{card.draftScript=suggestion?.text||legacyText||'';card.draftHelp=help;}
 return card;
}
function scriptCardMessages_(s,c,card,now){
 const allowed=card.canSend===true&&card.canContact===true&&!c.testArchived&&!c.permissionEvidence;
 const p=scriptCardProjection_(s,c,now,allowed),campaign=scriptRegistryVersion_(s,p.campaignId,p.revision);
 // Existing operational guards remain authoritative. Do not offer a fresh draft
 // while awaiting an answer, after retry exhaustion, or when blocked.
 const available=scriptQueueAllowed_(s,c,now);
 const editor=allowed&&available&&(p.manualOverride||p.status==='open'&&p.role!=='wait'||p.status==='success'&&p.role==='after_result');
 if(!available){card.canSend=false;card.canContact=false;card.canResume=false;}
 const roles=editor?scriptEditorRoles_(p):[];
 const groups=roles.filter(k=>campaign.roles[k].length).map(k=>({key:k,label:SCRIPT_ROLE_LABELS_[k],texts:campaign.roles[k].map(t=>scriptRender_(t,c.firstName))}));
 const recommended=editor?p.suggestion:null;
 const facts=Object.values(s.scriptFacts||{}).filter(r=>r.clientId===c.id&&!s.scriptFactVoids?.[r.id]);
 const last=facts.at(-1),correctable=last&&scriptFactUndoMake_(s,c,c.owner,last.id,now),open=['open','exhausted'].includes(p.status);
 const allowedFacts=SCRIPT_EXPLICIT_FACTS_.filter(k=>(k!=='manual_success'||open&&campaign.criterion==='manual')&&(k!=='refused'||open)&&!facts.some(r=>r.kind===k&&day_(r.at)===day_(now)));
 card.campaignPreview={...p,suggestion:recommended,editorAllowed:editor,scriptUseEnabled:editor,manualFacts:facts.slice(-10).reverse().map(r=>({id:r.id,kind:r.kind,at:r.at,source:'staff_reported'})),canRecordFact:true,allowedFacts,correctableFact:correctable?last.id:null};
 // The matrix is the only template source for assigned cards; manual fallback
 // is deliberately blank, never a hidden legacy template.
 card.script=recommended?.text||'';
 delete card.help;delete card.draftScript;delete card.draftHelp;
 if(editor)card.help={version:campaign.revision,goal:recommended?.role||'',groups};
 return card;
}

// SCRIPT-06A: actual automatic message follow-up, separate from a manually
// scheduled commitment. DEMO only, existing journal and task transitions reused.
function scriptManualTask_(s,c){
 const task=s.followups[c.id];if(!task)return null;
 const explicit=Object.values(s.followupEvents).some(r=>r.clientId===c.id&&!s.followupVoids[r.id]&&r.action==='schedule'&&r.after?.id===task.id);
 return explicit?task:null;
}
function scriptQueueAllowed_(s,c,now){
 if(s.mode!=='DEMO'||!s.scriptAssignments?.[c.id])return true;
 const p=scriptCardProjection_(s,c,now,false);
 if(p.manualOverride)return Date.parse(p.dueAt)<=Date.parse(now);
 if(p.status==='open'&&c.status==='waiting'&&!c.due&&p.lifecycle.booking&&p.role==='manual')return false;
 if(p.status==='success')return p.role==='after_result'&&(c.status!=='waiting'||!!(s.followups[c.id]?.due||c.due))&&(!s.followups[c.id]?.due||Date.parse(s.followups[c.id].due)<=Date.parse(now));
 return p.status==='open'&&p.role!=='wait';
}
function scriptSentTransition_(s,c,now){
 if(s.mode!=='DEMO'||!s.scriptAssignments?.[c.id])return null;
 const p=scriptCardProjection_(s,c,now,false),campaign=scriptRegistryVersion_(s,p.campaignId,p.revision);
 if(p.status==='success'&&p.role==='after_result')return {status:'closed',phase:'reply',due:''};
 // Count actual message reports, not opens or implicit activity rows.
 const retry=!p.manualOverride&&p.attempts+1<campaign.cap&&campaign.roles.no_reply.length>0;
 return {status:'waiting',phase:'follow',due:retry?due_(now,campaign.delay):''};
}

// SCRIPT-06B1: factual outcomes and shared unanswered-attempt limit.
// No acquisition is inferred from a reported booking.
function scriptOutcomeTransition_(s,c,selected,now){
 if(s.mode!=='DEMO'||!s.scriptAssignments?.[c.id])return null;
 const p=scriptCardProjection_(s,c,now,false),campaign=scriptRegistryVersion_(s,p.campaignId,p.revision);
 if(p.status==='success')return p.role==='after_result'?{status:'ready',phase:'reply',due:now}:{status:'closed',phase:'reply',due:''};
 const kind={feedback:'feedback',booking:'booked',referral:'referral'}[campaign.criterion];
 if(kind&&selected.includes(kind))return campaign.roles.after_result.length?{status:'ready',phase:'reply',due:now}:{status:'closed',phase:'reply',due:''};
 if(selected.includes('booked'))return {status:'waiting',phase:'reply',due:''};
 return null;
}
function scriptBookingWait_(s,c,action,selected,due){
 return s.mode==='DEMO'&&!!s.scriptAssignments?.[c.id]&&c.status==='waiting'&&!due&&!c.due&&(action==='booked'||action==='multi'&&selected.includes('booked'));
}
function scriptMissedTransition_(s,c,now){
 if(s.mode!=='DEMO'||!s.scriptAssignments?.[c.id])return null;
 const p=scriptCardProjection_(s,c,now,false),campaign=scriptRegistryVersion_(s,p.campaignId,p.revision);
 if(p.status==='success')return {status:'waiting',phase:'reply',due:''}; // explicit reschedule only; not a completed accompaniment
 return {status:'waiting',phase:'follow',due:!p.manualOverride&&p.attempts+1<campaign.cap?due_(now,campaign.delay):''};
}

function scriptFinalMiss_(s,c,action,selected,due){
 return s.mode==='DEMO'&&!!s.scriptAssignments?.[c.id]&&['waiting','ready'].includes(c.status)&&!due&&!c.due&&(action==='call_missed'||action==='multi'&&selected.includes('call_missed'));
}

// SCRIPT-06B2: separate manual lifecycle facts. Neither an outgoing interaction
// nor proof of payment/attendance from an external system.
const SCRIPT_EXPLICIT_FACTS_=Object.freeze(['purchase','attendance','return','manual_success','refused']);
function scriptFactState_(c){return {status:c.status,phase:c.phase,due:c.due||''};}
function scriptFactMake_(s,c,actor,kind,now){
 if(s.mode!=='DEMO'||!c||c.owner!==actor||c.testArchived||['optout','invalid'].includes(c.status)||!s.scriptAssignments?.[c.id]||!SCRIPT_EXPLICIT_FACTS_.includes(kind)||!analyticsTime_(now))return null;
 const p=scriptCardProjection_(s,c,now,false),campaign=scriptRegistryVersion_(s,p.campaignId,p.revision),open=['open','exhausted'].includes(p.status);
 if(kind==='manual_success'&&(!open||campaign.criterion!=='manual')||kind==='refused'&&!open)return null;
 if(Object.values(s.scriptFacts||{}).some(r=>r.clientId===c.id&&r.kind===kind&&!s.scriptFactVoids?.[r.id]&&day_(r.at)===day_(now)))return null;
 const before=scriptFactState_(c);
 let after=copy_(before);
 if(open&&kind==='refused')after={status:'closed',phase:'reply',due:''};
 else if(open&&(kind===campaign.criterion||kind==='manual_success'&&campaign.criterion==='manual'))after=campaign.roles.after_result.length?{status:'ready',phase:'reply',due:now}:{status:'closed',phase:'reply',due:''};
 const actionKey=actor+':'+c.id+':'+c.rev,changed=JSON.stringify(before)!==JSON.stringify(after);
 const taskExpected=changed&&!!(after.due||s.followups[c.id]&&after.status==='closed');
 return {schema:1,id:'sf:'+actionKey,actionKey,actor,clientId:c.id,at:now,contactRev:c.rev+1,kind,campaignId:p.campaignId,revision:p.revision,before,after,taskExpected};
}
function scriptFactUndoMake_(s,c,actor,id,now){
 const r=s.scriptFacts?.[id];
 if(s.mode!=='DEMO'||!c||c.owner!==actor||c.testArchived||['invalid','optout'].includes(c.status)||!r||r.actor!==actor||r.clientId!==c.id||r.contactRev!==c.rev||s.scriptFactVoids?.[id]||!analyticsTime_(now)||Date.parse(now)<Date.parse(r.at)||Date.parse(now)-Date.parse(r.at)>600000||JSON.stringify(scriptFactState_(c))!==JSON.stringify(r.after))return null;
 const taskId=s.followupByAction[r.actionKey]||null;
 if(r.taskExpected&&(!taskId||s.followupVoids[taskId]||!followEq_(s.followupEvents[taskId]?.after,s.followups[c.id])))return null;
 return {id,actionKey:r.actionKey,actor,clientId:c.id,at:now,contactRev:c.rev+1,restore:copy_(r.before),taskId};
}
function scriptFactPrepare_(s,c,actor,w,now){
 const record=w.action==='script_fact'?scriptFactMake_(s,c,actor,w.fact,now):scriptFactUndoMake_(s,c,actor,w.factId,now);
 return record?{type:w.action==='script_fact'?'script_fact_v1':'script_fact_void_v1',record}:null;
}
function scriptFactApply_(s,op){
 const r=op.record,c=r&&s.contacts[r.clientId],expected=op.type==='script_fact_v1'?scriptFactMake_(s,c,r.actor,r.kind,r.at):scriptFactUndoMake_(s,c,r.actor,r.id,r.at);
 require_(expected&&JSON.stringify(expected)===JSON.stringify(r),'Invalid lifecycle fact or correction');
 if(op.type==='script_fact_v1'){if(!s.scriptFacts)s.scriptFacts=Object.create(null);require_(!s.scriptFacts[r.id],'Duplicate lifecycle fact');s.scriptFacts[r.id]=copy_(r);}
 else{if(!s.scriptFactVoids)s.scriptFactVoids=Object.create(null);s.scriptFactVoids[r.id]={actor:r.actor,at:r.at};}
}
function scriptFactCommit_(s,op,now){
 const r=op.record,c=s.contacts[r.clientId],ops=[op],patch={type:'contact',id:c.id,patch:{...(op.type==='script_fact_v1'?r.after:r.restore),rev:r.contactRev}};
 apply_(s,op);apply_(s,patch);ops.push(patch);
 if(op.type==='script_fact_v1'&&r.taskExpected){
  const task=followMake_(s,c,'script_fact',[],c.due,'other',now,true,r.actionKey);
  require_(task,'Missing lifecycle task transition');patch.followupExpected=task.id;
  const f={type:'followup_v1',record:task};apply_(s,f);ops.push(f);
 }else if(op.type==='script_fact_void_v1'&&r.taskId){
  const f={type:'followup_void_v1',id:r.taskId,actor:r.actor,key:r.actionKey,at:now};apply_(s,f);ops.push(f);
 }
 return ops;
}
function scriptFactRowCheck_(ops,key,actor,receipt){
 const facts=ops.filter(o=>['script_fact_v1','script_fact_void_v1'].includes(o.type));
 if(!facts.length){require_(!['script_fact','script_fact_undo'].includes(receipt?.action),'Missing lifecycle fact');return;}
 require_(facts.length===1&&ops[0]===facts[0]&&key.startsWith('m:')&&receipt,'Invalid lifecycle row');
 const op=facts[0],r=op.record,add=op.type==='script_fact_v1',p=ops[1],hasTask=add?r.taskExpected:!!r.taskId;
 require_(actor==='tg:'+r.actor&&receipt.actor===r.actor&&receipt.action===(add?'script_fact':'script_fact_undo')&&receipt.cardId===r.clientId&&receipt.cardRev===r.contactRev&&receipt.before===receipt.after&&receipt.channel===null&&Array.isArray(receipt.outcomes)&&!receipt.outcomes.length&&p?.type==='contact'&&p.id===r.clientId&&JSON.stringify(p.patch)===JSON.stringify({...(add?r.after:r.restore),rev:r.contactRev})&&ops.length===(hasTask?3:2),'Invalid lifecycle provenance');
 if(hasTask)require_(add?ops[2].type==='followup_v1'&&ops[2].record.action==='script_fact'&&ops[2].record.actionKey===r.actionKey&&p.followupExpected===ops[2].record.id:ops[2].type==='followup_void_v1'&&ops[2].id===r.taskId&&ops[2].key===r.actionKey,'Invalid lifecycle task provenance');
 else require_(!p.followupExpected,'Unexpected lifecycle task');
}

// SCRIPT-07A: one editable matrix in Sheets; Mini App reads, previews and
// publishes the exact inspected snapshot. No web write to draft cells.
const SCRIPT_MATRIX_ACTIONS_=Object.freeze(['script_matrix_view','script_matrix_create','script_matrix_preview','script_matrix_apply']);
function scriptMatrixPilotEnabled_(cfg,props){
 return cfg.mode==='PILOT'&&props.getProperty('CRM_PILOT_ENABLED')==='yes'&&props.getProperty('CRM_SCRIPT_MATRIX_PILOT_ENABLED')==='yes'&&props.getProperty('CRM_SCRIPT_MATRIX_WEB_TARGET_ID')===cfg.sheetId;
}
function scriptMatrixWebAllowed_(s,cfg,props,actor){
 const mode=cfg.mode===s.mode&&(cfg.mode==='DEMO'&&props.getProperty('CRM_PILOT_ENABLED')!=='yes'||scriptMatrixPilotEnabled_(cfg,props));
 return mode&&cfg.staff.includes(actor)&&cfg.admins.includes(actor)&&!staffPaused_(s,actor)&&!cfg.staffPendingTarget&&props.getProperty('CRM_SCRIPT_MATRIX_WEB_ENABLED')==='yes'&&props.getProperty('CRM_SCRIPT_MATRIX_WEB_TARGET_ID')===cfg.sheetId;
}
function scriptMatrixCanApply_(s,cfg,props,operation='publish'){
 const maintenance=props.getProperty('CRM_WORK_MAINTENANCE')==='yes',rehearsal=props.getProperty('CRM_SCRIPT_PUBLICATION_REHEARSAL')==='yes';
 if(s.mode==='DEMO')return maintenance&&rehearsal;
 if(!scriptMatrixPilotEnabled_(cfg,props)||legacySeedHoldCandidates_(s).length)return false;
 // The persisted registry sequence consumes the maintenance exception, even
 // after a lost response, archive, restart or retained rehearsal property.
 if(!maintenance)return true;
 return rehearsal&&operation==='publish'&&scriptRegistry_(s).seq===0;
}
function scriptMatrixAdminProjection_(book,state,hash){
 const reg=scriptRegistry_(state),sheet=book.getSheetByName(SCRIPT_MATRIX_SHEET_),id=book.getId();
 require_(typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id),'Invalid workbook ID');
 const result={schema:1,exists:!!sheet,valid:false,sourceVersion:state.cfg.version,seq:reg.seq,active:copy_(reg.active),rows:[],url:'https://docs.google.com/spreadsheets/d/'+id+'/edit'};
 if(!sheet){result.issue='Лист кампаний ещё не создан.';return result;}
 const gid=sheet.getSheetId();require_(Number.isSafeInteger(gid)&&gid>=0,'Invalid sheet ID');result.url+='#gid='+gid;
 let matrix;try{matrix=scriptMatrixRead_(sheet);}catch(_){result.issue='Проверьте заголовки, значения, формулы и уникальность ID в таблице.';return result;}
 result.valid=true;result.issue='';
 for(const x of matrix.records){
  const revision=reg.latest[x.id]||0,active=reg.active?.id===x.id,prior=revision?reg.versions[x.id][revision]:null,changed=!prior||JSON.stringify(scriptContent_(x))!==JSON.stringify(scriptContent_(prior));
  const baseline=x.sourceVersion===state.cfg.version&&(x.revision===0||x.revision===revision);
  result.rows.push({id:x.id,name:x.name,goal:x.goal,criterion:x.criterion,revision,status:active?'active':revision?'inactive':'draft',changed,baseline,canPublish:x.status==='draft'&&baseline&&x.roles.first.length>0&&(!active||changed),canArchive:active,inSheet:true});
 }
 // Published history remains manageable even if someone removes a draft row.
 for(const id of Object.keys(reg.latest))if(!result.rows.some(x=>x.id===id)){
  const revision=reg.latest[id],p=reg.versions[id][revision],active=reg.active?.id===id;
  result.rows.push({id,name:p.name,goal:p.goal,criterion:p.criterion,revision,status:active?'active':'inactive',changed:false,baseline:false,canPublish:false,canArchive:active,inSheet:false});
 }
 return result;
}
function scriptMatrixWeb_(loaded,cfg,props,actor,req,now,hash,open,flush,reload){
 const s=loaded.state,w=req.command,key='m:'+actor+':'+req.requestId;
 if(!cfg.staff.includes(actor)||!cfg.admins.includes(actor))return {ok:false,code:'FORBIDDEN'};
 if(!scriptMatrixWebAllowed_(s,cfg,props,actor))return {ok:false,code:'DISABLED'};
 const digest=hash(w),prior=s.webReceipts[key];
 if(s.seen.has(key)&&(!prior||prior.digest!==digest||prior.action!==w.action||w.action!=='script_matrix_apply'))return {ok:false,code:'CONFLICT'};
 const book=open();require_(book.getId()===cfg.sheetId,'Workbook mismatch');
 const projection=state=>{
  const result=scriptMatrixAdminProjection_(book,state,hash);
  const canApply=scriptMatrixCanApply_(state,cfg,props,'publish'),canArchive=scriptMatrixCanApply_(state,cfg,props,'archive'),canCreate=scriptMatrixCanApply_(state,cfg,props,'create');
  if(state.mode==='PILOT')for(const row of result.rows){row.canPublish=row.canPublish&&canApply;row.canArchive=row.canArchive&&canArchive;}
  return {...result,canApply,canCreate};
 };
 if(prior)return {ok:true,replayed:true,scriptMatrix:projection(s),publication:{id:prior.campaignId,action:prior.operation,confirmed:true}};
 if(w.action==='script_matrix_view')return {ok:true,scriptMatrix:projection(s)};
 if(w.action==='script_matrix_create'){
  if(!scriptMatrixCanApply_(s,cfg,props,'create'))return {ok:false,code:'DISABLED',scriptMatrix:projection(s)};
  const created=scriptMatrixStarter_(book,s,actor,req,flush);
  return {...created,scriptMatrix:projection(s)};
 }
 if(!['script_matrix_preview','script_matrix_apply'].includes(w.action))return {ok:false,code:'REQUEST'};
 let p;try{p=scriptRegistryPreview_(book,s,w.campaignId,w.operation,hash);}catch(_){return {ok:false,code:'REQUEST',scriptMatrix:projection(s)};}
 if(w.action==='script_matrix_preview'){
  const record=p.event?.snapshot||scriptRegistryVersion_(s,w.campaignId,p.revision);
  return {ok:true,scriptMatrix:projection(s),scriptPreview:{id:p.id,action:p.action,digest:p.digest,changed:p.changed,revision:p.revision,record,previousActive:copy_(p.active)}};
 }
 if(!scriptMatrixCanApply_(s,cfg,props,w.operation))return {ok:false,code:'DISABLED',scriptMatrix:projection(s)};
 if(w.approval!==p.digest)return {ok:false,code:'CONFLICT',scriptMatrix:projection(s)};
 if(!p.changed)return {ok:true,scriptMatrix:projection(s),publication:{id:p.id,action:p.action,confirmed:true,changed:false}};
 if(journalCapacity_(loaded.history.getLastRow()).full)return {ok:false,code:'CAPACITY'};
 const receipt={actor,id:req.requestId,digest,action:w.action,campaignId:w.campaignId,operation:w.operation};
 const result=scriptRegistryCommit_(book,loaded,w.campaignId,w.operation,w.approval,now,hash,flush,reload,receipt);
 const current=reload().state;
 return {ok:true,scriptMatrix:projection(current),publication:{id:p.id,action:p.action,confirmed:true,changed:result.changed,revision:result.revision}};
}

function scriptStarterFields_(name,goal){
 try{return typeof name==='string'&&typeof goal==='string'&&name===scriptText_(name,80)&&goal===scriptText_(goal,240)&&!!name&&!!goal&&!name.startsWith('=')&&!goal.startsWith('=')&&!/[\r\n]/.test(name);}catch(_){return false;}
}
function scriptMatrixStarter_(book,state,actor,req,flush){
 const w=req.command,id='sc-'+actor+'-'+req.requestId;
 require_(scriptStarterFields_(w.name,w.goal)&&/^[1-9]\d{0,15}$/.test(actor)&&/^[a-f0-9]{32}$/.test(req.requestId),'Invalid starter');
 const sheet=book.getSheetByName(SCRIPT_MATRIX_SHEET_);
 let matrix;try{matrix=scriptMatrixRead_(sheet);}catch(_){return {ok:false,code:'REQUEST'};}
 const row=[w.name,w.goal,'','','','','','manual',state.cfg.followDays,2,'draft',id,0,state.cfg.version];
 const prior=matrix.records.find(x=>x.id===id);
 if(prior){
  const current=matrix.rows.find(r=>r[11]===id);
  if(JSON.stringify(current)!==JSON.stringify(row))return {ok:false,code:'CONFLICT'};
  return {ok:true,replayed:true,createdDraft:{id}};
 }
 if(matrix.rows.length>=100||sheet.getLastRow()>=101||scriptRegistry_(state).latest[id])return {ok:false,code:'CAPACITY'};
 scriptMatrixValidate_([...matrix.rows,row]);
 // Append only: never target a preexisting row or clear user data. Human edits
 // are not locked by GAS; exact readback detects collisions/partial failure.
 sheet.appendRow(row);flush();
 const checked=scriptMatrixRead_(sheet),found=checked.rows.filter(r=>r[11]===id);
 require_(found.length===1&&JSON.stringify(found[0])===JSON.stringify(row),'Starter readback failed; inspect table before retry');
 return {ok:true,createdDraft:{id}};
}
