const fs=require('node:fs'),path=require('node:path');
function run(src){
 let n=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++};
 const api=new Function(src+'\nreturn {init:initial_,apply:apply_,web:webPlan_,profile:crmProfile_,normalize:crmProfileNormalize_,parse:webParse_,replay:replayCRMJournal_,admin:adminEdit_,grant:currentWorkGrant_};')();
 const now='2026-12-12T09:00:00Z',actor='101',staff=['101','202'],id='pilot-000001';
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,'Fixture {name}']);
 const seed=[[id,'Тест Мария','79000000001','new','',0,'','Мария','unknown','unknown','2026-10-01']];
 const build=()=>{const s=api.init(settings,seed,scripts);api.apply(s,{type:'contact',id,patch:{rev:1,owner:actor,status:'claimed',version:1}});return s;};
 const s=build(),c=s.contacts[id];let seq=0;const send=(a,action,extra={})=>{const q=api.parse(JSON.stringify({protocol:'crm-demo-v1',release:'1.2.0-r7',clientBuild:'r7.5.12',initData:a,action,requestId:(++seq).toString(16).padStart(32,'0'),...extra}));return q&&api.web({state:s},a,q,now,staff,[actor],'a'.repeat(64),true,true,true)};
 ck(send(actor,'home').snapshot.defaultMessenger==='wa','default WA');
 ck(!api.normalize({...api.profile(c),preferredMessenger:'other'}),'invalid preference rejected');
 const g=send(actor,'grant_permission',{contactId:id,rev:c.rev,channel:'wa',basis:'request',purpose:'Fixture purpose',evidence:'Fixture reference'});ck(g.ok&&api.grant(c,'2026-12-12')?.channel==='wa','WA grant setup');
 const edit=send(actor,'contact_edit',{contactId:id,rev:c.rev,profile:{...api.profile(c),preferredMessenger:'tg'}});ck(edit.ok&&edit.snapshot.card.contactProfile.preferredMessenger==='tg'&&JSON.parse(edit.row[6]).ops[0].type==='contact_profile_v3','persistent preference');
 ck(api.grant(c,'2026-12-12')?.channel==='wa'&&!send(actor,'contact_check',{contactId:id,rev:c.rev,channel:'tg'}).ok,'preference does not authorize or revoke WA');
 ck(send('202','admin_config',{version:s.cfg.version,field:'defaultMessenger',value:'max'}).code==='FORBIDDEN','staff cannot change team default');
 const conf=send(actor,'admin_config',{version:s.cfg.version,field:'defaultMessenger',value:'max'});ck(conf.ok&&conf.snapshot.defaultMessenger==='max'&&send('202','home').snapshot.defaultMessenger==='max','team setting visible to both');
 ck(c.preferredMessenger==='tg','team default does not overwrite preference');
 const clear=send(actor,'contact_edit',{contactId:id,rev:c.rev,profile:{...api.profile(c),preferredMessenger:''}});ck(clear.ok&&!c.preferredMessenger&&clear.snapshot.defaultMessenger==='max','clear inherits team');
 const restored=build();api.replay(restored,[g.row,edit.row,conf.row,clear.row]);ck(JSON.stringify(restored.contacts)===JSON.stringify(s.contacts)&&restored.cfg.defaultMessenger==='max','replay exact');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
