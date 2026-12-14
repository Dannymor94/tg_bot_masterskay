const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
const api=new Function(src+'\nreturn {init:initial_,draft:scriptMigrationDraft_,publish:scriptPublishCandidate_,reg:scriptRegistryApply_,parse:webParse_,web:webPlan_,replay:replayCRMJournal_,projection:scriptCardProjection_,queue:scriptQueueAllowed_};')();
let n=0;const ck=(x,m)=>{assert.ok(x,m);n++};
const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'1',follow_days:'3',campaign:'Original',goal:'Feedback'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
const contacts=Array.from({length:6},(_,i)=>['demo-0'+(i+1),'Демо '+(i+1),'','new','',0,'']);
function setup(criterion,after='',repeat='follow {name}'){
 let s=api.init(settings,contacts,scripts),journal=[],seq=0,now='2026-12-14T12:00:00Z';
 const row=api.draft(s).row;row[7]=criterion;row[6]=after;row[3]=repeat;row[8]=3;row[9]=2;
 const snapshot=api.publish(row,0,1),event={type:'script_registry_v1',action:'publish',base:0,id:snapshot.id,revision:1,snapshot};
 journal.push(['s:1',now,'owner:script','','script_registry',1,JSON.stringify({ops:[event]}),'OK']);api.reg(s,event);s.seen.add('s:1');
 function go(action,fields={},ok=true){
  const q=api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
  assert.ok(q,action);const r=api.web({state:s},'101',q,now,['101'],['101'],crypto.createHash('sha256').update(JSON.stringify(q.command)).digest('hex'),true,true);
  assert.equal(r.ok,ok,JSON.stringify(r));if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;
 }
 const id=go('next').snapshot.card.id,c=()=>s.contacts[id],fields=()=>({contactId:id,rev:c().rev});
 return {s,c,id,go,fields,at:v=>now=v,p:()=>api.projection(s,c(),now,false),queue:()=>api.queue(s,c(),now),out:(selected,channel='tg',stay=true)=>go('outcome',{...fields(),selected,note:'',stay,channel}),checkReplay:()=>{const r=api.replay(api.init(settings,contacts,scripts),journal);ck(JSON.stringify(r.contacts[id])===JSON.stringify(c())&&JSON.stringify(r.followups)===JSON.stringify(s.followups),'task and contact replay');ck(JSON.stringify(api.projection(r,r.contacts[id],now,false))===JSON.stringify(api.projection(s,c(),now,false)),'projection replay');}};
}
let x=setup('feedback');x.out(['feedback']);ck(x.c().status==='closed'&&x.p().status==='success'&&!x.s.followups[x.id],'goal with no post text ends task');x.checkReplay();
x=setup('booking','Спасибо');let r=x.out(['booked']);ck(x.c().status==='ready'&&r.snapshot.card.script==='Спасибо'&&x.p().status==='success','booking goal with after-result text');x.go('sent',{...x.fields(),channel:'tg'});ck(x.c().status==='closed'&&!x.s.followups[x.id]&&x.p().status==='success','after result closes without retry');x.checkReplay();
x=setup('purchase');x.go('sent',{...x.fields(),channel:'tg'});x.at('2026-12-14T12:03:00Z');x.out(['booked']);ck(x.c().status==='waiting'&&!x.c().due&&!x.s.followups[x.id]&&x.p().status==='open'&&x.p().lifecycle.booking&&!x.p().lifecycle.purchase&&!x.queue(),'reported booking not purchase and no automatic repeat');x.checkReplay();
x=setup('feedback','','');x.out(['call_missed'],'call');ck(x.p().attempts===1&&x.c().due==='2026-12-17T12:00:00.000Z'&&!x.queue(),'missed call counts even without message template');x.at('2026-12-17T12:00:00Z');ck(x.queue(),'call retry due');x.go('resume',x.fields());x.out(['call_missed'],'call');ck(x.p().attempts===2&&!x.c().due&&!x.s.followups[x.id],'second missed call no task');x.at('2026-12-20T12:00:00Z');ck(x.p().status==='exhausted'&&!x.queue(),'missed call cap exhausted');x.checkReplay();
x=setup('feedback');x.go('sent',{...x.fields(),channel:'tg'});x.at('2026-12-17T12:00:00Z');x.go('resume',x.fields());x.out(['call_missed'],'call');ck(x.p().totalAttempts===2&&!x.s.followups[x.id],'message and call share cap');x.checkReplay();
console.log(JSON.stringify({passed:n}));
