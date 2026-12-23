/* V1.2 candidate — GAS transport; no webhook secret in frontend. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else api.mount(root);})(typeof window==='object'?window:this,function(){
'use strict';
const API='https://script.google.com/macros/s/AKfycbxsNrbLKPw8nfgli-ZpqDexGPO7sc3eEZqkqf-ieq5wdS_A51jFZNndH7cvgCt0iekY0A/exec';
const protocol='crm-demo-v1',release='1.2.0-r7',uiRelease='r7.5.12',uiRevision='r7.5.12';
const channels={wa:'WhatsApp',tg:'Telegram',max:'MAX',call:'Звонок',other:'Другой'};
const scriptFactLabels=Object.freeze({purchase:'Приобретение',attendance:'Посещение',return:'Возвращение',manual_success:'Цель достигнута',refused:'Отказ от предложения'});
const sizes=['compact','normal','large','xlarge'];
const themes=['system','light','dark'];
const AUTO_PREFS_KEY='masterskaya-auto-v2',AUTO_DEFAULTS=Object.freeze({prefill:true,primary:true,fastConfirm:true,showNext:true,fastOpen:true});
function autoPreferences(raw){return Object.fromEntries(Object.entries(AUTO_DEFAULTS).map(([k,v])=>[k,typeof raw?.[k]==='boolean'?raw[k]:v]));}
function readAutoPreferences(storage){try{const current=storage.getItem(AUTO_PREFS_KEY);if(current)return autoPreferences(JSON.parse(current));const old=JSON.parse(storage.getItem('masterskaya-auto-v1')||'null'),next=autoPreferences({...old,fastConfirm:true});try{storage.setItem(AUTO_PREFS_KEY,JSON.stringify(next));}catch(_){}return next;}catch(_){return autoPreferences(null);}}
function cardMessageModel(card){
 const manual=card?.campaignPreview?.editorAllowed===true&&(card.canSend===true||card.campaignPreview.pilotTextOnly===true)&&card.canContact===true;
 const approved=!!(card?.script||card?.help?.groups?.length||manual),draft=!approved&&!!(card?.draftScript||card?.draftHelp?.groups?.length);
 const model={text:approved?card.script||'':draft?card.draftScript||'':'',help:approved?card.help:draft?card.draftHelp:null,draftOnly:draft};
 return manual?{...model,manual:true,campaign:card.campaignPreview}:model;
}
// DEMO-only draft evidence: explicit card channel selection simulates handoff.
 // No text is retained in the token or transmitted to analytics.
 function captureScriptUse(s,group,index,text){
  const snap=s?.snapshot,c=snap?.card,p=c?.campaignPreview;
  if(snap?.mode!=='DEMO'||s.view!=='card'||s.busy||s.pending||s.stale||s.dirty||snap.workMaintenance||snap.staffPaused||!p?.scriptUseEnabled||!p.editorAllowed||!c.canSend||!c.canContact||!['wa','tg','max'].includes(s.channel)||typeof text!=='string'||!text.trim())return null;
  if(typeof p.campaignId!=='string'||!/^sc-[a-z0-9-]{1,60}$/.test(p.campaignId)||!Number.isSafeInteger(p.revision)||p.revision<1)return null;
  let use={campaignId:p.campaignId,revision:p.revision,kind:'manual'};
  if(group!=='__manual'){
   const v=group?{role:group,variant:index}:p.suggestion;
   if(v){const g=c.help?.groups?.find(g=>g.key===v.role);if(!g||!Number.isSafeInteger(v.variant)||v.variant<0||typeof g.texts[v.variant]!=='string')return null;use={...use,kind:g.texts[v.variant]===text?'template':'edited',role:v.role,variant:v.variant};}
   else if(group||c.script)return null;
  }
  return {id:c.id,rev:c.rev,day:snap.day,channel:s.channel,use};
 }
 function scriptUseCurrent(s,token){
  const snap=s?.snapshot,c=snap?.card,p=c?.campaignPreview;
  return !!(token&&snap?.mode==='DEMO'&&['card','outcomes'].includes(s.view)&&!s.stale&&!snap.workMaintenance&&!snap.staffPaused&&p?.scriptUseEnabled&&p.editorAllowed&&c.canSend&&c.canContact&&c.id===token.id&&c.rev===token.rev&&snap.day===token.day&&s.channel===token.channel&&p.campaignId===token.use.campaignId&&p.revision===token.use.revision);
 }
 function composeTarget(s,k,message,prefill=true){
 if(cardMessageModel(s?.snapshot?.card).draftOnly)return null;
 return prefillTarget(contactDestination(s,k),k,message,prefill);
}
function prefillTarget(target,k,message,prefill=true){
 if(!target)return null;
 if(!prefill||!['wa','tg'].includes(k)||typeof message!=='string'||!message.trim())return {...target,prefilled:false};
 try{const url=target.url+'?text='+encodeURIComponent(message);if(url.length<=1800)return {...target,url,prefilled:true};}catch(_){}
 return {...target,prefilled:false};
}
// Explicit employee-selected draft handoff, never a permission grant or sent event.
function lookupDraftTarget(s,k,message,prefill=true){
 const target=contactLookupDestination(s,k);
 if(!target||target.kind==='max-search'||!cardMessageModel(s?.snapshot?.card).draftOnly||!['wa','tg','max'].includes(k))return null;
 return prefillTarget(target,k,message,prefill);
}
function readyCompose(s,p,message,now=Date.now()){
 if(!p||now<p.at||now-p.at>10000||s.snapshot?.card?.id!==p.id||s.snapshot.card.rev!==p.rev||s.channel&&s.channel!==p.previousChannel&&s.channel!==p.channel||message!==p.message||(!p.explicit&&preferredMessenger(s.snapshot)!==p.channel))return false;
 const target=composeTarget(s,p.channel,message,p.prefill);
 return !!target&&target.url===p.target.url&&target.phone===p.target.phone&&target.prefilled===p.target.prefilled;
}
function themePref(storage){try{const x=storage.getItem('masterskaya-theme-v1');return themes.includes(x)?x:'system';}catch(_){return 'system';}}
function visibleClients(plan,query,filter){
 const words=String(query||'').trim().toLocaleLowerCase('ru').split(/\s+/).filter(Boolean);
 return (plan||[]).filter(x=>(filter==='all'||filter==='done'&&x.done||filter==='open'&&!x.done)&&words.every(w=>String(x.name).toLocaleLowerCase('ru').includes(w)));
}
const dayGroups=[['active','В работе'],['overdue','Просрочено'],['today','Вернуться сегодня'],['remaining','Предстоит связаться'],['done','Касание отмечено'],['waiting','Ждём ответа'],['deferred','Отложено / на паузе'],['excluded','Закрыто / исключено']];
function dayRows(snap){return snap?.dayWorkspace?.schema===1?snap.dayWorkspace.rows:(snap?.plan||[]).map(r=>({...r,inPlan:true,group:r.status==='claimed'?'active':r.done?'done':['invalid','optout','closed'].includes(r.status)?'excluded':r.status==='waiting'?'waiting':'remaining'}));}
function daySections(snap){const rows=dayRows(snap);return dayGroups.flatMap(([key,label])=>{const group=rows.filter(r=>r.group===key);if(!['active','overdue','today','remaining'].includes(key)||!group.some(r=>r.workLane))return [{key,label,rows:group}];return [{key,label:label+' · общение',rows:group.filter(r=>r.workLane!=='preparation')},{key,label:label+' · подготовка базы',rows:group.filter(r=>r.workLane==='preparation')}];}).filter(g=>g.rows.length);}
function continueTarget(snap){
 if(!snap?.dayWorkspace)return snap?.card?{kind:'card'}:{kind:'next'};
 if(snap.capabilities?.internalWork===1&&(!snap.planCreated||snap.plan.length<snap.progress.quota&&snap.extra?.available>0&&!snap.paused))return {kind:'next'};
 const id=snap.dayWorkspace.activeId;
 if(!id)return {kind:'next'};
 if(snap.card?.id===id)return {kind:'card'};
 const row=dayRows(snap).find(r=>r.id===id&&r.canOpen);
 return row?{kind:'open',row}:{kind:'next'};
}
// Configuration affects labels/order/visibility only. Existing route handlers and
// server capabilities still control all access.
function navModel(snap){
 const defaults=[['home','Сегодня'],['clients','Клиенты'],['report','Аналитика'],['admin','Настройки']];
 const allowed=defaults.filter(([id])=>id!=='admin'||snap?.capabilities?.adminSettings===1);
 const personal=out=>snap&&snap.capabilities?.adminSettings!==1?[...out,{id:'admin',label:'Настройки',order:10000}]:out;
 const fallback=()=>personal(allowed.map(([id,label],order)=>({id,label,order})));
 const config=snap?.dynamicConfig,rows=config?.menu;
 if(!Number.isSafeInteger(config?.version)||!Array.isArray(rows))return fallback();
 const out=[],seen=new Set();
 for(const x of rows){
   if(typeof x?.id!=='string'||!x.id.startsWith('web.'))continue;
   const id=x.id.slice(4);
   if(!defaults.some(([k])=>k===id)||seen.has(id)||typeof x.label!=='string'||!x.label.trim()||x.label.length>40||!Number.isSafeInteger(x.order)||x.order<1||x.order>9999||x.active!==true)return fallback();
   seen.add(id);if(allowed.some(([k])=>k===id))out.push({id,label:x.label,order:x.order});
 }
 if(!out.some(x=>x.id==='home')||allowed.some(([id])=>id==='admin')&&!out.some(x=>x.id==='admin'))return fallback();
 return personal(out.sort((a,b)=>a.order-b.order||(a.id<b.id?-1:a.id>b.id?1:0)));
}
function visitLabel(c){if(!c||!Object.prototype.hasOwnProperty.call(c,'lastVisitDay'))return '';const label={very_warm:'Очень тёплый',warm:'Тёплый',moderate:'Умеренно тёплый',cool:'Остывающий',cold:'Холодный',unknown:'Дата неизвестна'}[c.warmth]||'';return c.lastVisitDay&&addDay(c.lastVisitDay,0)===c.lastVisitDay?['Посещение: '+c.lastVisitDay.split('-').reverse().join('.'),label].filter(Boolean).join(' · '):'Дата посещения неизвестна';}
function backTarget(s){if(!s?.snapshot||s.view==='home')return '';if(['outcomes','schedule'].includes(s.view))return s.snapshot.card?'card':'';if(s.view==='card')return s.origin==='clients'?'clients':'home';return 'home';}
function backBlocked(s){return !backTarget(s)||s.busy||!!s.pending||!!s.workNote||!!s.policyDraft||!!s.contactDraft||!!s.adminDraft||!!s.evidenceDraft||!!s.kpiDraft;}
function tabFor(view,origin){return view==='preferences'?'admin':['card','outcomes','schedule'].includes(view)?origin:view;}
function fontSize(storage){try{const x=storage.getItem('masterskaya-font-v1');return sizes.includes(x)?x:'normal';}catch(_){return 'normal';}}
function nextFont(size){return sizes[(sizes.indexOf(size)+1)%sizes.length];}
const extraOutcomeKeys=['interest','feedback','objection','referral'];
const items=[['talked','Разговор состоялся'],['call_missed','Нет ответа'],['interest','Есть интерес'],['booked','Запись оформлена'],['feedback','Получен отзыв'],['objection','Сомнения'],['not_now','Не сейчас'],['referral','Рекомендация'],['reply','Получен ответ'],['sent_only','Написал, жду ответа']];
const tags={reasons:{time:'Не хватает времени',schedule:'Неудобное расписание',price:'Стоимость',location:'Расположение',format:'Формат занятий',not_relevant:'Сейчас не актуально',other:'Другое'},needs:{schedule:'Удобное время',format:'Другой формат занятий',beginner:'Начальный уровень',group:'Групповые занятия',individual:'Индивидуальные занятия',online:'Онлайн',other:'Другое',...{"morning":"Утро","daytime":"День","evening":"Вечер","weekdays":"Будни","weekends":"Выходные","yoga":"Йога","meditation":"Медитация","breathwork":"Дыхательные практики","relaxation":"Расслабление / восстановление"}}};
function tagModel(snap){
 const groups={direction:['yoga','meditation','breathwork','relaxation'],format:['format','beginner','group','individual','online'],time:['schedule','morning','daytime','evening','weekdays','weekends']};
 if(!snap?.dynamicConfig)return {valid:true,version:null,rows:Object.entries(tags).flatMap(([kind,values])=>Object.entries(values).map(([code,label])=>({kind,code,label,group:kind==='reasons'?'reason':Object.keys(groups).find(g=>groups[g].includes(code))||'need'})))};
 const c=snap.dynamicConfig,rows=[],seen=new Set(),invalid={valid:false,version:null,rows:[]};
 if(!Number.isSafeInteger(c.version)||c.version<2||!Array.isArray(c.dictionaries)||c.dictionaries.length>160)return invalid;
 for(const x of c.dictionaries){
   if(typeof x?.id!=='string'||!/^(need|reason)\.[a-z][a-z0-9_]{0,39}$/.test(x.id)||seen.has(x.id)||!['direction','format','time','need','reason'].includes(x.group)||x.id.startsWith('reason.')!==(x.group==='reason')||typeof x.label!=='string'||!x.label.trim()||x.label.length>80||x.active!==true)return invalid;
   seen.add(x.id);rows.push({kind:x.group==='reason'?'reasons':'needs',code:x.id.split('.')[1],label:x.label,group:x.group});
 }
 return {valid:true,version:c.version,rows};
}
function tagAllowed(k,selected){return !selected.includes('call_missed')&&selected.some(x=>(k==='reasons'?['objection','not_now']:['talked','reply','interest','feedback','objection','not_now']).includes(x));}
const followGoals={follow:'Вернуться к разговору',reply:'Уточнить ответ',schedule:'Подобрать занятие',feedback:'Получить обратную связь',other:'Другое'};
function addDay(d,n){if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)return '';return new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);}
function scheduleValid(snap,draft){const c=snap?.card,d=snap?.day;return !!(c?.canSchedule&&snap.capabilities?.scheduling===1&&draft&&addDay(draft.dueDay,0)===draft.dueDay&&draft.dueDay>=d&&draft.dueDay<=addDay(d,90)&&Object.prototype.hasOwnProperty.call(followGoals,draft.goal)&&(!c.followup||c.nextDueDay!==draft.dueDay||c.followup.goal!==draft.goal));}
function blankDraft(){return {selected:[],reasons:[],needs:[],note:'',stay:false,dueMode:'auto',dueDay:'',nextGoal:'follow'};}
function pruneDraft(d){return {...d,reasons:tagAllowed('reasons',d.selected)?d.reasons:[],needs:tagAllowed('needs',d.selected)?d.needs:[]};}
function toggle(a,k){if(a.includes(k))return a.filter(x=>x!==k);if(k==='call_missed'||k==='sent_only')return [k];return a.filter(x=>x!=='call_missed'&&x!=='sent_only'&&!(k==='booked'&&x==='not_now')&&!(k==='not_now'&&x==='booked')).concat(k);}
function reportFields(entry,snap){
 if(!entry||!['today','week','month','custom'].includes(entry.period)||!(entry.scope==='mine'||entry.scope==='team'&&snap?.capabilities?.teamReports===1))return null;
 const q={scope:entry.scope,period:entry.period};
 if(entry.period==='custom'){
   if(snap?.capabilities?.reportFilters!==1||!entry.from||!entry.to||addDay(entry.from,0)!==entry.from||addDay(entry.to,0)!==entry.to||entry.from>entry.to||entry.to>snap.day||entry.to>addDay(entry.from,89))return null;
   q.from=entry.from;q.to=entry.to;
 }
 if(entry.campaignKey){if(!snap?.reportOptions?.campaigns?.some(x=>x.key===entry.campaignKey))return null;q.campaignKey=entry.campaignKey;}
 if(entry.channel){if(![...Object.keys(channels),'unknown'].includes(entry.channel))return null;q.channel=entry.channel;}
 if(entry.employee){if(entry.scope!=='team'||!snap?.reportOptions?.employees?.includes(entry.employee))return null;q.employee=entry.employee;}
 return q;
}
function reportMatches(p,q){
 if(!p||!q||p.scope!==q.scope||p.periodKey!==q.period)return false;
 if(q.period==='custom'&&(p.period.from!==q.from||p.period.to!==q.to))return false;
 return ['campaignKey','channel','employee'].every(k=>(p.filters?.[k]||'')===(q[k]||''));
}

const helpGoals=Object.freeze({"first":"Первое касание","follow":"Вернуться к разговору","reply":"Уточнить ответ","schedule":"Подобрать занятие","feedback":"Получить обратную связь","referral":"Рекомендации","clarify":"Ответить на сомнения","other":"Другая цель"});
function helpField(k){return typeof k==='string'&&k.startsWith('help_')&&Object.prototype.hasOwnProperty.call(helpGoals,k.slice(5));}
function helpParse(v){
 if(typeof v!=='string'||v.length>1250||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\uFFFD]/.test(v))return null;
 const clean=v.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();if(!clean)return [];
 const rows=clean.split(/^\s*---\s*$/m).map(x=>x.trim());
 return rows.length<=3&&rows.every(x=>x.length>0&&x.length<=400)&&new Set(rows).size===rows.length?rows:null;
}
function grantDraftIssue(card,d){
 if(!d||!['wa','tg','max','call'].includes(d.channel))return 'Выберите канал обращения.';
 if(!profileTarget(card,d.channel))return 'Для этого канала сначала уточните контактные данные.';
 if(!['request','consent'].includes(d.basis))return 'Выберите фактическое основание обращения.';
 if(typeof d.purpose!=='string'||d.purpose.trim().length<8||d.purpose.trim().length>120)return 'Укажите цель обращения (8–120 символов).';
 if(typeof d.evidence!=='string'||d.evidence.trim().length<8||d.evidence.trim().length>160)return 'Укажите реальную ссылку или идентификатор подтверждения (8–160 символов).';
 return '';
}
function importTemplateText(win,file){
 if(typeof file?.text==='function')return file.text();
 return new Promise((resolve,reject)=>{if(typeof win.FileReader!=='function'){reject(Error('WebView не поддерживает чтение файла. Вставьте текст вручную.'));return;}const reader=new win.FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(Error('Не удалось прочитать файл.'));reader.readAsText(file,'UTF-8');});
}
function helpChoice(h,key){const groups=h?.groups||[];return groups.find(g=>g.key===key)||groups.find(g=>g.key===h?.goal)||groups[0]||null;}

const KPI_LABELS={first:'Первичные касания',repeat:'Повторные касания',unique:'Уникальные клиенты',replies:'Клиенты с ответом',feedback:'Обратная связь (отмечена)',reasons:'Причины / сомнения',needs:'Потребности выявлены',interest:'Заинтересованные клиенты',bookings:'Записи (отмечены)',paid:'Оплаченные сделки',returned:'Вернувшиеся клиенты',overdue:'Просроченные задачи сейчас'};
const KPI_PERIOD_LABELS={today:'День',week:'7 дней',month:'30 дней'};
function kpiDraftCommand(d,g){
 if(!d||!g||d.expected!==g.revision||!Object.prototype.hasOwnProperty.call(KPI_LABELS,d.metric)||['paid','returned'].includes(d.metric)||!Object.prototype.hasOwnProperty.call(KPI_PERIOD_LABELS,d.period)||typeof d.value!=='string'||!(/^\d{1,6}$/.test(d.value)||d.value===''))return null;
 const value=d.value===''?null:Number(d.value);if(value!==null&&value>100000||value===(g.values[d.metric+':'+d.period]??null))return null;
 return {action:'kpi_goal_set',expected:d.expected,metric:d.metric,period:d.period,value};
}
const adminFields={defaultMessenger:'Основной мессенджер команды',campaign_rename:'Переименовать кампанию',campaign_start:'Начать новую кампанию',goal:'Цель общения',quota:'Дневная цель',followDays:'Повтор через (дней)',first:'Первое касание',reply:'Ответ клиенту',follow:'Повторное касание',referral:'Рекомендации',clarify:'Ответ на сомнения',follow_interest:'После интереса',follow_feedback:'После отзыва',follow_objection:'После сомнений',...Object.fromEntries(Object.entries(helpGoals).map(([k,v])=>['help_'+k,v]))};
function adminValue(a,k){return helpField(k)?(a.helpTemplates?.[k.slice(5)]||[]).join('\n---\n'):k==='campaign_start'?'':k==='campaign_rename'?a.campaign:k==='defaultMessenger'?a.defaultMessenger||'wa':['goal','quota','followDays'].includes(k)?String(a[k]):a.templates[k]||'';}
function adminCommand(a,d){
 if(!a||!d||d.version!==a.version||!Object.prototype.hasOwnProperty.call(adminFields,d.field))return null;
 const k=d.field;if(k==='defaultMessenger')return ['wa','tg','max'].includes(d.value)&&d.value!==adminValue(a,k)?{action:'admin_config',version:a.version,field:k,value:d.value}:null;if(helpField(k)){const rows=helpParse(d.value);return rows&&JSON.stringify(rows)!==JSON.stringify(a.helpTemplates?.[k.slice(5)]||[])?{action:'admin_config',version:a.version,field:k,value:rows.join('\n---\n')}:null;}
 const v=d.value.trim(),numeric=['quota','followDays'].includes(k),value=numeric?Number(v):v;
 if(numeric?(!/^[1-9]\d?$/.test(v)||value>(k==='quota'?50:30)):!v||v.length>(k.startsWith('campaign_')?80:k==='goal'?240:256)||(!['campaign_rename','campaign_start','goal'].includes(k)&&v.split('{name}').join('X'.repeat(80)).length>256))return null;
 if(k!=='campaign_start'&&String(value)===adminValue(a,k))return null;
 return {action:'admin_config',version:a.version,field:k,value};
}
function launchSection(hash){return ['#due','#admin','#report'].includes(hash)?hash.slice(1):'';}
function workFinished(snap){return !!(snap?.planCreated&&snap.progress.count>=snap.progress.quota&&snap.dayWorkspace?.schema===1&&!dayRows(snap).some(r=>!r.paused&&['active','overdue','today','remaining'].includes(r.group)&&(!r.done||r.group==='active')));}
function internalLimit(snap){return snap?.mode==='PILOT'&&snap.dayWorkspace?.internalAutoLimitReached===true;}
function transportResponse(data,command){if(data?.protocol!==protocol)throw Error('protocol');if(data.release!==release||data.ok===false&&data.code==='REQUEST'&&data.requestId===null||data.ok===true&&(data.snapshot?.mode==='PILOT'||data.build)&&data.build!=='1.2.0-'+uiRelease)return {ok:false,code:'VERSION',requestId:command.requestId};return data;}

function dashboardModel(p){
 const v=p.summary,h=p.funnel?.horizons?.[7]?.mature,prev=p.comparison?.summary,plan=v.plan;
 const diff=k=>typeof prev?.[k]==='number'?v[k]-prev[k]:null;
 const cards=[['Клиенты с касанием',v.confirmedClients,diff('confirmedClients')],['Получен ответ',v.repliedClients,diff('repliedClients')],['Есть интерес',v.interestClients,diff('interestClients')],['Запись отмечена',v.bookingReportedClients,diff('bookingReportedClients')]];
 const top=t=>Object.values(t?.byCode||{}).filter(x=>x.clients>0).sort((a,b)=>b.clients-a.clients||a.label.localeCompare(b.label,'ru')).slice(0,3);
 const signals=[];
 if(p.followup?.backlog?.overdue>0)signals.push({kind:'due',text:'Просрочено задач: '+p.followup.backlog.overdue+'. Проверьте сроки повторного общения.'});
 if(p.followup?.backlog?.open>0)signals.push({kind:'open',text:'Открытых задач на момент отчёта: '+p.followup.backlog.open+'.'});
 if(v.quality?.legacyActivityRows>0)signals.push({kind:'quality',text:'Старых строк вне подтверждённого учёта: '+v.quality.legacyActivityRows+'. Сравнивайте периоды с осторожностью.'});
 if(v.quality?.unknownChannelInteractions>0)signals.push({kind:'quality',text:'Канал не указан в '+v.quality.unknownChannelInteractions+' взаимодействиях.'});
 const n=p.insights?.needs,r=p.insights?.reasons;
 if(n?.unknownClients>0)signals.push({kind:'quality',text:'Потребности не отмечены у '+n.unknownClients+' из '+n.eligibleClients+' клиентов.'});
 if(r?.unknownClients>0)signals.push({kind:'quality',text:'Причины не отмечены у '+r.unknownClients+' из '+r.eligibleClients+' клиентов с сомнениями или «Не сейчас».'});
 return {cards,plan,cohort:h?.entered?{entered:h.entered,replied:h.replied,bookings:h.allBookings,replyRate:h.rates.replied,bookingRate:h.rates.allBookings}:null,signals,needs:top(n),reasons:top(r),trend:p.trend||[],comparison:p.comparison||null};
}

// Outbound navigation is a user gesture, never an analytics/write action.
function canContact(snap){const c=snap?.card;return !!(c&&['claimed','ready','waiting'].includes(c.status)&&!(snap.paused&&c.phase==='first')&&(c.canContact===true||c.canContact===undefined&&(c.canSend===true||c.status==='waiting'&&c.canResume===true)));}
function preferredMessenger(snap){const p=snap?.card?.contactProfile?.preferredMessenger||snap?.defaultMessenger;return ['wa','tg','max'].includes(p)?p:'wa';}
function profileTarget(card,key){
 const v=card?.contactProfile?.[key];return key==='call'?card?.phone||'':v==='-'?'':v||card?.phone||'';
}
function channelPermitted(snap,key,now=Date.now()){const c=snap?.card;if(!canContact(snap)||snap.workMaintenance||snap.staffPaused||['wa','tg','max','call'].includes(key)&&!profileTarget(c,key))return false;if(!c.communicationUnverified)return true;return c.allowedChannel===key&&c.permissionDay===new Date(now+10800000).toISOString().slice(0,10);}
function channelAvailable(snap,key,now=Date.now()){const c=snap?.card;return channelPermitted(snap,key,now)||!!(!snap?.workMaintenance&&!snap?.staffPaused&&profileTarget(c,key)&&c?.canUseEvidence&&c.evidenceSummary?.channels.includes(key)&&c.evidenceSummary.expiresDay>=new Date(now+10800000).toISOString().slice(0,10));}
function contactPanelVisible(snap){const c=snap?.card;return !!c&&(snap.mode==='PILOT'?!c.testArchived:!!(c.canRecord||canContact(snap)));}
function contactModeText(snap,now=Date.now()){
 const c=snap?.card;
 if(snap?.mode!=='PILOT')return 'Демо: кнопки выбирают канал, внешние переходы отключены.';
 if(snap.workMaintenance)return 'CRM на обслуживании. Переходы временно отключены.';
 if(snap.staffPaused)return 'Рабочие задачи на паузе. Переходы временно отключены.';
 if(!c||c.testArchived||['closed','invalid','optout'].includes(c.status))return 'Карточка завершена или исключена. Переходы отключены.';
 if(snap.paused&&c.phase==='first')return 'Новые обращения на паузе.';
 if(c.status==='queued')return 'Нажмите «Взять в работу», чтобы продолжить.'+(c.communicationUnverified?' Перед обращением подтвердите основание для нужного канала.':'');
 const keys=['wa','tg','max','call'],available=keys.filter(k=>channelAvailable(snap,k,now));
 if(!available.length&&c.communicationUnverified)return keys.some(k=>lookupAvailable(snap,k))?'':'Перед обращением подтвердите основание для нужного канала. Внутренняя работа доступна.';
 if(!available.length)return 'Нет доступного канала. Проверьте контактные данные и состояние карточки.';
 const blocked=keys.filter(k=>!available.includes(k)).map(k=>channels[k]);
 return 'Откроется приложение. Отправка вручную.'+(blocked.length?' Недоступны: '+blocked.join(', ')+'. Проверьте основание и контактные данные.':'');
}
function contactDestination(s,key){
 const c=s?.snapshot?.card;
 if(s?.snapshot?.mode!=='PILOT'||s.view!=='card'||s.busy||s.pending||s.stale||s.dirty||!channelPermitted(s.snapshot,key)||!/^pilot-\d{6}$/.test(c.id))return null;
 return rawContactDestination(c,key);
}
function rawContactDestination(c,key){
 const v=profileTarget(c,key);
 if(key==='tg'&&/^@[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v))return {kind:'telegram',url:'https://t.me/'+v.slice(1)};
 if(key==='max'&&/^https:\/\/max\.ru\/u\/[A-Za-z0-9_-]{1,160}$/.test(v))return {kind:'https',url:v};
 if(!/^\+[1-9]\d{7,14}$/.test(v))return null;
 const n=v.slice(1);
 if(key==='wa')return {kind:'https',url:'https://wa.me/'+n};
 if(key==='tg')return {kind:'telegram',url:'https://t.me/+'+n};
 if(key==='max')return {kind:'max-search',url:'https://web.max.ru/',phone:v};
 if(key==='call')return {kind:'tel',url:'tel:'+v};
 return null;
}
function lookupAvailable(snap,key){
 const c=snap?.card;
 return snap?.mode==='PILOT'&&!snap.workMaintenance&&!snap.staffPaused&&['wa','tg','max','call'].includes(key)&&!!c&&/^pilot-\d{6}$/.test(c.id)&&!c.testArchived&&['claimed','ready','waiting'].includes(c.status)&&!(snap.paused&&c.phase==='first')&&c.lookupChannels?.includes(key)===true&&!!rawContactDestination(c,key);
}
function contactLookupDestination(s,key){
 if(s?.view!=='card'||s.busy||s.pending||s.stale||s.dirty||!lookupAvailable(s.snapshot,key))return null;
 return rawContactDestination(s.snapshot.card,key);
}
function lookupResultChannel(s,lookup){
 const c=s?.snapshot?.card;
 return lookup&&s.view==='card'&&!s.busy&&!s.pending&&!s.stale&&!s.dirty&&c?.canRecord&&c.id===lookup.id&&c.rev===lookup.rev&&s.snapshot.day===lookup.day&&lookupAvailable(s.snapshot,lookup.channel)?lookup.channel:'';
}
function quickUsername(raw){
 const s=typeof raw==='string'?raw.trim().replace(/^@/,''):'';
 return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(s)?'@'+s.toLowerCase():'';
}
const contactProfileFields={fullName:'ФИО',firstName:'Имя для обращения',phone:'Телефон',wa:'WhatsApp',tg:'Telegram',max:'MAX',lastVisitDay:'Последнее посещение',preferredMessenger:'Основной мессенджер'};
function recentSentChannel(snap){
 const c=snap?.card,r=c?.lastInteraction;
 // Only a confirmed send on this day, on the same waiting card. Never infer a new client's channel.
 if(c?.status!=='waiting'||r?.basis!=='explicit'||r.day!==snap.day||r.label!=='Отправка отмечена')return '';
 return r.channel==='Другой канал'?'other':Object.keys(channels).find(k=>channels[k]===r.channel&&k!=='call')||'';
}

// Warning only; authentication remains server-side and PII is never persisted.
function sessionNotice(expires,now=Date.now()){
 if(!Number.isSafeInteger(expires)||expires<=0)return '';
 const remaining=expires-Math.floor(now/1000);
 if(remaining<=0)return 'Рабочая сессия истекла. Не повторяйте неподтверждённую отметку вслепую: откройте CRM заново и проверьте историю.';
 if(remaining<=900)return 'До конца сессии '+Math.ceil(remaining/60)+' мин. Завершите и сохраните текущую отметку, затем откройте CRM заново.';
 return 'Рабочая сессия до '+new Date(expires*1000).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})+' МСК.';
}
function safeRefresh(s){return !!(s?.snapshot&&s.view==='home'&&!s.dirty&&!s.pending&&!s.busy&&!s.stale);}
function outcomeDirty(d){return !!(d?.selected.length||d?.reasons.length||d?.needs.length||d?.note||d?.stay||d?.dueMode!=='auto');}
function sentOnly(d){return d.selected.length===1&&d.selected[0]==='sent_only';}
function canStay(s){return !!s.draft.selected.length&&s.draft.dueMode==='auto'&&!s.draft.selected.some(k=>['sent_only','call_missed','booked','not_now'].includes(k));}
function atomicOutcome(s){return s.snapshot?.capabilities?.atomicOutcome===1;}
function customOutcomeDue(s){if(s.draft.dueMode==='auto')return null;if(!atomicOutcome(s)||!s.draft.selected.length||s.draft.selected.includes('booked'))return false;const day=s.snapshot.day,d=s.draft.dueMode==='custom'?s.draft.dueDay:addDay(day,Number(s.draft.dueMode));return followGoals[s.draft.nextGoal]&&addDay(d,0)===d&&d>=day&&d<=addDay(day,90)?{nextDueDay:d,nextGoal:s.draft.nextGoal}:false;}
function canRecordSent(card){return !!(card&&(card.canRecordSent===true||card.canSend===true));}
function actionBlock(s,action){
 if(s.busy)return 'Дождитесь ответа.';
 if(s.pending)return 'Сначала повторите неподтверждённое действие.';
 if(s.stale)return 'Обновите данные CRM.';
 if(!s.snapshot?.card?.canRecord)return 'Карточка недоступна для отметки.';
 if(action==='sent'&&s.dirty)return 'Сначала завершите отметку результата.';
 if(!s.channel)return 'Выберите канал общения.';
 if(action==='sent'&&(!canRecordSent(s.snapshot.card)||s.channel==='call'))return 'Для звонка отметьте итог общения.';
 if(action==='outcome'&&!s.draft.selected.length)return 'Выберите хотя бы один результат.';
 if(action==='outcome'&&sentOnly(s.draft)){if(s.channel==='call'||!canRecordSent(s.snapshot.card))return 'Отправку можно отметить только для доступного канала сообщений.';if(s.draft.note&&!atomicOutcome(s))return 'Для отметки отправки без ответа очистите заметку. Заметки к отправке будут доступны после обновления сервера.';}
 if(action==='outcome'&&customOutcomeDue(s)===false)return 'Проверьте дату следующего общения (до 90 дней вперёд).';
 return '';
}

function validScriptMatrix(m){return !!(m?.schema===1&&typeof m.exists==='boolean'&&typeof m.valid==='boolean'&&typeof m.canApply==='boolean'&&Number.isSafeInteger(m.seq)&&Number.isSafeInteger(m.sourceVersion)&&typeof m.url==='string'&&/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\/edit(?:#gid=\d+)?$/.test(m.url)&&Array.isArray(m.rows)&&m.rows.length<=10000&&m.rows.every(x=>typeof x.id==='string'&&/^sc-[a-z0-9-]{1,60}$/.test(x.id)&&typeof x.name==='string'&&typeof x.goal==='string'&&Number.isSafeInteger(x.revision)&&['active','inactive','draft'].includes(x.status)&&typeof x.canPublish==='boolean'&&typeof x.canArchive==='boolean')); }
function financeMinor(raw){
 const value=typeof raw==='string'?raw.trim().replace(',','.'):'';
 if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(value))return null;
 const [r,k='']=value.split('.'),n=Number(r)*100+Number(k.padEnd(2,'0'));
 return Number.isSafeInteger(n)&&n<=10000000000?n:null;
}
function financeDay(day){return typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&day>='2000-01-01'&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;}
function validFinance(p,day){
 const money=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000000000;
 const report=r=>!!r&&r.day===day&&Number.isSafeInteger(r.revision)&&r.revision>=1&&['cash','cashless','revenue'].every(k=>money(r[k]))&&typeof r.comment==='string'&&typeof r.at==='string';
 return !!(p?.schema===1&&p.day===day&&p.month===day.slice(0,7)&&p.publication==='not_connected'&&Array.isArray(p.history)&&p.history.length<=30&&p.history.every(report)&&Number.isSafeInteger(p.historyCount)&&p.historyCount>=p.history.length&&((p.report===null&&p.historyCount===0&&p.message===null)||(report(p.report)&&p.report.revision===p.historyCount&&p.history[0]?.revision===p.report.revision&&typeof p.message==='string'))&&Array.isArray(p.rows)&&p.rows.length<=31&&p.rows.every(r=>financeDay(r.day)&&r.day.startsWith(p.month+'-')&&money(r.revenue))&&p.reportedDays===p.rows.length&&Number.isInteger(p.calendarDays)&&p.calendarDays>=p.reportedDays&&p.calendarDays<=31&&p.total===(p.rows.length?p.rows.reduce((n,r)=>n+r.revenue,0):null));
}
function createController(send,id,notify,scriptEvidence=()=>null){
 let snapshot=null,catalog=null,periodReport=null,finance=null,staffManagement=null,scriptMatrix=null,scriptPreview=null,evidenceAdmin=null,evidenceDraft=null,pending=null,busy=false,view='home',draft=blankDraft(),schedule=null,adminDraft=null,kpiDraft=null,workNote=null,policyDraft=null,contactDraft=null,stale=false,channel='',origin='home';
 const dirty=()=>!!(contactDraft||evidenceDraft||policyDraft||workNote||adminDraft||kpiDraft||schedule||draft.selected.length||draft.reasons.length||draft.needs.length||draft.note||draft.stay||draft.dueMode!=='auto');
 const read=()=>({snapshot,catalog,periodReport,finance,staffManagement,scriptMatrix,scriptPreview,evidenceAdmin,evidenceDraft,pending,busy,view,draft,schedule,adminDraft,kpiDraft,workNote,policyDraft,contactDraft,stale,channel,origin,dirty:dirty()});
 const changed=()=>notify(read());
 const clear=()=>{draft=blankDraft();schedule=null;adminDraft=null;kpiDraft=null;workNote=null;policyDraft=null;contactDraft=null;evidenceDraft=null;};
 function navigate(v){if(busy||pending||evidenceDraft&&v!=='admin'||(workNote||policyDraft||contactDraft)&&v!=='card'||!['home','clients','card','outcomes','schedule','report','admin','preferences'].includes(v)||v==='preferences'&&(!snapshot||dirty()||snapshot.capabilities?.adminSettings===1)||v==='admin'&&(snapshot?.capabilities?.adminSettings!==1||dirty()&&!adminDraft&&!kpiDraft)||(adminDraft||kpiDraft)&&v!=='admin'||v==='schedule'&&!schedule||v==='outcomes'&&schedule)return;if((v==='card'||v==='outcomes')&&!snapshot?.card)return;if(v==='card'&&['home','clients'].includes(view))origin=view;if(v!=='report')periodReport=null;if(v!==view)finance=null;if(v!=='admin'){scriptMatrix=null;scriptPreview=null;}view=v;changed();}
 function beginContactEdit(quick=''){
  const c=snapshot?.card;if(view!=='card'||busy||pending||stale||dirty()||snapshot?.workMaintenance||snapshot?.staffPaused||!c?.canEditContact||!c.contactProfile||!['','tg','max'].includes(quick))return false;
  const profile={...c.contactProfile};
  if(quick==='max'){if(profile.max||!/^\+[1-9]\d{7,14}$/.test(profile.phone))return false;profile.max=profile.phone;}
  if(quick==='tg'&&!profile.tg.startsWith('@'))profile.tg='';
  contactDraft={id:c.id,rev:c.rev,profile,quick};changed();return true;
 }
 function editContact(k,v){
  if(view!=='card'||busy||pending||stale||!contactDraft||contactDraft.quick&&contactDraft.quick!==k||!Object.prototype.hasOwnProperty.call(contactProfileFields,k)||typeof v!=='string'||v.length>240)return;
  contactDraft={...contactDraft,profile:{...contactDraft.profile,[k]:v}};changed();
 }
 function cancelContact(){if(!busy&&!pending){contactDraft=null;changed();}}
 function editPolicy(k,v){const card=snapshot?.card;if(busy||pending||stale||view!=='card'||(!card?.canGrantPermission&&!card?.canVerifyEvidence)||dirty()&&!policyDraft)return;if(!['channel','basis','purpose','evidence','expiresDay','channels','script'].includes(k))return;const p=policyDraft||{id:card.id,rev:card.rev,channel:profileTarget(card,preferredMessenger(snapshot))?preferredMessenger(snapshot):'',basis:'',purpose:'',evidence:'',expiresDay:'',channels:card.canVerifyEvidence&&profileTarget(card,preferredMessenger(snapshot))?[preferredMessenger(snapshot)]:[],script:''};if(p.id!==card.id||p.rev!==card.rev)return;policyDraft={...p,[k]:v};changed();}
 function editEvidenceAdmin(k,v){const p=evidenceAdmin?.selected;if(busy||pending||stale||view!=='admin'||snapshot?.capabilities?.permissionAdmin!==1||!p||dirty()&&!evidenceDraft||!['channels','basis','purpose','evidence','expiresDay','script'].includes(k))return;const d=evidenceDraft||{id:p.id,rev:p.rev,channels:[],basis:'',purpose:'',evidence:'',expiresDay:'',script:''};if(d.id!==p.id||d.rev!==p.rev)return;evidenceDraft={...d,[k]:v};changed();}
 function cancelEvidenceAdmin(){if(!busy&&!pending){evidenceDraft=null;changed();}}
 function cancelPolicy(){if(!busy&&!pending){policyDraft=null;changed();}}
 function editWorkNote(value){if(snapshot?.workMaintenance||busy||pending||stale||view!=='card'||!snapshot?.card?.canNote||typeof value!=='string'||value.length>240||dirty()&&!workNote)return;const c=snapshot.card;workNote=value?{id:c.id,rev:c.rev,text:value}:null;changed();}
 function cancelWorkNote(){if(!busy&&!pending){workNote=null;changed();}}
 function editAdmin(field,value){if(snapshot?.workMaintenance||busy||pending||stale||view!=='admin'||dirty()&&!adminDraft||snapshot?.capabilities?.adminSettings!==1||!snapshot.admin||!Object.prototype.hasOwnProperty.call(adminFields,field)||typeof value!=='string'||value.length>(helpField(field)?1250:256))return;adminDraft={version:snapshot.admin.version,field,value};changed();}
 function cancelAdmin(){if(!busy&&!pending){adminDraft=null;changed();}}
 function editKpi(metric,period,value){
  const g=snapshot?.admin?.kpiGoals;if(snapshot?.workMaintenance||snapshot?.staffPaused||busy||pending||stale||view!=='admin'||dirty()&&!kpiDraft||snapshot?.capabilities?.adminSettings!==1||!g||!Object.prototype.hasOwnProperty.call(KPI_LABELS,metric)||['paid','returned'].includes(metric)||!Object.prototype.hasOwnProperty.call(KPI_PERIOD_LABELS,period)||typeof value!=='string'||value.length>6)return;
  if(kpiDraft&&(kpiDraft.metric!==metric||kpiDraft.period!==period))return;
  kpiDraft={expected:kpiDraft?.expected??g.revision,metric,period,value};changed();
 }
 function cancelKpi(){if(!busy&&!pending){kpiDraft=null;changed();}}
 function beginSchedule(){if(busy||pending||stale||dirty()||view!=='card'||!snapshot?.card?.canSchedule||snapshot.capabilities?.scheduling!==1)return;const c=snapshot.card,day=snapshot.day;const due=c.nextDueDay>=day&&c.nextDueDay<=addDay(day,90)?c.nextDueDay:addDay(day,1);schedule={dueDay:due,goal:Object.prototype.hasOwnProperty.call(followGoals,c.followup?.goal)?c.followup.goal:'follow'};view='schedule';changed();}
 function editSchedule(k,v){if(busy||pending||stale||view!=='schedule'||!schedule)return;if(k==='dueDay'&&typeof v==='string'&&v.length<=10||k==='goal'&&Object.prototype.hasOwnProperty.call(followGoals,v)){schedule={...schedule,[k]:v};changed();}}
 function cancelSchedule(){if(!busy&&!pending&&!stale&&schedule){schedule=null;view='card';changed();}}
 function select(k){if(busy||pending||stale||view!=='outcomes'||!items.some(x=>x[0]===k)||(k==='call_missed'&&channel!=='call')||(k==='sent_only'&&(!canRecordSent(snapshot?.card)||!channel||channel==='call'))||(k==='reply'&&snapshot?.capabilities?.structuredOutcomes!==1))return;draft=pruneDraft({...draft,selected:toggle(draft.selected,k)});if(!draft.selected.length||draft.selected.includes('booked'))draft={...draft,dueMode:'auto',dueDay:'',nextGoal:'follow'};changed();}
 function quickOutcome(k){if(view!=='card'||busy||pending||stale||dirty()||!snapshot?.card?.canRecord||!channel||snapshot.workMaintenance||snapshot.staffPaused||!['sent_only','talked','call_missed','reply'].includes(k))return false;if(k==='sent_only'&&(channel==='call'||!canRecordSent(snapshot.card))||k==='call_missed'&&channel!=='call'||k==='reply'&&(snapshot.capabilities?.structuredOutcomes!==1||snapshot.card.phase==='first'))return false;view='outcomes';select(k);return true;}
 function tag(k,v){if(busy||pending||stale||view!=='outcomes'||snapshot?.capabilities?.structuredOutcomes!==1||!Object.prototype.hasOwnProperty.call(tags,k)||!tagAllowed(k,draft.selected))return;const picked=draft[k].includes(v);if(!picked&&!tagModel(snapshot).rows.some(x=>x.kind===k&&x.code===v))return;draft={...draft,[k]:picked?draft[k].filter(x=>x!==v):[...draft[k],v]};changed();}
 function edit(k,v){if(busy||pending||stale||view!=='outcomes')return;if(k==='note'&&typeof v==='string'&&v.length<=240)draft={...draft,note:v};if(k==='stay'&&typeof v==='boolean')draft={...draft,stay:v};if(snapshot?.capabilities?.atomicOutcome===1&&draft.selected.length&&!draft.selected.includes('booked')){if(k==='dueMode'&&['auto','1','7','custom'].includes(v))draft={...draft,dueMode:v,dueDay:v==='custom'?(draft.dueDay||addDay(snapshot.day,1)):''};if(k==='dueDay'&&typeof v==='string'&&v.length<=10)draft={...draft,dueDay:v};if(k==='nextGoal'&&Object.prototype.hasOwnProperty.call(followGoals,v))draft={...draft,nextGoal:v};}changed();}
 function setChannel(v){if(busy||pending||stale||!['card','outcomes'].includes(view)||!(snapshot?.card?.canRecord||view==='card'&&canContact(snapshot))||!Object.prototype.hasOwnProperty.call(channels,v)&&v!=='')return false;if(v!=='call'&&draft.selected.includes('call_missed')||v==='call'&&sentOnly(draft))return false;channel=v;changed();return true;}
 async function execute(command){
  if(busy||pending)return null;
  if(stale&&command.action!=='home')return null;
  if(!['report_export','finance_read','finance_save'].includes(command.action))periodReport=null;pending={...command,requestId:id()};return retry();
 }
 async function retry(){
  if(!pending||busy)return null;
  busy=true;changed();const operation=pending;
  try{
   const r=await send(operation);
   if(!r||r.requestId!==operation.requestId||typeof r.ok!=='boolean')throw Error('response');
   if(!r.ok){
    if(r.code==='CONFIG_STALE'){
      pending=null;const fresh=r.snapshot;
      if(operation.action==='outcome'&&fresh?.card?.id===snapshot?.card?.id&&fresh.card.rev===snapshot.card.rev&&tagModel(fresh).valid&&tagModel(fresh).version!==null){snapshot=fresh;stale=false;view='outcomes';}
      else stale=true;
      return r;
    }
    if(r.code==='AUTH'){snapshot=null;catalog=null;periodReport=null;finance=null;staffManagement=null;scriptMatrix=null;scriptPreview=null;evidenceAdmin=null;pending=null;clear();channel='';view='home';stale=false;return r;}
    if(operation.action.startsWith('finance_')&&['STALE','CONFLICT','REQUEST','DISABLED','FORBIDDEN','CAPACITY','VERSION'].includes(r.code)){pending=null;finance=null;if(['FORBIDDEN','DISABLED'].includes(r.code)&&snapshot?.capabilities)snapshot={...snapshot,capabilities:{...snapshot.capabilities,finance:0}};if(r.code==='VERSION')stale=true;return r;}
    if(['report','report_export'].includes(operation.action)&&['AUTH','FORBIDDEN'].includes(r.code)){pending=null;periodReport=null;}
    if(operation.action.startsWith('evidence_')&&r.code==='FORBIDDEN'){evidenceAdmin=null;evidenceDraft=null;pending=null;stale=true;return r;}
    if(operation.action.startsWith('script_matrix_')&&['REQUEST','STALE','CONFLICT','DISABLED','FORBIDDEN','CAPACITY'].includes(r.code)){pending=null;scriptPreview=null;scriptMatrix=validScriptMatrix(r.scriptMatrix)?r.scriptMatrix:null;return r;}
    if(operation.action.startsWith('staff_')&&['STALE','CONFLICT','FORBIDDEN'].includes(r.code)){staffManagement=null;pending=null;return r;}
    if(['admin_config','kpi_goal_set'].includes(operation.action)&&['AUTH','FORBIDDEN'].includes(r.code)){pending=null;adminDraft=null;kpiDraft=null;snapshot={...snapshot,admin:null,capabilities:{...snapshot.capabilities,adminSettings:0}};view='home';}
    if(['STALE','CONFLICT','REQUEST','DISABLED','VERSION','CAPACITY','FORBIDDEN','DUPLICATE_CONTACT'].includes(r.code)){pending=null;stale=['STALE','CONFLICT','VERSION'].includes(r.code)||operation.action==='contact_check'||operation.action==='contact_lookup'||operation.action==='evidence_use';if(stale)catalog=null;}
    return r;
   }
   if(operation.action.startsWith('finance_')){
    if(!validFinance(r.finance,operation.day)||operation.action==='finance_save'&&(!r.finance.report||r.financeSaved?.id!==operation.requestId||r.financeSaved.revision!==operation.expected+1||r.finance.report.revision<r.financeSaved.revision||!r.replayed&&r.finance.report.revision!==r.financeSaved.revision||r.finance.report.revision===r.financeSaved.revision&&['cash','cashless','revenue','comment'].some(k=>r.finance.report[k]!==operation[k])))throw Error('Finance response');
    finance=r.finance;pending=null;return r;
   }
   if(operation.action==='report_export'){if(r.reportExport?.schema!==1||typeof r.reportExport.csv!=='string'||r.reportExport.csv.length>250000||!/^crm-report-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.csv$/.test(r.reportExport.filename))throw Error('export');pending=null;return r;}
   if(operation.action==='report'){
    const p=r.report;
    if(!p||p.schema!==1||!reportMatches(p,operation)||p.period?.timezone!=='Europe/Moscow'||!p.summary||(!p.followup&&!operation.channel)||!Array.isArray(p.trend)||p.trend.length!==(operation.period==='custom'?(Date.parse(operation.to)-Date.parse(operation.from))/86400000+1:({today:1,week:7,month:30})[operation.period])||!Array.isArray(p.members)||(p.scope==='mine'&&p.members.length))throw Error('report');
    periodReport=p;pending=null;stale=false;view='report';return r;
   }
   if(operation.action.startsWith('script_matrix_')){
    if(!validScriptMatrix(r.scriptMatrix))throw Error('matrix projection');
    if(operation.action==='script_matrix_preview'&&(!r.scriptPreview||r.scriptPreview.id!==operation.campaignId||r.scriptPreview.action!==operation.operation||!/^[a-f0-9]{64}$/.test(r.scriptPreview.digest)||!Number.isSafeInteger(r.scriptPreview.revision)))throw Error('matrix preview');
    if(operation.action==='script_matrix_create'&&(!r.createdDraft||typeof r.createdDraft.id!=='string'||!r.scriptMatrix.rows.some(x=>x.id===r.createdDraft.id)))throw Error('matrix draft receipt');
    if(operation.action==='script_matrix_apply'&&(!r.publication?.confirmed||r.publication.id!==operation.campaignId||r.publication.action!==operation.operation))throw Error('matrix publication');
    scriptMatrix=r.scriptMatrix;scriptPreview=operation.action==='script_matrix_preview'?r.scriptPreview:null;pending=null;view='admin';return r;
   }
   if(operation.action.startsWith('staff_')){
    const m=r.staffManagement;if(!m||m.schema!==1||!Array.isArray(m.staff)||!Array.isArray(m.pending)||!Array.isArray(m.orphaned)||typeof m.expected!=='string'||!/^[a-f0-9]{64}$/.test(m.expected))throw Error('staff projection');
    staffManagement=m;pending=null;stale=false;view='admin';return r;
   }
   if(operation.action==='evidence_search'){
    const p=r.permissionSearch;if(p?.schema!==1||p.query!==operation.query||!Number.isSafeInteger(p.total)||p.total<0||!Array.isArray(p.rows)||p.rows.length>20||operation.filter&&(p.filter!==operation.filter||!Number.isSafeInteger(p.offset)||p.offset<0||p.offset%20!==0||p.offset>operation.offset||!p.counts||!['unknown','expired','revoked','verified','temporary','excluded'].every(k=>Number.isSafeInteger(p.counts[k])&&p.counts[k]>=0)))throw Error('evidence search');
    evidenceAdmin={search:p,selected:null};evidenceDraft=null;pending=null;return r;
   }
   if(operation.action==='evidence_view'){
    const p=r.permission;if(!p||p.id!==operation.contactId||p.rev!==operation.rev)throw Error('evidence view');
    evidenceAdmin={...evidenceAdmin,selected:p};evidenceDraft=null;pending=null;return r;
   }
   if(['evidence_verify','evidence_revoke'].includes(operation.action)){
    const p=r.permission;if(!p||p.id!==operation.contactId||!Number.isSafeInteger(p.rev)||p.rev<=operation.rev)throw Error('evidence receipt');
    const wasAdmin=view==='admin';if(wasAdmin)evidenceAdmin={refreshRequired:!!evidenceAdmin?.search?.filter,search:evidenceAdmin?.search?{...evidenceAdmin.search,rows:evidenceAdmin.search.rows.map(x=>x.id===p.id?{...x,rev:p.rev,permission:p.evidence?.evidence?(p.evidence.evidence.expiresDay<snapshot.day?'expired':'verified'):'revoked'}:x)}:null,selected:p};
    pending=null;clear();channel='';catalog=null;stale=true;view='home';snapshot={...snapshot,card:null};return {...r,returnAdmin:wasAdmin};
   }
   if(!r.snapshot||!['DEMO','PILOT'].includes(r.snapshot.mode)||!r.snapshot.progress)throw Error('snapshot');
   if(operation.action==='catalog'&&(!r.catalog||r.catalog.schema!==1||!Array.isArray(r.catalog.rows)||r.catalog.rows.length>20||r.catalog.query!==operation.query||r.catalog.scope!==operation.scope||r.catalog.stage!==operation.stage))throw Error('catalog');
   if(operation.action==='history'){
     const old=snapshot?.card,next=r.snapshot.card;
     if(!old||!next||next.id!==old.id||next.rev!==old.rev||next.historyPage?.offset!==operation.offset)throw Error('history');
     if(!Array.isArray(next.history)||next.history.length>20||next.historyPage.total!==old.historyPage.total)throw Error('history page changed');
     snapshot={...r.snapshot,card:{...next,history:[...old.history,...next.history]}};pending=null;stale=false;return r;
   }
   if(['contact_edit','sent','outcome','schedule','note','grant_permission','revoke_permission','archive_test','evidence_use','script_fact','script_fact_undo'].includes(operation.action)&&(r.receipt?.id!==operation.requestId||r.receipt.action!==operation.action))throw Error('write receipt');
   if(operation.action==='kpi_goal_set'&&(r.receipt?.id!==operation.requestId||r.receipt.action!==operation.action||!r.snapshot.admin?.kpiGoals||r.snapshot.admin.kpiGoals.revision<=operation.expected))throw Error('KPI goal receipt');
   if(operation.action==='admin_config'&&(r.receipt?.id!==operation.requestId||r.receipt.action!=='admin_config'||!r.snapshot.admin||r.snapshot.admin.version<=operation.version))throw Error('config receipt');
   if(operation.action==='catalog'){
     const p=r.catalog,old=catalog;
     if(operation.pageSize===10){if(p.pageSize!==10||p.rows.length>10||typeof p.generation!=='string'||new Set(p.rows.map(x=>x.id)).size!==p.rows.length)throw Error('catalog page');
       if(operation.offset>0&&!p.reset){if(!old||p.generation!==old.generation||p.offset!==old.offset+old.pageSize||p.rows.some(x=>old.rows.some(y=>y.id===x.id)))throw Error('catalog changed');catalog={...p,rows:[...old.rows,...p.rows]};}
       else{if(p.offset!==0)throw Error('catalog reset');catalog=p;}
     }else catalog=p;
     snapshot=r.snapshot;staffManagement=null;pending=null;stale=false;channel='';view='clients';origin='clients';clear();return r;
   }
   if(operation.action==='contact_edit'&&!r.replayed&&(r.snapshot.card?.id!==operation.contactId||r.snapshot.card?.rev!==operation.rev+1||!r.snapshot.card?.contactProfile))throw Error('profile receipt');
   if(['script_fact','script_fact_undo'].includes(operation.action)&&!r.replayed&&(r.snapshot.card?.id!==operation.contactId||r.snapshot.card?.rev!==operation.rev+1||!r.snapshot.card?.campaignPreview||r.receipt.before!==r.receipt.after))throw Error('lifecycle receipt');
   if(operation.action==='contact_lookup'&&(r.snapshot.card?.id!==operation.contactId||r.snapshot.card.rev!==operation.rev||!lookupAvailable(r.snapshot,operation.channel)))throw Error('lookup response');
   const sameCard=!!snapshot?.card&&snapshot.card.id===r.snapshot.card?.id,previousChannel=channel,previousCard=snapshot?.card;
   const keepEditedChannel=operation.action==='contact_edit'&&sameCard&&previousChannel&&previousChannel!=='other'&&profileTarget(previousCard,previousChannel)===profileTarget(r.snapshot.card,previousChannel);
   snapshot=r.snapshot;finance=null;scriptMatrix=null;scriptPreview=null;pending=null;stale=false;
   channel=keepEditedChannel?previousChannel:sameCard&&['open','resume','sent','outcome','note','contact_check','contact_lookup','evidence_use'].includes(operation.action)?previousChannel||recentSentChannel(snapshot):operation.action==='open'?recentSentChannel(snapshot):'';
   if(operation.action!=='open')catalog=null;
   if(['admin_config','kpi_goal_set'].includes(operation.action)){view='admin';clear();}
   else if(['home','plan','extra','schedule','archive_test'].includes(operation.action)){origin='home';view='home';clear();}
   else if(['open','take'].includes(operation.action)){if(['home','clients'].includes(view))origin=view;view=snapshot.card?'card':origin;clear();}
   else {view=snapshot.card?'card':'home';clear();}
   return operation.action==='schedule'?{...r,savedSchedule:{dueDay:operation.dueDay,goal:operation.goal}}:operation.action==='outcome'?{...r,previousCardId:operation.contactId}:r;
  }catch(_){return {ok:false,code:'UNKNOWN'};}
  finally{busy=false;changed();}
 }
 function act(action,entry){
  const c=snapshot?.card;
  if(snapshot?.staffPaused&&!['home','catalog','open','history','report','report_export','staff_view','staff_availability'].includes(action))return null;
  if(snapshot?.workMaintenance&&!['home','catalog','open','history','report','report_export','finance_read','evidence_search','evidence_view'].includes(action)&&!(action.startsWith('script_matrix_')&&snapshot?.capabilities?.scriptMatrixAdmin===1))return null;
  if(action==='finance_read'||action==='finance_save'){
   if(!['home','report'].includes(view)||snapshot?.capabilities?.finance!==1||dirty()||!financeDay(entry?.day)||entry.day>snapshot.day)return null;
   if(action==='finance_read')return execute({action,day:entry.day});
   if(view!=='home'||!finance||finance.day!==entry.day||finance.historyCount!==entry.expected||snapshot.workMaintenance||snapshot.staffPaused||!['cash','cashless','revenue'].every(k=>Number.isSafeInteger(entry[k])&&entry[k]>=0&&entry[k]<=10000000000)||typeof entry.comment!=='string'||entry.comment.length>240)return null;
   return execute({action,day:entry.day,expected:entry.expected,cash:entry.cash,cashless:entry.cashless,revenue:entry.revenue,comment:entry.comment});
  }
  if(action.startsWith('script_matrix_')){
   if(view!=='admin'||!['DEMO','PILOT'].includes(snapshot?.mode)||snapshot?.capabilities?.scriptMatrixAdmin!==1||dirty())return null;
   if(action==='script_matrix_view')return execute({action});
   if(action==='script_matrix_create'&&scriptMatrix?.valid&&scriptMatrix.canApply&&scriptMatrix.canCreate!==false&&typeof entry?.name==='string'&&typeof entry?.goal==='string'&&entry.name.trim()&&entry.goal.trim())return execute({action,name:entry.name.trim(),goal:entry.goal.trim()});
   if(action==='script_matrix_preview'&&scriptMatrix?.valid&&scriptMatrix.rows.some(r=>r.id===entry?.id&&(entry.operation==='publish'&&r.canPublish||entry.operation==='archive'&&r.canArchive)))return execute({action,campaignId:entry.id,operation:entry.operation});
   if(action==='script_matrix_apply'&&scriptMatrix?.canApply&&scriptPreview?.changed&&entry===scriptPreview.digest)return execute({action,campaignId:scriptPreview.id,operation:scriptPreview.action,approval:scriptPreview.digest});
   return null;
  }
  if(['script_fact','script_fact_undo'].includes(action)&&view==='card'&&snapshot?.mode==='DEMO'&&c?.campaignPreview?.canRecordFact&&!dirty()){
   if(action==='script_fact'&&c.campaignPreview.allowedFacts?.includes(entry))return execute({action,contactId:c.id,rev:c.rev,fact:entry});
   if(action==='script_fact_undo'&&entry&&entry===c.campaignPreview.correctableFact)return execute({action,contactId:c.id,rev:c.rev,factId:entry});
   return null;
  }
  if(action==='contact_lookup'&&view==='card'&&!dirty()&&lookupAvailable(snapshot,entry))return execute({action,contactId:c.id,rev:c.rev,channel:entry});
  if(action==='contact_check'&&view==='card'&&snapshot?.mode==='PILOT'&&!dirty()&&['wa','tg','max','call'].includes(entry)&&channelPermitted(snapshot,entry))return execute({action,contactId:c.id,rev:c.rev,channel:entry});
  if(action==='evidence_search'&&view==='admin'&&snapshot?.capabilities?.permissionAdmin===1&&!dirty()){
   if(typeof entry==='string'&&entry.trim().length>=3&&entry.trim().length<=80)return execute({action,query:entry.trim()});
   if(entry&&typeof entry.query==='string'&&entry.query.trim().length<=80&&(entry.query.trim().length===0||entry.query.trim().length>=3)&&['all','review','unknown','expired','revoked','verified','temporary','excluded'].includes(entry.filter)&&Number.isSafeInteger(entry.offset)&&entry.offset>=0&&entry.offset<=200000&&entry.offset%20===0)return execute({action,query:entry.query.trim(),filter:entry.filter,offset:entry.offset});
  }
  if(action==='evidence_view'&&view==='admin'&&snapshot?.capabilities?.permissionAdmin===1&&!dirty()&&evidenceAdmin?.search?.rows.some(x=>x.id===entry?.id&&x.rev===entry?.rev))return execute({action,contactId:entry.id,rev:entry.rev});
  if(action==='evidence_verify'&&view==='admin'&&snapshot?.capabilities?.permissionAdmin===1&&evidenceDraft){
   const {id,rev,channels,basis,purpose,evidence,expiresDay,script=''}=evidenceDraft;
   if(evidenceAdmin?.selected?.id!==id||evidenceAdmin.selected.rev!==rev||!channels.length||!['request','consent'].includes(basis)||purpose.trim().length<8||evidence.trim().length<8||addDay(expiresDay,0)!==expiresDay||expiresDay<snapshot.day||script.trim().length>600||script.trim()&&script.trim().length<8)return null;
   return execute({action,contactId:id,rev,channels,basis,purpose:purpose.trim(),evidence:evidence.trim(),expiresDay,...(script.trim()?{script:script.trim()}:{})});
  }
  if(action==='evidence_revoke'&&view==='admin'&&snapshot?.capabilities?.permissionAdmin===1&&!dirty()&&evidenceAdmin?.selected?.evidence?.evidence){const p=evidenceAdmin.selected;return execute({action,contactId:p.id,rev:p.rev});}
  if(action==='evidence_use'&&view==='card'&&c?.canUseEvidence&&!dirty()&&c.evidenceSummary?.channels.includes(entry))return execute({action,contactId:c.id,rev:c.rev,channel:entry});
  if(action==='evidence_verify'&&view==='card'&&c?.canVerifyEvidence&&policyDraft&&policyDraft.id===c.id&&policyDraft.rev===c.rev){
   const {channels,basis,purpose,evidence,expiresDay,script=''}=policyDraft;if(!Array.isArray(channels)||!channels.length||!['request','consent'].includes(basis)||purpose.trim().length<8||purpose.trim().length>120||evidence.trim().length<8||evidence.trim().length>160||addDay(expiresDay,0)!==expiresDay||expiresDay<snapshot.day||script.trim().length>600||script.trim()&&script.trim().length<8)return null;
   return execute({action,contactId:c.id,rev:c.rev,channels,basis,purpose:purpose.trim(),evidence:evidence.trim(),expiresDay,...(script.trim()?{script:script.trim()}:{})});
  }
  if(action==='evidence_revoke'&&view==='card'&&c?.canVerifyEvidence&&c.evidenceSummary&&!dirty())return execute({action,contactId:c.id,rev:c.rev});
  if(action==='grant_permission'&&view==='card'&&c?.canGrantPermission&&policyDraft&&policyDraft.id===c.id&&policyDraft.rev===c.rev){
   const {channel,basis,purpose,evidence}=policyDraft;if(grantDraftIssue(c,policyDraft))return null;
   return execute({action,contactId:c.id,rev:c.rev,channel,basis,purpose:purpose.trim(),evidence:evidence.trim()});
  }
  if(action==='revoke_permission'&&view==='card'&&c?.canRevokePermission&&!dirty())return execute({action,contactId:c.id,rev:c.rev});
  if(action==='archive_test'&&view==='card'&&c?.canArchiveTest&&!dirty()&&entry==='TEST_PROFILE')return execute({action,contactId:c.id,rev:c.rev,confirm:entry});
  if(action==='contact_edit'&&view==='card'&&c?.canEditContact&&contactDraft&&contactDraft.id===c.id&&contactDraft.rev===c.rev){
   const profile=Object.fromEntries(Object.keys(contactProfileFields).filter(k=>k!=='preferredMessenger'||Object.prototype.hasOwnProperty.call(contactDraft.profile,k)).map(k=>[k,String(contactDraft.profile[k]||'').trim()]));
   if(contactDraft.quick==='tg'){profile.tg=quickUsername(profile.tg);if(!profile.tg)return null;}
   if(!profile.fullName||!profile.firstName||!profile.phone||JSON.stringify(profile)===JSON.stringify(c.contactProfile))return null;
   return execute({action,contactId:c.id,rev:c.rev,profile});
  }
  if(action==='note'&&view==='card'&&c?.canNote&&workNote&&workNote.id===c.id&&workNote.rev===c.rev&&workNote.text.trim())return execute({action,contactId:c.id,rev:c.rev,note:workNote.text.trim()});
  if(action==='staff_view')return view==='admin'&&snapshot?.capabilities?.adminSettings===1&&!dirty()?execute({action}):null;
  if(['staff_access','staff_transfer','staff_availability'].includes(action)){
   if(view!=='admin'||snapshot?.capabilities?.adminSettings!==1||dirty()||!staffManagement||!entry)return null;
   const m=staffManagement;
   if(action==='staff_availability'){
    if(!['pause','resume'].includes(entry.operation)||!m.staff.some(x=>x.id===entry.target&&(entry.operation==='pause'?!x.admin&&!x.paused:x.paused)))return null;
    return execute({action,target:entry.target,operation:entry.operation,expected:m.expected});
   }
   if(action==='staff_access'){
    if(!(entry.operation==='add'&&m.pending.some(x=>x.id===entry.target)||entry.operation==='remove'&&m.staff.some(x=>x.id===entry.target&&!x.admin)))return null;
    return execute({action,target:entry.target,operation:entry.operation,expected:m.expected});
   }
   if(!m.orphaned.some(x=>x.id===entry.target)||!m.staff.some(x=>x.id===entry.recipient&&!x.paused)||entry.target===entry.recipient)return null;
   return execute({action,target:entry.target,recipient:entry.recipient,expected:m.expected});
  }
  if(action==='home')return !dirty()||stale?execute({action}):null;
  if(action==='kpi_goal_set'&&view==='admin'&&snapshot?.capabilities?.adminSettings===1){const q=kpiDraftCommand(kpiDraft,snapshot.admin?.kpiGoals);return q?execute(q):null;}
  if(action==='admin_config'&&view==='admin'&&snapshot?.capabilities?.adminSettings===1){const q=adminCommand(snapshot.admin,adminDraft);return q?execute(q):null;}
  if(action==='schedule')return view==='schedule'&&scheduleValid(snapshot,schedule)?execute({action,contactId:c.id,rev:c.rev,dueDay:schedule.dueDay,goal:schedule.goal}):null;
  if(dirty()&&(action!=='outcome'||schedule))return null;
  if(['report','report_export'].includes(action)&&view==='report'&&snapshot?.capabilities?.reports===1){const q=reportFields(entry,snapshot);if(!q||action==='report_export'&&(snapshot.capabilities.reportExport!==1||!reportMatches(periodReport,q)))return null;
    if(action==='report_export'){const p=periodReport.period;if(!p?.from||!p?.to)return null;return execute({action,...q,period:'custom',from:p.from,to:p.to});}
    return execute({action,...q});}
  if(['next','plan'].includes(action)){if(action==='next'&&internalLimit(snapshot))return null;return execute({action});}
  if(action==='extra'&&view==='home'&&snapshot?.capabilities?.extraClients===1&&!snapshot.paused&&snapshot.progress.count>=snapshot.progress.quota&&snapshot.extra?.available>0&&[1,5,10].includes(entry))return execute({action,count:entry});
  if(action==='history'&&view==='card'&&c?.historyPage?.hasNext)return execute({action,contactId:c.id,rev:c.rev,offset:c.historyPage.offset+c.historyPage.pageSize});
  if(action==='catalog'&&entry&&snapshot?.capabilities?.catalog===1)return execute({action,query:entry.query,scope:entry.scope,stage:entry.stage,offset:entry.offset,...(snapshot.capabilities.catalogMore===1?{pageSize:10,...(entry.offset>0&&catalog?{generation:catalog.generation}:{})}:{})});
  if(action==='open'&&entry&&[...dayRows(snapshot),...(catalog?.rows||[])].some(x=>x.id===entry.id&&x.rev===entry.rev&&x.canOpen))return execute({action,contactId:entry.id,rev:entry.rev});
  if(action==='take'&&view==='clients'&&entry&&catalog?.rows.some(x=>x.id===entry.id&&x.rev===entry.rev&&x.canTake))return execute({action,contactId:entry.id,rev:entry.rev});
  if(action==='resume'&&c?.canResume)return execute({action,contactId:c.id,rev:c.rev});
  if(['optout','invalid'].includes(action)&&view==='card'&&c?.canExclude)return execute({action,contactId:c.id,rev:c.rev});
  if(action==='undo'&&snapshot?.undoKey)return execute({action,undoKey:snapshot.undoKey});
  if(!c||!c.canRecord)return null;
  if(action==='outcome'&&draft.selected.length&&channel){
   const custom=customOutcomeDue(read());if(custom===false)return null;
   if(sentOnly(draft)){if(actionBlock(read(),'outcome')||draft.reasons.length||draft.needs.length)return null;const token=scriptEvidence();return execute({action:'sent',contactId:c.id,rev:c.rev,channel,...(atomicOutcome(read())&&draft.note?{note:draft.note}:{}),...(custom||{}),...(scriptUseCurrent(read(),token)?{scriptUse:token.use}:{})});}
   const model=tagModel(snapshot);
   if(!model.valid||['reasons','needs'].some(k=>draft[k].some(v=>!model.rows.some(x=>x.kind===k&&x.code===v))))return null;
   return execute({action,contactId:c.id,rev:c.rev,selected:[...draft.selected],note:draft.note,stay:typeof entry==='boolean'?entry&&canStay(read()):draft.stay&&canStay(read()),channel,...(model.version?{dictionaryVersion:model.version}:{}),...(draft.reasons.length?{reasons:[...draft.reasons]}:{}),...(draft.needs.length?{needs:[...draft.needs]}:{}),...(custom||{})});
  }
  if(action==='sent'&&(c.canRecordSent===true||c.canSend!==false)&&channel&&channel!=='call'){const token=scriptEvidence();return execute({action,contactId:c.id,rev:c.rev,channel,...(scriptUseCurrent(read(),token)?{scriptUse:token.use}:{})});}
  if(action==='skip'&&c.status!=='waiting')return execute({action,contactId:c.id,rev:c.rev});
  return null;
 }
 return {read,navigate,select,quickOutcome,tag,edit,setChannel,beginContactEdit,editContact,cancelContact,editPolicy,cancelPolicy,editEvidenceAdmin,cancelEvidenceAdmin,editWorkNote,cancelWorkNote,editAdmin,cancelAdmin,editKpi,cancelKpi,beginSchedule,editSchedule,cancelSchedule,act,retry,back(){if(!busy&&!pending){view='card';changed();}},backToList(){if(!busy&&!pending&&!workNote&&!policyDraft&&!contactDraft){view=origin;changed();}},reset(){if(!busy&&!pending&&!stale){clear();changed();}}};
}
function mount(win){
 const doc=win.document,get=x=>doc.getElementById(x),tg=win.Telegram?.WebApp,initData=tg?.initData||'';
 let session='',sessionExpires=0;
 const status=get('status'),toast=get('action-toast'),buttons=[],tagButtons=[];let toastTimer=null,lastSynced=0,helpKey='',helpGroup='',helpIndex=0,helpText='',helpEdited=false,helpCardId='',launchBusy=false,preparedCompose=null,lastLookup=null,scriptUseToken=null;
 let theme='system',query='',filter='all',lastView=null,lastCardId=null,dayLimit=10,dayKey='',dayRender=null,scrollPositions={home:0,clients:0};try{theme=themePref(win.localStorage);}catch(_){}
 function showTheme(){doc.documentElement.dataset.theme=theme;get('theme').value=theme;}
 showTheme();get('theme').addEventListener('change',()=>{const v=get('theme').value;if(!themes.includes(v))return;theme=v;try{win.localStorage.setItem('masterskaya-theme-v1',theme);}catch(_){}showTheme();});
 let size='normal';try{size=fontSize(win.localStorage);}catch(_){}
 function showFont(){doc.documentElement.dataset.font=size;const names={compact:'Компактный',normal:'Обычный',large:'Крупный',xlarge:'Очень крупный'};get('font').textContent='Аа · '+names[size];get('font').setAttribute('aria-label','Размер текста: '+names[size]+'. Нажмите для изменения');}
 showFont();get('font').addEventListener('click',()=>{size=nextFont(size);try{win.localStorage.setItem('masterskaya-font-v1',size);}catch(_){}showFont();});
 let c,delight=null,appearanceInAdmin=false,autoPrefs=readAutoPreferences(win.localStorage);
 for(const k of Object.keys(AUTO_DEFAULTS)){if(k==='primary')continue;const el=get('auto-'+k);el.checked=autoPrefs[k];el.addEventListener('change',()=>{autoPrefs=autoPreferences({...autoPrefs,[k]:!!el.checked});preparedCompose=null;try{win.localStorage.setItem(AUTO_PREFS_KEY,JSON.stringify(autoPrefs));}catch(_){}if(c)render(c.read());});}
 try{delight=win.CRMDelight.mount(doc,tg,win.localStorage,win.matchMedia?.('(prefers-reduced-motion: reduce)'));}catch(_){}
 const effect=fn=>{try{if(delight)fn(delight);}catch(_){}};
 function notice(text,kind='',pop=false){status.textContent=text;status.className=kind;if(toastTimer)clearTimeout(toastTimer);toast.hidden=true;if(pop){toast.textContent=(kind==='good'?'✓ ':kind==='bad'?'! ':'')+text;toast.className='action-toast '+kind;toast.hidden=false;if(kind!=='busy')toastTimer=setTimeout(()=>{toast.hidden=true;},kind==='bad'?6500:3000);}}
 const actionLabels={contact_edit:'Сохраняем карточку',home:'Обновляем данные',next:'Открываем следующего клиента',plan:'Формируем план',extra:'Назначаем дополнительных клиентов',open:'Открываем карточку',take:'Закрепляем клиента',note:'Сохраняем заметку',resume:'Открываем диалог',sent:'Отмечаем отправку',outcome:'Сохраняем итог',schedule:'Сохраняем задачу',skip:'Переносим общение',undo:'Отменяем отметку',optout:'Исключаем из общения',invalid:'Отмечаем неверный номер',history:'Загружаем историю',catalog:'Загружаем клиентов',report:'Рассчитываем аналитику',report_export:'Готовим CSV',admin_config:'Сохраняем настройки',kpi_goal_set:'Сохраняем цель KPI',finance_read:'Загружаем отчёт смены',finance_save:'Сохраняем отчёт смены',staff_view:'Загружаем сотрудников',staff_access:'Изменяем доступ',staff_transfer:'Переназначаем клиентов',staff_availability:'Изменяем рабочий статус'};

 async function send(command){
  const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),20000);
  try{
   const r=await win.fetch(API,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({protocol,release,clientBuild:uiRelease,initData,...(session?{session}:{}),...command}),credentials:'omit',cache:'no-store',redirect:'follow',signal:ac.signal});
   if(!r.ok)throw Error('http');const data=transportResponse(await r.json(),command);if(data.requestId===command.requestId&&typeof data.session==='string'&&/^v1\.\d{1,12}\.[a-f0-9]{64}$/.test(data.session)&&Number.isSafeInteger(data.sessionExpires)){session=data.session;sessionExpires=data.sessionExpires;}if(data.code==='AUTH'){session='';sessionExpires=0;}return data;
  }finally{clearTimeout(timer);}
 }
 const id=()=>Array.from(win.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 function renderSessionStatus(){const el=get('session-status'),v=sessionNotice(sessionExpires),warning=sessionExpires>0&&sessionExpires-Math.floor(Date.now()/1000)<=900;get('session-detail').textContent=v;if(el.textContent!==(warning?v:''))el.textContent=warning?v:'';}
 function render(s){
  const switched=lastView!==s.view;if(switched){if(lastView==='card'&&['admin','preferences'].includes(s.view)&&status.className==='good'){status.textContent='';status.className='';toast.hidden=true;if(toastTimer)clearTimeout(toastTimer);}if(lastView==='clients')cancelCatalogTimer();if(lastView==='home'||lastView==='clients')scrollPositions[lastView]=win.scrollY||0;lastView=s.view;}
  const snap=s.snapshot,card=snap?.card,disabled=s.busy||!!s.pending||s.stale;
  const changedClient=s.view==='card'&&lastCardId!==card?.id;if(s.view==='card')lastCardId=card?.id||null;
  if(scriptUseToken&&!scriptUseCurrent(s,scriptUseToken))scriptUseToken=null;
   if(lastLookup&&(s.view!=='card'||card?.id!==lastLookup.id||card?.rev!==lastLookup.rev||snap?.day!==lastLookup.day||s.stale||snap?.workMaintenance||snap?.staffPaused))lastLookup=null;
  if(changedClient||switched&&s.view==='card'){get('card-settings').open=!!(s.policyDraft||s.contactDraft||s.workNote);get('policy-box').open=!!s.policyDraft&&!card?.canVerifyEvidence;get('evidence-box').open=!!s.policyDraft&&!!card?.canVerifyEvidence;get('standalone-note').open=!!s.workNote;}
  get('card-settings').hidden=!card;get('card-channels').hidden=false;
  // Reparent the existing local controls; keep listeners and preferences intact.
  const adminAppearance=!!snap;
  if(appearanceInAdmin!==adminAppearance){const panel=get('settings');get(adminAppearance?'appearance-admin':'appearance-fallback').append(panel);panel.open=false;appearanceInAdmin=adminAppearance;}
  get('appearance-fallback').hidden=adminAppearance;
  get('release-label').textContent='V1.2 · '+uiRevision+' · '+(snap?.mode==='PILOT'?'ПИЛОТ':snap?.mode==='DEMO'?'ДЕМО':'Подключение');get('exclude-box').hidden=!card?.canExclude;for(const k of ['optout','invalid'])get('exclude-'+k).disabled=disabled||s.dirty||!card?.canExclude;get('contact-mode').textContent=contactModeText(snap);get('contact-mode').hidden=!get('contact-mode').textContent;get('call-mode').hidden=!card?.communicationUnverified||channelAvailable(snap,'call');get('card-contact-actions').hidden=!contactPanelVisible(snap);get('policy-box').hidden=(!card?.canGrantPermission&&!card?.canRevokePermission)||!!card?.canVerifyEvidence;renderEvidence(s,disabled);get('policy-active').textContent=card?.allowedChannel?'Подтверждённый канал на сегодня: '+channels[card.allowedChannel]+' · '+card.permissionPurpose:'';get('policy-archive').hidden=!card?.canArchiveTest;get('policy-archive').disabled=disabled||s.dirty;get('policy-revoke').hidden=!card?.canRevokePermission;get('policy-revoke').disabled=disabled||s.dirty;for(const k of ['channel','basis','purpose','evidence']){const el=get('policy-'+k),v=s.policyDraft?.[k]||'';if(el.value!==v)el.value=v;el.disabled=disabled||s.dirty&&!s.policyDraft||!card?.canGrantPermission;}const grantIssue=grantDraftIssue(card,s.policyDraft);get('policy-form-hint').textContent=card?.canGrantPermission?grantIssue||'Данные заполнены. Подтвердите только действительное основание.':'';get('policy-save').disabled=disabled||!card?.canGrantPermission||!!grantIssue;get('policy-cancel').disabled=disabled;get('internal-work-hint').hidden=true;get('copy-phone').hidden=!!card?.communicationUnverified||!!snap?.workMaintenance||!!snap?.staffPaused;get('standalone-note').hidden=!card?.canNote;get('standalone-note-save').disabled=disabled||!s.workNote?.text.trim();get('standalone-note-cancel').disabled=disabled;get('standalone-note-text').readOnly=disabled||s.dirty&&!s.workNote;if(get('standalone-note-text').value!==(s.workNote?.text||''))get('standalone-note-text').value=s.workNote?.text||'';get('journal-warning').hidden=!snap?.journal?.warning;get('journal-warning').textContent=snap?.journal?.warning?'Журнал: '+snap.journal.used+' из '+snap.journal.limit+'. '+(snap.journal.full?'Запись остановлена.':'Нужна проверка вместимости.')+' Обратитесь к администратору.':'';
  get('mode-footer').textContent=snap?.mode==='PILOT'?'Пилотная CRM · общение вручную.':snap?.mode==='DEMO'?'Демонстрационная CRM. Не вводите реальные сведения.':'Подключение CRM.';
  get('report-mode').textContent='Учитываются уникальные клиенты за день.'+(snap?.mode==='DEMO'?' Данные демонстрационные.':'');
  renderSessionStatus();
  doc.documentElement.dataset.busy=s.busy?'yes':'no';get('operation-progress').hidden=!s.busy;get('operation-progress').textContent=s.busy?(actionLabels[s.pending?.action]||'Выполняем')+'…':'';
  for(const name of ['home','clients','card','outcomes','schedule','report','admin'])get(name).hidden=s.view!==name&&!(name==='admin'&&s.view==='preferences');
  get('delight').hidden=!snap||s.view!=='home';
  get('compact-progress').hidden=!snap||!['card','outcomes','schedule'].includes(s.view);
  renderContactProfile(s,disabled);
  get('draft-banner').hidden=!s.dirty||s.view===((s.workNote||s.policyDraft||s.contactDraft)?'card':s.adminDraft||s.evidenceDraft||s.kpiDraft?'admin':s.schedule?'schedule':'outcomes');get('return-draft').textContent=s.contactDraft?'Вернуться к редактированию':s.policyDraft?'Вернуться к основанию':s.workNote?'Вернуться к заметке':s.schedule?'Вернуться к сроку':'Вернуться к отметке';get('return-draft').disabled=s.busy||!!s.pending;
  const tab=tabFor(s.view,s.origin);
  const nav=navModel(snap),navEl=get('main-nav');navEl.dataset.admin=snap?.capabilities?.adminSettings===1?'yes':'no';navEl.dataset.columns=String(nav.length);
  for(const name of ['home','clients','report','admin']){const b=get('nav-'+name),entry=nav.find(x=>x.id===name);b.hidden=!entry;if(entry){const label=b.querySelector?.('span');if(label&&label.textContent!==entry.label)label.textContent=entry.label;if(b.style)b.style.order=String(nav.indexOf(entry));}}
  for(const name of ['home','clients','report','admin']){const b=get('nav-'+name);b.className=tab===name?'active':'';b.setAttribute('aria-current',tab===name?'page':'false');b.disabled=s.busy||!!s.pending||!snap||!!s.workNote||!!s.policyDraft||!!s.contactDraft||(!!s.adminDraft||!!s.evidenceDraft||!!s.kpiDraft)&&name!=='admin'||name==='admin'&&s.dirty&&!s.adminDraft&&!s.kpiDraft;}
  get('quick-search').disabled=s.busy||!!s.pending||!snap||!!s.adminDraft||!!s.kpiDraft||!!s.contactDraft;get('card-back').hidden=!backTarget(s);get('card-back').disabled=backBlocked(s);
  
  const target=continueTarget(snap);get('start').hidden=!s.dirty&&(workFinished(snap)||internalLimit(snap));get('start').disabled=disabled||!snap||!!snap?.staffPaused||!!snap?.workMaintenance||(s.dirty&&!card);get('work-maintenance').hidden=!snap?.workMaintenance&&!snap?.staffPaused;get('work-maintenance').textContent=snap?.staffPaused?'Ваши рабочие задачи на паузе. История и аналитика доступны. Возобновление — через администратора.':'CRM на обслуживании. Запись остановлена.';get('internal-limit').hidden=!internalLimit(snap);get('goal-complete').hidden=!workFinished(snap);get('start').textContent=s.dirty?(s.workNote?'Продолжить заметку':s.schedule?'Продолжить планирование':s.policyDraft||s.contactDraft?'Продолжить настройки карточки':'Продолжить отметку'):target.kind==='next'?(snap?.planCreated?'Следующий клиент':snap?.capabilities?.internalWork===1?'Начать работу':'Начать общение'):snap?.card?.communicationUnverified?'Продолжить работу':'Продолжить общение';
  get('retry').hidden=s.busy||!s.pending;get('refresh').hidden=!s.stale||s.busy||!!s.pending;get('refresh').textContent=s.dirty?'Обновить и сбросить черновик':'Обновить карточку';
  get('sync-home').disabled=!safeRefresh(s)||financeEditing&&get('finance-close').open;get('release-status').textContent=s.stale?'Требуется обновление':snap?snap.staffPaused?'Рабочие задачи на паузе':snap.workMaintenance?'Режим обслуживания · запись остановлена':'Версия интерфейса и API совпадает':'Ожидаем подключение API';
  get('undo').hidden=!snap?.undoKey;get('undo').disabled=disabled||s.dirty;
  if(snap){
   effect(d=>d.show(snap.progress.count,snap.progress.quota));
   get('compact-count').textContent=snap.progress.count+' / '+snap.progress.quota;get('compact-bar').max=snap.progress.quota;get('compact-bar').value=Math.min(snap.progress.count,snap.progress.quota);
   get('report-basis').textContent=snap.progress.basis==='confirmed'?'Подтверждённые касания. '+(snap.progress.legacyActivityRows?'Часть старых отметок не входит в подтверждённый счёт.':''):(snap.planCreated||snap.progress.legacyActivityRows?'Прежняя методика учёта. Не сравнивайте напрямую с новой аналитикой.':'Дневной план ещё не сформирован.');get('goal').textContent=snap.goal;get('due').textContent='Пора связаться: '+snap.due+(snap.paused?' · Новые клиенты на паузе':'');
   get('prepare-box').hidden=!!snap.planCreated&&!(snap.capabilities?.internalWork===1&&snap.plan.length<snap.progress.quota&&snap.extra?.available>0&&!snap.paused);get('prepare').disabled=disabled||s.dirty||!!snap.workMaintenance||!!snap.staffPaused;
   renderDay(s);
   renderClients(s);
   get('plan-empty').textContent=dayRows(snap).length?'':snap.planCreated?'Нет доступных клиентов.':'Нажмите «Начать общение» — план сформируется автоматически.';
   get('channel-metrics').replaceChildren();for(const [k,label] of [...Object.entries(channels),['unknown','Не указан']]){const r=doc.createElement('div'),l=doc.createElement('span'),v=doc.createElement('strong');r.className='metric';l.textContent=label;v.textContent=String(snap.report.channels?.[k]??0);r.append(l,v);get('channel-metrics').append(r);}
   get('metrics').replaceChildren();for(const [k,label] of [['sent','Первичные касания'],['follow','Продолжения'],['answers','Ответы'],['interest','Есть интерес'],['feedback','Отзывы'],['booked','Записи'],['missed','Нет ответа на звонок']]){const r=doc.createElement('div'),l=doc.createElement('span'),v=doc.createElement('strong');r.className='metric';l.textContent=label;v.textContent=String(snap.report[k]);r.append(l,v);get('metrics').append(r);}
  }else if(dayRender){dayRender=null;get('day-plan').replaceChildren();get('day-summary').replaceChildren();}
  renderFinance(s);renderPeriodReport(s);renderAdmin(s);renderHelp(s);renderScriptFacts(s,changedClient||switched&&s.view==='card');
  renderPrimaryMessenger(s);
  const quickChannel=lookupResultChannel(s,lastLookup)||s.channel,quick=!disabled&&!s.dirty&&!!card?.canRecord&&!!quickChannel&&!snap?.workMaintenance&&!snap?.staffPaused;
  get('quick-sent').textContent=autoPrefs.fastConfirm&&snap?.mode==='PILOT'?(autoPrefs.showNext?'Написал · Следующий клиент':'Написал · В план'):'Написал, жду ответа';
  get('quick-sent').hidden=quickChannel==='call'||!canRecordSent(card);get('quick-talked').hidden=quickChannel!=='call';get('quick-missed').hidden=quickChannel!=='call';get('quick-reply').hidden=quickChannel==='call'||card?.phase==='first'||snap?.capabilities?.structuredOutcomes!==1;
  get('quick-outcomes').hidden=!quick||['quick-sent','quick-talked','quick-missed','quick-reply'].every(k=>get(k).hidden);
  const prep=card?.workLane==='preparation'&&!snap?.workMaintenance&&!snap?.staffPaused&&!card?.testArchived&&!['closed','invalid','optout'].includes(card?.status);
  get('prep-actions').hidden=!prep;get('prep-basis').textContent='Проверить основание '+channels[preferredMessenger(snap)];get('prep-basis').hidden=!prep||!card?.canGrantPermission&&!card?.canVerifyEvidence;get('prep-basis').disabled=disabled||s.dirty;get('prep-skip').hidden=!card?.canRecord||card?.status==='waiting';get('prep-skip').disabled=disabled||s.dirty;get('prep-info').hidden=lookupAvailable(snap,preferredMessenger(snap));get('prep-info').textContent=prep?'Пока недоступно для исходящего обращения.':'';
  get('schedule-open').hidden=!card?.canSchedule||snap?.capabilities?.scheduling!==1;get('schedule-open').disabled=disabled||s.dirty;get('schedule-open').textContent=card?.nextDueDay?'Изменить срок / цель':card?.communicationUnverified?'Назначить задачу':'Назначить следующее общение';
  if(card){
   get('card-next').textContent=card.nextDueDay?[card.nextGoal||'Следующее общение',card.nextDueDay.split('-').reverse().join('.')].join(' · '):'';get('card-note').textContent=card.lastNote||'';get('card-visit').textContent=visitLabel(card);get('card-context').hidden=!card.nextDueDay&&!card.lastNote&&!visitLabel(card);get('script-version').textContent=card.campaignPreview?card.campaignPreview.name+' · версия '+card.campaignPreview.revision:card.scriptVersion?'Версия '+card.scriptVersion:'';
   get('name').textContent=card.name;get('phone').textContent=card.phone||'';get('stage').textContent=card.stage;get('script').textContent=card.script;get('outcome-name').textContent=card.name;
   get('resume').hidden=!card.canResume||card.canSend;get('resume').disabled=disabled||s.dirty;get('card-actions').hidden=!card.canRecord;get('outcome').disabled=disabled||!!s.schedule||!!s.workNote||!!s.policyDraft||!!s.contactDraft;get('skip').hidden=card.status==='waiting'||(prep&&card.canRecord);get('skip').disabled=disabled||s.dirty;get('outcome').textContent=outcomeDirty(s.draft)?'Продолжить отметку':'Другой результат';
   get('next').hidden=card.status==='claimed';get('next').disabled=disabled||s.dirty||!!snap?.workMaintenance||!!snap?.staffPaused||internalLimit(snap);
   get('history').replaceChildren();for(const h of card.history){const p=doc.createElement('div'),label=doc.createElement('strong'),meta=doc.createElement('small');p.className='history-entry'+(h.corrected?' corrected':'');label.textContent=h.label;meta.textContent=[h.day,h.channel,h.corrected?'Отменено':h.basis==='legacy'||!h.basis?'Прежний учёт':h.confirmedContact?'Касание подтверждено':'Отметка сотрудника'].filter(Boolean).join(' · ');p.append(label,meta);for(const v of [h.note,(h.reasons||[]).join(', '),(h.needs||[]).join(', ')].filter(Boolean)){const t=doc.createElement('p');t.textContent=v;p.append(t);}get('history').append(p);}if(!card.history.length)get('history').textContent='Пока нет записей.';get('history-more').hidden=!card.historyPage?.hasNext;get('history-more').disabled=disabled||s.dirty;get('history-count').textContent=card.historyPage?card.history.length+' из '+card.historyPage.total:'';
   get('task-timeline').replaceChildren();get('task-timeline-box').hidden=!card.taskTimeline?.length;for(const t of card.taskTimeline||[]){const e=doc.createElement('p');e.textContent=[t.day,{schedule:'Назначено',reschedule:'Перенесено',complete:'Выполнено',cancel:'Отменено'}[t.kind],t.from&&t.to?t.from+' → '+t.to:t.to||t.from,t.goal,t.corrected?'Отметка исправлена':''].filter(Boolean).join(' · ');get('task-timeline').append(e);}
  }
  if(!card){for(const k of ['name','phone','script','card-next','card-note','card-visit','outcome-name','schedule-name','stage','script-version'])get(k).textContent='';get('history').replaceChildren();get('task-timeline').replaceChildren();}
  if(s.schedule){const f=s.schedule;get('schedule-name').textContent=card?.name||'';get('schedule-current').textContent=card?.nextDueDay?'Текущий срок: '+card.nextDueDay:'';get('schedule-original').textContent=card?.followup?.originalDue?'Первоначальный срок: '+new Date(Date.parse(card.followup.originalDue)+10800000).toISOString().slice(0,10):'';get('schedule-date').min=snap.day;get('schedule-date').max=addDay(snap.day,90);get('schedule-date').value=f.dueDay;get('schedule-goal').value=f.goal;for(const n of [0,1,3,7,30]){const b=get('schedule-d'+n);b.setAttribute('aria-pressed',String(f.dueDay===addDay(snap.day,n)));b.className='small'+(f.dueDay===addDay(snap.day,n)?' on':'');b.disabled=disabled;}get('schedule-date').disabled=get('schedule-goal').disabled=disabled;get('schedule-save').disabled=disabled||!scheduleValid(snap,f);get('schedule-save').textContent=s.busy?'Сохраняем…':'Сохранить задачу';get('schedule-cancel').disabled=disabled;get('schedule-hint').textContent=scheduleValid(snap,f)?'Дата по Москве. Назначение не считается касанием.':'Выберите изменённый срок или цель (не более 90 дней вперёд).';}
  for(const [i,b] of buttons.entries()){const on=s.draft.selected.includes(items[i][0]);b.className='outcome-'+items[i][0]+(on?' on':'');b.textContent=(on?'✓ ':'')+items[i][1];b.setAttribute('aria-pressed',String(on));b.hidden=items[i][0]==='reply'&&snap?.capabilities?.structuredOutcomes!==1||items[i][0]==='sent_only'&&!on&&(!canRecordSent(card)||s.channel==='call')||items[i][0]==='call_missed'&&s.channel!=='call';b.disabled=disabled||(items[i][0]==='call_missed'&&s.channel!=='call')||(items[i][0]==='sent_only'&&!on&&(!s.channel||s.channel==='call'||!canRecordSent(card)));}
  const extraSelected=s.draft.selected.filter(k=>extraOutcomeKeys.includes(k)).length;get('extra-outcomes-label').textContent='Дополнительные результаты'+(extraSelected?' · '+extraSelected:'');if(switched)get('extra-outcomes').open=extraSelected>0;
  rebuildTags(s);
  const extraNeeds=s.draft.needs.filter(k=>!tagModel(snap).rows.some(x=>x.kind==='needs'&&x.group==='direction'&&x.code===k)).length;get('needs-more-label').textContent='Формат, время и другие потребности'+(extraNeeds?' · '+extraNeeds:'');if(switched)get('needs-more').open=extraNeeds>0;
  for(const k of Object.keys(tags))get('tags-'+k).hidden=snap?.capabilities?.structuredOutcomes!==1||!tagAllowed(k,s.draft.selected);
  for(const [k,v,b] of tagButtons){const on=s.draft[k].includes(v);b.className=on?'on':'';b.setAttribute('aria-pressed',String(on));b.disabled=disabled||!tagAllowed(k,s.draft.selected);}
  get('outcome-summary').textContent=sentOnly(s.draft)?'Сообщение отправлено, ответ ещё не получен. Касание будет отмечено, срок назначен автоматически.':s.draft.selected.length?'Выбрано результатов: '+s.draft.selected.length+(s.draft.selected.some(k=>k==='talked'||k==='reply')?' · касание учитывается один раз':' · без подтверждения общения касание не засчитывается в новой методике'):'Выберите то, что действительно произошло.';
  for(const key of ['channel-card','channel-outcome']){get(key).value=s.channel;get(key).disabled=disabled;}for(const k of Object.keys(channels))for(const prefix of ['pick-','outcome-pick-']){if(prefix==='pick-'&&k==='other')continue;const b=get(prefix+k);b.className='small channel-'+k+(s.channel===k?' on':'');b.setAttribute('aria-pressed',String(s.channel===k));b.disabled=disabled||!(card?.canRecord||prefix==='pick-'&&(canContact(snap)||card?.canUseEvidence||lookupAvailable(snap,k)))||prefix==='pick-'&&(s.dirty||snap?.mode==='PILOT'&&['wa','tg','max','call'].includes(k)&&!channelAvailable(snap,k)&&!lookupAvailable(snap,k));}
  get('selected-channel').textContent=s.channel?'Выбран канал: '+channels[s.channel]:'';get('outcome-channel-title').textContent=s.channel?'Канал: '+channels[s.channel]+' · изменить':'Выберите канал общения';if(switched||!s.channel)get('outcome-channel').open=!s.channel;
  if(get('note').value!==s.draft.note)get('note').value=s.draft.note;get('note-box').hidden=sentOnly(s.draft)&&!s.draft.note&&!atomicOutcome(s);
  const showFollow=atomicOutcome(s)&&!!s.draft.selected.length&&!s.draft.selected.includes('booked');get('outcome-followup').hidden=!showFollow;get('outcome-due-mode').value=s.draft.dueMode;get('outcome-custom-due').hidden=s.draft.dueMode!=='custom';get('outcome-goal-box').hidden=s.draft.dueMode==='auto';get('outcome-due-day').min=snap?.day||'';get('outcome-due-day').max=addDay(snap?.day,90);get('outcome-due-day').value=s.draft.dueDay;get('outcome-next-goal').value=s.draft.nextGoal;for(const id of ['outcome-due-mode','outcome-due-day','outcome-next-goal'])get(id).disabled=disabled||!showFollow;get('outcome-due-hint').textContent=s.draft.dueMode==='auto'?'Срок по правилам кампании и выбранному результату.':customOutcomeDue(s)?'Следующее общение: '+customOutcomeDue(s).nextDueDay.split('-').reverse().join('.')+' · '+followGoals[s.draft.nextGoal]+'. Сохранится вместе с итогом.':'Укажите корректную дату.';
  get('note').readOnly=disabled;get('reset').disabled=disabled;get('cancel').disabled=s.busy||!!s.pending;get('reset').hidden=!s.dirty;const model=tagModel(snap),unavailable=['reasons','needs'].some(k=>s.draft[k].some(v=>!model.rows.some(x=>x.kind===k&&x.code===v)));const block=actionBlock(s,'outcome')||(!model.valid?'Некорректный справочник. Обратитесь к администратору.':unavailable?'Снимите отметки с недоступных вариантов.':'');get('save').disabled=!!block;get('save-stay').hidden=!canStay(s);get('save-stay').disabled=!!block;get('save-hint').textContent=block;
  get('save').textContent=s.busy?'Сохраняем…':!s.channel?'Выберите канал':!s.draft.selected.length?'Выберите результат':'Сохранить и далее';
  if(switched||changedClient){try{win.scrollTo(0,s.view==='card'?0:scrollPositions[s.view]||0);}catch(_){}}
  syncClosing(s);
 }
 function renderScriptFacts(s,reset){
  const p=s.snapshot?.mode==='DEMO'?s.snapshot.card?.campaignPreview:null,box=get('script-facts-box'),enabled=!!p?.canRecordFact&&!s.snapshot?.workMaintenance&&!s.snapshot?.staffPaused;
  box.hidden=!enabled;if(reset||!enabled)box.open=false;
  get('script-facts-state').textContent=enabled?({open:'Кампания продолжается',success:'Цель достигнута',exhausted:'Повторные попытки закончены',refused:'Кампания завершена отказом',closed_unspecified:'Кампания завершена',blocked:'Обращения прекращены'}[p.status]||''):'';
  const locked=s.busy||!!s.pending||s.stale||s.dirty||!enabled;
  for(const k of Object.keys(scriptFactLabels)){const b=get('script-fact-'+k);b.hidden=!p?.allowedFacts?.includes(k);b.disabled=locked||b.hidden;}
  get('script-facts-history').replaceChildren();for(const f of p?.manualFacts||[]){const e=doc.createElement('p');e.textContent=(scriptFactLabels[f.kind]||f.kind)+' · '+f.at.slice(0,10)+' · отмечено сотрудником';get('script-facts-history').append(e);}
  get('script-fact-undo').hidden=!enabled||!p.correctableFact;get('script-fact-undo').disabled=locked||!p?.correctableFact;
 }
 function renderPrimaryMessenger(s){
  const snap=s.snapshot,card=snap?.card;
  const ready=readyCompose(s,preparedCompose,helpText);
  if(!ready&&!s.busy)preparedCompose=null;
  for(const k of ['wa','tg','max','call']){
   const b=get('pick-'+k),label=get('pick-label-'+k),prepared=ready&&preparedCompose.channel===k;
   label.textContent=channels[k]+(prepared?' · открыть':'');
   const blocked=snap?.mode==='PILOT'&&!channelAvailable(snap,k)&&!lookupAvailable(snap,k);
   b.title=blocked?(k==='call'&&card?.communicationUnverified?'Нет доступного номера или карточка недоступна для подготовки':'Канал пока недоступен. Проверьте настройки карточки.'):channels[k];
  }
 }
 function syncClosing(s){try{if(s.pending||s.dirty||helpEdited)tg?.enableClosingConfirmation?.();else tg?.disableClosingConfirmation?.();}catch(_){}}
 function renderHelp(s){
  const card=s.snapshot?.card,model=cardMessageModel(card),h=model.help,groups=h?.groups||[],disabled=s.busy||!!s.pending||s.stale;
  const key=card&&(model.text||groups.length||model.manual)?JSON.stringify([card.id,model.draftOnly,model.text,h?.version||0,card.scriptVersion||0,groups,card.evidenceSummary?.purpose||'',model.campaign?.campaignId||'',model.campaign?.revision||0,model.campaign?.role||'']):'';
  get('message-title').textContent=model.draftOnly?'Черновик сообщения':'Сообщение';get('script-usage').textContent=model.draftOnly?'Для подготовки. Отправляйте только при действительном основании.':'Текст можно изменить. Отправка вручную.';
  get('script-box').hidden=!key;get('help-box').hidden=!key||!groups.length;
  if(!key){scriptUseToken=null;helpKey='';helpGroup='';helpIndex=0;helpText='';helpEdited=false;helpCardId='';get('help-change').textContent='';get('help-text').value='';get('copy-script').disabled=true;return;}
  if(key!==helpKey){scriptUseToken=null;const replaced=helpEdited&&helpCardId===card.id;helpKey=key;helpCardId=card.id;helpEdited=false;helpGroup=model.text||model.manual?'':helpChoice(h,'')?.key||'';helpIndex=0;helpText=model.manual?model.text:model.text||helpChoice(h,helpGroup)?.texts[0]||'';get('help-box').open=false;get('help-change').textContent=replaced?'Сценарий или основание изменились. Проверьте обновлённый текст перед отправкой.':'';}
  const group=helpGroup&&helpGroup!=='__manual'?helpChoice(h,helpGroup):null;
  const fill=(id,rows,selected)=>{const el=get(id);el.replaceChildren();for(const [v,label] of rows){const o=doc.createElement('option');o.value=String(v);o.textContent=label;el.append(o);}el.value=String(selected);el.disabled=disabled;};
  fill('help-goal',[...(model.text||model.manual?[['',model.text?'Текущий сценарий':'Свой текст']]:[]),...groups.map(g=>[g.key,g.label]),...(model.manual&&model.text?[['__manual','Свой текст']]:[])],helpGroup);
  fill('help-variant',group?group.texts.map((_,i)=>[i,'Вариант '+(i+1)]):[[0,'Рекомендуемый текст']],helpIndex);
  get('help-variant').disabled=disabled||!group||group.texts.length<2;
  if(get('help-text').value!==helpText)get('help-text').value=helpText;
  get('help-text').disabled=disabled;get('copy-script').disabled=disabled||!helpText.trim();
  get('help-recommended').textContent=model.campaign?'Цель: '+model.campaign.goal:helpGoals[h?.goal]?'Цель карточки: '+helpGoals[h.goal]:'';
 }
 function chooseHelp(reset){
  const s=c.read();if(s.busy||s.pending||s.stale)return;scriptUseToken=null;const card=s.snapshot?.card,model=cardMessageModel(card),h=model.help,k=get('help-goal').value;
  if(k==='__manual'&&model.manual||!k&&(model.text||model.manual)){helpGroup=k;helpIndex=0;helpText=k==='__manual'?'':model.text;helpEdited=false;get('help-change').textContent='';renderHelp(s);syncClosing(s);return;}
  const g=helpChoice(h,k);if(!g)return;helpGroup=g.key;helpIndex=reset?0:Number(get('help-variant').value);if(!Number.isInteger(helpIndex)||helpIndex<0||helpIndex>=g.texts.length)helpIndex=0;
  helpText=g.texts[helpIndex];helpEdited=false;get('help-change').textContent='';renderHelp(s);syncClosing(s);
 }

 function renderEvidenceAdmin(s){
  const host=get('admin-evidence'),allowed=s.snapshot?.capabilities?.permissionAdmin===1,locked=s.busy||!!s.pending||s.stale||!allowed||s.dirty&&!s.evidenceDraft,maintenance=!!s.snapshot?.workMaintenance;
  host.hidden=!allowed;if(!allowed)return;
  get('admin-evidence-query').disabled=locked||!!s.evidenceDraft;get('admin-evidence-search').disabled=locked||!!s.evidenceDraft;get('admin-evidence-filter').disabled=locked||!!s.evidenceDraft;
  const m=s.evidenceAdmin,p=m?.selected,d=s.evidenceDraft,e=p?.evidence?.evidence;
  const q=m?.search;get('admin-evidence-results').replaceChildren();get('admin-evidence-count').textContent=q?'Найдено: '+q.total+(q.filter&&q.total?' · '+(q.offset+1)+'–'+(q.offset+q.rows.length):q.total>20?' · уточните поиск (первые 20)':'')+(m.refreshRequired?' · обновите список':''):'Выберите группу или введите имя/телефон.';
  get('admin-evidence-stats').textContent=q?.counts?'По базе: без подтверждения '+q.counts.unknown+' · истекли '+q.counts.expired+' · отозваны '+q.counts.revoked+' · действуют '+q.counts.verified+' · на сегодня '+q.counts.temporary+' · исключены '+q.counts.excluded:'';
  get('admin-evidence-pages').hidden=!q?.filter||q.total<=20;get('admin-evidence-prev').disabled=locked||!!d||!!m?.refreshRequired||!q?.offset;get('admin-evidence-next').disabled=locked||!!d||!!m?.refreshRequired||!q?.filter||q.offset+20>=q.total;
  for(const x of m?.search?.rows||[]){const b=doc.createElement('button');b.type='button';b.className='secondary small';b.textContent=x.name+(x.phoneSuffix?' · •••• '+x.phoneSuffix:'')+' · '+({verified:'Есть основание',expired:'Срок истёк',revoked:'Отозвано',unknown:'Не подтверждено',temporary:'На сегодня',excluded:'Исключён'}[x.permission]||'Проверить');b.disabled=locked||!!d;b.addEventListener('click',()=>handle(c.act('evidence_view',x)));get('admin-evidence-results').append(b);}
  get('admin-evidence-target').textContent=p?p.name+' · '+(e?'Цель: '+e.purpose+' · до '+e.expiresDay+' · '+e.channels.map(k=>channels[k]).join(', ')+' · Источник: '+e.evidence+(e.script?' · Текст: '+e.script:''):p.evidence?'Основание отозвано':'Нет подтверждённого основания'):'';
  get('admin-evidence-editor').hidden=!p;const canVerify=!!p&&!['closed','invalid','optout'].includes(p.status);
  for(const k of ['basis','purpose','evidence','expiresDay','script']){const el=get('admin-evidence-'+k),v=d?.[k]||'';if(el.value!==v)el.value=v;el.disabled=locked||maintenance||!canVerify;}
  for(const k of ['wa','tg','max','call']){const el=get('admin-evidence-check-'+k);el.checked=!!d?.channels?.includes(k);el.disabled=locked||maintenance||!canVerify;}
  get('admin-evidence-expiresDay').min=s.snapshot.day;
  get('admin-evidence-save').disabled=locked||maintenance||!canVerify||!d?.channels?.length||!d?.basis||!d?.purpose?.trim()||!d?.evidence?.trim()||!d?.expiresDay;
  get('admin-evidence-cancel').disabled=locked||!d;get('admin-evidence-revoke').hidden=!e;get('admin-evidence-revoke').disabled=locked||maintenance||!!d;
 }
 function renderScriptMatrix(s){
  const enabled=['DEMO','PILOT'].includes(s.snapshot?.mode)&&s.snapshot?.capabilities?.scriptMatrixAdmin===1,box=get('script-matrix-box'),m=s.scriptMatrix,p=s.scriptPreview;
  box.hidden=!enabled;if(!enabled){box.open=false;get('script-matrix-list').replaceChildren();get('script-matrix-preview').replaceChildren();get('script-matrix-open').removeAttribute?.('href');return;}
  const locked=s.busy||!!s.pending||s.stale||s.dirty||!!s.snapshot?.staffPaused;
  get('script-matrix-load').disabled=locked;
  get('script-matrix-create-box').hidden=!m?.valid||!m?.canApply||m.canCreate===false;
  for(const k of ['name','goal','create'])get('script-matrix-'+k).disabled=locked||!m?.valid||!m?.canApply||m.canCreate===false;
  get('script-matrix-open').hidden=!m||locked;if(m)get('script-matrix-open').href=m.url;else get('script-matrix-open').removeAttribute?.('href');
  get('script-matrix-state').textContent=!m?'Загрузите кампании из рабочей таблицы.':!m.valid?m.issue:m.rows.length+' кампаний · '+(m.active?'активная версия '+m.active.revision:'нет активной кампании')+(m.canApply?'':' · публикация пока отключена');
  const list=get('script-matrix-list');list.replaceChildren();
  const line=(host,text,tag='p')=>{const el=doc.createElement(tag);el.textContent=text;host.append(el);return el;};
  const button=(host,label,fn,disabled=locked)=>{const b=doc.createElement('button');b.type='button';b.className='small secondary';b.textContent=label;b.disabled=disabled;b.addEventListener('click',fn);host.append(b);return b;};
  if(m?.valid)for(const x of m.rows){
   const row=doc.createElement('div');row.className='panel';list.append(row);
   line(row,x.name,'strong');line(row,x.goal);
   line(row,({active:'Активна',inactive:'Неактивна',draft:'Черновик'}[x.status])+(x.revision?' · версия '+x.revision:'')+(x.changed?' · изменения в таблице':'')+(!x.inSheet?' · строки нет в таблице':!x.baseline?' · исходная версия устарела':''));
   if(x.canPublish)button(row,'Проверить и опубликовать',()=>handle(c.act('script_matrix_preview',{id:x.id,operation:'publish'})));
   if(x.canArchive)button(row,'Остановить кампанию',()=>handle(c.act('script_matrix_preview',{id:x.id,operation:'archive'})));
  }
  const host=get('script-matrix-preview');host.replaceChildren();
  if(p){
   line(host,p.action==='archive'?'Проверка остановки':'Проверка публикации · версия '+p.revision,'strong');
   if(p.record){line(host,p.record.name);line(host,'Цель: '+p.record.goal);line(host,'Критерий: '+({feedback:'Отзыв',booking:'Запись',purchase:'Приобретение',return:'Возвращение',referral:'Рекомендация',manual:'Ручная отметка'}[p.record.criterion]||p.record.criterion));line(host,s.snapshot.mode==='PILOT'?'В рабочем режиме сроки и результаты остаются по текущим правилам CRM.':'Интервал: '+p.record.delay+' дн. · лимит попыток: '+p.record.cap);
    if(p.action==='publish')for(const [k,label] of [['first','Первое касание'],['no_reply','Нет ответа'],['interest','Есть интерес'],['offer','Предложение'],['after_result','После результата']]){
     line(host,label,'strong');for(const text of p.record.roles?.[k]||[]){const e=line(host,text);e.style.whiteSpace='pre-wrap';}if(!p.record.roles?.[k]?.length)line(host,'Нет шаблона');
    }
   }
   line(host,s.snapshot.mode==='PILOT'?(p.action==='archive'?'После обновления карточки вернётся прежний текст.':'После обновления карточки используется опубликованный текст. Текущий черновик не отправляется автоматически.'):(p.action==='archive'?'Новые клиенты не назначаются. Уже назначенные сохраняют версию.':'Применяется только к новым назначениям; уже назначенные сохраняют версию.'));
   button(host,p.action==='archive'?'Подтвердить остановку':'Подтвердить публикацию',()=>handle(c.act('script_matrix_apply',p.digest)),locked||!m?.canApply||!p.changed);
   button(host,'Отмена / обновить',()=>handle(c.act('script_matrix_view')));
  }
 }
 function renderKpiGoals(s){
  const a=s.snapshot?.capabilities?.adminSettings===1?s.snapshot.admin:null,g=a?.kpiGoals,d=s.kpiDraft;
  const panel=get('kpi-goal-box');panel.hidden=!g;if(!g)return;
  const metric=get('kpi-goal-metric'),period=get('kpi-goal-period'),input=get('kpi-goal-value');
  if(d){panel.open=true;metric.value=d.metric;period.value=d.period;input.value=d.value;}
  else input.value=String(g.values[metric.value+':'+period.value]??'');
  const blocked=s.busy||!!s.pending||s.stale||!!s.snapshot?.workMaintenance||!!s.snapshot?.staffPaused||(s.dirty&&!d);
  metric.disabled=period.disabled=blocked||!!d;input.disabled=blocked;
  get('kpi-goal-save').disabled=blocked||!kpiDraftCommand(d,g);get('kpi-goal-cancel').disabled=blocked||!d;
  const host=get('kpi-goal-history');host.replaceChildren();
  for(const x of g.history||[]){const e=doc.createElement('p');e.className='muted';e.textContent=new Date(x.at).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'})+' · '+KPI_LABELS[x.metric]+' / '+KPI_PERIOD_LABELS[x.period]+' · '+(x.value??'снята')+' · v'+x.revision;host.append(e);}
  if(!host.children.length){const e=doc.createElement('p');e.textContent='Цели ещё не установлены.';host.append(e);}
 }
 function renderAdmin(s){renderEvidenceAdmin(s);renderScriptMatrix(s);renderKpiGoals(s);
  const a=s.snapshot?.capabilities?.adminSettings===1?s.snapshot.admin:null,d=s.adminDraft,blocked=s.busy||!!s.pending||s.stale||!!s.snapshot?.workMaintenance;
  get('admin-body').hidden=!a;
  get('admin-state').textContent=a?'Кампания: '+a.campaign+' · версия '+a.version+(a.paused?' · новые задания на паузе':''):'';
  get('admin-goal').textContent=a?a.goal+' · '+a.quota+' касаний в день · повтор через '+a.followDays+' дн.':'';
  const field=get('admin-field'),value=get('admin-value');
  if(!a){value.value='';get('admin-messenger-value').hidden=true;get('admin-import-box').hidden=true;get('admin-staff').textContent='';get('admin-save').disabled=true;return;}
  if(d){get('campaign-settings').open=true;field.value=d.field;value.value=d.value;}
  else{if(!Object.prototype.hasOwnProperty.call(adminFields,field.value))field.value='goal';value.value=adminValue(a,field.value);}
  const messenger=field.value==='defaultMessenger';get('admin-messenger-value').hidden=!messenger;get('admin-messenger-value').value=messenger?value.value:'wa';get('admin-messenger-value').disabled=blocked;value.hidden=messenger;
  const library=helpField(field.value);get('admin-import-box').hidden=!library;get('admin-import-jump').disabled=blocked||s.dirty;get('admin-import-jump').hidden=false;get('admin-import').disabled=blocked||!library;value.maxLength=library?1250:256;value.rows=library?8:3;
  field.disabled=blocked||!!d||!!s.kpiDraft;value.disabled=blocked||!!s.kpiDraft;get('admin-save').disabled=blocked||!!s.kpiDraft||!adminCommand(a,d);get('admin-cancel').disabled=blocked||!d;
  get('admin-hint').textContent=messenger?'Общий канал команды. Индивидуальное предпочтение клиента имеет приоритет; разрешение проверяется отдельно.':library?(helpParse(value.value)===null?'До трёх разных текстов, каждый до 400 символов. Разделитель — отдельная строка ---.':'Подсказки доступны всей команде, в том числе по уже назначенным клиентам. Пустое поле удаляет варианты этой цели.'):field.value==='campaign_start'?'Новая кампания получит отдельный ID; уже назначенные клиенты сохранят старую версию.':field.value==='campaign_rename'?'История кампании сохранится.':'Изменения применяются к новым назначениям; текущий дневной план не пересчитывается.';
  const host=get('admin-staff');host.replaceChildren();
  const locked=blocked||!!d||s.dirty,m=s.staffManagement;
  const line=text=>{const p=doc.createElement('p');p.textContent=text;host.append(p);return p;};
  const button=(label,fn)=>{const b=doc.createElement('button');b.type='button';b.className='small secondary';b.textContent=label;b.disabled=locked;b.addEventListener('click',fn);host.append(b);return b;};
  button(m?'Обновить список':'Открыть управление сотрудниками',()=>handle(c.act('staff_view')));
  if(!m){line('Сотрудников: '+a.staffCount+' · задач без действующего сотрудника: '+a.orphaned);return;}
  line('Новые сотрудники запускают бота и нажимают «Запросить доступ».');
  line('Заявки: '+m.pending.length);
  const confirm=(msg,fn)=>{if(typeof tg?.showConfirm==='function')tg.showConfirm(msg,ok=>{if(ok)fn();});else if(win.confirm(msg))fn();};
  for(const x of m.pending){line((x.name||'Сотрудник')+' · '+x.id);button('Подключить',()=>confirm('Подключить '+(x.name||x.id)+'?',()=>handle(c.act('staff_access',{target:x.id,operation:'add'}))));}
  line('Действующие сотрудники: '+m.staff.length);
  for(const x of m.staff){
   line((x.name||x.id)+' · '+(x.admin?'Администратор':'Сотрудник')+(x.paused?' · Временно отсутствует':' · В работе'));
   if(x.load)line('Сегодня: '+x.today+' касаний · открыто: '+x.load.open+' · срок наступил: '+x.load.due+' · основание есть: '+x.load.ready);
   if(x.paused||!x.admin)button(x.paused?'Возобновить работу':'Временно приостановить',()=>confirm((x.paused?'Возобновить работу ':'Приостановить работу ')+(x.name||x.id)+'? Назначенные задачи сохранятся.',()=>handle(c.act('staff_availability',{target:x.id,operation:x.paused?'resume':'pause'}))));
   if(!x.admin)button('Отозвать доступ',()=>confirm('Отозвать доступ '+(x.name||x.id)+'? История сохранится.',()=>handle(c.act('staff_access',{target:x.id,operation:'remove'}))));
  }
  line('Задачи для передачи · отключённые и отсутствующие сотрудники');
  if(!m.orphaned.length)line('Нет задач для передачи.');
  for(const x of m.orphaned){
   line((x.name||x.id)+(x.paused?' · на паузе':' · отключён')+' · задач: '+x.count);
   const select=doc.createElement('select');select.disabled=locked;select.setAttribute('aria-label','Новый ответственный');
   for(const person of m.staff.filter(p=>!p.paused&&p.id!==x.id)){const o=doc.createElement('option');o.value=person.id;o.textContent=person.name||person.id;select.append(o);}host.append(select);
   const transfer=button('Передать до 20 задач',()=>confirm('Передать задачи выбранному сотруднику? История и сроки сохранятся.',()=>handle(c.act('staff_transfer',{target:x.id,recipient:select.value}))));transfer.disabled=locked||!select.value;
  }
 }

 function renderEvidence(s,disabled){
  const host=get('evidence-box'),card=s.snapshot?.card,e=card?.evidenceSummary,d=s.policyDraft,admin=card?.canVerifyEvidence===true;
  host.hidden=!admin&&!card?.canUseEvidence&&!card?.evidenceState;
  get('evidence-summary').textContent=e?'Цель: '+e.purpose+' · до '+e.expiresDay.split('-').reverse().join('.')+(card.evidenceState==='expired'?' · срок истёк':''):card?.evidenceState==='revoked'?'Основание отозвано.':'Подтверждённое долговременное основание отсутствует.';
  get('evidence-use').hidden=!card?.canUseEvidence;
  for(const k of ['wa','tg','max','call']){const cb=get('evidence-check-'+k);cb.checked=!!d?.channels?.includes(k);cb.disabled=disabled||!admin;}
  get('evidence-form').hidden=!admin;
  for(const k of ['basis','purpose','evidence','expiresDay','script']){const el=get('evidence-'+k),v=d?.[k]||'';if(el.value!==v)el.value=v;el.disabled=disabled||!admin||s.dirty&&!d;}
  get('evidence-expiresDay').min=s.snapshot?.day||'';
  get('evidence-save').disabled=disabled||!admin||!d?.channels?.length||!d?.basis||!d?.purpose?.trim()||!d?.evidence?.trim()||!d?.expiresDay;
  get('evidence-cancel').disabled=disabled||!d;
  get('evidence-revoke').hidden=!admin||!e;get('evidence-revoke').disabled=disabled||s.dirty;
 }
 function renderDay(s){
  const snap=s.snapshot,w=snap.dayWorkspace,plan=snap.plan||[],list=get('day-plan');
  if(dayKey!==snap.day){dayLimit=10;dayKey=snap.day;}
  // Rebuild only when server snapshot, pagination or action availability changes.
  const blocked=!!(s.busy||s.pending||s.dirty||s.stale);
  if(dayRender?.snapshot===snap&&dayRender.limit===dayLimit&&dayRender.blocked===blocked)return;
  dayRender={snapshot:snap,limit:dayLimit,blocked};
  const extra=snap.capabilities?.extraClients===1&&snap.progress.count>=snap.progress.quota&&!snap.paused;
  get('extra-box').hidden=!extra;get('extra-note').textContent=extra?'Свободно: '+(snap.extra?.available||0)+' · Сверх цели: '+(snap.extra?.aboveGoal||0):'';
  for(const n of [1,5,10])get('extra-'+n).disabled=!extra||!snap.extra?.available||s.busy||!!s.pending||s.dirty||s.stale;
  get('day-date').textContent=snap.day?snap.day.split('-').reverse().join('.')+' · МСК':'';
  get('plan-count').textContent=snap.planCreated?(w?.planDone??plan.filter(r=>r.done).length)+' из '+(w?.planSize??plan.length)+' в списке':'План не сформирован';
  get('day-basis').textContent=(snap.progress.basis==='confirmed'?'Подтверждённые касания'+(snap.progress.legacyActivityRows?' · часть старых отметок не учтена':''):snap.planCreated||snap.progress.legacyActivityRows?'Прежняя методика учёта':'План ещё не сформирован')+(typeof w?.communicationReady==='number'?' · Готово к общению: '+w.communicationReady:'')+(w?.internalOnly?' · Подготовка базы: '+w.internalOnly:'');
  get('day-summary').replaceChildren();get('day-lanes').hidden=snap.mode!=='PILOT'||typeof w?.communicationReady!=='number';get('day-lanes').textContent=typeof w?.communicationReady==='number'?'Готовы к общению: '+w.communicationReady+' · Подготовка данных: '+w.internalOnly:'';
  if(w?.schema===1)for(const [k,label] of [['overdue','Просрочено'],['today','Вернуться сегодня'],['remaining','Предстоит']]){
    const cell=doc.createElement('div'),num=doc.createElement('strong'),caption=doc.createElement('small');num.textContent=String(w.groups[k]);caption.textContent=label;cell.append(num,caption);get('day-summary').append(cell);
  }
  get('day-overflow').textContent=w?.hiddenOffPlan?'Ещё '+w.hiddenOffPlan+' задач вне плана. Показаны первые 100.':'';
  list.replaceChildren();
  let remaining=dayLimit;const total=dayRows(snap).length;
  get('day-more').hidden=total<=dayLimit;get('day-more').disabled=s.busy||!!s.pending||s.dirty||s.stale;get('day-shown').textContent='Показано '+Math.min(dayLimit,total)+' из '+total;
  for(const g of daySections(snap)){if(remaining<=0)break;
    const section=doc.createElement('div'),heading=doc.createElement('h3');
    section.className='day-group';heading.textContent=g.label+' · '+g.rows.length;section.append(heading);
    for(const x of g.rows.slice(0,remaining)){
      const b=doc.createElement('button'),a=doc.createElement('span'),z=doc.createElement('small');
      b.className='plan-row group-'+g.key+(x.done?' done':'')+(g.key==='active'?' current':'');
      a.textContent=(x.done?'✓ ':'')+x.name;
      z.textContent=[x.stage,x.goal,visitLabel(x),x.dueDay?'Срок: '+x.dueDay.split('-').reverse().join('.'):x.due?'Срок указан в карточке':'',!x.inPlan?'Вне плана':'',x.done&&['active','today','overdue'].includes(g.key)?'Касание уже учтено':'',x.paused?'На паузе':''].filter(Boolean).join(' · ');
      b.append(a,z);b.disabled=s.busy||!!s.pending||s.stale||s.dirty||!x.canOpen;b.addEventListener('click',()=>handle(c.act('open',x)));section.append(b);
    }
    list.append(section);remaining-=g.rows.length;
  }
 }
 const catalogStages=[["all","Все этапы"],["due","Пора связаться"],["write","Нужно написать"],["waiting","Ждём ответа"],["replied","Есть ответ"],["interest","Есть интерес"],["feedback","Отзыв"],["referral","Рекомендация"],["objection","Сомнения"],["deferred","Не сейчас"],["result","Результат"],["blocked","Исключён"]];
 function catalogParams(offset=0){return {query:get('client-search').value.trim(),scope:get('catalog-scope').value||'all',stage:get('catalog-stage').value||'all',offset};}
 let catalogTimer=null;
 function renderContactProfile(s,disabled){
  const card=s.snapshot?.card,d=s.contactDraft;
  const panel=get('contact-profile-panel');panel.hidden=!card?.contactProfile;
  get('contact-edit-block').hidden=!s.policyDraft;get('contact-cancel-policy').hidden=!s.policyDraft;get('contact-cancel-policy').disabled=disabled;get('contact-edit').hidden=!card?.canEditContact||!!d;get('contact-edit').disabled=disabled||s.dirty;
  get('contact-edit-fields').hidden=!d||!!d.quick;
  const p=card?.contactProfile;
  get('contact-quick').hidden=!p||!card.canEditContact||!!d;get('contact-preference').value=p?.preferredMessenger||'';get('contact-preference').disabled=disabled||s.dirty||!card?.canEditContact;get('contact-preference-row').hidden=!p||!card?.canEditContact||!!d;
  get('contact-quick-tg').textContent=p?.tg?.startsWith('@')?'Изменить @username':'+ Telegram @username';
  get('contact-quick-tg').disabled=disabled||s.dirty;
  get('contact-quick-max').hidden=!!p?.max;
  get('contact-quick-max').disabled=disabled||s.dirty||!/^\+[1-9]\d{7,14}$/.test(p?.phone||'');
  get('contact-quick-editor').hidden=!d?.quick;
  get('contact-quick-tg-field').hidden=d?.quick!=='tg';
  get('contact-quick-max-info').hidden=d?.quick!=='max';
  get('contact-quick-max-info').textContent=d?.quick==='max'?'MAX: '+d.profile.max+' · тот же номер':'';
  const user=get('contact-quick-username'),value=d?.quick==='tg'?d.profile.tg:'';
  if(user.value!==value)user.value=value;user.disabled=disabled;
  get('contact-quick-save').disabled=disabled||!d?.quick||d.quick==='tg'&&(!quickUsername(value)||quickUsername(value)===p?.tg)||d.quick==='max'&&d.profile.max===p?.max;
  get('contact-quick-cancel').disabled=s.busy||!!s.pending;
  for(const k of Object.keys(contactProfileFields)){
   const el=get('contact-field-'+k),v=d?.profile?.[k]||'';
   if(el.value!==v)el.value=v;el.disabled=disabled;
  }
  get('contact-save').disabled=disabled||!d||!d.profile.fullName.trim()||!d.profile.firstName.trim()||!d.profile.phone.trim()||JSON.stringify(d.profile)===JSON.stringify(card?.contactProfile);
  get('contact-cancel').disabled=s.busy||!!s.pending;
  const summary=get('contact-profile-summary');summary.textContent=p?['wa','tg','max'].map(k=>channels[k]+': '+(p[k]==='-'?'не используется':p[k]|| (k==='wa'?'основной номер':'не уточнён, поиск по номеру'))).join(' · '):'';
  const history=get('contact-profile-history');history.replaceChildren();
  for(const r of card?.profileHistory||[]){const item=doc.createElement('p');item.className='muted';item.textContent=r.at.slice(0,10).split('-').reverse().join('.')+' · сотрудник '+r.actor+' · '+r.fields.map(k=>contactProfileFields[k]||k).join(', ');history.append(item);}
 }
 function cancelCatalogTimer(){if(catalogTimer!==null){clearTimeout(catalogTimer);catalogTimer=null;}}
 function loadCatalog(offset=0){cancelCatalogTimer();return handle(c.act('catalog',catalogParams(offset)));}
 function scheduleCatalog(){
  cancelCatalogTimer();const s=c.read();if(s.view!=='clients'||s.snapshot?.capabilities?.catalog!==1||s.busy||s.pending||s.stale||s.dirty)return;
  const q=catalogParams(),p=s.catalog;if(p&&p.query===q.query&&p.scope===q.scope&&p.stage===q.stage)return;
  catalogTimer=setTimeout(()=>{catalogTimer=null;const current=c.read(),now=catalogParams();if(current.view!=='clients'||current.busy||current.pending||current.stale||current.dirty||current.snapshot?.capabilities?.catalog!==1||JSON.stringify(q)!==JSON.stringify(now))return;loadCatalog();},500);
 }
 function enterClients(focus=false){
  c.navigate('clients');const s=c.read();if(s.view!=='clients')return;
  if(focus){
   get('client-search').focus();
   // PERF-06B: quick search must not block typing on an unrelated empty-query load.
   if(catalogParams().query)scheduleCatalog();
   return;
  }
  if(s.snapshot?.capabilities?.catalog===1&&!s.catalog&&!s.dirty&&!s.stale)loadCatalog();
 }
 function renderClients(s){
  const list=get('client-list');list.replaceChildren();
  const full=s.snapshot?.capabilities?.catalog===1,disabled=s.busy||!!s.pending||s.stale||s.dirty;
  get('catalog-controls').hidden=!full;get('legacy-filters').hidden=full;get('catalog-hint').textContent=full?'Мои и свободные клиенты. Чужие закреплённые контакты недоступны.':'Пока доступен Ваш дневной список.';
  get('catalog-load').disabled=disabled;get('catalog-scope').disabled=get('catalog-stage').disabled=get('client-search').disabled=s.busy||!!s.pending;
  get('catalog-pages').hidden=!full||!s.catalog;get('catalog-counts').replaceChildren();
  if(full){
    const p=s.catalog,params=catalogParams(),changed=!!p&&(params.query!==p.query||params.scope!==p.scope||params.stage!==p.stage);
    const more=s.snapshot?.capabilities?.catalogMore===1;get('catalog-prev').hidden=more;get('catalog-next').textContent=more?'Показать ещё 10':'Далее';get('catalog-prev').disabled=disabled||changed||!p?.hasPrevious;get('catalog-next').disabled=disabled||changed||!p?.hasNext;
    get('catalog-range').textContent=p&&p.total?(more?'Показано '+p.rows.length:(p.offset+1)+'–'+(p.offset+p.rows.length))+' из '+p.total:'0';
    if(p){
      for(const [k,label] of catalogStages.filter(([k])=>k!=='all'&&k!=='due'&&Object.prototype.hasOwnProperty.call(p.counts,k))){
        const b=doc.createElement('button');b.className='small stage-chip stage-'+k;b.textContent=label+' · '+p.counts[k];b.disabled=disabled||changed;b.setAttribute('aria-pressed',String(p.stage===k));b.addEventListener('click',()=>{get('catalog-stage').value=k;loadCatalog();});get('catalog-counts').append(b);
      }
      for(const x of p.rows){
        const b=doc.createElement('button'),name=doc.createElement('span'),stage=doc.createElement('small');
        b.className='plan-row catalog-row stage-'+x.stageKey;name.textContent=x.name;
        stage.textContent=[x.stage,visitLabel(x),x.scope==='available'?'Свободный контакт':'Мой контакт',x.dueDay?'Срок: '+x.dueDay:'',x.paused?'На паузе':'',x.canTake?'Взять в работу':''].filter(Boolean).join(' · ');
        b.append(name,stage);b.disabled=disabled||changed||(!x.canOpen&&!x.canTake);
        if(x.canOpen)b.addEventListener('click',()=>handle(c.act('open',x)));
        else if(x.canTake)b.addEventListener('click',()=>{const take=()=>{const current=c.read(),q=catalogParams();if(current.view==='clients'&&current.catalog===p&&q.query===p.query&&q.scope===p.scope&&q.stage===p.stage)handle(c.act('take',x));};if(typeof tg?.showConfirm==='function'){try{tg.showConfirm('Взять в работу: '+x.name+'?',ok=>{if(ok&&!b.disabled)take();});return;}catch(_){}}if(typeof win.confirm==='function'&&win.confirm('Взять в работу: '+x.name+'?')&&!b.disabled)take();});
        list.append(b);
      }
    }
    get('client-empty').textContent=p?.reset&&!changed?'База обновилась. Показаны первые 10 актуальных клиентов.':changed?'Поиск обновится автоматически. Если нужно, нажмите «Показать».':!p?'Введите имя или номер для поиска либо нажмите «Показать», чтобы открыть список.':p.total?'':'Нет подходящих клиентов.';
    return;
  }
  const matches=visibleClients(s.snapshot?.plan,query,filter);
  for(const x of matches){
    const b=doc.createElement('button'),name=doc.createElement('span'),stage=doc.createElement('small');
    b.className='plan-row'+(x.done?' done':'');name.textContent=x.name;stage.textContent=(x.done?'Выполнено · ':'')+x.stage;
    b.append(name,stage);b.disabled=s.busy||!!s.pending||s.stale||s.dirty||!x.canOpen;
    b.addEventListener('click',()=>handle(c.act('open',x)));list.append(b);
  }
  for(const k of ['all','open','done']){const b=get('filter-'+k);b.className='small'+(filter===k?' on':'');b.setAttribute('aria-pressed',String(filter===k));}
  get('client-empty').textContent=matches.length?'':s.snapshot?.plan?.length?'Нет совпадений. Измените поиск или фильтр.':'Сформируйте план в разделе «Сегодня».';
 }

 function renderPeriodReport(s){
  const enabled=s.snapshot?.capabilities?.reports===1,team=s.snapshot?.capabilities?.teamReports===1;
  get('period-controls').hidden=!enabled;get('legacy-report').hidden=enabled;
  get('report-title').textContent=enabled?'Аналитика':'Мой отчёт';
  get('report-team-option').hidden=!team;if(!team)get('report-scope').value='mine';
  const blocked=s.busy||!!s.pending||s.stale||s.dirty;
  const advanced=s.snapshot?.capabilities?.reportFilters===1;
  get('report-custom-option').hidden=!advanced;if(!advanced&&get('report-period').value==='custom')get('report-period').value='today';
  get('report-custom').hidden=!advanced||get('report-period').value!=='custom';
  get('report-advanced').hidden=!advanced;get('report-employee-wrap').hidden=!team||get('report-scope').value!=='team';
  if(get('report-scope').value!=='team')get('report-employee').value='';
  if(advanced){
   const o=s.snapshot.reportOptions||{},sync=(id,rows,label)=>{const select=get(id),before=select.value||'';select.replaceChildren();const all=doc.createElement('option');all.value='';all.textContent=label;select.append(all);for(const r of rows){const opt=doc.createElement('option');opt.value=r.key;opt.textContent=r.label;select.append(opt);}select.value=rows.some(r=>r.key===before)?before:'';};
   sync('report-campaign',o.campaigns||[],'Все кампании');sync('report-employee',(o.employees||[]).map(id=>({key:id,label:o.employeeLabels?.[id]||'Сотрудник '+id})),'Все сотрудники');
   get('report-campaign-note').textContent=o.omittedCampaigns?'Доступны 100 последних кампаний; не показано '+o.omittedCampaigns+'.':'';
   for(const k of ['report-from','report-to']){const el=get(k);el.max=s.snapshot.day;if(!el.dataset.initialized){el.value=s.snapshot.day;el.dataset.initialized='yes';}}
  }
  for(const k of ['report-scope','report-period','report-from','report-to','report-channel','report-campaign','report-employee'])get(k).disabled=blocked||!enabled;
  const q=reportFields(readReportFields(),s.snapshot),p=s.periodReport,match=reportMatches(p,q);
  get('report-load').disabled=blocked||!enabled||!q;
  get('report-export').hidden=s.snapshot?.capabilities?.reportExport!==1;get('report-export').disabled=blocked||!match;
  if(!match||blocked||s.view!=='report'){get('report-export-text').hidden=true;get('report-export-text').value='';}
  get('period-result').hidden=!enabled||!match;
  get('period-hint').textContent=s.dirty?'Сначала завершите или отмените черновик.':s.busy?'Загрузка отчёта…':!q&&enabled?'Укажите корректные даты (не более 90 дней, не позднее сегодня по МСК).':match?'':'Выберите период и нажмите «Показать».';
  if(!match){for(const k of ['dashboard-kpis','dashboard-trend','dashboard-signals','dashboard-reasons','dashboard-needs','insight-compare','period-metrics','period-trend','period-members','period-follow','funnel-stages','funnel-cohorts','funnel-campaigns','insight-channels','insight-scripts','insight-feedback','insight-reasons','insight-needs','insight-first-channels','insight-first-scripts'])get(k).replaceChildren();get('period-meta').textContent='';get('period-quality').textContent='';return;}
  const pct=v=>typeof v==='number'?Math.round(v*100)+'%':'—';
  const plan=v=>v===null?'Неприменимо к фильтру':v?.knownPersonDays?String(v.achieved)+' / '+v.quota+' · '+pct(v.rate):'План не сформирован / нет данных';
  const add=(parent,label,value)=>{const r=doc.createElement('div'),l=doc.createElement('span'),v=doc.createElement('strong');r.className='metric';l.textContent=label;v.textContent=String(value);r.append(l,v);parent.append(r);};
  const v=p.summary;renderDashboard(p);renderKpiReport(p);
  get('period-meta').textContent=p.period.from+' — '+p.period.to+' · МСК · '+p.asOf.replace('T',' ').slice(0,16)+' UTC'+(p.filters?.channel?' · Канал: '+(channels[p.filters.channel]||'Не указан'):'')+(p.filters?.campaignKey?' · '+p.filters.campaignKey:'')+(p.filters?.employee?' · Сотрудник '+p.filters.employee:'');
  get('period-quality').textContent='Уникальные клиенты за период; дни и сотрудники не суммируются. Отметки ручные. Подтверждённое бронирование и посещение не измеряются. Старых строк вне подтверждённого учёта: '+(v.quality.legacyActivityRows??'нет раздельной истории')+'. Канал неизвестен: '+(v.quality.unknownChannelInteractions??'нет данных')+'. Процент плана отсутствует при неполном или смешанном учёте. '+(v.plan?'Известных планов: '+v.plan.knownPersonDays+'; неизвестных: '+(v.plan.unknownPersonDays??'—')+'; касаний вне сопоставимых планов: '+(v.plan.unmatchedConfirmedPersonDays??'—')+'.':'План не применим к фильтру.')+' Подсказки не доказывают, какой текст был отправлен.';
  const metrics=get('period-metrics');metrics.replaceChildren();add(metrics,'Зачтено по известным планам',plan(v.plan));
  for(const [k,label] of [['interactions','Взаимодействия'],['attempts','Попытки'],['messagesSent','Отмеченные отправки'],['confirmedClients','Клиенты с касанием'],['repliedClients','Клиенты с ответом'],['interestClients','Есть интерес'],['feedbackClients','Получен отзыв'],['bookingReportedClients','Запись отмечена'],['missedCallAttempts','Не дозвонились']])add(metrics,label,v[k]);
  const trend=get('period-trend');trend.replaceChildren();for(const d of p.trend)add(trend,d.day+' · клиентов '+d.confirmedClients,plan(d.plan));
  renderFunnel(p);renderInsights(p);
  const f=p.followup,follow=get('period-follow');follow.replaceChildren();get('followup-filter-note').textContent=f?'':'Для фильтра по каналу сроки не рассчитываются.';if(f){
  add(follow,'Открытые задачи сейчас',f.backlog.open);add(follow,'Просрочено сейчас',f.backlog.overdue);add(follow,'Первоначальный срок просрочен',f.backlog.originalPromiseOverdue);add(follow,'В срок / завершено',f.cohort.onTime+' / '+f.cohort.completed);add(follow,'Своевременность',pct(f.cohort.rate));add(follow,'Переносы / ревизии за период',f.reschedules);}
  const members=get('period-members');members.replaceChildren();get('period-members-wrap').hidden=p.scope!=='team';
  for(const m of p.members){
   const details=doc.createElement('details'),head=doc.createElement('summary');head.textContent=(m.name||'Сотрудник '+m.actor)+' · '+plan(m.summary.plan);details.append(head);
   const v=m.summary;
   for(const [k,label] of [['interactions','Взаимодействия'],['attempts','Попытки'],['messagesSent','Отмеченные отправки'],['confirmedClients','Клиенты с касанием'],['repliedClients','Клиенты с ответом'],['interestClients','Есть интерес'],['feedbackClients','Получен отзыв'],['bookingReportedClients','Запись отмечена'],['missedCallAttempts','Не дозвонились']])add(details,label,v[k]);
   add(details,'Старых строк вне подтверждённого учёта',v.quality.legacyActivityRows);members.append(details);
  }
 }

 function renderKpiReport(p){
  const k=p.kpi,available=k?.schema===1&&Array.isArray(k.rows);get('kpi-report').hidden=!available;get('dashboard-kpis').hidden=available;get('kpi-research').hidden=!available;if(!available)return;
  const host=get('kpi-rows');host.replaceChildren();
  for(const x of k.rows){const tr=doc.createElement('tr'),label=doc.createElement('th');label.scope='row';label.textContent=KPI_LABELS[x.metric]||x.metric;
   if(x.delta!==null&&typeof x.delta==='number'){const d=doc.createElement('small');d.textContent=(x.delta>0?'+':'')+x.delta+' к пред.';label.append(d);}
   tr.append(label);
   for(const v of [x.plan??'—',x.fact===null?'Нет данных':String(x.fact)+(x.partial?'*':''),x.rate===null?'—':Math.round(x.rate*100)+'%']){const td=doc.createElement('td');td.textContent=String(v);tr.append(td);}
   host.append(tr);
  }
  get('kpi-explanation').textContent=(k.teamTargets?'Цели команды на дату конца периода. План просрочек — допустимый максимум. ':'План KPI доступен для команды без фильтров за день, 7 или 30 дней (в том числе произвольный период такой длины). ')+'Первичные — первые зафиксированные подтверждённые касания; повторные — после них. * Неполные данные или текущий срез задач. '+(k.unclassified?'Не удалось классифицировать касаний: '+k.unclassified+'. ':'')+'Оплата и возвращение пока не подтверждаются. «—» — цель или сравнение недоступны.';
  const tags={new:'Новый',queued:'В очереди',claimed:'В работе',ready:'Готов к общению',waiting:'Ожидание',closed:'Закрыт',invalid:'Неверный контакт',optout:'Не беспокоить'};
  const statuses=get('kpi-statuses');statuses.replaceChildren();
  for(const [key,n] of Object.entries(k.research?.statuses||{})){const e=doc.createElement('p');e.className='metric';e.textContent=(tags[key]||key)+': '+n;statuses.append(e);}
  if(!statuses.children.length){const e=doc.createElement('p');e.textContent='Нет данных';statuses.append(e);}
 }
 function renderDashboard(p){
  const m=dashboardModel(p),pct=v=>typeof v==='number'?Math.round(v*100)+'%':'—',kpis=get('dashboard-kpis');kpis.replaceChildren();
  for(const [label,value,delta] of m.cards){
    const tile=doc.createElement('div'),l=doc.createElement('small'),n=doc.createElement('strong'),d=doc.createElement('small');
    tile.className='dashboard-kpi';l.textContent=label;n.textContent=String(value);d.className='dashboard-delta';d.textContent=delta===null?'':(delta>0?'+':'')+delta+' к пред. периоду';tile.append(l,n,d);kpis.append(tile);
  }
  get('dashboard-comparison').textContent=m.comparison?'Предыдущий период: '+m.comparison.period.from+' — '+m.comparison.period.to+(m.comparison.partialToday?' · Сегодня ещё не завершено. Разница — предварительная.':'')+' Сравниваются только зафиксированные данные; это не оценка качества работы.':'Сравнение недоступно.';
  get('dashboard-plan').textContent=m.plan?.knownPersonDays?'Зачтено по известным планам: '+m.plan.achieved+' / '+m.plan.quota+' · '+pct(m.plan.rate):'План: нет сопоставимых данных для этого фильтра.';
  get('dashboard-cohort').textContent=m.cohort?'Завершённое окно 7 дней · N='+m.cohort.entered+' · ответы '+m.cohort.replied+'/'+m.cohort.entered+' ('+pct(m.cohort.replyRate)+') · записи отмечены '+m.cohort.bookings+'/'+m.cohort.entered+' ('+pct(m.cohort.bookingRate)+')':'Нет завершённых 7-дневных когорт в выбранном периоде. Конверсия пока не определена.';
  const trend=get('dashboard-trend');trend.replaceChildren();const max=Math.max(1,...m.trend.map(d=>d.confirmedClients));
  for(const d of m.trend){const row=doc.createElement('div'),label=doc.createElement('span'),bar=doc.createElement('progress'),n=doc.createElement('strong');row.className='dashboard-bar';label.textContent=d.day.slice(5);bar.max=max;bar.value=d.confirmedClients;bar.setAttribute('aria-label',d.day+' · клиенты с касанием');n.textContent=String(d.confirmedClients);row.append(label,bar,n);trend.append(row);}
  const signals=get('dashboard-signals');signals.replaceChildren();for(const x of m.signals){const row=doc.createElement('p');row.className='dashboard-signal '+x.kind;row.textContent=x.text;signals.append(row);}
  get('dashboard-no-signals').hidden=m.signals.length>0;
  for(const [id,rows,t] of [['dashboard-reasons',m.reasons,p.insights?.reasons],['dashboard-needs',m.needs,p.insights?.needs]]){
    const el=get(id);el.replaceChildren();if(!rows.length){const l=doc.createElement('p');l.textContent='Нет отмеченных данных.';el.append(l);}
    for(const x of rows){const row=doc.createElement('div'),label=doc.createElement('span'),bar=doc.createElement('progress'),n=doc.createElement('strong');row.className='dashboard-tag';label.textContent=x.label;const den=x.denominator??t.knownClients;bar.max=Math.max(1,den);bar.value=x.clients;bar.setAttribute('aria-label',x.label);n.textContent=x.clients+' / '+den;row.append(label,bar,n);el.append(row);}
  }
 }

 function renderFunnel(p){
  const f=p?.funnel,h=f?.schema===1?f.horizons?.[get('funnel-horizon').value]:null;
  get('funnel-section').hidden=!h;if(!h)return;
  const basis=get('funnel-mature').checked===true?'mature':'observed',v=h[basis];
  const pct=n=>typeof n==='number'?Math.round(n*100)+'%':'—';
  const add=(parent,label,value)=>{const r=doc.createElement('div'),l=doc.createElement('span'),x=doc.createElement('strong');r.className='metric';l.textContent=label;x.textContent=String(value);r.append(l,x);parent.append(r);};
  get('funnel-coverage').textContent='Первое зафиксированное подтверждённое касание · '+(p.scope==='mine'?'личная история':'история команды')+'. Единица: клиент × кампания. Завершили окно: '+h.mature.entered+'; ещё наблюдаем: '+h.stillObserving+'. Исключено из-за прежних неоднозначных отметок: '+f.quality.priorLegacyExcluded+'.';
  const stages=get('funnel-stages');stages.replaceChildren();add(stages,'Вошли в когорту',v.entered);
  for(const [k,label] of [['replied','Получен ответ'],['interest','После ответа — интерес'],['booked','После интереса — запись']]){
   const r=doc.createElement('div'),bar=doc.createElement('progress'),l=doc.createElement('span');r.className='metric';l.textContent=label+' · '+v[k]+' / '+v.entered+' · '+pct(v.rates[k]);
   bar.max=Math.max(1,v.entered);bar.value=v[k];bar.setAttribute('aria-label',label);r.append(l,bar);stages.append(r);
  }
  add(stages,'Ответ → интерес',v.interest+' / '+v.replied+' · '+pct(v.transitions.replyToInterest));
  add(stages,'Интерес → запись',v.booked+' / '+v.interest+' · '+pct(v.transitions.interestToBooking));
  add(stages,'Все отмеченные записи',v.allBookings+' / '+v.entered+' · '+pct(v.rates.allBookings));
  add(stages,'Запись без ранее отмеченного интереса',v.withoutInterest);add(stages,'Запись без полной последовательности',v.withoutOrderedPath);
  add(stages,'Исключены после входа (остаются в знаменателе)',v.excludedAfterEntry);
  const cohorts=get('funnel-cohorts');cohorts.replaceChildren();for(const d of h.byDay){const a=d[basis];if(!a.entered)continue;add(cohorts,d.day+' · N='+a.entered,'Ответы '+a.replied+' · записи '+a.allBookings+' ('+pct(a.rates.allBookings)+')');}
  const campaigns=get('funnel-campaigns');campaigns.replaceChildren();for(const c of h.campaigns){const a=c[basis];if(!a.entered)continue;const detail=doc.createElement('details'),head=doc.createElement('summary');head.textContent=c.label+' · '+c.key+' · N='+a.entered;detail.append(head);for(const [k,label] of [['replied','Ответы'],['interest','Интерес после ответа'],['booked','Записи после интереса'],['allBookings','Все записи']])add(detail,label,a[k]+' / '+a.entered+' · '+pct(a.rates[k]));campaigns.append(detail);}
  get('funnel-campaign-note').textContent=h.omittedCampaigns?'Показано до 10 кампаний по числу входов; не показано: '+h.omittedCampaigns+'. Общий итог включает все.':'';
 }


 function renderInsights(p){
  const v=p?.insights,h=p?.funnel?.horizons?.[get('funnel-horizon').value],basis=get('funnel-mature').checked===true?'mature':'observed';
  get('insight-section').hidden=v?.schema!==1;get('reason-drilldown').hidden=v?.schema!==1;get('need-drilldown').hidden=v?.schema!==1;if(v?.schema!==1)return;
  const pct=n=>typeof n==='number'?Math.round(n*100)+'%':'—',channel=k=>channels[k]||(k==='unknown'?'Не указан':k);
  const phase=k=>({first:'Первое касание',reply:'Ответ',follow:'Повторное касание',referral:'Рекомендации',clarify:'Уточнение',unknown:'Неизвестно'})[k]||k;
  const add=(parent,label,value)=>{const r=doc.createElement('div'),l=doc.createElement('span'),x=doc.createElement('strong');r.className='metric';l.textContent=label;x.textContent=String(value);r.append(l,x);parent.append(r);};
  function group(parent,label,a){
    const detail=doc.createElement('details'),head=doc.createElement('summary');head.textContent=label+' · '+a.confirmed+' с касанием';detail.append(head);
    for(const [k,l] of [['interactions','Взаимодействия'],['attempts','Попытки'],['sent','Отмеченные отправки'],['missed','Не дозвонились'],['dialogue','Разговоры (клиенты)'],['confirmed','Клиенты с касанием'],['replies','Клиенты с ответом'],['interest','Есть интерес'],['bookings','Записи отмечены']])add(detail,l,a[k]);
    parent.append(detail);
  }
  const ch=get('insight-channels');ch.replaceChildren();for(const a of v.channels)group(ch,channel(a.channel),a);
  const prev=p.comparison,cmp=get('insight-compare');cmp.replaceChildren();
  if(prev){
    const channelRows=v.channels.filter(a=>a.confirmed||a.replies||prev.channels?.some(b=>b.channel===a.channel&&(b.confirmed||b.replies)));
    for(const a of channelRows){const b=prev.channels?.find(x=>x.channel===a.channel);add(cmp,channel(a.channel)+' · касания / ответы',b?b.confirmed+' / '+b.replies+' → '+a.confirmed+' / '+a.replies:'Нет сравнимых данных');}
    for(const a of v.scripts.filter(x=>x.confirmed||x.replies)){const b=prev.scripts?.find(x=>x.version===a.version&&x.phase===a.phase);add(cmp,'V'+a.version+' · '+phase(a.phase),b?b.confirmed+' / '+b.replies+' → '+a.confirmed+' / '+a.replies:'Нет совпадающей версии в предыдущей выборке');}
  }
  get('insight-compare-note').textContent='Предыдущий → выбранный период. Уникальные клиенты с касанием / ответом. Это объём активности, не конверсия. Сценарии сравниваются только при совпадении версии настроек и этапа. '+(prev?.omittedScriptGroups?'Предыдущих групп за пределами выборки: '+prev.omittedScriptGroups+'.':'');
  get('insight-channel-note').textContent=(p.filters?.channel?'Активность по выбранному фактическому каналу. Конверсия — по каналу входа в когорту. ':'')+'Всего уникальных клиентов с касанием: '+v.total.confirmed+'. Не указан канал в '+v.quality.unknownChannelInteractions+' взаимодействиях. Клиенты могут встречаться в нескольких каналах.';
  const scripts=get('insight-scripts');scripts.replaceChildren();for(const a of v.scripts)group(scripts,'Настройки V'+a.version+' · '+phase(a.phase),a);
  get('insight-script-note').textContent=(v.omittedScriptGroups?'Не показано групп: '+v.omittedScriptGroups+'. ':'')+'Версия настроек и этап карточки, а не подтверждённый текст отправленного сообщения.';
  const first=(id,rows,label)=>{const parent=get(id);parent.replaceChildren();for(const a of rows||[]){const x=a[basis];if(!x.entered)continue;const detail=doc.createElement('details'),head=doc.createElement('summary');head.textContent=label(a)+' · N='+x.entered;detail.append(head);
    add(detail,'Ответили',x.replied+' / '+x.entered+' · '+pct(x.rates.replied));add(detail,'Запись отмечена',x.allBookings+' / '+x.entered+' · '+pct(x.rates.allBookings));parent.append(detail);}};
  first('insight-first-channels',h?.firstChannels,a=>channel(a.channel));first('insight-first-scripts',h?.firstScripts,a=>'Настройки V'+(a.version??'—')+' · '+phase(a.phase));
  get('insight-cohort-note').textContent='Окно '+(h?.days??get('funnel-horizon').value)+' дней · '+(basis==='mature'?'завершившие окно':'все наблюдаемые')+'. Привязка к первому касанию, не доказательство эффективности.'+(h?.omittedFirstScripts?' Не показано групп сценариев: '+h.omittedFirstScripts+'.':'');
  const feedback=get('insight-feedback');feedback.replaceChildren();
  for(const [k,l] of [['feedbackClients','Получен отзыв'],['referralClients','Рекомендация'],['objectionClients','Сомнения'],['notNowClients','Не сейчас'],['optoutClients','Не беспокоить'],['invalidClients','Неверный контакт'],['missedCallAttempts','Не дозвонились (попытки)']])add(feedback,l,v.feedback[k]);
  function taxonomy(id,note,t){const parent=get(id);parent.replaceChildren();get(note).textContent='Из '+t.eligibleClients+' клиентов отмечено: '+t.knownClients+'; не указано: '+t.unknownClients+'. Покрытие '+pct(t.coverage)+'. Можно отметить несколько вариантов.';
    const groups={direction:'Направления',time:'Предпочтительное время',format:'Форматы занятий',need:'Другие потребности'};
    const values=Object.values(t.byCode),grouped=values.some(a=>a.group);
    if(grouped){for(const [g,label] of Object.entries(groups)){const rows=values.filter(a=>(a.group||'need')===g);if(!rows.length)continue;const h=doc.createElement('h3');h.textContent=label;parent.append(h);for(const a of rows)add(parent,a.label,a.clients+' / '+(a.denominator??t.knownClients)+' · '+pct(a.rate));}}
    else for(const a of values)add(parent,a.label,a.clients+' / '+(a.denominator??t.knownClients)+' · '+pct(a.rate)+(a.version===2?' (расширенный учёт)':''));}
  taxonomy('insight-reasons','insight-reason-note',v.reasons);taxonomy('insight-needs','insight-need-note',v.needs);
 }

 let financeRendered=null,financeEditing=false;
 function financeAmount(n){return n===null?'Нет данных':(n/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽';}
 function renderFinance(s){
  const enabled=s.snapshot?.capabilities?.finance===1,day=s.snapshot?.day||'',p=enabled?s.finance:null,blocked=s.busy||!!s.pending||s.stale||s.dirty;
  get('finance-close').hidden=!enabled;get('finance-analytics').hidden=!enabled;if(s.view!=='home')get('finance-close').open=false;if(s.view!=='report')get('finance-analytics').open=false;
  for(const id of ['finance-date','finance-month','finance-load','finance-month-load'])get(id).disabled=blocked||!enabled;
  get('finance-date').max=day;get('finance-month').max=day.slice(0,7);
  if(!get('finance-date').value)get('finance-date').value=day;
  if(!get('finance-month').value)get('finance-month').value=day.slice(0,7);
  const matches=!!p&&p.day===get('finance-date').value&&s.view==='home',monthMatches=!!p&&p.month===get('finance-month').value&&s.view==='report';
  if(!matches||financeRendered!==p){financeRendered=matches?p:null;financeEditing=matches&&!p.report;for(const k of ['cash','cashless','revenue'])get('finance-'+k).value=matches&&p.report?String(p.report[k]/100):'';get('finance-comment').value=matches?p.report?.comment||'':'';}
  get('finance-form').hidden=!matches||!financeEditing;get('finance-saved').hidden=!matches||!p.report;
  get('finance-edit').hidden=!matches||!p.report||financeEditing;get('finance-edit').disabled=blocked||s.snapshot?.workMaintenance;
  get('finance-save').disabled=blocked||!matches||!financeEditing||s.snapshot?.workMaintenance;
  for(const k of ['cash','cashless','revenue','comment'])get('finance-'+k).disabled=blocked||s.snapshot?.workMaintenance;
  get('finance-save').textContent=matches&&p.report?'Подтвердить исправление':'Подтвердить закрытие смены';
  get('finance-message').value=matches?p.message||'':'';
  get('finance-state').textContent=matches?'Сохранено · версия '+p.historyCount+' · Telegram не подключён':'';
  get('finance-copy').disabled=blocked||!matches||!p.report;
  const h=get('finance-history');h.replaceChildren();
  if(matches)for(const r of p.history){const el=doc.createElement('p');el.textContent='Версия '+r.revision+' · '+r.at.slice(0,16).replace('T',' ')+' UTC · '+financeAmount(r.revenue)+' · нал '+financeAmount(r.cash)+' · безнал '+financeAmount(r.cashless)+(r.comment?' · '+r.comment:'');h.append(el);}
  get('finance-history-count').textContent=matches?'История · '+p.historyCount:'История';
  get('finance-history-box').hidden=!matches||!p.report;
  get('finance-total').textContent=monthMatches?financeAmount(p.total)+' · по '+p.reportedDays+' из '+p.calendarDays+' дней':'Нет данных';
  const list=get('finance-days');list.replaceChildren();if(monthMatches)for(const r of p.rows){const el=doc.createElement('p');el.textContent=r.day+' · '+financeAmount(r.revenue);list.append(el);}
  if(!enabled){get('finance-date').value='';get('finance-month').value='';get('finance-close').open=false;get('finance-analytics').open=false;}
 }
 function readReportFields(){
  const period=get('report-period').value,scope=get('report-scope').value;
  return {scope,period,...(period==='custom'?{from:get('report-from').value,to:get('report-to').value}:{}),campaignKey:get('report-campaign').value||'',channel:get('report-channel').value||'',employee:scope==='team'?get('report-employee').value||'':''};
 }
 function loadReport(){const s=c.read();if(!get('report-period').dataset.kpiDefault&&s.snapshot?.admin?.kpiGoals&&s.snapshot?.capabilities?.teamReports===1){get('report-period').dataset.kpiDefault='yes';get('report-period').value='today';get('report-scope').value='team';}return handle(c.act('report',readReportFields()));}

 async function handle(p){
  if(!p)return;const operation=c.read().pending?.action,priorId=c.read().snapshot?.card?.id;notice((actionLabels[operation]||'Выполняем')+'…','busy',true);const r=await p;if(!r){notice('');return;}
  if(r.ok){
   if(r.snapshot)lastSynced=Date.now();const receipt=r.receipt;
   if(r.reportExport){const x=r.reportExport;get('report-export-text').value=x.csv;get('report-export-text').hidden=false;try{const url=win.URL.createObjectURL(new win.Blob(['\uFEFF',x.csv],{type:'text/csv;charset=utf-8'}));const a=doc.createElement('a');a.href=url;a.download=x.filename;a.click();setTimeout(()=>win.URL.revokeObjectURL(url),1000);}catch(_){}notice('CSV подготовлен. Если файл не скачался, скопируйте текст.','good',true);return;}
   if(r.permissionSearch||r.permission&&operation==='evidence_view'){notice('Данные основания загружены','good',true);return;}
   if(r.permission){notice('Основание сохранено. Обновляем данные CRM.','good',true);await handle(c.act('home'));if(r.returnAdmin)c.navigate('admin');return;}
   if(r.scriptMatrix){if(r.createdDraft){get('script-matrix-name').value='';get('script-matrix-goal').value='';notice('Черновик создан. Откройте таблицу и заполните тексты.','good',true);return;}notice(r.publication?r.replayed?'Публикация ранее подтверждена':r.publication.action==='archive'?'Кампания остановлена':'Кампания опубликована':r.scriptPreview?'Проверьте тексты и подтвердите':'Кампании загружены','good',true);return;}
   if(r.staffManagement){notice(operation==='staff_view'?'Список сотрудников обновлён':'Изменения сохранены','good',true);return;}
   if(r.finance){notice(r.financeSaved?'Отчёт смены сохранён. Telegram не подключён.':'Данные смены загружены','good',true);return;}
   if(r.report){notice('Аналитика обновлена','good',true);return;}
   if(r.catalog&&!r.catalog.reset){notice('Список обновлён · показано '+(c.read().catalog?.rows.length||0),'good',true);return;}
   if(operation==='history'){notice('История загружена','good',true);return;}
   if(receipt?.action==='kpi_goal_set'){notice('Цель KPI сохранена','good',true);return;}
   if(receipt?.action==='admin_config'){notice('Настройки сохранены · версия '+r.snapshot.admin.version,'good',true);return;}
   if(receipt?.action==='contact_edit'){notice('Карточка сохранена','good',true);return;}
   if(receipt?.action==='note'){notice('Заметка сохранена','good',true);return;}
   if(['script_fact','script_fact_undo'].includes(receipt?.action)){notice(receipt.action==='script_fact'?'Факт сохранён':'Факт отменён','good',true);return;}
   if(receipt?.action==='grant_permission'||receipt?.action==='evidence_use'||receipt?.action==='revoke_permission'){notice(receipt.action==='revoke_permission'?'Основание отозвано':'Основание подтверждено. Можно открыть разрешённый канал.','good',true);return;}
   if(receipt?.action==='extra'){notice('Дополнительные клиенты добавлены. Дневная цель не изменена.','good',true);return;}
   if(r.catalog?.reset){notice('Список обновился. Начните с первой десятки.','good',true);return;}
   if(receipt?.action==='schedule'&&r.savedSchedule){notice((r.replayed?'Сохранение ранее подтверждено':'Задача сохранена')+' · '+r.savedSchedule.dueDay+' · '+followGoals[r.savedSchedule.goal],'good',true);}
   else if(receipt&& !['next','plan','resume','schedule','take'].includes(receipt.action)){
    if(!r.replayed&&!['skip','optout','invalid'].includes(receipt.action)&&r.snapshot.progress.basis==='confirmed')effect(d=>d.confirmed({confirmed:true,eventId:receipt.id,before:receipt.before,after:receipt.after,quota:receipt.quota,outcomes:receipt.outcomes,undo:receipt.action==='undo'}));
    notice(r.replayed?'Сохранение ранее подтверждено':receipt.action==='optout'?'Клиент исключён из общения':receipt.action==='invalid'?'Неверный номер отмечен':receipt.action==='undo'?'Отметка отменена':receipt.action==='skip'?'Отложено до завтра':receipt.action==='sent'?'Отправка отмечена'+(receipt.channel?' · '+channels[receipt.channel]:''):'Итог общения сохранён'+(r.snapshot.card?(r.snapshot.card.id===r.previousCardId?' · текущая карточка':' · следующий клиент: '+r.snapshot.card.name):' · нет следующего клиента'),'good',true);
   }else notice(receipt?.action==='take'?'Клиент взят в работу':receipt?.action==='resume'?'Диалог открыт':receipt?.action==='plan'?'План сформирован':operation==='open'||operation==='next'?(r.snapshot.card?'Карточка открыта':'Нет доступных клиентов'):operation==='home'?'Данные обновлены':r.snapshot.card?'Готово':'Данные обновлены','good',!!receipt&&['take','resume','plan'].includes(receipt.action)||['open','next','home'].includes(operation));
   if(!autoPrefs.showNext&&['sent','outcome'].includes(receipt?.action)&&priorId&&c.read().view==='card'&&c.read().snapshot?.card?.id!==priorId)c.navigate('home');
  }else{
   const reasons={DUPLICATE_CONTACT:'Этот номер или адрес уже есть у другого клиента. Проверьте данные.',CONFIG_STALE:'Справочник изменился. Черновик сохранён. Проверьте варианты и подтвердите снова.',VERSION:'Версии интерфейса и GAS различаются. Откройте CRM после согласованного обновления; перед повторной отметкой проверьте историю.',FORBIDDEN:'Недостаточно прав для этого действия.',AUTH:'Вход истёк или аккаунт не подключён к CRM. Если Вы новый сотрудник, обратитесь к администратору для подключения Вашего Telegram-аккаунта. Иначе откройте CRM заново и проверьте журнал перед повторной отметкой.',CAPACITY:'Журнал заполнен. Запись не выполнена; обратитесь к администратору.',BUSY:'Сервер занят. Повторите безопасно.',STALE:'Данные изменились. Обновите их; текущие изменения не сохранены.',CONFLICT:'Запрос конфликтует с предыдущим. Обновите карточку.',DISABLED:r.maintenance?'CRM на обслуживании. Запись остановлена. Обновите данные после завершения.':'API недоступен для этого действия.',REQUEST:'Запрос отклонён.',SERVER:'Сохранение не подтверждено. Повторите безопасно.',UNKNOWN:'Ответ потерян. Повторите безопасно.'};
   notice(reasons[r.code]||'Действие не подтверждено.','bad',true);
  }
 }
 items.forEach(([k,label])=>{const b=doc.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>{c.select(k);effect(d=>d.selection());});buttons.push(b);get(extraOutcomeKeys.includes(k)?'extra-choices':'choices').append(b);});
 let tagSignature=null;
 function rebuildTags(s){
   const model=tagModel(s.snapshot),rows=model.rows.slice();
   for(const kind of ['reasons','needs'])for(const code of s.draft[kind])if(!rows.some(x=>x.kind===kind&&x.code===code))rows.push({kind,code,label:'Недоступно: '+code+' · снять отметку',group:'unavailable'});
   get('unavailable-tags').hidden=!rows.some(x=>x.group==='unavailable');
   const signature=JSON.stringify(rows);if(signature===tagSignature)return;tagSignature=signature;
   const targets={direction:'tag-list-needs',format:'tag-list-needs-format',time:'tag-list-needs-detail',need:'tag-list-needs-other',reason:'tag-list-reasons',unavailable:'tag-list-unavailable'};
   for(const id of Object.values(targets))get(id).replaceChildren();tagButtons.length=0;
   for(const x of rows){const b=doc.createElement('button');b.type='button';b.textContent=x.label;b.addEventListener('click',()=>c.tag(x.kind,x.code));tagButtons.push([x.kind,x.code,b]);get(targets[x.group]).append(b);}
 }
 get('report-scope').value='mine';get('report-period').value='month';for(const k of ['report-campaign','report-channel','report-employee'])get(k).value='';
 c=createController(send,id,render,()=>scriptUseToken);
 function loadFinanceDay(){return handle(c.act('finance_read',{day:get('finance-date').value}));}
 function loadFinanceMonth(){return handle(c.act('finance_read',{day:get('finance-month').value+'-01'}));}
 get('finance-close').addEventListener('toggle',()=>{if(get('finance-close').open&&c.read().view==='home'&&!c.read().finance)loadFinanceDay();});
 get('finance-analytics').addEventListener('toggle',()=>{if(get('finance-analytics').open&&c.read().view==='report'&&!c.read().finance)loadFinanceMonth();});
 get('finance-load').addEventListener('click',loadFinanceDay);get('finance-month-load').addEventListener('click',loadFinanceMonth);
 get('finance-date').addEventListener('change',()=>{renderFinance(c.read());loadFinanceDay();});
 get('finance-month').addEventListener('change',()=>{renderFinance(c.read());loadFinanceMonth();});
 get('finance-edit').addEventListener('click',()=>{if(c.read().finance?.report){financeEditing=true;renderFinance(c.read());}});
 get('finance-copy').addEventListener('click',async()=>{if(await copyHandoffText(get('finance-message').value))notice('Отчёт скопирован','good',true);else notice('Скопируйте текст из поля вручную','bad',true);});
 get('finance-save').addEventListener('click',()=>{const p=c.read().finance,amounts=Object.fromEntries(['cash','cashless','revenue'].map(k=>[k,financeMinor(get('finance-'+k).value)])),comment=get('finance-comment').value.trim();if(!p||Object.values(amounts).some(v=>v===null)){notice('Введите все три суммы, включая 0 при отсутствии поступлений.','bad',true);return;}handle(c.act('finance_save',{day:get('finance-date').value,expected:p.historyCount,...amounts,comment}));});

 get('admin-field').value='goal';get('admin-field').addEventListener('change',()=>renderAdmin(c.read()));get('admin-value').addEventListener('input',()=>c.editAdmin(get('admin-field').value,get('admin-value').value));get('admin-messenger-value').addEventListener('change',()=>c.editAdmin('defaultMessenger',get('admin-messenger-value').value));get('admin-save').addEventListener('click',()=>handle(c.act('admin_config')));get('admin-cancel').addEventListener('click',()=>c.cancelAdmin());get('nav-admin').addEventListener('click',()=>c.navigate(c.read().snapshot?.capabilities?.adminSettings===1?'admin':'preferences'));
 get('kpi-goal-metric').value='unique';get('kpi-goal-period').value='today';
 get('kpi-goal-metric').addEventListener('change',()=>renderKpiGoals(c.read()));
 get('kpi-goal-period').addEventListener('change',()=>renderKpiGoals(c.read()));
 get('kpi-goal-value').addEventListener('input',()=>c.editKpi(get('kpi-goal-metric').value,get('kpi-goal-period').value,get('kpi-goal-value').value));
 get('kpi-goal-save').addEventListener('click',()=>handle(c.act('kpi_goal_set')));
 get('kpi-goal-cancel').addEventListener('click',()=>c.cancelKpi());
 get('script-matrix-load').addEventListener('click',()=>handle(c.act('script_matrix_view')));
 get('script-matrix-create').addEventListener('click',()=>{const name=get('script-matrix-name').value.trim(),goal=get('script-matrix-goal').value.trim();if(!name||!goal){notice('Укажите название и цель кампании.','bad',true);return;}handle(c.act('script_matrix_create',{name,goal}));});
 get('script-matrix-open').addEventListener('click',e=>{const s=c.read();if(s.view!=='admin'||s.dirty||s.busy||s.pending||s.stale||!validScriptMatrix(s.scriptMatrix)){e.preventDefault();return;}if(typeof tg?.openLink==='function'){e.preventDefault();tg.openLink(s.scriptMatrix.url);}});
 get('admin-import-jump').addEventListener('click',()=>{const s=c.read();if(s.view!=='admin'||s.dirty||s.busy||s.pending||s.stale||s.snapshot?.workMaintenance)return;if(!helpField(get('admin-field').value))get('admin-field').value='help_first';get('campaign-settings').open=true;renderAdmin(s);get('admin-import').focus();});
 get('admin-import').addEventListener('change',async()=>{const el=get('admin-import'),file=el.files?.[0],s=c.read(),field=get('admin-field').value,version=s.snapshot?.admin?.version,draft=s.adminDraft;if(!file)return;try{
  if(!helpField(field)||s.view!=='admin'||s.busy||s.pending||s.stale||!version||s.snapshot?.workMaintenance)throw Error('Выберите библиотеку текстов в настройках. Изменения сейчас недоступны.');
  if(!file.name.toLowerCase().endsWith('.txt'))throw Error('Нужен файл .txt в UTF-8. Или вставьте текст в поле.');
  if(file.size>8192)throw Error('Файл слишком большой. Разделите тексты по целям.');
  const v=await importTemplateText(win,file),rows=helpParse(v),now=c.read();
  if(!rows?.length)throw Error('До трёх неповторяющихся текстов, каждый до 400 символов. Разделитель — отдельная строка ---. Кодировка UTF-8.');
  if(now.view!=='admin'||now.snapshot?.admin?.version!==version||now.adminDraft!==draft||get('admin-field').value!==field||now.busy||now.pending||now.stale||now.snapshot?.workMaintenance)throw Error('Настройки изменились. Выберите файл заново.');
  const value=rows.join('\n---\n');c.editAdmin(field,value);
  if(c.read().adminDraft?.field!==field||c.read().adminDraft?.value!==value)throw Error('Черновик не создан. Завершите другое изменение.');
  notice(adminCommand(c.read().snapshot.admin,c.read().adminDraft)?'Тексты загружены. Нажмите «Сохранить настройки».':'Эти тексты уже сохранены.','good',true);
 }catch(e){notice(e instanceof Error?e.message:'Не удалось загрузить TXT.','bad',true);}finally{el.value='';}});

 get('help-goal').addEventListener('change',()=>chooseHelp(true));get('help-variant').addEventListener('change',()=>chooseHelp(false));get('help-text').addEventListener('input',()=>{scriptUseToken=null;helpText=get('help-text').value;helpEdited=true;get('help-change').textContent='';get('copy-script').disabled=!helpText.trim();const s=c.read();renderPrimaryMessenger(s);syncClosing(s);});let helpCopyTimer;get('copy-script').addEventListener('click',async()=>{const s=c.read(),key=helpKey;if(s.view!=='card'||s.busy||s.pending||s.stale||!key||!helpText.trim())return;try{await win.navigator.clipboard.writeText(helpText);if(helpKey!==key)return;const b=get('copy-script');b.textContent='✓ Скопировано';b.dataset.copied='yes';if(helpCopyTimer)clearTimeout(helpCopyTimer);helpCopyTimer=setTimeout(()=>{b.textContent='Копировать текст';delete b.dataset.copied;},1800);notice('Текст скопирован','good',true);}catch(_){if(helpKey===key)notice('Копирование недоступно. Выделите текст вручную.','bad',true);}});

 for(const k of ['optout','invalid'])get('exclude-'+k).addEventListener('click',()=>{const s=c.read(),card=s.snapshot?.card;if(!card?.canExclude||s.dirty||s.busy||s.pending||s.stale)return;const msg=k==='optout'?'Исключить клиента из дальнейшего общения?':'Отметить номер как неверный и исключить из общения?';const done=ok=>{const current=c.read();if(ok&&current.view==='card'&&current.snapshot?.card?.id===card.id&&current.snapshot.card.rev===card.rev)handle(c.act(k));};if(typeof tg?.showConfirm==='function')tg.showConfirm(msg,done);else if(typeof win.confirm==='function')done(win.confirm(msg));});
 get('schedule-open').addEventListener('click',()=>c.beginSchedule());get('schedule-date').addEventListener('change',()=>c.editSchedule('dueDay',get('schedule-date').value));get('schedule-goal').addEventListener('change',()=>c.editSchedule('goal',get('schedule-goal').value));for(const n of [0,1,3,7,30])get('schedule-d'+n).addEventListener('click',()=>c.editSchedule('dueDay',addDay(c.read().snapshot.day,n)));get('schedule-save').addEventListener('click',()=>handle(c.act('schedule')));get('schedule-cancel').addEventListener('click',()=>c.cancelSchedule());
 get('history-more').addEventListener('click',()=>handle(c.act('history')));
 get('admin-evidence-search').addEventListener('click',()=>{const query=get('admin-evidence-query').value.trim(),filter=get('admin-evidence-filter').value;if(query&&query.length<3){notice('Введите не менее трёх символов или очистите поиск.','bad',true);return;}handle(c.act('evidence_search',{query,filter,offset:0}));});
 for(const [id,delta] of [['admin-evidence-prev',-20],['admin-evidence-next',20]])get(id).addEventListener('click',()=>{const m=c.read().evidenceAdmin,q=m?.search;if(!m?.refreshRequired&&q?.filter&&q.offset+delta>=0&&q.offset+delta<q.total)handle(c.act('evidence_search',{query:q.query,filter:q.filter,offset:q.offset+delta}));});
 for(const k of ['basis','purpose','evidence','expiresDay','script'])get('admin-evidence-'+k).addEventListener(k==='basis'?'change':'input',()=>c.editEvidenceAdmin(k,get('admin-evidence-'+k).value));
 for(const k of ['wa','tg','max','call'])get('admin-evidence-check-'+k).addEventListener('change',()=>c.editEvidenceAdmin('channels',['wa','tg','max','call'].filter(ch=>get('admin-evidence-check-'+ch).checked)));
 get('admin-evidence-save').addEventListener('click',()=>handle(c.act('evidence_verify')));get('admin-evidence-cancel').addEventListener('click',()=>c.cancelEvidenceAdmin());
 get('admin-evidence-revoke').addEventListener('click',()=>{const p=c.read().evidenceAdmin?.selected;if(!p)return;const done=ok=>{const x=c.read().evidenceAdmin?.selected;if(ok&&x?.id===p.id&&x.rev===p.rev)handle(c.act('evidence_revoke'));};if(typeof tg?.showConfirm==='function')tg.showConfirm('Отозвать основание обращения?',done);else done(win.confirm('Отозвать основание обращения?'));});
 for(const k of ['basis','purpose','evidence','expiresDay','script'])get('evidence-'+k).addEventListener(k==='basis'?'change':'input',()=>c.editPolicy(k,get('evidence-'+k).value));
 for(const k of ['wa','tg','max','call']){get('evidence-check-'+k).addEventListener('change',()=>c.editPolicy('channels',['wa','tg','max','call'].filter(ch=>get('evidence-check-'+ch).checked)));}
 get('evidence-save').addEventListener('click',()=>handle(c.act('evidence_verify')));get('evidence-cancel').addEventListener('click',()=>{c.cancelPolicy();if(!c.read().policyDraft)get('evidence-box').open=false;});get('evidence-revoke').addEventListener('click',()=>{const card=c.read().snapshot?.card;if(!card)return;const done=ok=>{const x=c.read();if(ok&&x.snapshot?.card?.id===card.id&&x.snapshot.card.rev===card.rev)handle(c.act('evidence_revoke'));};if(typeof tg?.showConfirm==='function')tg.showConfirm('Отозвать основание обращения?',done);else done(win.confirm('Отозвать основание обращения?'));});
 for(const k of ['channel','basis','purpose','evidence'])get('policy-'+k).addEventListener(['channel','basis'].includes(k)?'change':'input',()=>c.editPolicy(k,get('policy-'+k).value));get('policy-save').addEventListener('click',()=>{const s=c.read(),err=grantDraftIssue(s.snapshot?.card,s.policyDraft);if(err){notice(err,'bad',true);return;}const p=c.act('grant_permission');if(!p){notice('Сохранение недоступно. Проверьте состояние карточки.','bad',true);return;}handle(p).then(()=>{const x=c.read();if(!x.policyDraft&&!x.pending){get('policy-box').open=false;if(x.view==='card'&&channelAvailable(x.snapshot,preferredMessenger(x.snapshot)))get('card-settings').open=false;}});});const cancelBasis=()=>{c.cancelPolicy();if(!c.read().policyDraft){get('policy-box').open=false;get('evidence-box').open=false;notice('Ввод основания отменён.','good',true);}};get('policy-cancel').addEventListener('click',cancelBasis);get('contact-cancel-policy').addEventListener('click',cancelBasis);get('policy-revoke').addEventListener('click',()=>handle(c.act('revoke_permission')));get('policy-archive').addEventListener('click',()=>{const s=c.read(),card=s.snapshot?.card;if(!card?.canArchiveTest||s.dirty||s.busy||s.pending||s.stale)return;const done=ok=>{const x=c.read();if(ok&&x.view==='card'&&x.snapshot?.card?.id===card.id&&x.snapshot.card.rev===card.rev)handle(c.act('archive_test','TEST_PROFILE'));};const msg='Это собственная тестовая карточка? Убрать из плана, не удаляя историю и не отмечая отказ?';if(typeof tg?.showConfirm==='function')tg.showConfirm(msg,done);else if(typeof win.confirm==='function')done(win.confirm(msg));});
 get('prep-basis').addEventListener('click',()=>{const s=c.read(),card=s.snapshot?.card;if(s.view!=='card'||s.dirty||s.busy||s.pending||s.stale||!card)return;const admin=card.canVerifyEvidence===true,el=get(admin?'evidence-box':'policy-box');if(el.hidden)return;get('card-settings').open=true;el.open=true;if(admin)get('evidence-basis').focus();else get('policy-basis').focus();});get('prep-skip').addEventListener('click',()=>handle(c.act('skip')));
 for(const [id,k] of [['quick-sent','sent_only'],['quick-talked','talked'],['quick-missed','call_missed'],['quick-reply','reply']])get(id).addEventListener('click',()=>{let s=c.read();const lookup=lookupResultChannel(s,lastLookup);if(lookup&&lookup!==s.channel){if(!c.setChannel(lookup))return;s=c.read();}if(k==='sent_only'&&autoPrefs.fastConfirm&&s.snapshot?.mode==='PILOT'&&s.view==='card'&&!s.snapshot.workMaintenance&&!s.snapshot.staffPaused&&!actionBlock(s,'sent')){handle(c.act('sent'));return;}if(c.quickOutcome(k))effect(d=>d.selection());});
 get('standalone-note-text').addEventListener('input',()=>c.editWorkNote(get('standalone-note-text').value));get('standalone-note-save').addEventListener('click',()=>handle(c.act('note')));get('standalone-note-cancel').addEventListener('click',()=>c.cancelWorkNote());
 async function openPrepared(p){
  const current=c.read(),label=channels[p.channel];
  if(!readyCompose(current,p,helpText)){preparedCompose=null;notice('Карточка, сообщение или срок проверки изменились. Проверьте снова.','bad',true);return;}
  if(p.target.kind==='max-search'){
   const opened=await openNumberDestination(p.target,()=>readyCompose(c.read(),p,helpText));
   preparedCompose=null;if(opened){lastLookup=null;c.setChannel(p.channel);effect(d=>d.selection());}return;
  }
  let copied=false;
  if(p.message.trim()){
   copied=await copyHandoffText(p.message);
   if(!readyCompose(c.read(),p,helpText))return;
  }
  try{
   if(p.target.kind==='telegram'&&typeof tg?.openTelegramLink==='function')tg.openTelegramLink(p.target.url);
   else if(typeof tg?.openLink==='function')tg.openLink(p.target.url);
   else if(typeof win.open==='function'){if(!win.open(p.target.url,'_blank','noopener,noreferrer'))throw Error('popup');}
   else throw Error('unsupported');
  }catch(_){notice('Переход не подтверждён. Нажмите ещё раз или используйте отдельную кнопку.','bad',true);return;}
  preparedCompose=null;lastLookup=null;c.setChannel(p.channel);effect(d=>d.selection());notice((p.target.prefilled?'Открываем с текстом':copied?'Текст скопирован':p.message.trim()?'Копирование недоступно, скопируйте вручную':'Диалог подготовлен')+' · '+label+'. Отправьте вручную.',p.message.trim()&&!copied&&!p.target.prefilled?'bad':'good',true);
 }
 async function copyHandoffText(message){try{await win.navigator.clipboard.writeText(message);return true;}catch(_){return false;}}
 async function openNumberDestination(target,stillCurrent){
  const number=target.kind==='tel'?target.url.slice(4):target.phone;
  const copied=await copyHandoffText(number);
  if(!stillCurrent())return false;
  try{
   if(target.kind==='tel'){
    if(typeof win.location?.assign!=='function')throw Error('tel unavailable');
    win.location.assign(target.url);
    notice(copied?'Номер скопирован. Открываем телефон; если переход не поддерживается, вставьте номер вручную.':'Открываем телефон. Если переход не поддерживается, используйте номер из карточки.','good',true);
   }else{
    if(typeof tg?.openLink==='function')tg.openLink(target.url);
    else if(typeof win.open!=='function'||!win.open(target.url,'_blank','noopener,noreferrer'))throw Error('popup');
    notice(copied?'MAX · номер скопирован. Вставьте его в поиск.':'MAX · скопируйте номер из карточки для поиска.','good',true);
   }
   return true;
  }catch(_){notice(copied?'Номер скопирован. Откройте приложение вручную.':'Не удалось открыть приложение. Используйте номер из карточки.','bad',true);return false;}
 }
 async function openContactLookup(k,withDraft=false){
  const before=c.read(),target=contactLookupDestination(before,k),card=before.snapshot?.card,message=withDraft&&cardMessageModel(card).draftOnly&&target?.kind!=='max-search'&&target?.kind!=='tel'?helpText:'',prefill=autoPrefs.prefill;
  if(launchBusy||!target)return;
  launchBusy=true;try{
   const p=c.act('contact_lookup',k);if(!p)return;const r=await p;
   const current=c.read(),fresh=contactLookupDestination(current,k);
   if(!r?.ok||current.snapshot?.card?.id!==card.id||current.snapshot.card.rev!==card.rev||!fresh||fresh.url!==target.url||fresh.phone!==target.phone||message&&helpText!==message){notice('Контакт или текст изменился. Откройте снова.','bad',true);return;}
   const handoff=message.trim()?lookupDraftTarget(current,k,message,prefill):null;
   if(message.trim()&&!handoff)return;
   let copied=false;
   if(handoff){copied=await copyHandoffText(message);
    const latest=c.read(),check=lookupDraftTarget(latest,k,message,prefill);
    if(latest.snapshot?.card?.id!==card.id||latest.snapshot.card.rev!==card.rev||helpText!==message||!check||check.url!==handoff.url)return;
   }
   const destination=handoff||fresh;
   if(destination.kind==='max-search'||destination.kind==='tel'){
    const opened=await openNumberDestination(destination,()=>{const latest=c.read(),check=contactLookupDestination(latest,k);return latest.snapshot?.card?.id===card.id&&latest.snapshot.card.rev===card.rev&&check?.url===destination.url&&check?.phone===destination.phone;});
    if(opened)lastLookup={id:card.id,rev:card.rev,day:current.snapshot.day,channel:k};
    return;
   }
   try{
    if(destination.kind==='telegram'&&typeof tg?.openTelegramLink==='function')tg.openTelegramLink(destination.url);
    else if(typeof tg?.openLink==='function')tg.openLink(destination.url);
    else if(typeof win.open!=='function'||!win.open(destination.url,'_blank','noopener,noreferrer'))throw Error('popup');
    lastLookup={id:card.id,rev:card.rev,day:current.snapshot.day,channel:k};
    notice(handoff?.prefilled?'Открываем диалог с черновиком. Отправка вручную.':copied?'Текст скопирован. Вставьте в диалог.':handoff?'Копирование недоступно. Скопируйте текст вручную.':'Контакт открыт. Отмечайте только фактическое общение.',handoff&&!copied&&!handoff.prefilled?'bad':'good',true);
   }catch(_){notice('Не удалось открыть приложение. Повторите из Telegram.','bad',true);}
  }finally{launchBusy=false;render(c.read());}
 }
 async function openMessenger(k){
  const before=c.read(),card=before.snapshot?.card,message=helpText,started=Date.now();
  if(launchBusy||before.view!=='card'||before.busy||before.pending||before.stale||before.dirty)return;
  if(!channelAvailable(before.snapshot,k)){if(lookupAvailable(before.snapshot,k))await openContactLookup(k,true);return;}
  launchBusy=true;try{
   if(preparedCompose?.channel===k&&readyCompose(before,preparedCompose,message)){await openPrepared(preparedCompose);return;}
   preparedCompose=null;
   const pending=c.act(channelPermitted(before.snapshot,k)?'contact_check':'evidence_use',k);if(!pending)return;
   const result=await pending;if(!result?.ok){notice('Разрешение изменилось или проверка недоступна.','bad',true);return;}
   const current=c.read(),target=composeTarget(current,k,message,autoPrefs.prefill);
   if(!target||current.snapshot?.card?.id!==card.id||helpText!==message){notice('Карточка или сообщение изменились. Проверьте текст.','bad',true);return;}
   preparedCompose={id:card.id,rev:current.snapshot.card.rev,channel:k,previousChannel:current.channel,message,prefill:autoPrefs.prefill,target,at:Date.now(),explicit:true};
   if(autoPrefs.fastOpen&&(Date.now()-started<700||typeof tg?.openLink==='function'||typeof tg?.openTelegramLink==='function'))await openPrepared(preparedCompose);
   else notice('Диалог готов. Нажмите '+channels[k]+' ещё раз.','good',true);
  }finally{launchBusy=false;renderPrimaryMessenger(c.read());}
 }
 for(const k of Object.keys(channels)){
   get('outcome-pick-'+k).addEventListener('click',()=>{if(c.setChannel(k)){get('outcome-channel').open=false;effect(d=>d.selection());}else if(c.read().draft.selected.includes('call_missed')||sentOnly(c.read().draft))notice('Сначала снимите несовместимый результат, затем смените канал.','bad',true);});
   if(k!=='other')get('pick-'+k).addEventListener('click',async()=>{
     const before=c.read();if(launchBusy||before.view!=='card')return;
     if(before.snapshot?.mode==='PILOT'&&['wa','tg','max'].includes(k)){await openMessenger(k);return;}
     if(before.snapshot?.mode==='PILOT'&&k==='call'&&!channelAvailable(before.snapshot,k)&&lookupAvailable(before.snapshot,k)){await openContactLookup(k);return;}
     if(before.snapshot?.card?.communicationUnverified&&!channelAvailable(before.snapshot,k))return;
     if(before.snapshot?.mode==='PILOT'&&['wa','tg','max','call'].includes(k)){
      if(!channelAvailable(before.snapshot,k))return;
      const p=c.act(channelPermitted(before.snapshot,k)?'contact_check':'evidence_use',k);if(!p)return;
      const r=await p;if(!r?.ok){notice('Разрешение изменилось или проверка недоступна. Обновите CRM.','bad',true);return;}
      if(c.read().snapshot?.card?.id!==before.snapshot.card.id||!channelPermitted(c.read().snapshot,k))return;
     }
     lastLookup=null;if(!c.setChannel(k)){if(before.draft.selected.includes('call_missed')||sentOnly(before.draft))notice('Сначала вернитесь к итогу и снимите несовместимый результат. Канал не изменён.','bad',true);return;}
     effect(d=>d.selection());const s=c.read(),target=contactDestination(s,k);
      if(s.snapshot?.mode==='DEMO')scriptUseToken=captureScriptUse(s,helpGroup,helpIndex,helpText);
     if(!target){notice('Канал выбран: '+channels[k]+(s.snapshot?.mode==='DEMO'?' · демо, без перехода':k==='max'?' · скопируйте номер для поиска в MAX':k==='other'?'':s.snapshot?.card?.canSend?' · используйте номер вручную':' · для новой отправки возьмите диалог в работу'),'good',true);return;}
     try{
       if(target.kind==='telegram'&&typeof tg?.openTelegramLink==='function')tg.openTelegramLink(target.url);
       else if(target.kind==='https'&&typeof tg?.openLink==='function')tg.openLink(target.url);
       else if(target.kind==='tel'&&typeof win.location?.assign==='function')win.location.assign(target.url);
       else if(target.kind!=='tel'&&typeof win.open==='function')win.open(target.url,'_blank','noopener,noreferrer');
       else throw Error('unsupported');
       notice('Выбран '+channels[k]+'. После общения вернитесь в CRM.','good',true);
     }catch(_){notice('Канал выбран. Не удалось открыть приложение — скопируйте номер вручную.','bad',true);}
   });
 }
 get('day-more').addEventListener('click',()=>{dayLimit+=10;renderDay(c.read());notice('Показано '+Math.min(dayLimit,dayRows(c.read().snapshot).length)+' клиентов','good',true);});for(const n of [1,5,10])get('extra-'+n).addEventListener('click',()=>handle(c.act('extra',n)));
 get('prepare').addEventListener('click',()=>handle(c.act('plan')));get('resume').addEventListener('click',()=>handle(c.act('resume')));
 for(const key of ['channel-card','channel-outcome'])get(key).addEventListener('change',()=>c.setChannel(get(key).value));
 get('start').addEventListener('click',()=>{const s=c.read();if(s.dirty){c.navigate(s.workNote||s.policyDraft||s.contactDraft?'card':s.schedule?'schedule':'outcomes');return;}const t=continueTarget(s.snapshot);if(t.kind==='card')c.navigate('card');else if(t.kind==='open')handle(c.act('open',t.row));else handle(c.act('next'));});
 for(const k of Object.keys(scriptFactLabels))get('script-fact-'+k).addEventListener('click',()=>handle(c.act('script_fact',k)));get('script-fact-undo').addEventListener('click',()=>handle(c.act('script_fact_undo',c.read().snapshot?.card?.campaignPreview?.correctableFact)));
 get('next').addEventListener('click',()=>handle(c.act('next')));get('skip').addEventListener('click',()=>handle(c.act('skip')));get('outcome').addEventListener('click',()=>{const s=c.read(),lookup=lookupResultChannel(s,lastLookup);if(lookup&&lookup!==s.channel&&!c.setChannel(lookup))return;c.navigate('outcomes');});
 get('note').addEventListener('input',()=>c.edit('note',get('note').value));for(const [id,key] of [['outcome-due-mode','dueMode'],['outcome-due-day','dueDay'],['outcome-next-goal','nextGoal']])get(id).addEventListener('change',()=>c.edit(key,get(id).value));get('save').addEventListener('click',()=>handle(c.act('outcome',false)));get('save-stay').addEventListener('click',()=>handle(c.act('outcome',true)));get('cancel').addEventListener('click',()=>c.back());get('reset').addEventListener('click',()=>c.reset());
 get('contact-quick-tg').addEventListener('click',()=>{if(c.beginContactEdit('tg'))get('contact-quick-username').focus();});get('contact-quick-max').addEventListener('click',()=>{if(c.beginContactEdit('max'))handle(c.act('contact_edit'));});get('contact-quick-username').addEventListener('input',()=>c.editContact('tg',get('contact-quick-username').value));get('contact-quick-save').addEventListener('click',()=>handle(c.act('contact_edit')));get('contact-quick-cancel').addEventListener('click',()=>c.cancelContact());
 get('contact-preference').addEventListener('change',()=>{const v=get('contact-preference').value;if(c.beginContactEdit()){c.editContact('preferredMessenger',v);handle(c.act('contact_edit'));}});
 get('contact-edit').addEventListener('click',()=>c.beginContactEdit());for(const k of Object.keys(contactProfileFields))get('contact-field-'+k).addEventListener(k==='preferredMessenger'?'change':'input',()=>c.editContact(k,get('contact-field-'+k).value));get('contact-save').addEventListener('click',()=>handle(c.act('contact_edit')));get('contact-cancel').addEventListener('click',()=>c.cancelContact());
 get('sync-home').addEventListener('click',()=>{if(safeRefresh(c.read()))handle(c.act('home'));});doc.addEventListener?.('visibilitychange',()=>{if(doc.visibilityState==='visible'){renderSessionStatus();if(safeRefresh(c.read())&&!get('finance-close').open&&Date.now()-lastSynced>=30000)handle(c.act('home'));}});win.setInterval?.(renderSessionStatus,30000);
 get('retry').addEventListener('click',()=>handle(c.retry()));get('refresh').addEventListener('click',()=>handle(c.act('home')));get('undo').addEventListener('click',()=>handle(c.act('undo')));
 get('nav-home').addEventListener('click',()=>c.navigate('home'));get('nav-clients').addEventListener('click',()=>enterClients());get('nav-report').addEventListener('click',()=>{c.navigate('report');const s=c.read();if(s.view==='report'&&!s.dirty&&!s.pending&&!s.busy&&!s.stale&&!s.periodReport&&s.snapshot?.capabilities?.reports===1)loadReport();});
 get('funnel-horizon').value='7';get('funnel-mature').checked=false;for(const k of ['funnel-horizon','funnel-mature'])get(k).addEventListener('change',()=>renderPeriodReport(c.read()));
 get('report-load').addEventListener('click',loadReport);get('report-export').addEventListener('click',()=>handle(c.act('report_export',readReportFields())));for(const k of ['report-scope','report-period','report-from','report-to','report-channel','report-campaign','report-employee'])get(k).addEventListener('change',()=>{get('report-export-text').value='';get('report-export-text').hidden=true;renderPeriodReport(c.read());});
 get('quick-search').addEventListener('click',()=>enterClients(true));
 get('client-search').addEventListener('input',()=>{query=get('client-search').value;renderClients(c.read());scheduleCatalog();});
 get('client-search').addEventListener('keydown',e=>{if(e.key==='Enter'&&c.read().snapshot?.capabilities?.catalog===1){e.preventDefault();loadCatalog();}});
 for(const k of ['catalog-scope','catalog-stage'])get(k).addEventListener('change',()=>{renderClients(c.read());scheduleCatalog();});
 get('catalog-load').addEventListener('click',()=>loadCatalog());
 get('catalog-prev').addEventListener('click',()=>{const p=c.read().catalog;if(p?.hasPrevious)loadCatalog(p.offset-p.pageSize);});
 get('catalog-next').addEventListener('click',()=>{const p=c.read().catalog;if(p?.hasNext)loadCatalog(p.offset+p.pageSize);});
 for(const k of ['all','open','done'])get('filter-'+k).addEventListener('click',()=>{filter=k;renderClients(c.read());});
 get('return-draft').addEventListener('click',()=>c.navigate(c.read().workNote||c.read().policyDraft||c.read().contactDraft?'card':c.read().adminDraft||c.read().kpiDraft||c.read().evidenceDraft?'admin':c.read().schedule?'schedule':'outcomes'));get('card-back').addEventListener('click',()=>{const before=c.read();if(backBlocked(before))return;const target=backTarget(before);if(before.view==='card')c.backToList();else if(target==='card')c.back();else c.navigate(target);const s=c.read();if(s.view==='clients'&&s.snapshot?.capabilities?.catalog===1&&!s.catalog&&!s.dirty&&!s.stale&&!s.busy&&!s.pending)loadCatalog();});
 for(const [button,key,label] of [['copy-name','name','⧉'],['copy-phone','phone','⧉']]){let timer;get(button).addEventListener('click',async()=>{const card=c.read().snapshot?.card,value=card?.[key];if(!value||key==='phone'&&(card.communicationUnverified||c.read().snapshot?.workMaintenance))return;try{await win.navigator.clipboard.writeText(value);get(button).textContent=key==='script'?'✓ Скопировано':'✓';get(button).dataset.copied='yes';if(timer)clearTimeout(timer);timer=setTimeout(()=>{get(button).textContent=label;delete get(button).dataset.copied;},1800);notice(key==='script'?'Текст скопирован':key==='phone'?'Телефон скопирован':'ФИО скопировано','good',true);}catch(_){notice('Копирование недоступно. Выделите текст вручную.','bad',true);}});}
 try{tg?.ready();tg?.expand();}catch(_){}
 render(c.read());
 if(initData)handle(c.act('home')).then(()=>{const target=launchSection(win.location?.hash),s=c.read();if(!s.snapshot||s.stale||s.pending)return;if(target==='admin'&&s.snapshot.capabilities?.adminSettings===1)c.navigate('admin');else if(target==='due'){c.navigate('clients');get('catalog-scope').value='mine';get('catalog-stage').value='due';loadCatalog();}else if(target==='report'){c.navigate('report');if(s.snapshot.capabilities?.reports===1)loadReport();}});else notice('Откройте CRM через кнопку Telegram.','bad');
 return c;
}
return {release,uiRelease,uiRevision,financeMinor,validFinance,lookupDraftTarget,transportResponse,internalLimit,grantDraftIssue,importTemplateText,autoPreferences,readAutoPreferences,cardMessageModel,captureScriptUse,scriptUseCurrent,composeTarget,readyCompose,profileTarget,preferredMessenger,quickUsername,channelAvailable,channelPermitted,lookupAvailable,contactLookupDestination,lookupResultChannel,contactPanelVisible,contactModeText,visitLabel,canContact,contactDestination,recentSentChannel,dashboardModel,helpParse,helpChoice,launchSection,adminCommand,workFinished,sessionNotice,safeRefresh,actionBlock,reportFields,reportMatches,toggle,createController,mount,fontSize,nextFont,themePref,visibleClients,navModel,tagModel,tabFor,dayRows,daySections,continueTarget,addDay,scheduleValid};
});