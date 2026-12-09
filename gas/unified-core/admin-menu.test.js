// R3 administration and role checks, synthetic only.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_};')();
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Original',goal:'Feedback'},contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T12:00:00Z';let seq=0,n=0;
 const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,action,fields={},id,enabled=true,roles=admins)=>{const q=req(action,fields,id),r=api.web({state:s},a,q,now,staff,roles,JSON.stringify(q.command),enabled,true);if(r.row){s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 ck(go('101','home').snapshot.admin.version===1,'admin projection');ck(!go('202','home').snapshot.admin,'staff no admin data');
 ck(!go('101','home',{},undefined,false).snapshot.admin,'flag off');
 const edit={version:1,field:'quota',value:5};
 ck(go('202','admin_config',edit).code==='FORBIDDEN','no privilege');ck(go('101','admin_config',edit,undefined,false).code==='DISABLED','flag gate');
 ck(!req('admin_config',{...edit,value:51})&&!req('admin_config',{...edit,field:'__proto__'}),'validation');
 const next=go('101','next'),old=next.snapshot.card;ck(next.snapshot.progress.quota===2,'original plan');
 const id='e'.repeat(32),r=go('101','admin_config',edit,id);
 ck(r.ok&&r.snapshot.admin.quota===5&&r.snapshot.progress.quota===2,'quota version and old plan');
 ck(go('101','admin_config',edit,id).replayed&&s.cfg.version===2,'idempotent');
 ck(go('101','admin_config',edit,id,true,[]).code==='FORBIDDEN','revoked admin replay denied');
 ck(go('101','admin_config',edit).code==='STALE','stale config rejected');
 const rename=go('101','admin_config',{version:2,field:'campaign_rename',value:'Renamed'});
 ck(rename.ok&&rename.snapshot.admin.campaignKey==='legacy-epoch:1','rename preserves campaign');
 const start=go('101','admin_config',{version:3,field:'campaign_start',value:'Renamed'});
 ck(start.ok&&start.snapshot.admin.campaignKey==='campaign:4'&&s.contacts[old.id].version===1,'new ID, old contact pinned');
 ck(go('101','admin_config',{version:4,field:'first',value:'New script {name}'}).snapshot.admin.templates.first==='New script {name}','script');
 ck(!req('admin_config',{version:5,field:'first',value:'{name}'.repeat(4)}),'expanded bound');
 ck(!go('101','admin_config',{version:5,field:'goal',value:'Feedback'}).ok,'no-op');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;