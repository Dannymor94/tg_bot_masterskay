// Synthetic FLOW tests; no GAS calls.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,apply:apply_,catalog:clientCatalog_};')();
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:36},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+String(i+1).padStart(2,'0'),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T12:00:00Z';let seq=0,n=0;
 const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,action,fields={},id)=>{const q=req(action,fields,id),r=api.web({state:s},a,q,now,staff,admins,JSON.stringify(q.command),true,true);if(r.row){s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 ck(!req('extra',{count:100}),'bounded extra');ck(!go('101','extra',{count:5}).ok,'no plan');
 let r=go('101','next');ck(r.snapshot.progress.quota===2,'base quota');ck(!go('101','extra',{count:5}).ok,'not before goal');
 for(let i=0;i<2;i++){let c=r.snapshot.card;ck(!!c,'active contact');r=go('101','sent',{contactId:c.id,rev:c.rev,channel:'tg'});ck(r.ok,'send');}
 ck(r.snapshot.progress.count===2,'goal reached');
 const count=Object.values(s.contacts).filter(c=>c.owner==='101').length,id='e'.repeat(32);
 const ex=go('101','extra',{count:5},id);ck(ex.ok&&ex.snapshot.progress.quota===2&&ex.snapshot.progress.count===2,'extra unchanged goal/credit');
 ck(Object.values(s.contacts).filter(c=>c.owner==='101').length===count+5,'exact extra allocation');
 ck(go('101','extra',{count:5},id).replayed&&Object.values(s.contacts).filter(c=>c.owner==='101').length===count+5,'retry no duplicate');
 const other=go('202','next');ck(other.snapshot.card&&s.contacts[other.snapshot.card.id].owner==='202','separate owner');
 const next=go('101','next');ck(next.snapshot.card&&s.contacts[next.snapshot.card.id].owner==='101','continue beyond target');
 const c=next.snapshot.card,after=go('101','sent',{contactId:c.id,rev:c.rev,channel:'wa'});
 ck(after.snapshot.progress.count===3&&after.snapshot.progress.quota===2&&after.snapshot.extra.aboveGoal===1,'above target actual count');
 s.cfg.paused=true;ck(!go('101','extra',{count:1}).ok,'pause');s.cfg.paused=false;
 const q={query:'',scope:'all',stage:'all',offset:0,pageSize:10},before=JSON.stringify(s),p=go('101','catalog',q).catalog;
 ck(p.rows.length===10&&p.offset===0&&p.hasNext,'first ten');const p2=go('101','catalog',{...q,offset:10,generation:p.generation}).catalog;
 ck(p2.rows.length===10&&p2.offset===10&&!p2.reset&&!p2.rows.some(x=>p.rows.some(y=>x.id===y.id)),'next ten no duplicate');
 ck(JSON.stringify(s)===before,'catalog read only');
 ck(!req('catalog',{...q,offset:10}),'generation required');
 go('101','extra',{count:1});const reset=go('101','catalog',{...q,offset:10,generation:p.generation}).catalog;
 ck(reset.reset&&reset.offset===0&&reset.rows.length===10,'changed journal reset');
 ck(go('101','catalog',{query:'',scope:'all',stage:'all',offset:0}).catalog.pageSize===20,'legacy page preserved');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;