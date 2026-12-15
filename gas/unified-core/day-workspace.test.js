// node gas/unified-core/day-workspace.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,day:dayWorkspace_,snapshot:webSnapshot_,stage:stage_,stages:STAGES,touched:touched_,quality:creditQuality_,web:webPlan_,parse:webParse_};')({log:()=>{}});
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),now='2026-12-09T08:00:00.000Z',d='2026-12-09',staff=['101','202'],admins=['101'];
 const set=(i,patch)=>Object.assign(s.contacts['demo-'+String(i).padStart(2,'0')],{owner:'101',version:1},patch);
 ck(api.day(s,'101',now).rows.length===0,'no plan no fabrication');
 set(1,{status:'claimed'});set(2,{status:'waiting',phase:'follow',due:'2026-12-08T10:00:00Z'});
 set(3,{status:'waiting',phase:'follow',due:'2026-12-09T20:00:00Z'});
 set(4,{status:'queued'});set(5,{status:'waiting',phase:'follow',due:'2026-12-15T08:00:00Z'});
 set(6,{status:'optout'});set(7,{owner:'202',status:'waiting',phase:'follow',due:'2026-12-08T08:00:00Z'});
 set(8,{status:'ready',phase:'reply',due:''});set(9,{status:'closed'});set(10,{status:'waiting',phase:'follow',due:''});
 s.plans['101:'+d]={quota:3,ids:['demo-01','demo-04','demo-05','demo-06','demo-09','demo-10'],analytics:{schema:2,scope:'person_day',configVersion:1}};
 s.followups['demo-10']={due:'2026-12-08T21:00:00Z',goal:'schedule'};
 s.interactions['synthetic']={day:d,actor:'101',clientId:'demo-03',facts:{confirmedContact:true},actionKey:'synthetic'};
 const before=JSON.stringify(s),w=api.day(s,'101',now),row=id=>w.rows.find(r=>r.id==='demo-'+id);
 ck(JSON.stringify(s)===before,'projection read only');ck(w.planSize===6&&w.planDone===0&&w.contacted===1,'roster vs quota vs reach');
 ck(row('01').group==='active'&&row('02').group==='overdue','active and overdue');
 ck(row('03').group==='today'&&row('03').done&&!row('03').inPlan,'today can also have counted contact');
 ck(row('04').group==='remaining'&&row('05').group==='deferred','remaining and future');
 ck(row('06').group==='excluded'&&!row('06').canOpen,'optout not openable');
 ck(!row('07'),'foreign absent');ck(row('08').group==='today','ready no date');
 ck(row('09').group==='excluded'&&row('09').canOpen,'closed history accessible');
 ck(row('10').group==='today'&&row('10').goal==='Подобрать занятие'&&row('10').tracked,'tracked due survives claim');
 ck(w.rows.length===new Set(w.rows.map(r=>r.id)).size,'no duplicates');
 ck(Object.values(w.groups).reduce((a,b)=>a+b,0)===w.rows.length,'group totals');
 const q=api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:'a'.repeat(32),action:'open',contactId:'demo-02',rev:s.contacts['demo-02'].rev}));
 ck(api.web({state:s},'101',q,now,staff,admins,'b'.repeat(64)).snapshot.card.id==='demo-02','open own off plan read only');
 ck(!api.web({state:s},'202',q,now,staff,admins,'b'.repeat(64)).ok,'foreign rejected');
 s.cfg.paused=true;ck(api.day(s,'101',now).rows.find(r=>r.id==='demo-04').group==='deferred','pause');
 ck(w.activeId==='demo-01','authoritative active card');
 s.cfg.paused=false;
 set(11,{status:'waiting',phase:'follow',due:''});s.plans['101:'+d].ids.push('demo-11');
 ck(api.day(s,'101',now).rows.find(r=>r.id==='demo-11').group==='waiting','unknown due not new task');
 set(8,{status:'ready',phase:'reply',due:'2026-12-10T08:00:00Z'});
 ck(!api.day(s,'101',now).rows.some(r=>r.id==='demo-08'),'future ready not due off plan');
 set(12,{status:'waiting',phase:'first',due:'2026-12-08T08:00:00Z'});s.cfg.paused=true;
 ck(!api.day(s,'101',now).rows.some(r=>r.id==='demo-12'),'paused first contact not actionable');
 // PERF-06B0: compare each shared projection with independent, non-indexed calculations.
 s.cfg.paused=false;
 const checkSnapshot=actor=>{
  const before=JSON.stringify(s),snap=api.snapshot(s,actor,now,null),t=api.touched(s,actor,d),quality=api.quality(s,actor,d);
  ck(JSON.stringify(s)===before,'snapshot remains read only');
  ck(JSON.stringify(snap.dayWorkspace)===JSON.stringify(api.day(s,actor,now)),'shared workspace equals independent projection');
  ck(snap.progress.count===t.size&&snap.progress.basis===quality.basis&&snap.progress.legacyActivityRows===quality.legacyActivityRows,'progress matches independent credit');
  ck(snap.plan.every(r=>r.done===t.has(r.id)&&r.stage===api.stages[api.stage(s,s.contacts[r.id])].label),'plan matches linear stage and credit');
  ck(!snap.card||snap.card.stage===api.stages[api.stage(s,s.contacts[snap.card.id])].label,'active card matches linear stage');
  ck(snap.plan.every(r=>s.contacts[r.id].owner===actor)&&snap.dayWorkspace.rows.every(r=>s.contacts[r.id].owner===actor),'no foreign rows');
  return snap;
 };
 checkSnapshot('101');checkSnapshot('202');
 // Synthetic same-contact history: latest relevant event wins; later note does not change stage.
 const activity=(kind,i)=>({id:'demo-10',actor:'101',day:d,at:now,kind,actionKey:'synthetic-'+i});
 s.activities.push(activity('first_sent',1),activity('reply',2),activity('feedback',3),activity('note',4));
 delete s.plans['101:'+d].analytics;
 const legacy=checkSnapshot('101'),legacyRow=legacy.plan.find(r=>r.id==='demo-10');
 ck(legacyRow.done&&legacyRow.stage===api.stages.feedback.label&&legacy.progress.basis==='legacy','legacy credit and last relevant stage preserved');
 // Recompute after state change; no cross-request state or shared cache.
 s.activities.push(activity('interest',5));
 const updated=checkSnapshot('101');
 ck(updated.plan.find(r=>r.id==='demo-10').stage===api.stages.interest.label,'next snapshot observes changed state');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;