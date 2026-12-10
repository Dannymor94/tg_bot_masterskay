// Atomic outcome + custom follow-up, using the existing journal record schema.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,apply:apply_,row:analyticsCheckRow_};')();
 let n=0,seq=0;const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const now='2026-12-10T08:00:00.000Z',staff=['101','202'],admins=['101'],settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'1',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=[['demo-01','Демо 1','','new','',0,'']],scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),journal=[];
 const req=(action,fields={})=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
 const go=(q,actor='101',enabled=true,credit=true)=>{ck(!!q,'parsed');const digest=require('node:crypto').createHash('sha256').update(JSON.stringify(q.command)).digest('hex');const r=api.web({state:s},actor,q,now,staff,admins,digest,enabled,credit);if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 let x=go(req('next')),c=x.snapshot.card,id=c.id;
 ck(x.snapshot.capabilities.atomicOutcome===1,'advertised capability');
 const msg={contactId:id,rev:c.rev,channel:'tg',note:'Тестовая заметка',nextDueDay:'2026-12-17',nextGoal:'feedback'};
 ck(!req('sent',{...msg,nextGoal:undefined})&&!req('sent',{...msg,nextDueDay:'2026-02-30'})&&!req('sent',{...msg,channel:'call'}),'invalid pair, calendar and channel');
 ck(!req('outcome',{...msg,selected:['booked'],stay:false})&&!req('outcome',{...msg,selected:['talked'],stay:true}),'closed and stay reject custom due');
 const q=req('sent',msg),before=JSON.stringify(s);
 ck(go(q,'202').code==='STALE'&&go(q,'101',false,false).code==='DISABLED'&&go(req('sent',{...msg,nextDueDay:'2026-12-09'})).code==='REQUEST'&&JSON.stringify(s)===before,'invalid requests never mutate');
 const count=journal.length;x=go(q);
 const r=Object.values(s.interactions)[0],task=s.followups[id];
 ck(x.ok&&journal.length===count+1&&x.receipt.after===1&&x.snapshot.card===null,'one append, one touch, no next');
 ck(r.action==='sent'&&r.note===msg.note&&r.facts.sent&&!r.facts.reply&&r.nextDue===task.due,'send note and due, no fake reply');
 ck(task.due==='2026-12-16T21:00:00.000Z'&&task.goal==='feedback'&&s.contacts[id].status==='waiting','custom date and goal');
 ck(go(q,'101',false,false).replayed&&journal.length===count+1,'exact retry even feature disabled');
 x=go(req('undo',{undoKey:x.snapshot.undoKey}));ck(x.ok&&!s.followups[id]&&x.receipt.after===0,'atomic undo restores state');
 c=x.snapshot.card;const talk=req('outcome',{contactId:id,rev:c.rev,channel:'call',selected:['talked','feedback'],note:'Спрос',stay:false,nextDueDay:'2026-12-11',nextGoal:'reply',needs:['yoga']});
 x=go(talk);ck(x.ok&&s.followups[id].goal==='reply'&&s.contacts[id].status==='waiting'&&x.snapshot.card===null,'conversation with custom followup');
 const record=Object.values(s.interactions).at(-1);ck(record.facts.dialogue&&record.facts.reply&&record.needs[0]==='yoga'&&record.nextDue===s.followups[id].due,'analytics retains actual facts and due');
 x=go(req('undo',{undoKey:x.snapshot.undoKey}));ck(x.ok&&!s.followups[id],'undo outcome and deadline together');
 c=x.snapshot.card;x=go(req('outcome',{contactId:id,rev:c.rev,channel:'call',selected:['call_missed'],note:'',stay:false,nextDueDay:'2026-12-12',nextGoal:'follow'}));ck(x.ok&&x.receipt.after===0&&s.followups[id].due==='2026-12-11T21:00:00.000Z','missed call schedules without credit');
 const replay=init();for(const row of journal){const p=JSON.parse(row[6]);api.row(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));}
 for(const k of ['contacts','followups','interactions','followupVoids','interactionVoids'])ck(JSON.stringify(replay[k])===JSON.stringify(s[k]),'replay '+k);
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
