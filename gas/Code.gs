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
  const rawAdmins = p.getProperty('CRM_ADMIN_IDS');
  const admins = rawAdmins === null ? (staff.length === 1 ? staff.slice() : []) :
    rawAdmins.split(',').map(s=>s.trim()).filter(Boolean);
  if (admins.some(id=>!staff.includes(id))) throw new Error('Admin must be allowlisted staff.');
  return { token, username, sheetId, secret, staff, admins };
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

// Readable diagnostic only for synthetic widget requests; never log URL, token or payload.
function wsErrorDetail_(cfg,status,body){
  let description=String(body&&body.description||'No description');
  for(const secret of [cfg.token,cfg.secret])if(secret)description=description.split(secret).join('[redacted]');
  description=description.replace(/https?:\/\/[^\s]+/gi,'[url]').replace(/\b\d{5,}:[A-Za-z0-9_-]+\b/g,'[token]').replace(/\b[a-f0-9]{32,}\b/gi,'[redacted]').replace(/\b\d{6,}\b/g,'[id]').replace(/[\r\n\t]/g,' ').slice(0,240);
  return {http:status,code:Number.isInteger(body&&body.error_code)?body.error_code:null,description};
}
function diagnoseWidgetSend(){
  const cfg=config_();demoLog_(cfg);assertTestBot_(cfg);
  if(cfg.admins.length!==1)throw Error('Require exactly one admin');
  const start=Date.now();
  const response=UrlFetchApp.fetch('https://api.telegram.org/bot'+cfg.token+'/sendWidget',{
    method:'post',contentType:'application/json',payload:JSON.stringify({chat_id:Number(cfg.admins[0]),html:'<b>Widget test</b>'}),
    muteHttpExceptions:true,followRedirects:false
  });
  let body;try{body=JSON.parse(response.getContentText());}catch(_){body={description:'Non-JSON response'};}
  const result=response.getResponseCode()===200&&body.ok?
    {ok:true,widgetPresent:!!(body.result&&body.result.widget),elapsedMs:Date.now()-start}:
    Object.assign({ok:false,elapsedMs:Date.now()-start},wsErrorDetail_(cfg,response.getResponseCode(),body));
  console.log(JSON.stringify(result));return result;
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
    if(['editMessageReplyMarkup','editMessageWidgetData'].includes(method)&&response.getResponseCode()===400&&/message is not modified/i.test(String(body.description||'')))return true;
    if(['sendWidget','answerWidgetQuery','editMessageWidgetData'].includes(method)){
      const detail=wsErrorDetail_(cfg,response.getResponseCode(),body);
      console.log(JSON.stringify({method,...detail}));
      throw new Error(method+' rejected: HTTP '+detail.http+' / '+detail.description);
    }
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
function initial_(settings,contacts,scripts) {
  require_(settings.mode==='DEMO'&&settings.storage==='event_log_v1','Demo schema required');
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
  const state={cfg,versions:{1:copy_(cfg)},contacts:Object.create(null),pending:Object.create(null),
    activities:[],seen:new Set(),plans:Object.create(null),undo:Object.create(null)};
  contacts.forEach(r=>{
    const id=str_(r[0]),name=str_(r[1]);
    require_(/^demo-[0-9]{2,6}$/.test(id)&&name.startsWith('Демо ')&&name.length<=80&&
      !str_(r[2])&&r[3]==='new'&&!str_(r[4])&&Number(r[5])===0&&!str_(r[6])&&!state.contacts[id],
      'Only immutable synthetic seed contacts allowed');
    state.contacts[id]=Object.assign({id,name,owner:'',status:'new',phase:'first',rev:0,version:0,due:''},demoProfile_(id,name));
  });
  return state;
}
function apply_(s,op) {
  if(op.type==='contact'){
    require_(!!s.contacts[op.id],'Unknown contact');
    require_(op.patch.rev===s.contacts[op.id].rev+1,'Contact revision conflict');
    Object.assign(s.contacts[op.id],op.patch);
  }else if(op.type==='plan'){require_(Array.isArray(op.plan.ids)&&!s.plans[op.key],'Duplicate day plan');s.plans[op.key]=copy_(op.plan);}
  else if(op.type==='plan_extend'){
    const p=s.plans[op.key];require_(p&&s.contacts[op.id]&&!p.ids.includes(op.id),'Invalid plan extension');
    p.ids.push(op.id);
  }else if(op.type==='undo_set'){
    if(op.value===null)delete s.undo[op.actor];else s.undo[op.actor]=copy_(op.value);
  }else if(op.type==='undo_activity'){
    const matches=s.activities.filter(r=>r.actionKey===op.key&&r.actor===op.actor);
    require_(matches.length===op.count&&matches.length>0,'Undo event mismatch');
    s.activities=s.activities.filter(r=>!(r.actionKey===op.key&&r.actor===op.actor));
  }else if(op.type==='activity') s.activities.push(op.record);
  else if(op.type==='config'){
    require_(op.config.version===s.cfg.version+1,'Config revision conflict');
    s.cfg=copy_(op.config);s.versions[s.cfg.version]=copy_(s.cfg);
  }else if(op.type==='pending'){
    if(op.value===null)delete s.pending[op.actor];else s.pending[op.actor]=op.value;
  }else throw new Error('Unknown journal operation');
}
function rows_(sheet,width){
  require_(!!sheet,'Missing sheet');
  const n=sheet.getLastRow();
  require_(n<=10001,'Demo event capacity reached');
  return n<2?[]:sheet.getRange(2,1,n-1,width).getValues().filter(r=>r.some(v=>v!==''));
}
function loadCRM_(cfg){
  const spike=demoLog_(cfg),book=SpreadsheetApp.openById(cfg.sheetId),settings=Object.create(null);
  rows_(book.getSheetByName('Настройки'),3).forEach(r=>{
    require_(!Object.prototype.hasOwnProperty.call(settings,r[0]),'Duplicate setting');
    settings[String(r[0])]=String(r[1]);
  });
  const state=initial_(settings,rows_(book.getSheetByName('Клиенты'),7),rows_(book.getSheetByName('Скрипты'),3));
  const history=book.getSheetByName('История');
  require_(history&&history.getRange(1,1,1,8).getValues()[0].join('|')===HISTORY_HEADER.join('|'),'Invalid journal header');
  rows_(history,8).forEach(r=>{
    const key=String(r[0]),payload=JSON.parse(String(r[6]));
    require_(/^u:[0-9]+$/.test(key)&&!state.seen.has(key)&&Array.isArray(payload.ops),'Invalid event');
    payload.ops.forEach(op=>apply_(state,op));state.seen.add(key);
  });
  return {state,history,spike};
}
function checkCRMConfiguration(){
  const cfg=config_();assertTestBot_(cfg);
  const loaded=loadCRM_(cfg);
  const result={mode:'DEMO',contacts:Object.keys(loaded.state.contacts).length,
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
  objection:{label:'Сомнения',icon:'🟠',rank:2},
  result:{label:'Результат',icon:'✅',rank:5},
  blocked:{label:'Исключён',icon:'⛔',rank:6}
};
function stage_(s,c){
  if(['optout','invalid'].includes(c.status))return 'blocked';
  if(c.status==='closed')return 'result';
  if(c.phase==='first')return 'write';
  const recent=s.activities.slice().reverse().find(x=>x.id===c.id&&
    ['reply','interest','feedback','objection','referral','talked','booked','not_now'].includes(x.kind));
  if(recent)return {reply:'replied',interest:'interest',feedback:'feedback',
    objection:'objection',referral:'result',talked:'replied',booked:'result',not_now:'deferred'}[recent.kind];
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
    const d=digits_(raw);return d.length>=3&&digits_(c.phone).includes(d);
  }
  const key=nameKey_(raw),combined=nameKey_(c.fullName+' '+c.name+' '+c.id);
  return !!key&&key.split(' ').every(t=>combined.includes(t));
}
function contactScope_(s,a){return Object.values(s.contacts).filter(c=>c.owner===a||c.status==='new');}
function stats_(s,d,actor){
  const a=s.activities.filter(r=>r.day===d&&(!actor||r.actor===actor));
  const n=k=>new Set(a.filter(r=>k.includes(r.kind)).map(r=>r.id)).size;
  return {sent:n(['first_sent']),follow:n(['follow_sent']),answers:n(['reply','interest','feedback','referral','objection','talked','booked']),
    interest:n(['interest']),feedback:n(['feedback']),referral:n(['referral']),closed:n(['closed','booked','referral']),optout:n(['optout']),booked:n(['booked']),missed:n(['call_missed'])};
}
function mine_(s,a){return Object.values(s.contacts).filter(c=>c.owner===a);}
function roster_(s,a,d){return s.plans[a+':'+d]||null;}
function touched_(s,a,d){
  return new Set(s.activities.filter(x=>x.actor===a&&x.day===d&&['first_sent','follow_sent','talked'].includes(x.kind)).map(x=>x.id));
}
function progress_(s,a,d){
  const plan=roster_(s,a,d),t=touched_(s,a,d);
  const n=t.size,q=plan?plan.quota:s.cfg.quota;
  const fill=Math.min(10,Math.floor(n*10/q));
  return '🌿 Сегодня · '+n+'/'+q+'\n'+'🟩'.repeat(fill)+'⬜'.repeat(10-fill)+
    (n>=q?'\nНа сегодня достаточно. Даже заботе нужен отдых.':'')+
    (s.cfg.paused?'\nНовые клиенты на паузе':'');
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
    '\n'+(lines.join('\n')||'Пока нет доступных клиентов.')+
    '\n\nПо одному, без суеты.',rows);
}
function report_(s,d,staff){
  const v=stats_(s,d,null),lines=staff.map(id=>{
    const x=stats_(s,d,id);const p=roster_(s,id,d),n=touched_(s,id,d).size;
    return id+': '+n+'/'+(p?p.quota:s.cfg.quota)+' · ответы '+x.answers+
      ' · интерес '+x.interest+' · отзывы '+x.feedback;
  });
  return inline_('Отчёт · '+d+' (МСК)\n\nПервичные касания: '+v.sent+'\nПродолжения: '+v.follow+
    '\nОтветили: '+v.answers+'\nИнтерес: '+v.interest+'\nОтзывы: '+v.feedback+'\nРекомендации: '+v.referral+
    '\nЗаписались: '+v.booked+'\nНе дозвонились: '+v.missed+'\nЗавершено: '+v.closed+'\nНе беспокоить: '+v.optout+'\n\nПо сотрудникам:\n'+lines.join('\n')+
    '\n\nКасания отмечены вручную. План зафиксирован на день.',[[btn_('Обновить','report')]]);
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
  if(c.status==='waiting'&&c.due){
    const date=day_(c.due);
    return date<d?'Просрочено · '+date:date===d?'Связаться сегодня':'Связаться '+date;
  }
  if(c.status==='ready')return 'Продолжить разговор';
  if(c.status==='claimed'||c.status==='queued')return 'Связаться';
  return '';
}
function card_(s,c,a,d,more){
  const cfg=s.versions[c.version]||s.cfg,base='a:'+c.id+':'+c.rev+':',rows=[];
  const p=roster_(s,a,d),i=p?p.ids.indexOf(c.id):-1,blocked=['invalid','optout'].includes(c.status);
  const own=c.owner===a,canSend=own&&['claimed','ready'].includes(c.status)&&!(s.cfg.paused&&c.phase==='first');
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
    if(c.phone)copies.push(copyButton_('Номер',c.phone));
    rows.push(copies);
    // Demo numbers are fictional and must never be used for outgoing requests.
    text+='\n\nДЕМО · вымышленный номер.';
    if(own&&c.phone)rows.push([btn_('📞 Связаться',base+'channels')]);
  }
  if(canSend)rows.push([btn_('✓ Отправлено',base+'sent','success'),btn_('Итог разговора',base+'outcome','primary')]);
  if(own&&c.phase!=='first'&&!blocked&&!canSend)rows.push([btn_('💬 Есть ответ',base+'outcome','primary')]);
  if(own&&c.status==='waiting'&&!(s.cfg.paused&&c.phase==='first'))rows.push([btn_('Продолжить разговор',base+'resume','primary')]);
  if(c.status==='queued'&&own&&!(s.cfg.paused&&c.phase==='first'))rows.push([btn_('Взять в работу',base+'take','primary')]);
  if(c.status==='new'&&!s.cfg.paused){text+='\nСвободный клиент.';rows.push([btn_('Начать общение','a:'+c.id+':'+c.rev+':take','primary')]);}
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
  const result=inline_(text,rows);result.cardName=c.fullName;return result;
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
  const all=(q?Object.values(s.contacts):contactScope_(s,a)).filter(c=>
    (!dialog||c.owner===a&&['claimed','ready','waiting','queued'].includes(c.status))&&
    (filter==='all'||(filter==='due'?c.status==='waiting'&&c.due&&c.due<=now:stage_(s,c)===filter))&&matches_(c,q));
  all.sort((a,b)=>STAGES[stage_(s,a)].rank-STAGES[stage_(s,b)].rank||
    (a.due&&a.due<=now?0:1)-(b.due&&b.due<=now?0:1)||a.fullName.localeCompare(b.fullName)||a.id.localeCompare(b.id));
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
function channels_(c){
  const base='a:'+c.id+':'+c.rev+':';
  return inline_(c.fullName+'\nПредпочтительный способ связи\n'+(c.channel||'Не выбран')+
    '\nДЕМО: переходы и звонки отключены. Выбор канала не считается касанием.',[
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
function adminMenu_(){
  return inline_('⚙ Управление\nНастраиваем процесс, не вмешиваясь в каждый разговор.',[
    [btn_('🎯 Цели и сроки','admin:goals','primary'),btn_('📝 Скрипты','admin:scripts')],
    [btn_('🧭 Воронка','admin:funnel'),btn_('👥 Сотрудники','admin:staff')],
    [btn_('📁 База клиентов','admin:base'),btn_('📊 Отчёты','admin:reports')],
    [btn_('🔧 Диагностика','admin:diag')],[btn_('↩ К общению','home')]
  ]);
}
function plan_(s,event,now,staff,admins){
  const a=event.actor,d=day_(now),ops=[],raw=event.input,alias=event.kind==='message'?menuCommand_(raw):null,input=alias||raw,p=input.split(':');
  const admin=(admins||[]).includes(a);
  const adminCommand=input==='/admin'||input==='admin'||p[0]==='admin'||
    ['e','v','pause'].includes(p[0])||input==='versions';
  function emit(op){apply_(s,op);ops.push(op);}
  function pending(value){emit({type:'pending',actor:a,value});}
  function clear(){if(s.pending[a])pending(null);}
  function patch(c,changes){emit({type:'contact',id:c.id,patch:Object.assign({},changes,{rev:c.rev+1})});}
  let actionKey='';
  function activity(c,kind,note){
    const record={id:c.id,actor:a,kind,day:d,at:now,version:c.version};
    if(actionKey)record.actionKey=actionKey;
    if(c.channel)record.preferredChannel=c.channel;
    if(note)record.note=note;emit({type:'activity',record});
  }
  function change(values){emit({type:'config',config:Object.assign(copy_(s.cfg),values,{version:s.cfg.version+1})});}
  function current(){return mine_(s,a).find(c=>c.status==='claimed');}
  function isPaused(c){return s.cfg.paused&&c.phase==='first';}
  function ensureDay(){
    const key=a+':'+d;
    if(s.plans[key])return s.plans[key];
    const q=s.cfg.quota,touched=touched_(s,a,d);
    const mine=mine_(s,a).filter(c=>!['invalid','optout'].includes(c.status));
    const eligible=c=>c.status==='claimed'||c.status==='queued'||c.status==='ready'||
      (c.status==='waiting'&&c.due&&c.due<=now);
    const rank=c=>c.status==='claimed'?0:c.status==='ready'?1:c.phase!=='first'?2:3;
    const chosen=mine.filter(c=>touched.has(c.id)||eligible(c))
      .sort((x,y)=>(touched.has(y.id)?1:0)-(touched.has(x.id)?1:0)||rank(x)-rank(y)||x.id.localeCompare(y.id))
      .slice(0,q);
    if(!s.cfg.paused)Object.values(s.contacts).filter(c=>c.status==='new').slice(0,q-chosen.length).forEach(c=>{
      patch(c,{owner:a,status:'queued',version:s.cfg.version,due:''});chosen.push(c);
    });
    const plan={quota:q,ids:chosen.map(c=>c.id)};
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
  function next(){
    const plan=ensureDay(),t=touched_(s,a,d);
    const active=current();if(active&&!isPaused(active))return card_(s,active,a,d,false);
    if(active)patch(active,{status:'queued'});
    const skipped=new Set(s.activities.filter(x=>x.actor===a&&x.day===d&&x.kind==='skip').map(x=>x.id));
    const candidates=plan.ids.map(id=>s.contacts[id]).filter(c=>c.owner===a&&!isPaused(c)&&!t.has(c.id)&&!skipped.has(c.id)&&
      (['queued','ready'].includes(c.status)||(c.status==='waiting'&&c.due&&c.due<=now)));
    const urgent=mine_(s,a).filter(c=>c.phase!=='first'&&!skipped.has(c.id)&&
      (c.status==='ready'||(c.status==='waiting'&&c.due&&c.due<=now)));
    urgent.sort((x,y)=>STAGES[stage_(s,x)].rank-STAGES[stage_(s,y)].rank||x.due.localeCompare(y.due));
    if(urgent.length){extendPlan(urgent[0]);return claim(urgent[0]);}
    if(candidates.length&&t.size<plan.quota)return claim(candidates[0]);
    if(t.size<plan.quota&&!s.cfg.paused){
      const free=Object.values(s.contacts).find(c=>c.status==='new');
      if(free){extendPlan(free);return claim(free);}
    }
    return mission_(s,a,d,t.size>=plan.quota?'На сегодня достаточно. Даже заботе нужен отдых.':
      'Список на сегодня пройден. У каждого свой ритм.');
  }
  function stale(){return menu_('Карточка устарела. Откройте раздел снова.');}
  function own(id,rev){
    const c=s.contacts[id];return c&&c.owner===a&&c.rev===Number(rev)&&!['optout','invalid'].includes(c.status)?c:null;
  }
  function actionCore(c,k,draft){
    if(k==='multi'){
      const selected=draft.selected;
      if(!['claimed','ready','waiting','closed'].includes(c.status)||!selected.length||
        selected.some(x=>!OUTCOME_KEYS.includes(x))||new Set(selected).size!==selected.length||
        (selected.includes('call_missed')&&selected.length!==1)||(selected.includes('booked')&&selected.includes('not_now')))return stale();
      if(selected.includes('call_missed')){
        if(c.status==='closed')return stale();
        activity(c,'call_missed');if(draft.note)activity(c,'note',draft.note);
        patch(c,{status:'waiting',due:due_(now,1)});
      }else{
        if(c.phase==='first'){
          if(!['claimed','ready'].includes(c.status))return stale();
          extendPlan(c);activity(c,'first_sent');
        }else if(c.status==='claimed'||selected.includes('talked')){extendPlan(c);activity(c,'follow_sent');}
        // Record all facts once, with the primary stage last for existing stage derivation.
        const primary=['booked','not_now','objection','interest','feedback','referral','talked'].find(x=>selected.includes(x));
        selected.filter(x=>x!==primary).forEach(x=>activity(c,x));activity(c,primary);
        if(draft.note)activity(c,'note',draft.note);
        if(primary==='booked'||primary==='referral')patch(c,{status:'closed',phase:'reply',due:''});
        else if(primary==='not_now')patch(c,{status:'waiting',phase:'follow',due:due_(now,30)});
        else patch(c,{status:'ready',phase:primary==='feedback'?'referral':primary==='objection'?'clarify':'reply',due:now});
      }
      const result=c.status==='ready'?card_(s,c,a,d,false):next();
      result.text='✅ '+c.firstName+' · результаты сохранены: '+selected.map(x=>OUTCOME_LABELS[x]).join(', ')+'.\n\n'+result.text;
      result.callbackNotice='Результаты сохранены';return result;
    }
    if(k==='sent'){
      if(!['claimed','ready'].includes(c.status))return stale();
      // Record an already completed action even if admin paused subsequent outreach.
      if(c.phase==='first'){
        extendPlan(c);
        activity(c,'first_sent');patch(c,{status:'waiting',phase:'follow',due:due_(now,s.versions[c.version].followDays)});
      }else{activity(c,'follow_sent');patch(c,{status:'waiting',phase:'follow',due:due_(now,s.versions[c.version].followDays)});}
      const result=next();
      result.text='✅ '+c.firstName+' · касание сохранено.\n\n'+result.text;
      result.callbackNotice='Касание сохранено';
      return result;
    }
    if(k==='skip'){
      if(!['claimed','ready','waiting','queued'].includes(c.status))return stale();
      activity(c,k);patch(c,{status:'waiting',due:due_(now,1)});return next();
    }
    if(k==='call_missed'){
      if(!['claimed','ready','waiting'].includes(c.status))return stale();
      activity(c,k);patch(c,{status:'waiting',due:due_(now,1)});return next();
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
      if(k==='booked'){patch(c,{status:'closed',phase:'reply',due:''});return next();}
      if(k==='not_now'){patch(c,{status:'waiting',phase:'follow',due:due_(now,30)});return next();}
      if(k==='referral'){patch(c,{status:'closed',phase:'reply',due:''});return next();}
      patch(c,{status:'ready',phase:k==='feedback'?'referral':k==='objection'?'clarify':'reply',due:now});
      return card_(s,c,a,d,false);
    }
    if(['closed','invalid','optout'].includes(k)){
      activity(c,k);patch(c,{status:k,due:''});return next();
    }
    return stale();
  }
  function action(c,k,draft){
    const reversible=['multi','sent','skip','call_missed','reply','interest','feedback','referral','objection','talked','booked','not_now','closed'];
    const before=copy_(c),start=ops.length;
    actionKey=a+':'+c.id+':'+c.rev;
    const result=actionCore(c,k,draft);
    const count=ops.slice(start).filter(op=>op.type==='activity'&&op.record.actionKey===actionKey).length;
    if(count&&reversible.includes(k)){
      emit({type:'undo_set',actor:a,value:{key:actionKey,id:c.id,before,rev:c.rev,count,at:now}});
      if(result.markup&&result.markup.inline_keyboard)
        result.markup.inline_keyboard.push([btn_('↶ Отменить отметку','undo:'+actionKey)]);
    }else if(count){emit({type:'undo_set',actor:a,value:null});}
    actionKey='';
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
    delete restored.rev;
    patch(c,restored);
    emit({type:'undo_activity',actor:a,key:u.key,count:u.count});
    emit({type:'undo_set',actor:a,value:null});
    const result=card_(s,c,a,d,false);
    result.text='Отметка отменена. Реальное сообщение или звонок не отменяется.\n\n'+result.text;
    result.callbackNotice='Отметка отменена';
    return result;
  }
  let r;
  const priorPending=s.pending[a];
  const isMenu=!!alias||adminCommand||input==='home';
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
      if(x.version!==s.cfg.version){clear();r=stale();}
      else if(!input||input.length>max||(['quota','followDays'].includes(k)&&(!/^[1-9][0-9]?$/.test(input)||Number(input)>(k==='quota'?50:30)))||
        (scriptField&&input.split('{name}').join('X'.repeat(80)).length>256)){
        r=prompt_(k==='quota'?'Введите число 1–50.':k==='followDays'?'Введите число 1–30.':'Введите короткую фразу: до 256 символов после подстановки имени.');
      }else{
        const values={};
        if(scriptField)values.templates=Object.assign({},s.cfg.templates,{[k]:input});
        else values[k]=['quota','followDays'].includes(k)?Number(input):input;
        change(values);clear();r=settings_(s,scriptField);
        r.text='Сохранено. Новые клиенты используют новую версию.\n\n'+r.text;
      }
    }else{clear();r=stale();}
  }else{
    clear();
    if(input==='/start'||input==='home'||input==='/menu'){r=menu_('🌿 Мастерская\n'+progress_(s,a,d)+'\nСегодня — возможности для хорошего разговора.');r.resetKeyboard=input==='/start'||input==='/menu';}
    else if(input==='/ping')r=menu_('CRM-LITE GAS · связь работает');
    else if(input==='startday'){ensureDay();r=dayList_(s,a,d);}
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
    else if(input==='report')r=report_(s,d,staff);
    else if(input==='/admin'||input==='admin')r=adminMenu_();
    else if(input==='admin:scripts')r=settings_(s,true);
    else if(input==='admin:goals')r=settings_(s,false);
    else if(input==='admin:funnel')r=inline_('🧭 Воронка\n⚪ Новый → 🔵 Нужно написать → 🟡 Ждём ответа → 🟢 Есть ответ → ✅ Результат\n\nФразы меняются в разделе «Скрипты». Переходы фиксированы.',[[btn_('↩ Управление','admin')]]);
    else if(input==='admin:staff')r=inline_('👥 Доступ\nСотрудников: '+staff.length+'\nАдминистраторов: '+admins.length+
      '\nСписки CRM_STAFF_IDS и CRM_ADMIN_IDS меняются в свойствах скрипта.',[[btn_('↩ Управление','admin')]]);
    else if(input==='admin:base'){
      const counts=Object.values(s.contacts).reduce((m,c)=>(m[c.status]=(m[c.status]||0)+1,m),{});
      r=inline_('📁 База · DEMO\n'+Object.keys(counts).map(k=>STATUS[k]+': '+counts[k]).join('\n')+'\n\nПроверка импорта: функция inspectClientImport в редакторе GAS. Реальная база не подключена.',[[btn_('↩ Управление','admin')]]);
    }else if(input==='admin:reports'){
      r=report_(s,d,staff);r.markup.inline_keyboard.push([btn_('↩ Управление','admin')]);
    }else if(input==='admin:diag')r=inline_('🔧 CRM V0.7.3 · DEMO\nЗаписей журнала: '+s.seen.size+
      '\nВерсия настроек: '+s.cfg.version+'\nТранспорт: webhook',[[btn_('↩ Управление','admin')]]);
    else if(input==='Отмена'||input==='cancel')r=menu_('Отменено.');
    else if(event.kind==='callback'&&p[0]==='o'){
      const c=s.contacts[p[1]];
      if(!c||c.rev!==Number(p[2]))r=stale();
      else if(c.status==='new'||c.owner===a)r=card_(s,c,a,d,false);
      else r=inline_('Клиента ведёт другой сотрудник (ID '+c.owner+').\nСвяжитесь с коллегой, чтобы не дублировать общение.',[[btn_('К поиску','search')]]);
    }else if(event.kind==='callback'&&p[0]==='a'){
      const k=p[3],candidate=s.contacts[p[1]];
      const c=own(p[1],p[2])||(k==='take'&&candidate&&candidate.status==='new'&&candidate.rev===Number(p[2])?candidate:null);
      if(!c)r=stale();
      else if(k==='take'){
        if(!['queued','new'].includes(c.status)||isPaused(c))r=stale();
        else{
          const active=current();
          if(active&&active.id!==c.id)patch(active,{status:active.phase==='first'?'queued':'ready',due:active.phase==='first'?'':now});
          extendPlan(c);r=claim(c);
        }
      }else if(k==='resume'){
        if(c.status!=='waiting'||isPaused(c))r=stale();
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
        else{patch(c,{status:'waiting',due:due_(now,Number(k.slice(3)))});r=next();r.text='Следующее касание назначено: '+day_(c.due)+'\n\n'+r.text;}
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
      else if(k==='channels')r=channels_(c);
      else if(k.startsWith('ch_')&&Object.prototype.hasOwnProperty.call(CHANNELS,k.slice(3))){patch(c,{channel:CHANNELS[k.slice(3)]});r=card_(s,c,a,d,false);}
      else if(k==='refresh'){patch(c,{version:s.cfg.version});r=card_(s,c,a,d,false);}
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
      if(Number(p[1])!==s.cfg.version)r=stale();else{change({paused:!s.cfg.paused});r=settings_(s,false);}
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
function doPost(e){
  let cfg;try{cfg=config_();}catch(_){return ack_();}
  if(!authorizedRequest_(e,cfg.secret)||!e.postData||typeof e.postData.contents!=='string'||
    e.postData.contents.length>65536)return ack_();
  let u;try{u=JSON.parse(e.postData.contents);}catch(_){return ack_();}
  if(u&&(u.widget_query||u.shared_widget_query))return wsHandle_(cfg,u.widget_query||u.shared_widget_query);
  const event=parseCRM_(u,cfg.staff);if(!event)return ack_();
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(5000))throw new Error('CRM busy');
  let history,row,response;
  try{
    const loaded=loadCRM_(cfg),s=loaded.state;history=loaded.history;
    const id='u:'+event.id;
    if(s.seen.has(id)||rows_(loaded.spike,4).some(r=>String(r[0])===String(event.id)))return ack_();
    const now=new Date().toISOString(),plan=plan_(s,event,now,cfg.staff,cfg.admins);
    response=plan.response;
    const activity=plan.ops.find(x=>x.type==='activity'),change=plan.ops.find(x=>x.type==='contact');
    const kind=activity?activity.record.kind:change?'claim':plan.ops.some(x=>x.type==='config')?'config':'view';
    const contact=activity?activity.record.id:change?change.id:'';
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
  check(preview.text.includes(s.contacts['demo-10'].fullName)&&s.contacts['demo-10'].status==='new','exact preview no assignment');
  check(run('101','clients').markup.inline_keyboard.flat().some(b=>b.callback_data==='f:all:0'),'stage hub');
  run('101','search');const found=run('101',a.phone,'message');
  check(found.markup.inline_keyboard.flat().some(b=>b.callback_data==='o:'+a.id+':'+a.rev),'search result exact');
  const other=run('202','o:'+a.id+':'+a.rev);
  check(other.text.includes('другой сотрудник')&&!other.markup.inline_keyboard.flat().some(b=>b.copy_text),'foreign read-only');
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
  const blocked=run('101','o:'+a.id+':'+a.rev);check(blocked.markup.inline_keyboard.flat().every(b=>!b.copy_text&&!b.url),'blocked card no contact copy');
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
  const report=run('101','report').text;check(report.includes('Первичные касания: 3')&&report===run('202','report').text,'shared report');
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
  check(foreign.text.includes(' · 1')&&foreign.markup.inline_keyboard.flat().some(b=>b.text.includes('Другой сотрудник')),'foreign lookup');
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

// V0.8 synthetic experiment, no CRM mutations.
const WS_LABELS=["Разговор состоялся","Нет ответа на звонок","Есть интерес","Запись оформлена","Получен отзыв","Сомнения","Не сейчас","Рекомендация"];
const WS_BODY="<style>body{margin:0;padding:10px;font:15px sans-serif;color:var(--tg-theme-text-color,#fff)}.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}button{border:0;border-radius:8px;padding:12px 5px;font:inherit;color:var(--tg-theme-text-color,#fff);background:var(--tg-theme-secondary-bg-color,#283849)}button.on{background:#34773b;color:#fff}#ok{width:100%;margin-top:8px;background:#276c9c;color:white}#hint{margin:8px 0;font-size:13px}#status{width:100%;margin-top:6px}</style><b>Как прошло общение? · ДЕМО</b><p id=\"hint\"></p><div class=\"grid\"><button id=\"b0\">Разговор состоялся</button><button id=\"b1\">Нет ответа на звонок</button><button id=\"b2\">Есть интерес</button><button id=\"b3\">Запись оформлена</button><button id=\"b4\">Получен отзыв</button><button id=\"b5\">Сомнения</button><button id=\"b6\">Не сейчас</button><button id=\"b7\">Рекомендация</button></div><button id=\"ok\">Подтвердить</button><button id=\"status\">Проверить сохранение</button>";
const WS_UI="var mask=0,sent=0,done=false,busy=false,rejected=false,elapsed=0,attempts=0;\ntry{var v=JSON.parse(localStorage.getItem('ws')||'{}');mask=v.mask|0;sent=v.sent|0;done=v.done===true;rejected=v.rejected===true;elapsed=Number(v.elapsed)||0;attempts=Number(v.attempts)||0}catch(e){}\nfunction store(){try{localStorage.setItem('ws',JSON.stringify({mask:mask,sent:sent,done:done,rejected:rejected,elapsed:elapsed,attempts:attempts}))}catch(e){}}\nfunction draw(message){for(var i=0;i<8;i++){var b=document.getElementById('b'+i),on=!!(mask&(1<<i));b.className=on?'on':'';b.textContent=(on?'✓ ':'')+labels[i];b.disabled=busy||done||rejected||!!sent}\nvar ok=document.getElementById('ok');ok.disabled=busy||done||rejected||!mask;ok.textContent=done?'Сохранено':busy?'Сохраняем…':sent?'Повторить подтверждение':'Подтвердить';\ndocument.getElementById('status').disabled=busy||done;\ndocument.getElementById('hint').textContent=message||(done?'Тест сохранён · '+(elapsed?elapsed+' мс · ':'')+'запросов: '+attempts:rejected?'Сеанс закрыт. Проверьте состояние или используйте обычное меню.':sent?'Повторите запрос или проверьте состояние':'Выберите один или несколько вариантов');}\nfunction applyState(state){if(state&&state.nonce===nonce&&state.status==='saved'&&Number.isInteger(state.mask)&&state.mask>0&&state.mask<256){mask=sent=state.mask;done=true;rejected=false;store();draw();return true}return false}\nfunction sync(){try{applyState(JSON.parse(TelegramWidget.chatData||'null'))}catch(e){}}\nfunction choose(i){if(busy||done||rejected||sent)return;var bit=1<<i;if(mask&bit)mask&=~bit;else if(i===1)mask=2;else{mask&=~2;if(i===3)mask&=~64;if(i===6)mask&=~8;mask|=bit}store();draw()}\nfunction request(status){if(busy||done||(!status&&(rejected||!mask)))return;if(!status)sent=mask;attempts++;var started=Date.now();store();busy=true;draw();\ntry{TelegramWidget.request('w8:'+nonce+':'+(status?'status':sent)).then(function(a){busy=false;elapsed=Math.max(0,Date.now()-started);var state;try{state=JSON.parse(a.result)}catch(e){}\nif(applyState(state))return;if(done){draw();return}if(state&&state.status==='open'&&status){sent=0;rejected=false;store();draw('Не сохранено. Можно изменить выбор.')}else if(state&&state.status==='reject'){rejected=true;store();draw()}else draw('Нет подтверждения. Повторите запрос или проверьте состояние.')},function(){busy=false;draw(done?'Сохранено':'Нет подтверждения. Повторите запрос или проверьте состояние.')})}catch(e){busy=false;draw('Запрос недоступен. Используйте обычное меню.')}}\nfor(var i=0;i<8;i++){(function(n){document.getElementById('b'+n).addEventListener('click',function(){choose(n)})})(i)}\ndocument.getElementById('ok').addEventListener('click',function(){request(false)});\ndocument.getElementById('status').addEventListener('click',function(){request(true)});\ndraw();if(typeof TelegramWidget!=='undefined'){sync();TelegramWidget.onEvent('chatDataChanged',sync);TelegramWidget.ready();}else{rejected=true;draw('Откройте виджет в Telegram.');document.getElementById('status').disabled=true}";

function wsValidMask_(m){return Number.isInteger(m)&&m>0&&m<256&&(!(m&2)||m===2)&&!((m&8)&&(m&64));}
function wsHtml_(nonce){
  if(!/^[a-f0-9]{32}$/.test(nonce))throw Error('Invalid experiment ID');
  return WS_BODY+'<script>var nonce='+JSON.stringify(nonce)+',labels='+JSON.stringify(WS_LABELS)+';'+WS_UI+'</script>';
}
function wsState_(session,status){
  return {nonce:session.nonce,status,mask:session.mask};
}
function wsAccept_(q,session,staff,now){
  if(!q||!session||!q.from||q.from.is_bot||!q.chat||q.chat.type!=='private'||
    !Number.isSafeInteger(q.from.id)||q.chat.id!==q.from.id||!staff.includes(String(q.from.id))||
    String(q.from.id)!==session.actor||q.message_id!==session.messageId||
    q.inline_message_id||q.widget_id||!q.type||q.type.type!=='data'||typeof q.data!=='string')return null;
  const m=/^w8:([a-f0-9]{32}):(status|[1-9][0-9]{0,2})$/.exec(q.data);
  if(!m||m[1]!==session.nonce)return null;
  const status=m[2]==='status',mask=status?null:Number(m[2]);
  if(!status&&!wsValidMask_(mask))return null;
  // A committed outcome remains authoritative after expiry. Conflicting writes never replace it.
  if(session.mask!==null)return {answer:'OK',write:false,state:wsState_(session,'saved')};
  if(now>session.expires)return null;
  if(status)return {answer:'OPEN',write:false,state:wsState_(session,'open')};
  return {answer:'OK',write:true,mask,state:{nonce:session.nonce,status:'saved',mask}};
}
function wsEnabled_(){return PropertiesService.getScriptProperties().getProperty('CRM_WIDGET_SPIKE')==='yes';}
function wsHandle_(cfg,q){
  const started=Date.now();
  if(!q||typeof q.id!=='string'||!q.id||q.id.length>128)return ack_();
  let result=null,locked=false,lock=null,session=null,actor=q.from&&String(q.from.id);
  try{
    if(wsEnabled_()&&cfg.admins.includes(actor)){
      lock=LockService.getScriptLock();locked=lock.tryLock(750);
      if(!locked)result={state:{status:'retry'}};
      else{
        const p=PropertiesService.getScriptProperties(),key='WS8_'+actor;
        // Recheck flag after acquiring lock so disable cannot race a commit.
        if(wsEnabled_()){
          session=JSON.parse(p.getProperty(key)||'null');
          result=wsAccept_(q,session,cfg.admins,Date.now());
          if(result&&result.write){session.mask=result.mask;p.setProperty(key,JSON.stringify(session));}
        }
      }
    }
  }catch(_){result={state:{status:'retry'}};}
  finally{if(locked)lock.releaseLock();}
  const state=result?result.state:{status:'reject'};
  // Reply after persistence, before synchronization. A failed reply never rolls back the outcome.
  let answered=false,synced=false;
  try{telegram_(cfg,'answerWidgetQuery',{widget_query_id:q.id,data:JSON.stringify(state)});answered=true;}catch(_){}
  const replyMs=Date.now()-started;
  if(state.status==='saved'&&session){
    try{telegram_(cfg,'editMessageWidgetData',{chat_id:Number(actor),message_id:session.messageId,chat_data:JSON.stringify(state)});synced=true;}catch(_){}
  }
  console.log(JSON.stringify({widget:true,status:state.status,replyMs,answered,synced}));
  return ack_();
}
function wsSnapshot_(info,cfg){
  // The documented API cannot recover a custom certificate, secret header or explicit IP pin.
  // Only accept the known GAS DEMO transport: ordinary TLS, explicit update types, one connection.
  if(info.url!==webhookTarget_(cfg)||info.has_custom_certificate!==false||
    info.max_connections!==1||!Array.isArray(info.allowed_updates)||
    info.allowed_updates.length!==2||!['message','callback_query'].every(x=>info.allowed_updates.includes(x)))
    throw Error('Unsupported or unknown webhook configuration');
  return {allowed_updates:info.allowed_updates.slice(),max_connections:info.max_connections};
}
function wsMatches_(info,snapshot,cfg){
  return info.url===webhookTarget_(cfg)&&info.has_custom_certificate===false&&
    info.max_connections===snapshot.max_connections&&Array.isArray(info.allowed_updates)&&
    info.allowed_updates.length===snapshot.allowed_updates.length&&snapshot.allowed_updates.every(x=>info.allowed_updates.includes(x));
}
function wsExperimentConfig_(snapshot){return {allowed_updates:snapshot.allowed_updates.concat(['widget_query','shared_widget_query']),max_connections:snapshot.max_connections};}
function wsSetWebhook_(cfg,snapshot){
  telegram_(cfg,'setWebhook',Object.assign({url:webhookTarget_(cfg),drop_pending_updates:false},snapshot));
}
function enableWidgetSpike(){
  const cfg=config_();demoLog_(cfg);assertTestBot_(cfg);
  if(cfg.admins.length!==1)throw Error('Require exactly one admin');
  const lock=LockService.getScriptLock();if(!lock.tryLock(5000))throw Error('Experiment busy');
  try{
    const p=PropertiesService.getScriptProperties(),info=telegram_(cfg,'getWebhookInfo');
    let snap=JSON.parse(p.getProperty('WS8_WEBHOOK_BACKUP')||'null');
    if(!snap){snap=wsSnapshot_(info,cfg);p.setProperty('WS8_WEBHOOK_BACKUP',JSON.stringify(snap));}
    const desired=wsExperimentConfig_(snap);
    if(!wsMatches_(info,snap,cfg)&&!wsMatches_(info,desired,cfg))throw Error('Webhook changed externally');
    if(!wsMatches_(info,desired,cfg))wsSetWebhook_(cfg,desired);
    if(!wsMatches_(telegram_(cfg,'getWebhookInfo'),desired,cfg))throw Error('Webhook not verified; backup retained');
    p.setProperty('CRM_WIDGET_SPIKE','yes');
  }finally{lock.releaseLock();}
  console.log('Widget experiment enabled');
}
function sendWidgetSpike(){
  const cfg=config_();demoLog_(cfg);assertTestBot_(cfg);
  if(cfg.admins.length!==1)throw Error('Require one admin');
  const actor=cfg.admins[0],nonce=Utilities.getUuid().replace(/-/g,'').toLowerCase();
  const lock=LockService.getScriptLock();if(!lock.tryLock(5000))throw Error('Experiment busy');
  try{
    if(!wsEnabled_())throw Error('Enable widget experiment first');
    const p=PropertiesService.getScriptProperties();
    const previous=JSON.parse(p.getProperty('WS8_'+actor)||'null');
    if(previous&&previous.mask!==null){
      // Repair synchronization before replacing the sole recovery record.
      telegram_(cfg,'editMessageWidgetData',{chat_id:Number(actor),message_id:previous.messageId,chat_data:JSON.stringify(wsState_(previous,'saved'))});
    }
    const msg=telegram_(cfg,'sendWidget',{chat_id:Number(actor),html:wsHtml_(nonce),allow_queries:true,
      chat_data:JSON.stringify({nonce,status:'open',mask:null}),
      caption:'Тест скорости · без записи в CRM. Для обычного режима используйте меню внизу чата.',
      reply_markup:{inline_keyboard:[[btn_('Обычный режим','next')]]}});
    if(!msg||!Number.isSafeInteger(msg.message_id))throw Error('Missing widget message ID');
    p.setProperty('WS8_'+actor,JSON.stringify({actor,nonce,messageId:msg.message_id,expires:Date.now()+3600000,mask:null}));
  }finally{lock.releaseLock();}
  console.log('Synthetic widget sent');
}
function inspectWidgetSpike(){
  const cfg=config_(),p=PropertiesService.getScriptProperties();
  if(cfg.admins.length!==1)throw Error('Require one admin');
  const s=JSON.parse(p.getProperty('WS8_'+cfg.admins[0])||'null');
  const r={enabled:wsEnabled_(),session:!!s,confirmed:!!s&&s.mask!==null,selected:s&&s.mask!==null?WS_LABELS.filter((_,i)=>s.mask&(1<<i)).length:0,rollbackAvailable:!!p.getProperty('WS8_WEBHOOK_BACKUP'),recoveryRetained:!wsEnabled_()&&!!s&&s.mask!==null};
  console.log(JSON.stringify(r));return r;
}
function disableWidgetSpike(){
  const cfg=config_();demoLog_(cfg);assertTestBot_(cfg);
  const lock=LockService.getScriptLock();if(!lock.tryLock(5000))throw Error('Experiment busy');
  try{
    const p=PropertiesService.getScriptProperties(),snap=JSON.parse(p.getProperty('WS8_WEBHOOK_BACKUP')||'null');
    if(!snap)throw Error('No recorded webhook baseline; do not guess');
    const info=telegram_(cfg,'getWebhookInfo'),desired=wsExperimentConfig_(snap);
    if(!wsMatches_(info,snap,cfg)&&!wsMatches_(info,desired,cfg))throw Error('Webhook changed externally');
    // Disable writes first. Retain the snapshot on any failure so rollback can be retried.
    p.deleteProperty('CRM_WIDGET_SPIKE');
    if(!wsMatches_(info,snap,cfg))wsSetWebhook_(cfg,snap);
    if(!wsMatches_(telegram_(cfg,'getWebhookInfo'),snap,cfg))throw Error('Rollback not verified; backup retained');
    // Finalize visible state best-effort; retain any unsynchronized committed record.
    cfg.admins.forEach(a=>{
      const key='WS8_'+a,s=JSON.parse(p.getProperty(key)||'null');
      if(s&&s.mask!==null){
        try{telegram_(cfg,'editMessageWidgetData',{chat_id:Number(a),message_id:s.messageId,chat_data:JSON.stringify(wsState_(s,'saved'))});}
        catch(_){console.log('Widget state sync pending; recovery record retained');return;}
      }
      p.deleteProperty(key);
    });
    p.deleteProperty('WS8_WEBHOOK_BACKUP');
  }finally{lock.releaseLock();}
}
function selfTestWidgetSpike(){
  let passed=0;function check(v){if(!v)throw Error('Widget test '+passed);passed++}
  const nonce='a'.repeat(32),s={actor:'101',nonce,messageId:50,expires:2000,mask:null};
  const q={id:'q',from:{id:101},chat:{id:101,type:'private'},message_id:50,type:{type:'data'},data:'w8:'+nonce+':21'};
  check(wsAccept_(q,s,['101'],1000).write);
  check(wsAccept_(q,{...s,mask:21},['101'],1000).write===false);
  check(wsAccept_(q,{...s,mask:21},['101'],1000).answer==='OK');
  check(wsAccept_({...q,data:'w8:'+nonce+':5'},{...s,mask:21},['101'],1000).state.mask===21);
  check(!wsAccept_(q,s,['202'],1000));check(!wsAccept_(q,s,['101'],2001));
  check(wsAccept_(q,{...s,mask:21},['101'],2001).state.status==='saved');
  check(wsAccept_({...q,data:'w8:'+nonce+':status'},s,['101'],1000).state.status==='open');
  check(wsAccept_({...q,data:'w8:'+nonce+':status'},{...s,mask:21},['101'],2001).state.mask===21);
  check(!wsAccept_({...q,message_id:51},s,['101'],1000));
  check(!wsAccept_({...q,chat:{id:101,type:'group'}},s,['101'],1000));
  check(!wsAccept_({...q,type:{type:'sign_data'}},s,['101'],1000));
  check(!wsAccept_({...q,widget_id:'shared'},s,['101'],1000));
  check(!wsAccept_({...q,data:'w8:'+nonce+':3'},s,['101'],1000));
  check(!wsAccept_({...q,data:'w8:'+nonce+':72'},s,['101'],1000));
  check(!wsAccept_({...q,data:'w8:'+nonce+':256'},s,['101'],1000));
  check(!wsAccept_({...q,data:'w8:'+nonce+':0'},s,['101'],1000));
  check(!wsAccept_({...q,data:'w8:'+('b'.repeat(32))+':21'},s,['101'],1000));
  check(!wsValidMask_(255));check(wsValidMask_(21));check(wsValidMask_(2));
  check(wsHtml_(nonce).length<12000);
  const detail=wsErrorDetail_({token:'123456789:fakeToken',secret:'b'.repeat(64)},400,{error_code:400,description:'Bad Request: INPUT_MEDIA_WIDGET_TOO_LARGE 123456789:fakeToken '+ 'b'.repeat(64)+' https://example.com/secret'});
  check(detail.http===400&&detail.code===400&&detail.description.includes('INPUT_MEDIA_WIDGET_TOO_LARGE')&&!detail.description.includes('fakeToken')&&!detail.description.includes('example.com')&&!detail.description.includes('b'.repeat(64)));
  console.log(JSON.stringify({passed,liveNetwork:false}));return {passed,liveNetwork:false};
}
