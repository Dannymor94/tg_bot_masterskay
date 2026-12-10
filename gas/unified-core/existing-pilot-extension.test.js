// Existing workbook extension: synthetic only, no Google services or real contacts.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const a=new Function(src+'\nreturn {init:initial_,source:pilotSource_,plan:pilotExtendPlan_,check:pilotExtendStateCheck_,apply:apply_,free:freeContacts_,parse:webParse_,web:webPlan_,catalog:clientCatalog_,tg:plan_,card:card_,links:channelLinks_};')();
 const today='2026-12-10',now=today+'T08:00:00Z',header=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных','Последний визит'],opts={visitHeader:header[6],today,strict:true};
 const seedHeader=['id','name','phone','status','owner','rev','due','first_name','contact_allowed','personal_data_allowed',''];
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Test',goal:'Feedback'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const seed=(i,phone=i)=>['pilot-'+String(i).padStart(6,'0'),'Тест '+phone,'1202555'+String(phone).padStart(4,'0'),'new','',0,'','Тест','да','да',''];
 const source=(i,date,allow='да',name=String(i),phone='+1202555'+String(i).padStart(4,'0'))=>['Тест',name,'',phone,allow,'да',date];
 // Source name order is surname + given name; use equivalent test identities.
 const srcRow=(i,date,allow='да',name='Тест',phone='+1202555'+String(i).padStart(4,'0'))=>[String(i),name,'',phone,allow,'да',date];
 const srow=(i,id=i)=>['pilot-'+String(id).padStart(6,'0'),'Тест '+i,'1202555'+String(i).padStart(4,'0'),'new','',0,'',String(i),'да','да',''];
 const rows=[seedHeader,srow(1,2),srow(2,7),srow(3,9)],state=a.init(settings,rows.slice(1).map(r=>r.slice(0,10)),scripts);
 let n=0,id=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++};const fail=(fn,msg)=>{let bad=false;try{fn()}catch(e){bad=true}ck(bad,msg)};
 const journal=[];const go=(s,action,fields={})=>{const q=a.parse(JSON.stringify({protocol:'crm-demo-v1',release:'1.2.0-r7',initData:'synthetic',requestId:(++id).toString(16).padStart(32,'0'),action,...fields}));const r=a.web({state:s},'101',q,now,['101'],['101'],JSON.stringify(q.command),true,true);if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 const first=go(state,'next').snapshot.card;const outcome=go(state,'outcome',{contactId:first.id,rev:first.rev,selected:['talked'],note:'',stay:false,channel:'call',nextDueDay:today,nextGoal:'follow'});ck(outcome.ok,'existing history');
 const x=a.source([header,srcRow(1,'2026-12-09'),srcRow(2,'2026-12-01'),srcRow(4,today),srcRow(5,''),srcRow(4,'2026-01-01')],opts);
 const p=a.plan(rows,x,state,10,today);
 ck(p.summary.ready&&p.summary.added===2&&p.summary.datesUpdated===2&&p.summary.headerUpgrade,'preview summary');
 ck(p.rows[0][10]==='last_visit_day'&&p.rows[4][0]==='pilot-000010'&&p.rows[5][0]==='pilot-000011','stable IDs, gaps not reused');
 ck(rows.slice(1).every((r,i)=>JSON.stringify(r.slice(0,10))===JSON.stringify(p.rows[i+1].slice(0,10))),'existing A:J untouched');
 ck(p.rows[4][10]===today&&p.rows[5][10]===''&&p.rows[3][10]==='','ranked new, unknown preserved');
 const replay=a.init(settings,p.rows.slice(1),scripts);
 for(const r of journal){const payload=JSON.parse(r[6]);payload.ops.forEach(o=>a.apply(replay,o));replay.seen.add(r[0]);replay.webReceipts[r[0]]=payload.receipt;}
 a.check(state,replay,p.rows);ck(true,'full state and history projection preserved');
 ck(a.free(replay)[0].id==='pilot-000010','new hottest first');
 const again=a.plan(p.rows,x,replay,10,today);ck(!again.summary.changed&&again.summary.added===0,'repeat no-op');
 const older=a.plan(p.rows,a.source([header,srcRow(1,'2026-01-01')],opts),replay,10,today);ck(!older.summary.changed&&older.rows[1][10]==='2026-12-09','no date downgrade');
 const denied=a.source([header,srcRow(1,today,'нет'),srcRow(1,today)],opts);ck(!a.plan(rows,denied,state,10,today).summary.ready,'existing consent conflict blocks');
 const malformed=a.source([header,srcRow(1,today),srcRow(1,today,'да','Тест','bad12025550001')],opts);ck(!a.plan(rows,malformed,state,10,today).summary.ready,'malformed duplicate blocks existing');
 const conflict=a.source([header,srcRow(1,today,'да','Другой')],opts);ck(!a.plan(rows,conflict,state,10,today).summary.ready,'identity conflict blocks');
 const badDate=a.source([header,srcRow(4,'2026-12-11')],opts);ck(!a.plan(rows,badDate,state,10,today).summary.ready,'future date blocks');
 const exclusion=a.init(settings,rows.slice(1).map(r=>r.slice(0,10)),scripts);exclusion.contacts['pilot-000002'].status='optout';
 const blocked=a.plan(rows,a.source([header,srcRow(1,today),srcRow(2,today)],opts),exclusion,10,today);ck(blocked.summary.excludedExisting===1&&blocked.rows[1][10]===''&&blocked.summary.added===0,'excluded client not reactivated');
 const tampered=rows.map(r=>r.slice());tampered[1][10]=today;fail(()=>a.plan(tampered,x,state,10,today),'unmapped visit rejected');
 fail(()=>a.plan(rows,x,state,0,today),'explicit limit');
 fail(()=>a.plan(rows,{...x,ranked:false},state,10,today),'rank mapping required');
 const cap=a.plan(rows,x,state,1,today);ck(cap.summary.added===1&&cap.summary.remainingNew===1,'bounded batch');
 // Old journal patches carrying stale visit metadata (e.g. historic undo) may not overwrite seed date.
 const c=replay.contacts['pilot-000002'],visit=c.lastVisitDay,rev=c.rev;
 a.apply(replay,{type:'contact',id:c.id,patch:{rev:rev+1,lastVisitDay:'2020-01-01'}});ck(c.lastVisitDay===visit&&c.rev===rev+1,'old undo patch cannot revert visit date');
 const large=Array.from({length:2200},(_,i)=>srcRow(i+1,i%10===0?'':today));
 const l=a.plan(rows,a.source([header,...large],opts),state,5000,today);ck(l.summary.total===2200&&l.summary.added===2197&&l.summary.ready,'2200 same-workbook extension');
 ck(new Set(l.rows.slice(1).map(r=>r[0])).size===2200,'unique IDs at scale');
 const rawCatalog=[header,srcRow(4,today,'нет'),srcRow(5,'2026-12-09','нет'),srcRow(4,'2026-12-01','нет'),srcRow(6,'','да')];
 const cx=a.source(rawCatalog,{...opts,catalogOnly:true});
 ck(cx.summary.eligible===0&&cx.summary.catalogOnly===3&&cx.summary.knownVisitCatalogOnly===2&&cx.summary.unknownVisitCatalogOnly===1&&cx.summary.duplicates===1,'catalog candidates separate from eligible');
 fail(()=>a.source(rawCatalog,{...opts,catalogOnly:true,strict:false}),'catalog requires strict mode');
 const cp=a.plan(rows,cx,state,10,today);ck(cp.summary.ready&&cp.summary.addedCatalogOnly===3&&cp.summary.sourceEligible===0&&cp.summary.added===3,'catalog-only preview');
 ck(cp.rows.slice(4).every(r=>r[8]==='unknown'&&r[9]==='unknown'),'catalog never upgrades to consent even source yes');
 const cs=a.init(settings,cp.rows.slice(1),scripts);for(const r of journal.slice(0,2)){const payload=JSON.parse(r[6]);payload.ops.forEach(o=>a.apply(cs,o));cs.seen.add(r[0]);cs.webReceipts[r[0]]=payload.receipt;}
 a.check(state,cs,cp.rows);ck(true,'old state retained including journal');
 const ids=cp.rows.slice(4).map(r=>r[0]),un=cs.contacts[ids[0]],other=cs.contacts[ids[1]];
 ck(ids.every(id=>cs.contacts[id].eligible===false)&&a.free(cs).every(c=>!ids.includes(c.id)),'unknown not free');
 const q={query:'',scope:'all',stage:'unverified',offset:0,pageSize:10},catalog=a.catalog(cs,'101',now,q);
 ck(catalog.total===3&&catalog.rows.map(c=>c.id).join(',')===ids.join(',')&&catalog.rows.every(c=>!c.canOpen&&!c.canTake&&!c.phone&&c.stageKey==='unverified'),'read-only rank and no phone exposure');
 ck(a.catalog(cs,'101',now,{...q,scope:'available'}).total===0,'not available scope');
 const direct=(action,fields)=>{const req=a.parse(JSON.stringify({protocol:'crm-demo-v1',release:'1.2.0-r7',initData:'synthetic',requestId:(++id).toString(16).padStart(32,'0'),action,contactId:un.id,rev:0,...fields}));return a.web({state:cs},'101',req,now,['101'],['101'],'x'.repeat(64),true,true);};
 for(const [action,fields] of [['take',{}],['open',{}],['history',{offset:0}],['resume',{}],['sent',{channel:'wa'}],['outcome',{selected:['talked'],note:'',stay:false,channel:'call'}],['schedule',{dueDay:today,goal:'follow'}],['optout',{}],['invalid',{}],['skip',{}]]){const r=direct(action,fields);ck(!r.ok&&!r.row,'web denies '+action);}
 const tg=(input)=>a.tg(cs,{actor:'101',kind:'callback',input},now,['101'],['101']);
 const view=tg('o:'+un.id+':0').response;ck(view.text.includes('не подтверждён')&&!view.text.includes(un.phone)&&!view.markup.inline_keyboard.flat().some(b=>b.copy_text||b.url||String(b.callback_data).includes(':take')),'telegram preview read-only');
 for(const k of ['take','channels','sent','resume','outcome','note','schedule']){const r=tg('a:'+un.id+':0:'+k);ck(!r.ops.some(o=>o.type==='contact'||o.type==='activity'||o.type==='plan_extend'),'telegram denies '+k);}
 ck(a.links({...un,status:'claimed'},'x','LIVE').length===0,'no external links even claimed projection');
 fail(()=>a.apply(cs,{type:'contact',id:un.id,patch:{rev:1,eligible:true,owner:'101',status:'claimed'}}),'journal cannot activate unknown');
 fail(()=>a.apply(cs,{type:'activity',record:{id:un.id}}),'journal cannot log unknown touch');
 fail(()=>a.apply(cs,{type:'plan',key:'101:2026-12-11',plan:{ids:[un.id]}}),'journal cannot assign unknown');
 const another=a.plan(cp.rows,cx,cs,10,today);ck(another.summary.ready&&!another.summary.changed&&another.summary.added===0,'catalog import idempotent');
 const verified=a.source([header,srcRow(4,today,'да')],opts);const strictLater=a.plan(cp.rows,verified,cs,10,today);ck(strictLater.rows.find(r=>r[0]===un.id)[8]==='unknown','normal reimport never silently authorizes existing catalog');
 const bad=a.source([header,srcRow(4,today,'нет'),srcRow(4,today,'нет','Другой')],{...opts,catalogOnly:true});ck(bad.summary.catalogOnly===0&&bad.summary.blockedNumbers===1,'identity conflict rejected');
 const cxConflict=a.source([header,srcRow(1,today,'нет','Другой'),srcRow(4,today,'нет')],{...opts,catalogOnly:true});
 const blockedConflict=a.plan(rows,cxConflict,state,10,today);ck(!blockedConflict.summary.ready&&blockedConflict.summary.identityConflicts===1,'existing identity conflict blocks by default');
 const skipped=a.plan(rows,cxConflict,state,10,today,true);ck(skipped.summary.ready&&skipped.summary.skippedIdentityConflicts===1&&skipped.summary.added===1&&JSON.stringify(skipped.rows[1])===JSON.stringify(rows[1]),'explicit catalog conflict skip preserves exact old identity and date');
 fail(()=>a.plan(rows,x,state,10,today,true),'authorized mode cannot skip conflicts');
 const solo=a.init(settings,cp.rows.slice(4),scripts);const planOnly=a.tg(solo,{actor:'101',kind:'callback',input:'startday'},now,['101'],['101']);ck(solo.plans['101:'+today].ids.length===0&&Object.values(solo.contacts).every(c=>!c.owner),'catalog-only never fills plan');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
