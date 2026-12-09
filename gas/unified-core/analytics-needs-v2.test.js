// R5: expanded needs taxonomy, old record replay and denominators.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,apply:apply_,row:analyticsCheckRow_,period:analyticsPeriod_,recordTags:analyticsRecordTags_};')();
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Original',goal:'Feedback'},contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T12:00:00Z';let seq=0,n=0;const journal=[];
 const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,action,fields={},id)=>{const q=req(action,fields,id),r=api.web({state:s},a,q,now,staff,admins,JSON.stringify(q.command),true,true);if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 let c=go('101','next').snapshot.card;
 const fields={contactId:c.id,rev:c.rev,selected:['talked','interest'],note:'',stay:false,channel:'tg'};
 ck(!req('outcome',{...fields,needs:['bogus']}),'unknown code rejected');
 ck(!req('outcome',{...fields,needs:['evening','evening']}),'duplicate rejected');
 let first=go('101','outcome',{...fields,needs:['schedule']});ck(first.ok,'legacy category');
 c=go('202','next').snapshot.card;const next=go('202','outcome',{...fields,contactId:c.id,rev:c.rev,needs:['yoga','evening','weekends']});ck(next.ok,'new categories');
 const rec=Object.values(s.interactions).find(r=>r.actor==='202'&&r.needs.length);
 ck(rec.taxonomyVersion===2&&rec.needs.join(',')==='evening,weekends,yoga','canonical V2');
 ck(!api.recordTags({...rec,taxonomyVersion:1}),'old version rejects new tags');
 const replay=init();let old=0;
 for(const row of journal){const p=JSON.parse(row[6]);const o=p.ops.find(x=>x.type==='interaction_v2'&&x.record.actor==='101'&&x.record.needs.includes('schedule'));
   if(o){old++;o.record.taxonomyVersion=1;for(const a of p.ops.filter(a=>a.type==='activity'&&a.record.analyticsIntent))a.record.analyticsIntent.taxonomyVersion=1;}
   api.row(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));
 }
 ck(old===1,'mixed historical replay');
 const t=api.period(replay,{from:'2026-12-09',to:'2026-12-09'}).taxonomy.needs;
 ck(t.knownClients===2&&t.byCode.schedule.clients===1&&t.byCode.schedule.rate===0.5,'legacy denominator preserved');
 ck(t.byCode.evening.clients===1&&t.byCode.evening.denominator===1&&t.byCode.evening.rate===1,'expanded denominator excludes old');
 const personal=api.period(replay,{from:'2026-12-09',to:'2026-12-09',actor:'101'}).taxonomy.needs;
 ck(personal.byCode.evening.denominator===0&&personal.byCode.evening.rate===null,'no old demand inference');
 ck(t.byCode.morning.clients===0&&t.byCode.morning.denominator===1,'known zero in new group');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;