// node gas/unified-core/period-report.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,period:analyticsPeriod_,plan:plan_};')();
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T21:05:00.000Z';
 let seq=0;const req=(action,fields={})=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
 const go=(a,r,an=true,at=now)=>api.web({state:s},a,r,at,staff,admins,'b'.repeat(64),an,true);
 const report=(a,scope='mine',period='today',an=true)=>go(a,req('report',{scope,period}),an);
 ck(!req('report',{scope:'team',period:'year'}),'invalid period');ck(!req('report',{scope:'mine',period:'today',actor:'101'}),'no actor injection');ck(!req('report',{scope:'all',period:'today'}),'invalid scope');
 ck(report('202','team').code==='FORBIDDEN','staff cannot see team');ck(report('999').code==='AUTH','unknown actor');ck(report('101','team','today',false).code==='DISABLED','flag gate');
 let x=report('101');ck(x.ok&&!x.row&&!x.snapshot&&!x.receipt,'read only aggregate');ck(x.report.period.from==='2026-12-10','Moscow boundary');ck(x.report.summary.plan.rate===null,'empty no rate');
 ck(!x.report.members.length&&x.report.trend.length===1,'personal no member data');
 const old='2026-12-09T12:00:00.000Z';
 for(const [a,channel,at] of [['101','wa',old],['202','tg',now]]){
   const c=go(a,req('next'),true,at).snapshot.card;
   ck(go(a,req('sent',{contactId:c.id,rev:c.rev,channel}),true,at).ok,'synthetic contact');
 }
 const before=JSON.stringify(s);
 x=report('101','mine','week');ck(x.report.period.from==='2026-12-04'&&x.report.trend.length===7,'rolling week');
 ck(x.report.summary.confirmedClients===1&&x.report.summary.messagesSent===1,'personal isolation');
 ck(x.report.trend[5].confirmedClients===1&&x.report.trend[6].confirmedClients===0,'daily trend');
 const t=report('101','team','month');ck(t.report.trend.length===30&&t.report.summary.confirmedClients===2,'team aggregate');
 ck(t.report.members.length===2&&t.report.members.every(m=>m.summary.confirmedClients===1),'current staff breakdown');
 ck(t.report.summary.plan.quota===4&&t.report.summary.plan.achieved===2,'known plan quota');
 ck(t.report.summary.quality.verifiedBookings===null&&t.report.followup.quality.legacyTasksNotReconstructed,'manual data limits');
 ck(JSON.stringify(s)===before,'no mutation');
 const b=api.period(s,{from:t.report.period.from,to:t.report.period.to});ck(t.report.summary.plan.rate===b.plan.rate,'canonical rate');
 for(const d of t.report.trend){const v=api.period(s,{from:d.day,to:d.day});ck(JSON.stringify(d.plan)===JSON.stringify(v.plan)&&d.confirmedClients===v.confirmedClients,'daily projection agrees '+d.day);}
 const chat=(actor,analyticsEnabled,input='report')=>api.plan(s,{actor,kind:'callback',input,analyticsEnabled},now,staff,admins).response.text;
 const personal=chat('202',true);ck(personal.includes('Личный отчёт')&&personal.includes('202:')&&!personal.includes('101:'),'enabled ordinary chat report is personal');
 ck(chat('101',true).includes('202:')&&chat('101',true).includes('101:'),'admin chat report team');
 ck(!chat('202',true,'admin:reports').includes('101:'),'forged admin report denied');
 const home=go('202',req('home'));ck(home.snapshot.capabilities.reports===1&&home.snapshot.capabilities.teamReports===0,'staff capability');
 ck(go('101',req('home')).snapshot.capabilities.teamReports===1,'admin capability');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports={run};
