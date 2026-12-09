// node gas/unified-core/qa-hardening.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,plan:plan_,due:chatDueContacts_,reminder:reminderDue_,options:reportOptions_,campaign:analyticsCampaign_,period:analyticsPeriod_};')();
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Original',goal:'Feedback'},contacts=Array.from({length:6},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00Z';
 const go=(a,input,kind='callback',enabled=true)=>api.plan(s,{actor:a,input,kind,analyticsEnabled:enabled,creditEnabled:false,compact:true},now,staff,admins);
 ck(!go('202','report','callback',false).response.text.includes('101:'),'legacy role privacy');
 ck(go('101','report','callback',false).response.text.includes('202:'),'legacy admin team');
 go('101','next');const c=s.contacts['demo-01'],old=c.version;
 go('101','admin:campaign:start:1');go('101','New campaign','message');
 ck(api.campaign(s,s.cfg.version).key==='campaign:2','new campaign');
 go('101','a:'+c.id+':'+c.rev+':refresh','callback',false);ck(c.version===old,'flag off must not move existing campaign');
 ck(go('101','e:2:campaign','callback',false).response.text.includes('Переименование'),'explicit campaign choices remain available');
 go('101','admin:campaign:rename:2','callback',false);go('101','Renamed again','message',false);
 ck(api.campaign(s,s.cfg.version).key==='campaign:2'&&s.cfg.campaign==='Renamed again','rename remains safe in rollback mode');
 Object.assign(c,{owner:'101',status:'claimed',due:''});s.followups[c.id]={due:'2026-12-08T21:00:00Z'};
 Object.assign(s.contacts['demo-02'],{owner:'101',status:'waiting',due:'2026-12-09T20:00:00Z'});
 Object.assign(s.contacts['demo-03'],{owner:'101',status:'ready',due:'2026-12-11T08:00:00Z'});
 Object.assign(s.contacts['demo-04'],{owner:'202',status:'waiting',due:'2026-12-09T08:00:00Z'});
 const list=api.due(s,'101',now);ck(list.map(x=>x.id).join(',')==='demo-01,demo-02','tracked claimed due and MSK today, not foreign/future');
 ck(api.reminder(s,'101',now).due===2&&api.reminder(s,'101',now).overdue===0,'hub and reminders agree');
 const t=api.init(settings,contacts,scripts);t.versions={1:{campaign:'A'},2:{campaign:'A'},3:{campaign:'B'},4:{campaign:'A'},5:{campaign:'C',campaignIdentity:{id:'campaign:5'}},6:{campaign:'C2',campaignIdentity:{id:'campaign:5'}}};t.cfg={version:6,campaign:'C2'};
 const options=api.options(t,'101',staff,admins).campaigns;
 ck(options.map(x=>x.key).join(',')==='campaign:5,legacy-epoch:4,legacy-epoch:3,legacy-epoch:1','linear campaign index matches epochs');
 ck(options.every(x=>x.key===api.campaign(t,Number(x.key.split(':')[1])).key),'canonical ID parity');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
