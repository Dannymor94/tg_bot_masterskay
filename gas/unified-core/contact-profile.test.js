const fs=require('node:fs'),path=require('node:path');
function run(src){
 let passed=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);passed++};
 const api=new Function(src+'\nreturn {init:initial_,apply:apply_,web:webPlan_,parse:webParse_,profile:crmProfile_,normalize:crmProfileNormalize_,target:crmProfileTarget_,matches:matches_,replay:replayCRMJournal_,provenance:analyticsCheckRow_,extend:pilotExtendPlan_,checkExtension:pilotExtendStateCheck_,headers:PILOT_CLIENT_HEADER_V2_};')();
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,'Fixture {name}']);
 const seeds=Array.from({length:3},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест Имя'+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Имя'+(i+1),'unknown','unknown','2026-10-01']);
 const id='pilot-000001',now='2026-12-12T09:00:00Z',actor='101',staff=['101','202'],admins=['101'];
 const build=()=>{const s=api.init(settings,seeds,scripts);api.apply(s,{type:'contact',id,patch:{rev:1,owner:actor,status:'claimed',version:1}});return s;};
 const s=build(),c=s.contacts[id],profile={...api.profile(c),fullName:'Тест Мария',firstName:'Мария',phone:'+79000000001',wa:'+79000000002',tg:'@example_test',max:'https://max.ru/u/fixture_123',lastVisitDay:'2026-12-01'};
 let seq=0;const request=(a,p,rev=1)=>({protocol:'crm-demo-v1',release:'1.2.0-r7',clientBuild:'r7.5.13',initData:a,action:'contact_edit',contactId:id,rev,profile:p,requestId:(++seq).toString(16).padStart(32,'0')});
 const send=(a,p,rev=1)=>{const req=api.parse(JSON.stringify(request(a,p,rev)));return req?api.web({state:s},a,req,now,staff,admins,'a'.repeat(64),true,true):null};
 ck(api.normalize({...profile,phone:'8 (900) 000-00-01'}).phone===profile.phone,'normalize Russian phone');
 ck(api.normalize({...profile,max:'https://evil.example/u/test'})===null,'unsafe link');
 ck(api.normalize({...profile,tg:'https://t.me/example'})===null,'strict username');
 ck(api.normalize({...profile,unexpected:'x'})===null,'reject unknown key');
 ck(send('202',profile).code==='STALE','foreign employee blocked');
 ck(send(actor,profile,0).code==='STALE','stale revision');
 ck(send(actor,{...profile,phone:seeds[1][2]}).code==='DUPLICATE_CONTACT','duplicate primary');
 ck(send(actor,{...profile,wa:seeds[1][2]}).code==='DUPLICATE_CONTACT','duplicate secondary');
 ck(send(actor,{...profile,lastVisitDay:'2027-01-01'}).code==='REQUEST','future visit');
 ck(send(actor,api.profile(c)).code==='REQUEST','no-op');
 c.workGrant={actor,at:now,basis:'request',channel:'wa',purpose:'fixture purpose',evidence:'fixture evidence'};
 s.undo[actor]={id};s.pending[actor]={fixture:true};
 const before={...c};const result=send(actor,profile);
 ck(result.ok&&result.row&&result.receipt.before===result.receipt.after,'atomic write no credit');
 ck(c.rev===2&&c.id===id&&c.owner===actor&&c.status==='claimed'&&c.version===before.version,'identity and workflow unchanged');
 ck(c.eligible===false&&c.workGrant===null&&!s.undo[actor]&&!s.pending[actor],'old permission and undo invalidated');
 ck(result.snapshot.card.contactProfile.tg===profile.tg&&result.snapshot.card.canEditContact,'projection');
 ck(result.snapshot.card.profileHistory[0].fields.includes('phone')&&result.snapshot.card.profileHistory[0].actor===actor,'audit history');
 ck(api.matches(c,profile.wa)&&api.matches(c,'@example_test')&&api.matches(c,'fixture_123'),'additional contacts searchable');
 ck(api.target(c,'max')===profile.max&&api.target(c,'wa')===profile.wa,'channel targets');
 ck(result.snapshot.card.lastVisitDay===profile.lastVisitDay,'warmth updated');
 const replay=build();api.replay(replay,[result.row]);ck(JSON.stringify(api.profile(replay.contacts[id]))===JSON.stringify(profile),'journal replay');
 const req={command:{action:'contact_edit',contactId:id,rev:1,profile},requestId:result.receipt.id};const retry=api.web({state:replay},actor,req,now,staff,admins,'a'.repeat(64),true,true);
 ck(retry.ok&&retry.replayed&&!retry.row,'idempotent receipt');
 const patch={...before,rev:3};api.apply(replay,{type:'contact',id,patch});ck(replay.contacts[id].phone===profile.phone&&replay.contacts[id].fullName===profile.fullName,'legacy undo cannot restore identity');
 const next={...profile,wa:'-',tg:'',max:''};
 const removed=send(actor,next,2);ck(removed.ok&&!api.target(c,'wa')&&api.target(c,'tg')===profile.phone,'disabled channel and primary fallback');
 let rejected=false;try{api.provenance(build(),JSON.parse(result.row[6]).ops,'u:1','tg:'+actor,null)}catch(_){rejected=true}ck(rejected,'journal provenance');
 const source={ranked:true,catalogOnly:true,blockedPhones:[],catalogCandidates:[
 {phone:'12025550001',name:'Тест Имя1',first:'Имя1',lastVisitDay:'2026-12-10'},
 {phone:'79000000001',name:'Тест Мария',first:'Мария',lastVisitDay:'2026-12-10'},
 {phone:'79000000002',name:'Тест Мария',first:'Мария',lastVisitDay:'2026-12-10'},
 {phone:'79000000099',name:'Тест Новый',first:'Новый',lastVisitDay:'2026-12-10'}
 ],summary:{rows:4,eligible:0,deniedRows:4,invalid:0,duplicates:0,blockedNumbers:0,invalidVisitRows:0,catalogOnly:4,unknownVisitCatalogOnly:0}};
 const original=build();api.replay(original,[result.row,removed.row]);
 const plan=api.extend([api.headers,...seeds],source,original,10,'2026-12-12',true);
 ck(plan.summary.ready&&plan.summary.added===1&&plan.summary.reservedPhoneMatches===2,'extension skips original, current and former secondary numbers');
 ck(plan.rows[1][10]===seeds[0][10],'amended seed stays immutable');
 const extended=api.init(settings,plan.rows.slice(1),scripts);api.apply(extended,{type:'contact',id,patch:{rev:1,owner:actor,status:'claimed',version:1}});api.replay(extended,[result.row,removed.row]);
 api.checkExtension(original,extended,plan.rows);ck(extended.contacts[id].lastVisitDay===profile.lastVisitDay&&extended.contacts[id].phone===profile.phone,'extension preserves amended profile and replay');
 const other=s.contacts['pilot-000002'];api.apply(s,{type:'contact',id:other.id,patch:{rev:1,owner:'202',status:'claimed',version:1}});
 const q=api.parse(JSON.stringify({...request('202',{...api.profile(other),wa:profile.wa}),contactId:other.id}));
 ck(api.web({state:s},'202',q,now,staff,admins,'b'.repeat(64),true,true).code==='DUPLICATE_CONTACT','historical secondary number reserved');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
