// node gas/unified-core/outcomes.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,plan:plan_,parse:webParse_,web:webPlan_,period:analyticsPeriod_,stage:stage_,apply:apply_,row:analyticsCheckRow_};')({log:()=>{}});
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z',range={from:'2026-12-09',to:'2026-12-09'},journal=[];
 let seq=0;const req=(action,fields={})=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
 const go=(a,q,enabled=true)=>{const x=api.web({state:s},a,q,now,staff,admins,'b'.repeat(64),enabled,true);if(x.row){journal.push(x.row);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=JSON.parse(x.row[6]).receipt;}return x;};
 let x=go('101',req('next')),c=x.snapshot.card,id=c.id;
 ck(x.snapshot.capabilities.structuredOutcomes===1,'capability on');
 const q=req('outcome',{contactId:id,rev:c.rev,selected:['reply','objection','referral'],reasons:['schedule'],needs:['online'],note:'Test',stay:true,channel:'tg'});
 ck(!!q&&go('101',q,false).code==='DISABLED','disabled does not drop tags');
 ck(!go('202',q).ok,'foreign rejected');x=go('101',q);ck(x.ok&&x.snapshot.card.history.length===1,'one grouped action');
 const r=api.period(s,range);ck(r.confirmedClients===1&&r.repliedClients===1&&r.messagesSent===0&&r.attempts===0,'incoming reply not outgoing attempt');
 ck(r.taxonomy.reasons.byCode.schedule.clients===1&&r.taxonomy.needs.byCode.online.clients===1,'tags in report');
 ck(s.contacts[id].status==='ready'&&api.stage(s,s.contacts[id])==='objection','referral does not close');
 ck(!s.activities.some(a=>a.kind==='first_sent'),'no invented send for explicit reply');
 ck(go('101',q,false).replayed&&journal.length===2,'retry one row');
 x=go('101',req('undo',{undoKey:x.snapshot.undoKey}));ck(api.period(s,range).confirmedClients===0&&api.period(s,range).taxonomy.reasons.knownClients===0,'undo tags');
 c=x.snapshot.card;x=go('101',req('outcome',{contactId:c.id,rev:c.rev,selected:['referral'],note:'',stay:true,channel:'wa'}));ck(x.ok&&s.contacts[id].status==='ready'&&api.stage(s,s.contacts[id])==='referral','referral alone open');
 ck(api.period(s,range).confirmedClients===0,'referral alone not contact');
 c=x.snapshot.card;x=go('101',req('sent',{contactId:id,rev:c.rev,channel:'wa'}));c=s.contacts[id];
 x=go('101',req('open',{contactId:id,rev:c.rev}));ck(x.snapshot.card.canRecord&&!x.snapshot.card.canSend,'waiting inbound allowed, not send');
 x=go('101',req('outcome',{contactId:id,rev:c.rev,selected:['reply'],needs:['group'],note:'',stay:true,channel:'wa'}));ck(x.ok&&api.period(s,range).confirmedClients===1,'waiting reply no resume needed');
 ck(api.period(s,range).taxonomy.needs.byCode.group.clients===1,'reply needs eligible');
 const replay=init();for(const row of journal){const p=JSON.parse(row[6]);api.row(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));}
 ck(JSON.stringify(api.period(replay,range))===JSON.stringify(api.period(s,range)),'replay');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;