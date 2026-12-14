const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
const api=new Function(src+'\nreturn {init:initial_,draft:scriptMigrationDraft_,publish:scriptPublishCandidate_,reg:scriptRegistryApply_,parse:webParse_,web:webPlan_,replay:replayCRMJournal_,projection:scriptCardProjection_,assign:scriptAssignmentApply_,rowCheck:scriptAssignmentRowCheck_};')();
let n=0;const ck=(x,m)=>{assert.ok(x,m);n++},fail=(f,m)=>{assert.throws(f,undefined,m);n++};
const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'1',follow_days:'3',campaign:'Original',goal:'Feedback'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
const contacts=Array.from({length:5},(_,i)=>['demo-0'+(i+1),'Демо '+(i+1),'','new','',0,'']);
const init=()=>api.init(settings,contacts,scripts),clone=x=>JSON.parse(JSON.stringify(x));
let s=init(),journal=[],seq=0,now='2026-12-14T12:00:00Z';const staff=['101'],admins=['101'];
const row=api.draft(s).row;row[4]='Interest {name}';row[5]='Offer {name}';row[6]='Thanks';row[7]='feedback';
function publish(row,rev,base){
 const snapshot=api.publish(row,rev,1),event={type:'script_registry_v1',action:'publish',base,id:snapshot.id,revision:snapshot.revision,snapshot};
 const r=['s:'+(base+1),now,'owner:script','','script_registry',1,JSON.stringify({ops:[event]}),'OK'];journal.push(r);api.reg(s,event);s.seen.add(r[0]);return snapshot;
}
const campaign=publish(row,0,0);
function go(action,fields={}){
 const q=api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
 assert.ok(q,'valid request '+action);const r=api.web({state:s},'101',q,now,staff,admins,crypto.createHash('sha256').update(JSON.stringify(q.command)).digest('hex'),true,true);
 assert.ok(r.ok,JSON.stringify(r));if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;
}
let card=go('next').snapshot.card,id=card.id;
ck(card.campaignPreview.advisory&&card.campaignPreview.revision===1&&card.campaignPreview.role==='first','real next allocates pinned campaign');
ck(card.campaignPreview.suggestion.text.includes('first'),'first suggestion');ck(card.script===card.campaignPreview.suggestion.text&&card.campaignPreview.editorAllowed,'campaign supplies actual DEMO editor');
ck(journal.some(r=>JSON.parse(r[6]).ops.some(o=>o.type==='script_assignment_v1')),'assignment in same business journal');
const second=row.slice();second[12]=1;second[2]='Changed {name}';publish(second,1,1);
card=go('open',{contactId:id,rev:s.contacts[id].rev}).snapshot.card;
ck(card.campaignPreview.revision===1&&card.campaignPreview.suggestion.text.includes('first'),'revision pinned after publish');
now='2026-12-14T12:01:00Z';go('sent',{contactId:id,rev:s.contacts[id].rev,channel:'tg'});
let p=api.projection(s,s.contacts[id],now,true);ck(p.totalAttempts===1&&p.role==='wait'&&p.due==='2026-12-17','actual explicit sent not inferred');
ck(!p.lifecycle.purchase,'sent not purchase');
let replay=api.replay(init(),journal);ck(JSON.stringify(replay.scriptAssignments)===JSON.stringify(s.scriptAssignments),'assignment replay');
ck(JSON.stringify(api.projection(replay,replay.contacts[id],now,true))===JSON.stringify(p),'facts replay');
let u=s.undo['101'];go('undo',{undoKey:u.key});p=api.projection(s,s.contacts[id],now,true);ck(p.totalAttempts===0&&p.role==='first','undo removes confirmed attempt');
let shown=go('outcome',{contactId:id,rev:s.contacts[id].rev,selected:['interest'],note:'',stay:true,channel:'tg'}).snapshot.card;
ck(shown.script.includes('Interest')&&shown.help.groups.map(x=>x.key).join(',')==='interest,offer'&&shown.campaignPreview.editorAllowed,'interest and optional offer use single matrix');
p=api.projection(s,s.contacts[id],now,true);ck(p.role==='interest'&&p.totalAttempts===0&&p.lifecycle.interest,'interest not synthetic send');
ck(api.projection(s,s.contacts[id],now,false).suggestion===null,'no unauthorized suggestion');
shown=go('outcome',{contactId:id,rev:s.contacts[id].rev,selected:['feedback'],note:'',stay:true,channel:'tg'}).snapshot.card;
ck(shown.script==='Thanks'&&shown.help.groups.map(x=>x.key).join(',')==='after_result','after result template');
p=api.projection(s,s.contacts[id],now,true);ck(p.status==='success'&&p.role==='after_result'&&p.lifecycle.feedback,'feedback criterion');
ck(!p.lifecycle.purchase,'no inferred purchase');
replay=api.replay(init(),journal);ck(JSON.stringify(api.projection(replay,replay.contacts[id],now,true))===JSON.stringify(p),'success replay');
const bad=clone(journal),at=bad.findIndex(r=>JSON.parse(r[6]).ops.some(o=>o.type==='script_assignment_v1'));
const payload=JSON.parse(bad[at][6]);payload.ops.find(o=>o.type==='script_assignment_v1').revision=99;bad[at][6]=JSON.stringify(payload);fail(()=>api.replay(init(),bad),'tampered revision rejected');
const bad2=clone(journal),pl=JSON.parse(bad2[at][6]);const op=pl.ops.find(o=>o.type==='script_assignment_v1');pl.ops=pl.ops.filter(o=>o!==op);pl.ops.unshift(op);bad2[at][6]=JSON.stringify(pl);fail(()=>api.replay(init(),bad2),'unpaired assignment rejected');
const old=init();let oldResult=api.web({state:old},'101',api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:'a'.repeat(32),action:'next'})),now,staff,admins,'old',true,true);ck(oldResult.ok&&!oldResult.snapshot.card.campaignPreview&&!old.scriptAssignments,'legacy no registry unchanged');
console.log(JSON.stringify({passed:n}));
