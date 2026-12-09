// node gas/unified-core/scheduling.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,web:webPlan_,parse:webParse_,apply:apply_,row:analyticsCheckRow_};')({log:()=>{}});
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z',journal=[];
 let seq=0;const req=(action,fields={})=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
 const go=(a,q,enabled=true)=>{const x=api.web({state:s},a,q,now,staff,admins,'b'.repeat(64),enabled,true);if(x.row){journal.push(x.row);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=JSON.parse(x.row[6]).receipt;}return x;};
 let x=go('101',req('next')),c=x.snapshot.card,id=c.id;
 ck(c.canSchedule&&x.snapshot.capabilities.scheduling===1,'capability');
 const q=req('schedule',{contactId:id,rev:c.rev,dueDay:'2026-12-09',goal:'feedback'});
 ck(!go('202',q).ok&&go('101',q,false).code==='DISABLED','scope and flag');
 const owners=JSON.stringify(Object.values(s.contacts).map(c=>c.owner));
 x=go('101',q);ck(x.ok&&s.contacts[id].status==='waiting'&&x.snapshot.card===null,'today not reclaimed');
 ck(JSON.stringify(Object.values(s.contacts).map(c=>c.owner))===owners,'no automatic allocation');
 ck(x.receipt.before===x.receipt.after&&s.activities.length===0,'not a contact');
 ck(x.snapshot.dayWorkspace.rows.find(r=>r.id===id).group==='today','today workload');
 ck(go('101',q,false).replayed&&journal.length===2,'retry safe');
 c=s.contacts[id];x=go('101',req('open',{contactId:id,rev:c.rev}));ck(x.snapshot.card.taskTimeline[0].kind==='schedule'&&x.snapshot.card.canSchedule,'history and waiting');
 const old=s.followups[id].id;
 ck(go('101',req('schedule',{contactId:id,rev:c.rev,dueDay:'2026-12-09',goal:'feedback'})).code==='REQUEST','unchanged not counted as transfer');
 x=go('101',req('schedule',{contactId:id,rev:c.rev,dueDay:'2026-12-16',goal:'reply'}));ck(x.ok&&s.followups[id].id===old&&s.followups[id].revision===2,'reschedule same task');
 x=go('101',req('open',{contactId:id,rev:c.rev}));ck(x.snapshot.card.taskTimeline[0].from==='2026-12-09'&&x.snapshot.card.taskTimeline[0].to==='2026-12-16','timeline');
 ck(x.snapshot.card.nextDueDay==='2026-12-16'&&x.snapshot.card.nextGoal==='Уточнить ответ','context');
 const replay=init();for(const row of journal){const p=JSON.parse(row[6]);api.row(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));}
 ck(JSON.stringify(replay.followups)===JSON.stringify(s.followups),'replay');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;