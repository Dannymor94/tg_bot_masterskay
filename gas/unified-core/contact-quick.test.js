const fs=require('node:fs'),path=require('node:path');
function run(src){
 let n=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++};
 const api=new Function(src+'\nreturn {init:initial_,apply:apply_,web:webPlan_,profile:crmProfile_,replay:replayCRMJournal_,grant:currentWorkGrant_,evidence:permissionEvidenceCurrent_,evidenceOp:permissionEvidenceOp_,target:crmProfileTarget_};')();
 const now='2026-12-12T09:00:00Z',actor='101',staff=['101','202'],id='pilot-000001';
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,'Fixture {name}']);
 const seed=[[id,'Тест Мария','79000000001','new','',0,'','Мария','unknown','unknown','2026-10-01']];
 const evidence={basis:'request',channels:['wa','tg'],purpose:'Fixture purpose',evidence:'Fixture reference',expiresDay:'2026-12-15',verifiedAt:now,verifiedBy:actor};
 const build=()=>{const s=api.init(settings,seed,scripts);api.apply(s,{type:'contact',id,patch:{rev:1,owner:actor,status:'claimed',version:1}});api.apply(s,api.evidenceOp(s,id,1,actor,now,evidence,[actor]));return s;};
 let seq=0;const req=(s,action,extra={})=>({requestId:(++seq).toString(16).padStart(32,'0'),command:{action,contactId:id,rev:s.contacts[id].rev,...extra}});
 const send=(s,action,extra={})=>api.web({state:s},actor,req(s,action,extra),now,staff,[actor],'a'.repeat(64),true,true,true);
 const s=build(),c=s.contacts[id],grant=send(s,'evidence_use',{channel:'wa'});ck(grant.ok&&api.grant(c,'2026-12-12')?.channel==='wa','existing WA grant');
 const first=send(s,'contact_edit',{profile:{...api.profile(c),tg:'@new_fixture'}});ck(first.ok&&JSON.parse(first.row[6]).ops[0].type==='contact_profile_v2','v2 event');
 ck(api.grant(c,'2026-12-12')?.channel==='wa'&&c.permissionEvidence.evidence.channels.join()==='wa','WA preserved TG narrowed');
 ck(c.permissionEvidence.evidence.verifiedAt===now&&c.permissionEvidence.evidence.verifiedBy===actor,'original verification retained');
 ck(!api.evidence(c,'2026-12-12','tg',evidence.purpose),'new TG not authorized');
 const second=send(s,'contact_edit',{profile:{...api.profile(c),max:c.phone}});ck(second.ok&&api.target(c,'max')===c.phone&&api.grant(c,'2026-12-12')?.channel==='wa','same MAX phone preserves WA');
 ck(!api.evidence(c,'2026-12-12','max',evidence.purpose),'MAX not automatically authorized');
 const restored=build();api.replay(restored,[grant.row,first.row,second.row]);ck(JSON.stringify(restored.contacts)===JSON.stringify(s.contacts),'v2 journal deterministic');
 const old=build();api.replay(old,[grant.row]);const v1=first.row.slice(),data=JSON.parse(v1[6]);data.ops[0].type='contact_profile_v1';v1[6]=JSON.stringify(data);api.replay(old,[v1]);ck(old.contacts[id].permissionEvidence.evidence===null&&!old.contacts[id].workGrant,'v1 retains legacy full revocation');
 const third=send(s,'contact_edit',{profile:{...api.profile(c),phone:'+79000000002'}});ck(third.ok&&!c.workGrant&&c.permissionEvidence.evidence===null,'main phone conservatively resets all');
 const d=build(),dc=d.contacts[id];const g=send(d,'evidence_use',{channel:'tg'});ck(g.ok&&api.grant(dc,'2026-12-12')?.channel==='tg','TG grant setup');
 const changed=send(d,'contact_edit',{profile:{...api.profile(dc),tg:'@another_fixture'}});ck(changed.ok&&!dc.workGrant&&dc.permissionEvidence.evidence.channels.join()==='wa','changed granted TG revoked only');
 const e=build(),ec=e.contacts[id];const a=send(e,'evidence_use',{channel:'wa'});ck(a.ok,'WA grant setup');const b=send(e,'contact_edit',{profile:{...api.profile(ec),wa:'-'}});ck(b.ok&&!ec.workGrant&&ec.permissionEvidence.evidence.channels.join()==='tg','disabled WA revokes WA only');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
