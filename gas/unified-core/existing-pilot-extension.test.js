// Existing workbook extension: synthetic only, no Google services or real contacts.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const a=new Function(src+'\nreturn {init:initial_,source:pilotSource_,plan:pilotExtendPlan_,check:pilotExtendStateCheck_,apply:apply_,free:freeContacts_,parse:webParse_,web:webPlan_};')();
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
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
