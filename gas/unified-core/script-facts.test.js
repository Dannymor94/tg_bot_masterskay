const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
const api=new Function(src+'\nreturn {init:initial_,draft:scriptMigrationDraft_,publish:scriptPublishCandidate_,reg:scriptRegistryApply_,parse:webParse_,web:webPlan_,replay:replayCRMJournal_,projection:scriptCardProjection_,queue:scriptQueueAllowed_};')();
let n=0;const ck=(x,m)=>{assert.ok(x,m);n++};
const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'1',follow_days:'3',campaign:'Original',goal:'Feedback'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
const contacts=Array.from({length:5},(_,i)=>['demo-0'+(i+1),'Демо '+(i+1),'','new','',0,'']);
function setup(criterion,after=''){
 let s=api.init(settings,contacts,scripts),journal=[],seq=0,now='2026-12-14T12:00:00Z';
 const row=api.draft(s).row;row[7]=criterion;row[6]=after;
 const snapshot=api.publish(row,0,1),event={type:'script_registry_v1',action:'publish',base:0,id:snapshot.id,revision:1,snapshot};
 journal.push(['s:1',now,'owner:script','','script_registry',1,JSON.stringify({ops:[event]}),'OK']);api.reg(s,event);s.seen.add('s:1');
 function go(action,fields={},ok=true,actor='101',requestId){
  const q=api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:requestId||(++seq).toString(16).padStart(32,'0'),action,...fields}));
  assert.ok(q,action);const r=api.web({state:s},actor,q,now,['101','202'],['101'],crypto.createHash('sha256').update(JSON.stringify(q.command)).digest('hex'),true,true);
  assert.equal(r.ok,ok,JSON.stringify(r));if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;
 }
 const id=go('next').snapshot.card.id,c=()=>s.contacts[id],fields=()=>({contactId:id,rev:c().rev});
 return {s,c,id,go,fields,at:v=>now=v,p:()=>api.projection(s,c(),now,false),fact:(fact,ok=true)=>go('script_fact',{...fields(),fact},ok),out:selected=>go('outcome',{...fields(),selected,note:'',stay:true,channel:'tg'}),checkReplay:()=>{const r=api.replay(api.init(settings,contacts,scripts),journal);ck(JSON.stringify(r.contacts[id])===JSON.stringify(c())&&JSON.stringify(r.followups)===JSON.stringify(s.followups),'task and contact replay');ck(JSON.stringify(api.projection(r,r.contacts[id],now,false))===JSON.stringify(api.projection(s,c(),now,false)),'projection replay');},journal};
}
let x=setup('purchase','Спасибо');x.out(['booked']);ck(x.p().status==='open'&&!x.p().lifecycle.purchase,'booking is not purchase');x.at('2026-12-14T12:01:00Z');
const fields={...x.fields(),fact:'purchase'},req='a'.repeat(32);
let r=x.go('script_fact',fields,true,'101',req);ck(x.p().status==='success'&&x.p().lifecycle.purchase&&r.snapshot.card.script==='Спасибо'&&r.snapshot.card.campaignPreview.manualFacts[0].source==='staff_reported','explicit purchase with after result');
ck(r.receipt.before===r.receipt.after,'purchase fact not credited as contact');ck(x.s.followups[x.id].due===x.c().due,'post-result task tracked');
ck(x.go('script_fact',fields,true,'101',req).replayed,'request retry idempotent');ck(x.fact('purchase',false).code==='REQUEST','duplicate same-day fact rejected');
const factId=r.snapshot.card.campaignPreview.correctableFact;x.go('script_fact_undo',{...x.fields(),factId});
ck(!x.p().lifecycle.purchase&&x.p().status==='open'&&x.c().status==='waiting'&&!x.s.followups[x.id],'correction restores prior booking state');x.checkReplay();
x.at('2026-12-14T12:02:00Z');x.fact('purchase');x.go('sent',{...x.fields(),channel:'tg'});ck(x.c().status==='closed'&&x.p().status==='success','after result once');
x.at('2026-12-15T12:00:00Z');x.fact('attendance');ck(x.p().lifecycle.attendance&&x.p().lifecycle.purchase&&x.c().status==='closed','attendance fact after campaign closure');x.checkReplay();
x=setup('manual');x.fact('manual_success');ck(x.p().status==='success'&&x.c().status==='closed','manual criterion success');x.checkReplay();
x=setup('return');x.fact('manual_success',false);x.fact('return');ck(x.p().status==='success'&&x.p().lifecycle.return&&!x.p().lifecycle.purchase,'return independent of purchase');x.checkReplay();
x=setup('purchase');x.go('sent',{...x.fields(),channel:'tg'});x.at('2026-12-14T12:02:00Z');let oldTask=JSON.stringify(x.s.followups[x.id]);r=x.fact('refused');ck(x.c().status==='closed'&&x.p().status==='refused'&&!x.s.followups[x.id]&&x.c().status!=='optout','campaign refusal not global optout');
x.go('script_fact_undo',{...x.fields(),factId:r.snapshot.card.campaignPreview.correctableFact});ck(JSON.stringify(x.s.followups[x.id])===oldTask&&x.p().status==='open','refusal correction restores task');x.checkReplay();
x=setup('purchase');ck(x.go('script_fact',{...x.fields(),fact:'purchase'},false,'202').code==='STALE','other staff denied');
r=x.fact('purchase');x.at('2026-12-14T12:11:00Z');ck(x.go('script_fact_undo',{...x.fields(),factId:r.snapshot.card.campaignPreview.correctableFact},false).code==='REQUEST','late correction denied');
const bad=JSON.parse(JSON.stringify(x.journal)),last=bad.at(-1),payload=JSON.parse(last[6]);payload.ops[0].record.kind='attendance';last[6]=JSON.stringify(payload);assert.throws(()=>api.replay(api.init(settings,contacts,scripts),bad));n++;
console.log(JSON.stringify({passed:n}));
