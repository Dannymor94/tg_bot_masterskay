// node gas/unified-core/followup.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,apply:apply_,plan:plan_,parse:webParse_,web:webPlan_,report:followReport_,row:analyticsCheckRow_,date:followDate_};')({log:()=>{}});
 let n=0;const ck=(v,m)=>{if(!v)throw Error(m);n++};const throws=(f,m)=>{let hit=false;try{f()}catch(_){hit=true}ck(hit,m)};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z',later='2026-12-14T08:00:00.000Z',range={from:'2026-12-09',to:'2026-12-31'},journal=[];
 let seq=0;const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,r,at=now,enabled=true)=>{ck(!!r,'valid request');const x=api.web({state:s},a,r,at,staff,admins,'b'.repeat(64),enabled);
   if(x.row){journal.push(x.row);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=JSON.parse(x.row[6]).receipt;}return x;};
 let c=go('101',req('next')).snapshot.card;
 const id=c.id;
 ck(!req('schedule',{contactId:id,rev:c.rev,dueDay:'2026-02-30',goal:'follow'}),'bad calendar date');
 ck(!req('schedule',{contactId:id,rev:c.rev,dueDay:'2026-12-10',goal:'secret'}),'bad goal');
 ck(!api.date('2026-12-08',now)&&!api.date('2027-12-01',now),'date bounds');
 const schedule=req('schedule',{contactId:id,rev:c.rev,dueDay:'2026-12-10',goal:'schedule'});
 ck(go('101',schedule,now,false).code==='DISABLED','default off');
 ck(!go('202',schedule).ok,'foreign schedule blocked');
 let x=go('101',schedule);ck(x.ok&&s.followups[id].due==='2026-12-09T21:00:00.000Z','MSK date');
 const original=s.followups[id].id;
 ck(go('101',schedule,now,false).replayed&&Object.keys(s.followupEvents).length===1,'schedule idempotent retry');
 let r=api.report(s,range,'2026-12-11T08:00:00.000Z');
 ck(r.backlog.overdue===1&&r.cohort.rate===0,'overdue task');
 const cc=s.contacts[id];x=go('101',req('schedule',{contactId:id,rev:cc.rev,dueDay:'2026-12-13',goal:'reply'}),'2026-12-11T08:00:00.000Z');
 ck(x.ok&&s.followups[id].id===original&&s.followups[id].revision===2&&s.followups[id].originalDue==='2026-12-09T21:00:00.000Z','same task rescheduled');
 r=api.report(s,range,'2026-12-11T08:00:00.000Z');
 ck(r.backlog.future===1&&r.backlog.originalPromiseOverdue===1&&r.reschedules===1,'original deadline retained');
 x=go('101',req('resume',{contactId:id,rev:cc.rev}),later);
 ck(x.ok&&s.followups[id].id===original&&x.snapshot.card.followup.id===original,'claim preserves task');
 c=x.snapshot.card;x=go('101',req('outcome',{contactId:id,rev:c.rev,selected:['call_missed'],note:'',stay:false,channel:'call'}),later);
 ck(x.ok&&s.followups[id].id===original&&s.followups[id].revision===3,'miss reschedules, not completion');
 ck(api.report(s,range,later).cohort.completed===0,'miss not completed');
 x=go('101',req('undo',{undoKey:x.snapshot.undoKey}),later);
 ck(x.ok&&s.followups[id].revision===2&&Object.keys(s.followupVoids).length===1,'undo miss restores schedule');
 c=x.snapshot.card;x=go('101',req('sent',{contactId:id,rev:c.rev,channel:'tg'}),later);
 ck(x.ok&&s.followups[id].id!==original,'completion schedules separate next task');
 r=api.report(s,range,later);ck(r.cohort.completed===1&&r.cohort.late===1&&r.cohort.rate===0,'late completion original due');
 ck(go('101',req('undo',{undoKey:x.snapshot.undoKey}),later,false).ok&&s.followups[id].id===original,'undo completion while disabled');
 ck(api.report(s,range,later).cohort.completed===0,'void correction removes completion');
 // A legacy-mode confirmed action still closes an existing task, but cannot create new tracked tasks.
 c=s.contacts[id];x=go('101',req('outcome',{contactId:id,rev:c.rev,selected:['talked','booked'],note:'',stay:false,channel:'call'}),later,false);
 ck(x.ok&&!s.followups[id]&&api.report(s,range,later).cohort.completed===1,'disabled mode maintains existing task');
 // Untracked legacy schedules are not reconstructed.
 const c2=go('202',req('next'),later,false).snapshot.card;
 go('202',req('sent',{contactId:c2.id,rev:c2.rev,channel:'wa'}),later,false);
 ck(!s.followups[c2.id]&&api.report(s,{...range,actor:'202'},later).quality.legacyTasksNotReconstructed,'legacy coverage');
 const replay=init();for(const row of journal){const p=JSON.parse(row[6]);api.row(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));}
 ck(JSON.stringify(replay.followups)===JSON.stringify(s.followups)&&JSON.stringify(replay.followupVoids)===JSON.stringify(s.followupVoids),'mixed replay');
 ck(JSON.stringify(api.report(replay,range,later))===JSON.stringify(api.report(s,range,later)),'report replay');
 const correction=journal.map(row=>JSON.parse(row[6])).find(p=>p.ops.some(o=>o.type==='followup_void_v1'));
 throws(()=>api.row(s,correction.ops.filter(o=>o.type!=='followup_void_v1'),'m:101:test','tg:101',correction.receipt),'missing correction');
 const first=journal.map(row=>JSON.parse(row[6])).find(p=>p.ops.some(o=>o.type==='followup_v1'));
 throws(()=>api.row(s,first.ops,'m:101:test','tg:202',first.receipt),'actor mismatch');
 const empty=api.report(init(),range,later);ck(empty.cohort.rate===null&&empty.backlog.open===0,'empty denominator');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;