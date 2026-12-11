// r7.4.3 operations regression; synthetic only, never contacts actual clients.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
const ui=fs.readFileSync(path.join(__dirname,'pages/workspace.js'),'utf8');
function run(src,ui){
 const a=new Function(src+'\nreturn {init:initial_,apply:apply_,web:webPlan_,parse:webParse_,gate:workTransportGate_,maint:maintenanceProjection_,progress:progress_,report:report_,free:freeContacts_,tg:plan_,check:analyticsCheckRow_};')();
 const m={exports:{}};new Function('module',ui)(m);
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Synthetic',goal:'Test'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,'Synthetic {name}']);
 const rows=Array.from({length:2583},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Тест','unknown','unknown',i<1800?new Date(Date.UTC(2026,6,28)-i*86400000).toISOString().slice(0,10):'']);
 const now='2026-12-10T21:00:00Z',day='2026-12-11',st=a.init(settings,rows,scripts);let id=0,passed=0;
 const ck=(v,msg)=>{if(!v)throw Error(msg);passed++},journal=[];
 const req=(action,fields={},build='r7.4.3')=>a.parse(JSON.stringify({protocol:'crm-demo-v1',release:'1.2.0-r7',clientBuild:build,initData:'synthetic',requestId:(++id).toString(16).padStart(32,'0'),action,...fields}));
 const go=(action,fields={},actor='101')=>{const q=req(action,fields),x=a.web({state:st},actor,q,now,['101','202'],['101'],String(id).padStart(64,'0'),true,true);if(x.row){journal.push(x.row);st.seen.add(x.row[0]);st.webReceipts[x.row[0]]=JSON.parse(x.row[6]).receipt;}return x;};
 ck(!a.progress(st,'101',day).includes('Прежняя методика'),'no false midnight legacy');
 ck(a.report(st,day,['101'],'101').text.includes('План ещё не сформирован'),'report no plan');
 ck(a.gate({mode:'PILOT'},req('home',{},'r7.4.1'),{getProperty:()=>null})==='VERSION','old UI gate');
 ck(a.gate({mode:'PILOT'},req('plan'),{getProperty:()=>'yes'})==='DISABLED','maintenance');
 ck(a.gate({mode:'PILOT'},req('home'),{getProperty:()=>'yes'})===null,'maintenance read');
 const start=go('plan');ck(start.ok&&start.snapshot.plan.length===10&&start.snapshot.progress.count===0,'plan 10 no credit');
 ck(start.snapshot.plan.map(r=>r.id).join(',')===rows.slice(0,10).map(r=>r[0]).join(','),'rank order');
 const repeat=go('plan');ck(repeat.snapshot.plan.map(r=>r.id).join(',')===start.snapshot.plan.map(r=>r.id).join(','),'stable plan');
 const next=go('next');let c=next.snapshot.card;ck(c?.communicationUnverified&&!c.canSend&&!c.canContact&&c.canRecord,'card');
 ck(!go('open',{contactId:c.id,rev:c.rev},'202').ok,'foreign scope');
 ck(!m.exports.contactDestination({snapshot:next.snapshot,view:'card'},'wa'),'unknown external destination blocked');
 const note=go('note',{contactId:c.id,rev:c.rev,note:'Synthetic note'});ck(note.ok&&note.snapshot.progress.count===0&&note.snapshot.card.lastNote==='Synthetic note','note no credit');c=note.snapshot.card;
 const outcome=go('outcome',{contactId:c.id,rev:c.rev,selected:['talked'],note:'Synthetic dialogue',stay:true,channel:'call'});ck(outcome.ok&&outcome.snapshot.progress.count===1,'manual fact');
 const afterReply=outcome.snapshot.card;const logged=go('sent',{contactId:afterReply.id,rev:afterReply.rev,channel:'wa'});ck(logged.ok&&logged.snapshot.progress.count===1&&!st.contacts[afterReply.id].eligible,'actual manual send fact, no second credit or permission');
 const employeePlan=go('plan',{},'202');ck(employeePlan.ok&&employeePlan.snapshot.plan.length===10,'employee plan');
 ck(employeePlan.snapshot.plan.every(r=>!start.snapshot.plan.some(x=>x.id===r.id)),'employee plans disjoint');
 const employeeCard=go('next',{},'202').snapshot.card;
 ck(employeeCard.canGrantPermission&&!employeeCard.canArchiveTest,'employee can record basis but not archive');
 const grantFields={contactId:employeeCard.id,rev:employeeCard.rev,channel:'wa',basis:'request',purpose:'Synthetic requested response',evidence:'Synthetic documented request'};
 ck(!go('grant_permission',grantFields,'101').ok,'foreign grant rejected');
 const permitted=go('grant_permission',grantFields,'202');
 ck(permitted.ok&&permitted.snapshot.card.allowedChannel==='wa'&&permitted.snapshot.card.canContact,'employee verified channel');
 ck(m.exports.channelPermitted(permitted.snapshot,'wa',Date.parse(now))&&!m.exports.channelPermitted(permitted.snapshot,'tg',Date.parse(now)),'only verified channel');
 const granted=permitted.snapshot.card;
 const revoked=go('revoke_permission',{contactId:granted.id,rev:granted.rev},'202');
 ck(revoked.ok&&!revoked.snapshot.card.canContact,'employee revocation');
 const replay=a.init(settings,rows,scripts);for(const row of journal){const p=JSON.parse(row[6]);a.check(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>a.apply(replay,o));replay.seen.add(row[0]);replay.webReceipts[row[0]]=p.receipt;}
 ck(JSON.stringify(replay.contacts)===JSON.stringify(st.contacts)&&JSON.stringify(replay.plans)===JSON.stringify(st.plans),'journal replay');
 ck(Object.values(replay.contacts).every(c=>c.eligible===false),'flags immutable');
 const short=a.init(settings,rows,scripts);a.apply(short,{type:'plan',key:'101:'+day,plan:{quota:10,ids:[],analytics:{schema:2,scope:'person_day',configVersion:1}}});
 const x=a.web({state:short},'101',req('plan'),now,['101'],['101'],'a'.repeat(64),true,true);ck(x.ok&&x.snapshot.plan.length===10&&x.snapshot.progress.basis==='confirmed','refill same-day empty plan');
 const old=a.init(settings,rows,scripts);a.apply(old,{type:'plan',key:'101:2026-12-10',plan:{quota:10,ids:[]}});ck(a.progress(old,'101','2026-12-10').includes('Прежняя методика'),'historical legacy retained');
 const paused=a.init(settings,rows,scripts);paused.cfg.paused=true;const pp=a.web({state:paused},'101',req('plan'),now,['101'],['101'],'a'.repeat(64),true,true);ck(pp.snapshot.plan.length===0,'paused plan stays empty');
 const skipState=a.init(settings,rows.slice(0,40),scripts);const skipGo=(action,fields={})=>a.web({state:skipState},'101',req(action,fields),now,['101'],['101'],'b'.repeat(64),true,true);let step=skipGo('next');let count=0;while(step.snapshot.card&&count<15){const c=step.snapshot.card;step=skipGo('skip',{contactId:c.id,rev:c.rev});ck(step.ok,'skip accepted');count++;}
 ck(count===10&&step.snapshot.plan.length===10&&step.snapshot.progress.count===0&&step.snapshot.dayWorkspace.internalAutoLimitReached===true,'internal replacements bounded at daily quota');
 ck(m.exports.internalLimit(step.snapshot),'UI stops automatic next when internal plan exhausted');
 ck(m.exports.transportResponse({protocol:'crm-demo-v1',release:'1.2.0-r7',ok:false,code:'REQUEST',requestId:null},{requestId:'a'}).code==='VERSION','old strict parser response classified as VERSION');
 ck(m.exports.transportResponse({protocol:'crm-demo-v1',release:'1.2.0-r7',ok:true,requestId:'a',build:'1.2.0-r7.4.1',snapshot:{mode:'PILOT'}},{requestId:'a'}).code==='VERSION','live build mismatch');
 ck(m.exports.transportResponse({protocol:'crm-demo-v1',release:'1.2.0-r7',ok:true,requestId:'a',build:'1.2.0-r7.4.3',snapshot:{mode:'PILOT'}},{requestId:'a'}).ok,'exact live build accepted');
 const frozen=a.maint({snapshot:{...next.snapshot,capabilities:{...next.snapshot.capabilities},card:{...next.snapshot.card}},catalog:{rows:[{canTake:true,canOpen:true}]}},true);
 ck(frozen.snapshot.workMaintenance&&!frozen.snapshot.card.canRecord&&!frozen.snapshot.card.canNote&&!frozen.snapshot.card.canSend&&!frozen.snapshot.card.canContact&&!frozen.catalog.rows[0].canTake&&frozen.catalog.rows[0].canOpen,'maintenance projection preserves read only access');
 ck(next.snapshot.card.canRecord,'projection never changes persisted state');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src,ui)}));module.exports=run;
