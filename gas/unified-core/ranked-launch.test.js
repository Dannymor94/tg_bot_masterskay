// Initial large import and visit ranking: synthetic only.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'),js=fs.readFileSync(path.join(__dirname,'pages/workspace.js'),'utf8');
function run(src,js){
 const api=new Function(src+'\nreturn {init:initial_,source:pilotSource_,parse:webParse_,web:webPlan_,visit:visitDay_,info:visitInfo_,free:freeContacts_,catalog:clientCatalog_,apply:apply_,row:analyticsCheckRow_};')();
 const m={exports:{}};new Function('module',js)(m);
 const now='2026-12-10T08:00:00Z',today='2026-12-10',header=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных','Последний визит'],opts={visitHeader:header[6],today};
 let n=0,id=0;const ck=(x,msg)=>{if(!x)throw Error(msg);n++};const row=(i,date,allowed='да')=>['Имя','Тест '+i,'','+1202555'+String(i).padStart(4,'0'),allowed,'да',date];
 ck(api.visit('10.12.2026',today)===today&&api.visit('2026-02-29',today)===null&&api.visit('2026-12-11',today)===null&&api.visit('',today)==='','strict dates');
 ck(api.visit('2026-12-10 09:45',today)===today&&api.visit('2024-02-29T23:59:59',today)==='2024-02-29','valid local visit timestamps');
 ck(['2026-02-29 12:00','2026-12-10 24:00','2026-12-10 12:60','2026-12-11 00:01','2026-12-10T09:30Z','2026-12-10 9:30'].every(v=>api.visit(v,today)===null),'reject malformed/future/zone timestamps');
 const dated=api.source([header,row(1,'2026-12-09 19:45'),row(2,'2026-12-10 09:30','нет')],{...opts,strict:true});ck(dated.summary.eligible===1&&dated.summary.deniedRows===1&&dated.eligible[0].lastVisitDay==='2026-12-09','timestamp support does not bypass consent');
 const small=api.source([header,row(1,'2026-01-01'),row(1,'09.12.2026'),row(2,today),row(2,'','нет'),row(3,''),row(4,'2026-12-11'),row(5,'2026-12-08')],opts);
 ck(small.summary.eligible===3&&small.summary.unknownVisitEligible===1&&small.summary.invalidVisitRows===1&&small.summary.duplicates===2,'consent, invalid and duplicate counts');
 ck(small.eligible.map(x=>x.lastVisitDay).join('|')==='2026-12-09|2026-12-08|','newest verified visit, unknown last');
 const raw=Array.from({length:2200},(_,i)=>row(i+1,i%10===0?'':new Date(Date.parse(today)-(2200-i)*86400000).toISOString().slice(0,10)));
 const x=api.source([header,...raw],opts);
 ck(x.summary.eligible===2200&&x.summary.unknownVisitEligible===220,'2200 import eligible');
 ck(x.eligible.every((r,i)=>i===0||x.eligible[i-1].lastVisitDay>=r.lastVisitDay),'exact descending dates, stable unknown last');
 const clients=x.eligible.slice().reverse().map((r,i)=>['pilot-'+String(i+1).padStart(6,'0'),r.name,r.phone,'new','',0,'',r.first,'да','да',r.lastVisitDay]);
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Test',goal:'Feedback'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,clients,scripts),s=init(),staff=['101','202'],admins=['101'],journal=[];
 const go=(a,action,fields={})=>{const q=api.parse(JSON.stringify({protocol:'crm-demo-v1',release:'1.2.0-r7',initData:'synthetic',requestId:(++id).toString(16).padStart(32,'0'),action,...fields}));const r=api.web({state:s},a,q,now,staff,admins,JSON.stringify(q.command),true,true);if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 const expected=api.free(s).map(c=>c.id),catalog=go('101','catalog',{query:'',scope:'available',stage:'all',offset:0,pageSize:10}).catalog;
 ck(catalog.total===2200&&catalog.rows.map(c=>c.id).join(',')===expected.slice(0,10).join(','),'catalog sorted, bounded');
 // Same journal revision, seed additions and date-only refresh must invalidate a paginated list.
 const query={query:'',scope:'available',stage:'all',offset:0,pageSize:10},page=api.catalog(s,'101',now,query);
 const stable=api.catalog(s,'101',now,{...query,offset:10,generation:page.generation});
 ck(!stable.reset&&stable.offset===10&&stable.generation===page.generation&&stable.rows.every(r=>!page.rows.some(p=>p.id===r.id)),'unchanged seed supports pagination');
 const updated=clients.map(r=>r.slice());updated[0][10]=today;
 const refresh=api.init(settings,updated,scripts),datedPage=api.catalog(refresh,'101',now,{...query,offset:10,generation:page.generation});
 ck(datedPage.reset&&datedPage.offset===0&&datedPage.rows[0].id===updated[0][0]&&datedPage.generation!==page.generation,'date-only refresh resets stale page');
 const added=api.init(settings,[...clients,['pilot-009999','Новый Имя','12025559999','new','',0,'','Имя','да','да',today]],scripts);
 const addedPage=api.catalog(added,'101',now,{...query,offset:10,generation:page.generation});
 ck(addedPage.reset&&addedPage.offset===0&&addedPage.total===2201&&addedPage.rows[0].id==='pilot-009999','new seed resets stale page');
 const oldToken=today+':0',legacy=api.catalog(s,'101',now,{...query,offset:10,generation:oldToken});
 ck(legacy.reset&&legacy.offset===0&&/^\d{4}-\d{2}-\d{2}:\d+$/.test(page.generation),'legacy token accepted and reset, wire grammar preserved');
 const parsed=api.parse(JSON.stringify({protocol:'crm-demo-v1',release:'1.2.0-r7',initData:'synthetic',requestId:'a'.repeat(32),action:'catalog',...query,offset:10,generation:page.generation}));
 ck(parsed?.command.generation===page.generation,'new token accepted by wire parser');

 const a=go('101','next').snapshot,b=go('202','next').snapshot;
 ck(a.card.id===expected[0]&&b.card.id===expected[10]&&a.plan.every(p=>!b.plan.some(q=>q.id===p.id)),'hottest allocation, two staff no overlap');
 ck(a.card.lastVisitDay===x.eligible[0].lastVisitDay&&a.card.warmth==='very_warm','card visit projection');
 ck(a.dayWorkspace.rows.filter(r=>r.group==='remaining').map(r=>r.id).join(',')===expected.slice(1,10).join(','),'day list matches heat order');
 ck(!go('202','open',{contactId:a.card.id,rev:a.card.rev}).ok,'foreign contact denied');
 const out=go('101','outcome',{contactId:a.card.id,rev:a.card.rev,selected:['talked'],note:'',stay:false,channel:'call',nextDueDay:today,nextGoal:'follow'});
 ck(out.ok&&out.snapshot.card.id!==a.card.id,'outcome advances, date saved');
 const replay=init();for(const r of journal){const p=JSON.parse(r[6]);api.row(replay,p.ops,r[0],r[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));replay.seen.add(r[0]);}
 ck(JSON.stringify(replay.contacts)===JSON.stringify(s.contacts)&&JSON.stringify(replay.plans)===JSON.stringify(s.plans),'mixed journal replays with seed dates');
 for(const [days,code] of [[0,'very_warm'],[30,'very_warm'],[31,'warm'],[90,'warm'],[91,'moderate'],[180,'moderate'],[181,'cool'],[365,'cool'],[366,'cold']])ck(api.info({lastVisitDay:new Date(Date.parse(today)-days*86400000).toISOString().slice(0,10)},today).warmth===code,'warmth boundary '+days);
 ck(api.info({lastVisitDay:''},today).warmth==='unknown'&&Object.keys(api.info({},today)).length===0,'unknown distinct from legacy');
 ck(m.exports.visitLabel(a.card).includes('Посещение:')&&m.exports.visitLabel({lastVisitDay:'',warmth:'unknown'}).includes('неизвестна'),'UI labels');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src,js)}));module.exports=run;
