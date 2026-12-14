const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
const api=new Function(src+'\nreturn {init:initial_,draft:scriptMigrationDraft_,publish:scriptPublishCandidate_,reg:scriptRegistryApply_,report:scriptUseReport_,read:reportRead_,csv:reportCsv_,facts:analyticsFacts_};')();
let n=0;const ck=(x,m)=>{assert.ok(x,m);n++};
const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'1',follow_days:'3',campaign:'Original',goal:'Feedback'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
const contacts=Array.from({length:8},(_,i)=>['demo-0'+(i+1),'Fixture '+(i+1),'','new','',0,'']);
const s=api.init(settings,contacts,scripts),row=api.draft(s).row;row[7]='purchase';const v=api.publish(row,0,1);api.reg(s,{type:'script_registry_v1',action:'publish',base:0,id:v.id,revision:1,snapshot:v});
const row2=row.slice();row2[0]='New revision';row2[12]=1;const v2=api.publish(row2,1,1);api.reg(s,{type:'script_registry_v1',action:'publish',base:1,id:v2.id,revision:2,snapshot:v2});
const at=d=>'2026-12-'+String(d).padStart(2,'0')+'T12:00:00Z',actor='101',other='102';
s.scriptAssignments=s.scriptAssignments||{};
for(let i=1;i<=7;i++)s.scriptAssignments['demo-0'+i]={campaignId:v.id,revision:i===7?2:1,at:at(9),rev:1};
function interaction(i,rev,d,action,selected=[],channel='tg',kind='template',role='first',a=actor){
 const clientId='demo-0'+i,actionKey=a+':'+clientId+':'+rev,id='i:'+actionKey;
 const r={schema:2,id,actionKey,actor:a,clientId,at:at(d),day:at(d).slice(0,10),campaignKey:'legacy-epoch:1',channel,action,selected,facts:api.facts(action,selected),configVersion:1,scriptPhase:'first',source:'miniapp',verification:'manual',note:'',reasons:[],needs:[],taxonomyVersion:2,statusAfter:'waiting',nextDue:''};
 if(action==='sent'&&kind!=='unknown')r.scriptUse={campaignId:v.id,revision:i===7?2:1,kind,...(kind==='manual'?{}:{role,variant:0})};
 s.interactions[id]=r;return id;
}
function fact(i,rev,d,kind,a=actor){
 const clientId='demo-0'+i,actionKey=a+':'+clientId+':'+rev,id='sf:'+actionKey;
 s.scriptFacts[id]={id,actionKey,actor:a,clientId,at:at(d),kind,campaignId:v.id,revision:i===7?2:1};return id;
}
s.scriptAssignments=s.scriptAssignments||{};s.scriptFacts=s.scriptFacts||{};s.scriptFactVoids=s.scriptFactVoids||{};
interaction(1,1,10,'sent');interaction(1,2,11,'sent',[],'wa','edited','no_reply');interaction(1,3,11,'multi',['reply','interest'],'tg');interaction(1,4,12,'multi',['booked'],'tg');fact(1,5,12,'purchase');fact(1,6,13,'purchase');fact(1,7,13,'attendance');interaction(1,8,14,'sent',[],'tg','template','after_result');fact(1,9,14,'return');
interaction(2,1,10,'sent');interaction(2,2,11,'sent',[],'tg','unknown');interaction(2,3,12,'multi',['reply']);const corrected=fact(2,4,13,'purchase');s.scriptFactVoids[corrected]={actor,at:at(13)};
const voided=interaction(3,1,10,'sent');s.interactionVoids[voided]={actor,at:at(10)};interaction(3,2,11,'multi',['reply']);
interaction(4,1,10,'sent',[],'tg','manual');interaction(4,2,12,'multi',['reply'],'tg','unknown','first',other);fact(4,3,13,'purchase',other);
interaction(5,1,9,'sent');interaction(5,2,12,'multi',['reply']);
interaction(6,1,10,'sent');interaction(6,2,15,'multi',['reply']);
interaction(7,1,10,'sent');interaction(7,2,11,'multi',['reply']);
interaction(8,1,10,'sent');
const filter={from:'2026-12-10',to:'2026-12-14'},now=at(14),report=(extra={},asOf=now)=>api.report(s,{...filter,...extra},asOf);
const p=report(),g=(kind,role='',revision=1)=>p.groups.find(x=>x.kind===kind&&x.role===role&&x.revision===revision);
ck(p.summary.sends===8&&p.summary.recipients===5,'send count and unique recipients');
ck(p.summary.reply===4&&p.summary.purchase===2&&p.summary.goal===2,'first milestone totals');
ck(g('edited','no_reply').reply===1&&g('edited','no_reply').booking===1&&g('edited','no_reply').purchase===1,'last touch not first template');
ck(g('edited','no_reply').attendance===1&&g('template','after_result').return===1&&g('template','after_result').goal===0,'post-result does not steal earlier goal');
ck(g('unknown').reply===1&&p.unknownSends===1&&g('unknown').purchase===0,'unknown competes and corrected fact excluded');
ck(g('template','first',2).reply===1&&g('template','first',1).reply===0,'revision isolation');
ck(g('manual').reply===1&&g('manual').purchase===1,'team may associate cross-employee outcomes');
ck(report({actor}).summary.reply===3&&report({actor}).summary.purchase===1,'personal scope does not include other actor outcomes');
ck(report({actor:other}).summary.sends===0&&report({actor:other}).summary.reply===0,'no other actor send credit');
ck(report({channel:'tg'}).summary.reply===3&&report({channel:'tg'}).summary.booking===0,'channel filter cannot skip later WA touch');
ck(report({to:'2026-12-11'}).summary.purchase===0,'period end limits outcomes');
ck(report({},at(11)).summary.purchase===0,'as-of boundary');
ck(p.unassociatedMilestones===2,'voided and prior-period send not credited');
ck(p.groups.every(x=>Object.values(x.rates).every(v=>v===null||v>=0&&v<=1)),'bounded rates');
ck(!JSON.stringify(p).includes('demo-01')&&!JSON.stringify(p).includes('Fixture'),'no recipient identity');
const before=JSON.stringify(s);api.report(s,filter,now);ck(JSON.stringify(s)===before,'read-only');
console.log(JSON.stringify({passed:n}));
