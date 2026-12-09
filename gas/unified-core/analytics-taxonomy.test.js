// node gas/unified-core/analytics-taxonomy.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,apply:apply_,plan:plan_,parse:webParse_,web:webPlan_,period:analyticsPeriod_,campaign:analyticsCampaign_,config:analyticsConfig_,row:analyticsCheckRow_};')({log:()=>{}});
 let n=0;const ck=(v,m)=>{if(!v)throw Error(m);n++};const throws=(f,m)=>{let hit=false;try{f()}catch(_){hit=true}ck(hit,m)};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:10},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z',range={from:'2026-12-09',to:'2026-12-09'},journal=[];
 let seq=0;const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,r,enabled=true)=>{ck(!!r,'valid request');const x=api.web({state:s},a,r,now,staff,admins,JSON.stringify(r.command).length.toString(16).padStart(64,'0'),enabled);
   if(x.row){journal.push(x.row);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=JSON.parse(x.row[6]).receipt;}return x;};
 let c=go('101',req('next')).snapshot.card;
 const base={contactId:c.id,rev:c.rev,selected:['talked','objection','interest'],note:'Test',stay:true,channel:'wa'};
 ck(!req('outcome',{...base,reasons:['unknown']}),'unknown code denied');
 ck(!req('outcome',{...base,reasons:['price','price']}),'duplicate code denied');
 ck(!req('outcome',{...base,reasons:null}),'null denied');
 ck(!req('outcome',{...base,needs:[{}]}),'non string denied');
 ck(!req('outcome',{...base,selected:['interest'],reasons:['price']}),'reason requires objection');
 ck(!req('outcome',{...base,selected:['call_missed'],channel:'call',needs:['online']}),'missed no tags');
 ck(!req('sent',{contactId:c.id,rev:c.rev,channel:'wa',reasons:['price']}),'wrong action denied');
 ck(JSON.stringify(req('outcome',base).command)===JSON.stringify(req('outcome',{...base,reasons:[],needs:[]}).command),'old digest shape preserved');
 const r=req('outcome',{...base,reasons:['price','schedule'],needs:['online','schedule']});
 ck(JSON.stringify(r.command)===JSON.stringify(req('outcome',{...base,reasons:['schedule','price'],needs:['schedule','online']}).command),'canonical ordering');
 const before=journal.length;
 ck(go('101',r,false).code==='DISABLED'&&journal.length===before,'flag off no silent loss');
 ck(!go('202',r).ok&&journal.length===before,'foreign contact no mutation');
 let x=go('101',r);ck(x.ok&&journal.length===before+1,'one journal row');
 let record=Object.values(s.interactions)[0];ck(record.schema===2&&record.reasons.join(',')==='schedule,price'&&record.needs.join(',')==='schedule,online','versioned facts');
 ck(go('101',r,false).replayed&&journal.length===before+1,'retry after flag off');
 let t=api.period(s,range).taxonomy;
 ck(t.reasons.eligibleClients===1&&t.reasons.knownClients===1&&t.reasons.byCode.price.rate===1&&t.reasons.byCode.schedule.rate===1,'multi reason denominator');
 ck(t.needs.knownClients===1&&t.needs.byCode.online.clients===1,'needs');
 c=x.snapshot.card;x=go('101',req('outcome',{...base,contactId:c.id,rev:c.rev,selected:['talked','objection'],reasons:['price'],needs:[],stay:true}));
 t=api.period(s,range).taxonomy;ck(t.reasons.byCode.price.clients===1&&t.reasons.eligibleClients===1,'same person dedup');
 c=x.snapshot.card;x=go('101',req('outcome',{...base,contactId:c.id,rev:c.rev,selected:['talked','not_now'],reasons:['location'],needs:['individual'],stay:false}));
 ck(api.period(s,range).taxonomy.reasons.byCode.location.clients===1,'next reason');
 ck(go('101',req('undo',{undoKey:x.snapshot.undoKey}),false).ok,'undo after flag off');
 ck(api.period(s,range).taxonomy.reasons.byCode.location.clients===0,'void not counted');
 const c2=go('202',req('next')).snapshot.card;go('202',req('outcome',{contactId:c2.id,rev:c2.rev,selected:['talked','objection'],note:'unknown reason',stay:false,channel:'tg'}));
 t=api.period(s,range).taxonomy;ck(t.reasons.eligibleClients===2&&t.reasons.knownClients===1&&t.reasons.unknownClients===1&&t.reasons.coverage===0.5,'unknown denominator');
 ck(api.period(s,{...range,actor:'202'}).taxonomy.reasons.byCode.price.rate===null,'no known reason rate');
 ck(api.period(s,{...range,channel:'tg'}).taxonomy.needs.knownClients===0,'channel scoped');
 ck(!JSON.stringify(t).includes('unknown reason'),'no raw notes');
 const config=(values,mode)=>{const op={type:'config',config:api.config(s,values,mode)};api.apply(s,op);return op;};
 const initial=api.campaign(s,1).key;
 config({quota:5});ck(api.campaign(s,2).key===initial,'quota change same campaign');
 config({campaign:'Renamed'},'rename');ck(api.campaign(s,3).key===initial&&api.campaign(s,1).label==='Test','explicit rename preserves history');
 config({campaign:'Renamed'},'start');ck(api.campaign(s,4).key!==initial,'same title distinct explicit start');
 config({campaign:'Test'});ck(api.campaign(s,5).key!==initial,'legacy title edit starts new');
 config({goal:'New goal'});ck(api.campaign(s,6).key===api.campaign(s,5).key,'goal stable ID');
 const forged={...s.cfg,version:7,campaignIdentity:{id:initial,transition:'start'}};
 throws(()=>api.apply(s,{type:'config',config:forged}),'ID reuse denied');
 const erased={...s.cfg,version:7};delete erased.campaignIdentity;throws(()=>api.apply(s,{type:'config',config:erased}),'identity disappearance denied');
 ck(api.period(s,{...range,campaignKey:initial}).taxonomy.reasons.knownClients===1,'historical filtering stable');
 const replay=init();let mixed=false;
 for(const row of journal){const p=JSON.parse(row[6]);const o=p.ops.find(o=>o.type==='interaction_v2'&&o.record.reasons.length===0&&o.record.needs.length===0);
   if(o&&!mixed){o.type='interaction_v1';o.record.schema=1;delete o.record.taxonomyVersion;delete o.record.needs;
     for(const a of p.ops.filter(a=>a.type==='activity'&&a.record.analyticsIntent)){delete a.record.analyticsIntent.taxonomyVersion;delete a.record.analyticsIntent.reasons;delete a.record.analyticsIntent.needs;}mixed=true;}
   api.row(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));
 }
 ck(mixed&&Object.values(replay.interactions).some(r=>r.schema===1),'v1 replay compatibility');
 ck(JSON.stringify(api.period(replay,range).taxonomy)===JSON.stringify(t),'mixed replay same report');
 const tampered=JSON.parse(journal.find(r=>JSON.parse(r[6]).ops.some(o=>o.type==='interaction_v2'))[6]);const op=tampered.ops.find(o=>o.type==='interaction_v2');op.record.reasons=['format'];
 const beforeReplay=init();JSON.parse(journal[0][6]).ops.forEach(o=>api.apply(beforeReplay,o));
 for(const a of tampered.ops){if(a===op){throws(()=>api.apply(beforeReplay,a),'forged taxonomy fails intent proof');break;}api.apply(beforeReplay,a);}
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;