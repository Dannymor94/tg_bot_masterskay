const fs=require('node:fs'),path=require('node:path');
async function run(src,ui,html){
 const a=new Function(src+'\nreturn {init:initial_,apply:apply_,web:webPlan_,parse:webParse_,evidence:permissionEvidenceWeb_,check:analyticsCheckRow_,day:day_};')();
 const m={exports:{}};new Function('module',ui)(m);const U=m.exports;
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,'Generic campaign script']);
 const rows=Array.from({length:30},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Тест','unknown','unknown',i===29?'2025-01-01':'2026-12-01']);
 const st=a.init(settings,rows,scripts),now='2026-12-11T09:00:00Z',cfg={mode:'PILOT',staff:['101','202'],admins:['101']},props={getProperty:()=> 'yes'},journal=[];let serial=0,n=0;
 const ck=(x,label)=>{if(!x)throw Error(label);n++};
 const req=(action,fields={})=>({requestId:(++serial).toString(16).padStart(32,'0'),command:{action,...fields}});
 const execute=(actor,q,on=true)=>{
  const digest=q.requestId.padStart(64,'0'),r=['evidence_search','evidence_view','evidence_verify','evidence_revoke'].includes(q.command.action)?a.evidence({state:st},cfg,on?props:{getProperty:()=>null},actor,q,now,false,digest):a.web({state:st},actor,q,now,cfg.staff,cfg.admins,digest,true,true,on);
  if(r.row){journal.push(r.row);st.seen.add(r.row[0]);st.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}
  return {...r,requestId:q.requestId};
 };
 const go=(actor,action,fields={},on=true)=>execute(actor,req(action,fields),on);
 const id=rows[29][0],fields={contactId:id,rev:0,basis:'request',channels:['wa','tg'],purpose:'Reply to client request',evidence:'Fixture record 001',expiresDay:'2026-12-12',script:'Hello {name}, requested information'};
 ck(go('202','evidence_search',{query:'Тест 30'}).code==='FORBIDDEN','employee search denied');
 const found=go('101','evidence_search',{query:'Тест 30'});ck(found.ok&&found.permissionSearch.rows.some(r=>r.id===id),'admin finds client without ownership');
 ck(go('101','evidence_verify',fields,false).code==='DISABLED','default gate off');
 const created=go('101','evidence_verify',fields);ck(created.ok&&created.permission.rev===1&&!st.contacts[id].owner,'verify without assignment');
 const p1=go('202','plan');ck(p1.ok&&p1.snapshot.plan[0].id===id,'permission priority before warmth');
 ck(p1.snapshot.dayWorkspace.communicationReady===1&&p1.snapshot.dayWorkspace.internalOnly===9&&p1.snapshot.progress.count===0,'separate lane counts, no false credit');
 const groups=U.daySections(p1.snapshot);ck(groups.some(x=>x.label.includes('общение'))&&groups.some(x=>x.label.includes('подготовка базы')),'separate UI lanes');
 const p2=go('101','plan');ck(p2.snapshot.plan.length===10&&p2.snapshot.plan.every(x=>!p1.snapshot.plan.some(y=>y.id===x.id)),'disjoint plans');
 let c=go('202','next').snapshot.card;ck(c.id===id&&c.canUseEvidence&&!c.canContact&&!c.canGrantPermission&&c.script==='Hello Тест, requested information','approved script, no generic script');
 const open=go('202','open',{contactId:id,rev:c.rev});
 ck(U.channelAvailable(open.snapshot,'wa',Date.parse(now))&&!U.channelAvailable(open.snapshot,'call',Date.parse(now))&&!U.contactDestination({snapshot:open.snapshot,view:'card'},'wa'),'potential scope not actual grant');
 ck(!go('202','evidence_use',{contactId:id,rev:c.rev,channel:'call'}).ok,'wrong channel denied');
 ck(!go('101','evidence_use',{contactId:id,rev:c.rev,channel:'wa'}).ok,'other owner denied');
 ck(!go('202','evidence_use',{contactId:id,rev:c.rev,channel:'wa'},false).ok,'use disabled');
 let r=go('202','evidence_use',{contactId:id,rev:c.rev,channel:'wa'});c=r.snapshot.card;ck(r.ok&&r.receipt.action==='evidence_use'&&c.allowedChannel==='wa'&&c.canContact,'scoped grant');
 const fresh=go('202','contact_check',{contactId:id,rev:c.rev,channel:'wa'});ck(fresh.ok&&!fresh.row,'fresh read-only validation');
 ck(go('202','contact_check',{contactId:id,rev:c.rev,channel:'tg'}).code==='STALE','wrong channel fresh check');
 ck(!go('202','open',{contactId:id,rev:c.rev},false).snapshot.card.canContact,'gate disables existing grant projection');
 const logged=go('202','sent',{contactId:id,rev:c.rev,channel:'wa',note:'Fixture fact',nextDueDay:'2026-12-15',nextGoal:'follow'});
 ck(logged.ok&&logged.snapshot.progress.count===1&&a.day(st.followups[id].due)==='2026-12-15','atomic outcome plus next date');
 ck(logged.snapshot.card?.id!==id,'advance after outcome');
 const oldRev=st.contacts[id].rev;const revoke=go('101','evidence_revoke',{contactId:id,rev:oldRev});ck(revoke.ok&&!st.contacts[id].workGrant,'revoke invalidates grant');
 ck(go('202','contact_check',{contactId:id,rev:oldRev,channel:'wa'}).code==='STALE','stale after revoke');
 ck(!go('202','grant_permission',{contactId:id,rev:st.contacts[id].rev,channel:'wa',basis:'request',purpose:'Reply to client request',evidence:'Fixture record 001'}).ok,'legacy bypass blocked');
 const replay=a.init(settings,rows,scripts);for(const row of journal){const x=JSON.parse(row[6]);a.check(replay,x.ops,row[0],row[2],x.receipt);x.ops.forEach(o=>a.apply(replay,o));replay.seen.add(row[0]);replay.webReceipts[row[0]]=x.receipt;}
 ck(JSON.stringify(replay.contacts)===JSON.stringify(st.contacts)&&JSON.stringify(replay.plans)===JSON.stringify(st.plans)&&JSON.stringify(replay.followups)===JSON.stringify(st.followups),'replay all journal events');
 const ctrl=U.createController(async q=>execute('101',{requestId:q.requestId,command:Object.fromEntries(Object.entries(q).filter(([k])=>k!=='requestId'))}),()=> (++serial).toString(16).padStart(32,'0'),()=>{});
 await ctrl.act('home');ctrl.navigate('admin');ck(ctrl.read().view==='admin','admin screen');
 await ctrl.act('evidence_search','Тест 30');const x=ctrl.read().evidenceAdmin.search.rows.find(r=>r.id===id);await ctrl.act('evidence_view',x);ck(ctrl.read().evidenceAdmin.selected.id===id,'admin controller search and selection');
 for(const [k,v] of Object.entries({channels:['tg'],basis:'request',purpose:'Reply to client request',evidence:'Fixture record 002',expiresDay:'2026-12-13',script:'Requested details {name}'}))ctrl.editEvidenceAdmin(k,v);
 ctrl.navigate('home');ck(ctrl.read().view==='admin'&&ctrl.read().dirty,'draft navigation guard');
 const saved=await ctrl.act('evidence_verify');ck(saved.ok&&saved.returnAdmin&&ctrl.read().stale&&!ctrl.read().dirty,'safe receipt then refresh');
 await ctrl.act('home');ctrl.navigate('admin');ck(ctrl.read().evidenceAdmin.selected.evidence.evidence.script==='Requested details {name}','admin approved script persisted');
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]);ck(new Set(ids).size===ids.length,'unique DOM ids');
 ck([...new Set([...ui.matchAll(/get\('([^']+)'\)/g)].map(m=>m[1]))].every(x=>ids.includes(x)),'static DOM references exist');
 return n;
}
if(require.main===module)run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'),fs.readFileSync(path.join(__dirname,'pages/workspace.js'),'utf8'),fs.readFileSync(path.join(__dirname,'pages/index.html'),'utf8')).then(passed=>console.log(JSON.stringify({passed}))).catch(e=>{console.error(e);process.exitCode=1;});module.exports=run;
