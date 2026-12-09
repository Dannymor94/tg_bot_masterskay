// Run: node gas/unified-core/core.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,apply:apply_,plan:plan_,parse:webParse_,web:webPlan_,snap:webSnapshot_,auth:webActor_,crm:selfTestCRM,spike:selfTestSpike};')({log:()=>{}});
 let passed=0;const ck=(x,m)=>{if(!x)throw Error(m);passed++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z',rows=[];
 const req=(action,fields={},id='a'.repeat(32))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const digest='b'.repeat(64),execute=(actor,r,d=digest)=>{const x=api.web({state:s},actor,r,now,staff,admins,d);if(x.row){rows.push(x.row);const p=JSON.parse(x.row[6]);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=p.receipt;}return x};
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
 const p=api.plan(s,{actor:'101',kind:'callback',input:'a:'+again.id+':'+again.rev+':sent'},now,staff,admins);rows.push(['u:123',now,'tg:101','','first_sent',1,JSON.stringify({ops:p.ops}),'OK']);s.seen.add('u:123');
 ck(!execute('101',req('sent',{contactId:again.id,rev:again.rev},'0'.repeat(32))).ok,'cross-channel stale');
 const replay=init();for(const r of rows){const v=JSON.parse(r[6]);v.ops.forEach(op=>api.apply(replay,op));replay.seen.add(r[0]);if(v.receipt)replay.webReceipts[r[0]]=v.receipt;}
 ck(JSON.stringify(replay.contacts)===JSON.stringify(s.contacts)&&JSON.stringify(replay.activities)===JSON.stringify(s.activities),'mixed journal replay');
 ck(api.snap(s,'202',now,c.id).card===null,'no foreign DTO');
 return {core:passed,crm:api.crm().passed,webhook:api.spike().passed};
}
if(require.main===module)console.log(JSON.stringify(run(src)));
module.exports=run;