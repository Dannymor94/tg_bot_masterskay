// node gas/unified-core/plan-credit.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,apply:apply_,plan:plan_,parse:webParse_,web:webPlan_,period:analyticsPeriod_,touched:touched_,progress:progress_,stats:stats_,report:report_,row:analyticsCheckRow_};')({log:()=>{}});
 let n=0;const ck=(v,m)=>{if(!v)throw Error(m);n++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z',d='2026-12-09',range={from:d,to:d},journal=[];
 let seq=0;const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,r,an=true,credit=true,at=now)=>{ck(!!r,'valid request');const x=api.web({state:s},a,r,at,staff,admins,'b'.repeat(64),an,credit);
   if(x.row){journal.push(x.row);s.seen.add(x.row[0]);s.webReceipts[x.row[0]]=JSON.parse(x.row[6]).receipt;}return x;};
 let x=go('101',req('next'));let c=x.snapshot.card;
 ck(s.plans['101:'+d].analytics.schema===2&&x.snapshot.progress.basis==='confirmed','v2 plan');
 const first=c.id;
 x=go('101',req('outcome',{contactId:c.id,rev:c.rev,selected:['interest','feedback'],note:'Test',stay:false,channel:'wa'}));
 ck(x.ok&&x.snapshot.progress.count===0&&x.receipt.after===0,'ambiguous flags do not credit');
 ck(x.snapshot.card&&x.snapshot.card.id!==first,'advance after classification without reselect');
 ck(x.snapshot.plan.find(r=>r.id===first).done===false,'plan row not credited');
 ck(x.snapshot.report.answers===0&&x.snapshot.report.interest===1,'distinct reply and interest');
 ck(api.progress(s,'101',d).includes('0/2')&&api.period(s,{...range,actor:'101'}).confirmedClients===0,'chat/report agree');
 c=x.snapshot.card;const send=req('sent',{contactId:c.id,rev:c.rev,channel:'tg'});x=go('101',send);
 ck(x.snapshot.progress.count===1&&x.receipt.before===0&&x.receipt.after===1,'send credits once');
 ck(go('101',send).replayed&&api.touched(s,'101',d).size===1,'retry no duplicate');
 // The first classified contact can be resumed and explicitly confirmed.
 const firstCard=s.contacts[first];x=go('101',req('resume',{contactId:first,rev:firstCard.rev}));c=x.snapshot.card;
 x=go('101',req('outcome',{contactId:c.id,rev:c.rev,selected:['talked','interest'],note:'',stay:false,channel:'call'}));
 ck(x.snapshot.progress.count===2&&x.receipt.after===2&&api.period(s,{...range,actor:'101'}).plan.rate===1,'quota reached and report agrees');
 ck(!x.snapshot.card||x.snapshot.card.id!==first,'no immediate reselect');
 ck(api.stats(s,d,'101').answers===1,'only explicit dialogue counted');
 ck(api.period(s,{...range,campaignKey:'legacy-epoch:1'}).plan===null,'no campaign-specific quota invented');
 ck(api.period(s,{...range,channel:'call'}).plan===null,'no channel quota');
 x=go('101',req('undo',{undoKey:x.snapshot.undoKey}),false,false);
 ck(x.ok&&x.snapshot.progress.count===1&&api.period(s,{...range,actor:'101'}).plan.rate===0.5,'undo aligns even when switches off');
 c=x.snapshot.card;x=go('101',req('outcome',{contactId:c.id,rev:c.rev,selected:['talked'],note:'',stay:true,channel:'call'}),false,false);
 ck(x.ok&&x.snapshot.progress.count===2&&x.snapshot.card.id===first&&Object.values(s.interactions).some(r=>r.clientId===first&&r.facts.dialogue&&!s.interactionVoids[r.id]),'existing plan keeps explicit tracking when disabled');
 // Legacy employee not silently promoted and old coverage remains visible in team report.
 let y=go('202',req('next'),false,false);let o=y.snapshot.card;
 y=go('202',req('sent',{contactId:o.id,rev:o.rev,channel:'wa'}),false,false);
 ck(y.snapshot.progress.basis==='legacy'&&y.snapshot.progress.count===1,'legacy plan unchanged');
 ck(api.period(s,range).plan.rate===null&&api.period(s,range).quality.legacyActivityRows>0,'mixed coverage no false team rate');
 ck(api.report(s,d,staff).text.includes('Прежний')||api.report(s,d,staff).text.includes('прежний учёт'),'team labels legacy');
 const replay=init();for(const row of journal){const p=JSON.parse(row[6]);api.row(replay,p.ops,row[0],row[2],p.receipt);p.ops.forEach(o=>api.apply(replay,o));}
 ck(JSON.stringify(api.period(s,range))===JSON.stringify(api.period(replay,range)),'replay totals match');
 ck(api.touched(replay,'101',d).size===2,'replay day credit');
 // A confirmed incoming reply next day forms a new plan and credits the client.
 const a=init(),chat=(input,at)=>api.plan(a,{actor:'101',kind:'callback',input,analyticsEnabled:true,creditEnabled:true},at,staff,admins);
 chat('next',now);const ac=a.contacts['demo-01'];chat('a:'+ac.id+':'+ac.rev+':sent',now);
 const later='2026-12-09T21:00:00.000Z';chat('a:'+ac.id+':'+ac.rev+':reply',later);
 ck(a.plans['101:2026-12-10']?.analytics.schema===2&&api.touched(a,'101','2026-12-10').has(ac.id),'incoming reply forms day plan');
 ck(api.period(a,{from:'2026-12-10',to:'2026-12-10'}).plan.rate===0.5,'new-day incoming reply credits quota');
 // Both tracked plan schemas can coexist without untracked events: never combine unlike denominators.
 const mix=init();
 const cb=(actor,input,credit)=>api.plan(mix,{actor,kind:'callback',input,analyticsEnabled:true,creditEnabled:credit},now,staff,admins);
 cb('101','next',true);let mc=mix.contacts['demo-01'];cb('101','a:'+mc.id+':'+mc.rev+':sent',true);
 cb('202','next',false);mc=Object.values(mix.contacts).find(c=>c.owner==='202'&&c.status==='claimed');cb('202','a:'+mc.id+':'+mc.rev+':sent',false);
 const mr=api.period(mix,range);
 ck(mr.plan.basis==='mixed'&&mr.plan.rate===null&&mr.quality.legacyActivityRows===0,'tracked mixed denominator withheld');
 ck(api.period(mix,{...range,actor:'101'}).plan.rate===0.5,'individual v2 rate');
 ck(api.period(mix,{...range,actor:'202'}).plan.rate===0.5,'individual v1 rate');
 const own=go('101',req('home')).snapshot;
 ck(own.progress.creditedSlots===2&&own.progress.quotaRate===1,'DTO quota agrees with report');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;