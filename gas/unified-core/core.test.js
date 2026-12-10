// Run: node gas/unified-core/core.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,apply:apply_,plan:plan_,parse:webParse_,web:webPlan_,snap:webSnapshot_,auth:webActor_,crm:selfTestCRM,spike:selfTestSpike,configSeed:dynConfigSeed_,configTables:dynConfigTables_,configDraft:dynDraft_};')({log:()=>{}});
 let passed=0;const ck=(x,m)=>{if(!x)throw Error(m);passed++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z',rows=[];
 const fixture=(action,fields)=>['sent','outcome'].includes(action)?{channel:fields.selected?.includes('call_missed')?'call':'wa',...fields}:fields;
 const req=(action,fields={},id='a'.repeat(32))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fixture(action,fields)}));
 const digest='b'.repeat(64),execute=(actor,r,d=digest)=>{const x=api.web({state:s},actor,r,now,staff,admins,d,true);if(x.row){rows.push(x.row);const p=JSON.parse(x.row[6]);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=p.receipt;}return x};
 ck(!api.parse('{}'),'malformed');ck(!req('admin'),'no arbitrary admin');ck(!req('outcome',{contactId:'demo-01',rev:0,selected:['call_missed','booked'],note:'',stay:false}),'exclusive');ck(!req('outcome',{contactId:'demo-01',rev:0,selected:['booked','not_now'],note:'',stay:false}),'exclusive booking');ck(!req('sent',{contactId:'demo-01',rev:0,owner:'202'}),'no owner injection');
 const raw='auth_date=1000&user='+encodeURIComponent(JSON.stringify({id:101}))+'&hash='+'a'.repeat(64);
 ck(api.auth(raw,1001,staff,()=> 'a'.repeat(64))==='101','signed identity');ck(!api.auth(raw,1001,['202'],()=> 'a'.repeat(64)),'foreign identity');ck(!api.auth(raw,1601,staff,()=> 'a'.repeat(64)),'expired');ck(!api.auth(raw,1001,staff,()=> 'b'.repeat(64)),'bad signature');
 const home=execute('101',req('home'));ck(home.snapshot.progress.count===0&&!home.row&&home.snapshot.card===null,'read only home');
 const start=execute('101',req('next',{},'1'.repeat(32)));const c=start.snapshot.card;ck(c.id==='demo-01'&&c.canSend&&rows.length===1,'first card');
 const other=execute('202',req('next',{},'2'.repeat(32)));ck(other.snapshot.card.id!==c.id,'disjoint ownership');
 ck(!execute('202',req('sent',{contactId:c.id,rev:c.rev},'3'.repeat(32))).ok,'foreign write denied');
 const save=req('outcome',{contactId:c.id,rev:c.rev,selected:['talked','interest','feedback'],note:'Synthetic note',stay:false},'4'.repeat(32));
 const result=execute('101',save);ck(result.ok&&result.receipt.after===1&&result.snapshot.progress.count===1,'single unique contact');ck(result.snapshot.card.id!==c.id,'auto next');ck(s.activities.some(x=>x.note==='Synthetic note'),'note saved');
 const len=rows.length,act=s.activities.length;ck(execute('101',save).replayed&&rows.length===len&&s.activities.length===act,'same id retry');ck(execute('101',save,'c'.repeat(64)).code==='CONFLICT','different body same id');ck(!execute('101',req('sent',{contactId:c.id,rev:c.rev},'5'.repeat(32))).ok,'stale revision');
 const next=result.snapshot.card;
 const stay=execute('101',req('outcome',{contactId:next.id,rev:next.rev,selected:['talked'],note:'',stay:true},'6'.repeat(32)));
 ck(stay.ok&&stay.snapshot.card.id===next.id&&stay.snapshot.card.status==='ready','continue current dialog');
 const undo=execute('101',req('undo',{undoKey:stay.snapshot.undoKey},'7'.repeat(32)));ck(undo.ok&&undo.snapshot.progress.count===1&&undo.snapshot.card.id===next.id,'undo');
 const sent=execute('101',req('sent',{contactId:undo.snapshot.card.id,rev:undo.snapshot.card.rev},'8'.repeat(32)));ck(sent.ok&&sent.snapshot.progress.count===2,'sent next');
 const miss=execute('101',req('outcome',{contactId:sent.snapshot.card.id,rev:sent.snapshot.card.rev,selected:['call_missed'],note:'',stay:false},'9'.repeat(32)));ck(miss.ok&&miss.snapshot.progress.count===2,'miss not a completed touch');
 const again=miss.snapshot.card;ck(again&&again.id!==sent.snapshot.card.id,'replacement after miss');
 // Old Telegram callback uses the same planner state; a stale web write must fail.
 const p=api.plan(s,{actor:'101',kind:'callback',analyticsEnabled:true,input:'a:'+again.id+':'+again.rev+':sent'},now,staff,admins);rows.push(['u:123',now,'tg:101','','first_sent',1,JSON.stringify({ops:p.ops}),'OK']);s.seen.add('u:123');
 ck(!execute('101',req('sent',{contactId:again.id,rev:again.rev},'0'.repeat(32))).ok,'cross-channel stale');
 const replay=init();for(const r of rows){const v=JSON.parse(r[6]);v.ops.forEach(op=>api.apply(replay,op));replay.seen.add(r[0]);if(v.receipt)replay.webReceipts[r[0]]=v.receipt;}
 ck(JSON.stringify(replay.contacts)===JSON.stringify(s.contacts)&&JSON.stringify(replay.activities)===JSON.stringify(s.activities),'mixed journal replay');
 ck(JSON.stringify(replay.interactions)===JSON.stringify(s.interactions)&&JSON.stringify(replay.interactionVoids)===JSON.stringify(s.interactionVoids),'analytics mixed replay');
 ck(api.snap(s,'202',now,c.id).card===null,'no foreign DTO');
 ck(!req('sent',{contactId:['demo-01'],rev:1}),'strict id type');ck(!req(['next']),'strict action type');
 // Full mocked doPost, real journal reader, auth route and shared lock. Synthetic values only.
 const settingsRows=[['Ключ','Значение','Описание'],...Object.entries(settings).map(([k,v])=>[k,v,''])];
 const data={'Настройки':settingsRows,'Клиенты':[['id','name','phone','status','owner','rev','due'],...contacts],'Скрипты':[['key','version','text'],...scripts],
 'История':[['Событие','Время UTC','Сотрудник','Клиент','Действие','Версия','Данные события JSON','Доставка']],
 'Проверка GAS':[['Update ID','Время UTC','Тип','Результат']]};
 // Preserve exact existing schema ordering (mode is first).
 const props={CRM_TEST_BOT_TOKEN:'test',CRM_TEST_BOT_USERNAME:'test_bot',CRM_DEMO_SHEET_ID:'demo',CRM_WEBHOOK_SECRET:'e'.repeat(64),CRM_STAFF_IDS:'101,202',CRM_ADMIN_IDS:'101'};
 let locked=false,hold=false,failFlush=false,failAppend=false,appends=0,network=0;
 const sheet=name=>{const a=data[name];return {getLastRow:()=>a.length,appendRow:r=>{if(failAppend)throw Error('append failed');if(!locked)throw Error('no lock');a.push([...r]);appends++},getRange:(r,c=1,h=1,w=1)=>{if(typeof r==='string'){c=r.charCodeAt(0)-64;r=Number(r.slice(1));}return {getValue:()=>a[r-1]?.[c-1],getValues:()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>a[r+i-1]?.[c+j-1]??'')),setValue:v=>{a[r-1][c-1]=v}}}}};
 const prop={getProperty:k=>props[k]??null,setProperty:(k,v)=>props[k]=v,deleteProperty:k=>delete props[k]};
 const util={newBlob:s=>({getBytes:()=>Array.from(String(s),x=>x.charCodeAt(0))}),computeHmacSha256Signature:()=>Array(32).fill(170),computeDigest:(_a,s)=>Array.from({length:32},(_,i)=>Array.from(s).reduce((n,c,j)=>(n+c.charCodeAt(0)*(j+i+1))&255,0)),DigestAlgorithm:{SHA_256:'sha'},Charset:{UTF_8:'utf8'}};
 const transport=new Function('PropertiesService','SpreadsheetApp','LockService','Utilities','ContentService','HtmlService','UrlFetchApp','console',src+'\nreturn {post:doPost,load:loadCRM_,cfg:config_};')(
  {getScriptProperties:()=>prop},{openById:()=>({getSheetByName:sheet}),flush:()=>{if(failFlush){failFlush=false;throw Error('uncertain flush')}}},
  {getScriptLock:()=>({tryLock:()=>{if(hold||locked)return false;locked=true;return true},releaseLock:()=>locked=false})},util,
  {createTextOutput:s=>({setMimeType:()=>s}),MimeType:{JSON:'json'}},{createHtmlOutput:s=>s},
  {fetch:()=>{network++;return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({ok:true,result:{message_id:500}})}}},{log:()=>{}});
 const signed=actor=>'auth_date='+Math.floor(Date.now()/1000)+'&user='+encodeURIComponent(JSON.stringify({id:Number(actor)}))+'&hash='+'a'.repeat(64);
 const call=(action,fields={},id='a'.repeat(32),actor='101')=>JSON.parse(transport.post({postData:{type:'text/plain',contents:JSON.stringify({protocol:'crm-demo-v1',initData:signed(actor),requestId:id,action,...fixture(action,fields)})}}));
 ck(call('home').code==='DISABLED'&&appends===0,'default off');
 props.CRM_WEB_DEMO_ENABLED='yes';props.CRM_ANALYTICS_V1_ENABLED='yes';ck(call('home',{},'a'.repeat(32),'999').code==='AUTH','auth before data');
 ck(call('home').ok&&appends===0,'read only transport');hold=true;ck(call('next').code==='BUSY'&&appends===0,'lock busy');hold=false;
 const started=call('next',{},'1'.repeat(32));ck(started.ok&&appends===1&&!locked,'append under lock');const current=started.snapshot.card;
 failAppend=true;const sentFields={contactId:current.id,rev:current.rev};ck(call('sent',sentFields,'2'.repeat(32)).code==='SERVER'&&appends===1,'append failure no success');failAppend=false;
 failFlush=true;ck(call('sent',sentFields,'2'.repeat(32)).code==='SERVER'&&appends===2,'uncertain commit no false success');
 const recovered=call('sent',sentFields,'2'.repeat(32));ck(recovered.ok&&recovered.replayed&&appends===2&&recovered.snapshot.progress.count===1,'recover committed request without second append');
 const ready=recovered.snapshot.card,fields={contactId:ready.id,rev:ready.rev,selected:['talked','feedback'],note:'Test',stay:true};
 const saved=call('outcome',fields,'3'.repeat(32));ck(saved.ok&&saved.snapshot.card.id===ready.id,'stay on ready card');
 const duplicate=call('outcome',fields,'3'.repeat(32));ck(duplicate.replayed&&duplicate.snapshot.card.id===ready.id,'stay recovered after response lost');
 ck(call('outcome',{...fields,note:'Changed'},'3'.repeat(32)).code==='CONFLICT','body conflict');
 delete props.CRM_WEB_DEMO_ENABLED;delete props.CRM_ANALYTICS_V1_ENABLED;ck(call('home').code==='DISABLED','disable web');
 const loaded=transport.load(transport.cfg()).state;ck(loaded.seen.size===3&&loaded.activities.some(x=>x.note==='Test'),'mixed-compatible rollback state retained');
 // Ordinary bot remains usable with web disabled; webhook authenticates separately.
 const update={update_id:77,message:{from:{id:101},chat:{id:101,type:'private'},text:'Продолжить общение'}};
 ck(transport.post({parameters:{key:[props.CRM_WEBHOOK_SECRET]},postData:{type:'application/json',contents:JSON.stringify(update)}})==='OK','legacy webhook');
 ck(transport.load(transport.cfg()).state.seen.has('u:77')&&network>0,'mixed replay via actual loader');
 ck(transport.post({postData:{type:'application/json',contents:JSON.stringify(update)}})==='OK'&&appends===4,'unauthenticated webhook no write');
 // Configuration events coexist with historical chat/web rows. No draft-sheet reads during replay.
 const configSeed=api.configSeed(),configTables=api.configTables(configSeed);
 const newConfig=api.configDraft([...configTables.dictionaries,['need.pilates','direction','Пилатес',5,true]],configTables.menu,configSeed);
 const configRow=['d:2',now,'owner:config','','dynamic_config',1,JSON.stringify({ops:[{type:'dynamic_config_v1',config:newConfig}]}),'OK'];
 data['История'].push(configRow);
 const mixedConfig=transport.load(transport.cfg()).state;
 ck(mixedConfig.seen.has('d:2')&&mixedConfig.seen.has('u:77')&&mixedConfig.webReceipts['m:101:'+ '3'.repeat(32)]&&mixedConfig.dynamicConfig.version===2&&mixedConfig.dynamicVersions[1].version===1,'mixed chat web config replay');
 data['История'].push([...configRow]);let badConfig=false;try{transport.load(transport.cfg())}catch(_){badConfig=true;}ck(badConfig,'duplicate config row fails closed');data['История'].pop();
 // CAP-01 capacity transport: real loader and planner, mock spreadsheet; no live data/network.
 data['История'].splice(1);appends=0;props.CRM_WEB_DEMO_ENABLED='yes';props.CRM_ANALYTICS_V1_ENABLED='yes';
 const capStart=call('next',{},'d'.repeat(32));ck(capStart.ok&&appends===1,'capacity fixture starts');
 const capFields={contactId:capStart.snapshot.card.id,rev:capStart.snapshot.card.rev};
 const fill=n=>{while(data['История'].length-1<n){const i=data['История'].length;data['История'].push(['u:'+(100000+i),now,'tg:101','','view',1,JSON.stringify({ops:[]}),'OK']);}};
 const timings=[];
 for(const n of [100,1000,8999,9000,9999]){
   fill(n);const times=[];
   for(let i=0;i<5;i++){const t=process.hrtime.bigint(),q=call('home');times.push(Number(process.hrtime.bigint()-t)/1e6);ck(q.ok&&q.snapshot.journal.used===n&&q.snapshot.journal.warning===(n>=9000)&&!q.snapshot.journal.full,'capacity read '+n);}
   times.sort((a,b)=>a-b);timings.push({rows:n,medianMs:+times[2].toFixed(2),maxOf5Ms:+times[4].toFixed(2)});
 }
 const last=call('sent',capFields,'e'.repeat(32));ck(last.ok&&last.snapshot.journal.used===10000&&last.snapshot.journal.full&&appends===2,'last permissible write');
 const full=call('home');ck(full.ok&&full.snapshot.journal.full&&full.snapshot.journal.used===10000,'full journal still readable');
 const capRetry=call('sent',capFields,'e'.repeat(32));ck(capRetry.ok&&capRetry.replayed&&appends===2,'full journal receipt retry');
 const capCard=last.snapshot.card;ck(capCard&&capCard.canRecord,'capacity next fixture');
 const deniedWrite=call('sent',{contactId:capCard.id,rev:capCard.rev},'f'.repeat(32));ck(!deniedWrite.ok&&deniedWrite.code==='CAPACITY'&&appends===2,'capacity blocks new valid write');
 fill(10001);ck(call('home').code==='SERVER'&&appends===2,'overfull journal fails closed');
 console.log(JSON.stringify({capacityMock:{samples:timings,scope:'local JS + in-memory sheet; not real GAS latency'}}));
 const s2=init(),x=(actor,r)=>api.web({state:s2},actor,r,now,staff,admins,digest);
 const p2=x('101',req('plan',{},'b'.repeat(32)));ck(p2.snapshot.planCreated&&p2.snapshot.plan.length===3&&p2.snapshot.progress.count===0,'plan without contact');
 const c2=p2.snapshot.plan[1],opened=x('101',req('open',{contactId:c2.id,rev:c2.rev}));ck(opened.snapshot.card.id===c2.id&&!opened.row&&opened.snapshot.card.canResume,'open planned card read only');
 ck(!x('202',req('open',{contactId:c2.id,rev:c2.rev})).ok,'foreign plan card denied');
 const resumed=x('101',req('resume',{contactId:c2.id,rev:c2.rev}));ck(resumed.snapshot.card.id===c2.id&&resumed.snapshot.card.canRecord,'resume planned card');
 const active2=resumed.snapshot.card;
 ck(!req('sent',{contactId:active2.id,rev:active2.rev,channel:'call'}),'call not a message');
 ck(!req('sent',{contactId:active2.id,rev:active2.rev,channel:'bogus'}),'invalid channel');
 ck(!req('outcome',{contactId:active2.id,rev:active2.rev,channel:'wa',selected:['call_missed'],note:'',stay:false}),'missed call requires phone');
 ck(!api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:'a'.repeat(32),action:'sent',contactId:active2.id,rev:active2.rev})),'actual channel required');
 const rec=x('101',req('outcome',{contactId:active2.id,rev:active2.rev,channel:'tg',selected:['talked','feedback'],note:'test',stay:false}));
 ck(rec.snapshot.report.channels.tg===1&&rec.snapshot.report.channels.wa===0,'unique actual channel');
 ck(rec.snapshot.plan.find(c=>c.id===active2.id).done,'done in plan');
 ck(s2.activities.filter(r=>r.id===active2.id&&r.kind!=='note').every(r=>r.actualChannel==='tg'),'persist channel per activity');
 const undone=x('101',req('undo',{undoKey:rec.snapshot.undoKey}));ck(undone.snapshot.report.channels.tg===0,'undo channel count');
 return {core:passed,crm:api.crm().passed,webhook:api.spike().passed};
}
if(require.main===module)console.log(JSON.stringify(run(src)));
module.exports=run;