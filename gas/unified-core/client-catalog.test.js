// node gas/unified-core/client-catalog.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,catalog:clientCatalog_,parse:webParse_,web:webPlan_,apply:apply_,row:analyticsCheckRow_};')({log:()=>{}});
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:65},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i===0?'Мария':i===1?'Анна':i===2?'Сергей':i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z';
 let seq=0;const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const query={query:'',scope:'all',stage:'all',offset:0};
 const go=(a,r)=>api.web({state:s},a,r,now,staff,admins,JSON.stringify(r.command),true,true);
 const page=(a,fields={})=>go(a,req('catalog',{...query,...fields})).catalog;
 const before=JSON.stringify(s),p=page('101');ck(p.total===65&&p.rows.length===20&&p.hasNext&&!p.hasPrevious,'page 1');
 ck(JSON.stringify(s)===before,'read no mutation');ck(!p.rows.some(r=>'phone'in r||'history'in r||'owner'in r),'minimal rows');
 const p2=page('101',{offset:20});ck(p2.rows.length===20&&!p2.rows.some(r=>p.rows.some(x=>x.id===r.id)),'page 2');
 ck(page('101',{offset:100}).offset===60,'clamp out of range');
 ck(page('101',{query:'иванова мария'}).total===1,'FIO case insensitive');
 ck(page('101',{query:'+1 (202) 555-0101'}).rows[0].id==='demo-02','phone normalized');
 ck(page('101',{query:'01'}).total===0,'short phone search rejected as match');
 ck(!req('catalog',{...query,scope:'foreign'})&&!req('catalog',{...query,stage:'__proto__'})&&!req('catalog',{...query,offset:1})&&!req('catalog',{...query,query:'a'.repeat(81)}),'invalid parameters');
 const free=page('101',{query:'Мария'}).rows[0];ck(free.canTake&&!free.canOpen,'free requires explicit take');
 ck(!go('101',req('open',{contactId:free.id,rev:free.rev})).ok,'cannot open free before take');
 const take=req('take',{contactId:free.id,rev:free.rev});const x=go('101',take);
 ck(x.ok&&x.row&&x.snapshot.card.id===free.id&&s.contacts[free.id].owner==='101','take claims');
 ck(x.snapshot.progress.count===0&&x.snapshot.plan.length===3,'take not contact, no extra allocation');
 const payload=JSON.parse(x.row[6]);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=payload.receipt;
 ck(go('101',take).replayed,'take retry');
 ck(!go('202',take).ok,'other employee stale claim rejected');
 ck(page('202',{query:'Мария'}).total===0&&page('202',{query:'0100'}).total===0,'foreign name and phone hidden');
 ck(!go('202',req('open',{contactId:free.id,rev:s.contacts[free.id].rev})).ok,'foreign direct open denied');
 ck(page('101',{scope:'mine'}).total===3&&page('101',{scope:'available'}).total===62,'scope counts');
 ck(page('101',{stage:'write'}).counts.write===65,'stage count');
 const replay=init();api.row(replay,payload.ops,x.row[0],x.row[2],payload.receipt);payload.ops.forEach(o=>api.apply(replay,o));
 ck(JSON.stringify(replay.contacts)===JSON.stringify(s.contacts)&&JSON.stringify(replay.plans)===JSON.stringify(s.plans),'take replay');
 s.cfg.paused=true;const f=page('202').rows[0];ck(!f.canTake&&!go('202',req('take',{contactId:f.id,rev:f.rev})).ok,'paused take denied');
 const own=s.contacts[free.id];own.status='optout';ck(page('101',{stage:'blocked'}).rows[0].canOpen===false,'excluded cannot open');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;