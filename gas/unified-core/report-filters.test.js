// node gas/unified-core/report-filters.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,csv:reportCsv_};')();
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T12:00:00Z';let seq=0;
 const req=(action,fields)=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
 const go=(a,action,fields={},at=now)=>api.web({state:s},a,req(action,fields),at,staff,admins,'b'.repeat(64),true,true);
 const q={scope:'team',period:'custom',from:'2026-12-01',to:'2026-12-08'};
 ck(!req('report',{...q,from:'2026-01-01'}),'90 day bound');ck(!req('report',{...q,to:'2026-12-32'}),'invalid calendar');
 ck(!req('report',{...q,scope:'mine',employee:'202'}),'no personal spoof');ck(!req('report',{...q,channel:'__proto__'}),'invalid channel');
 ck(!req('report',{...q,period:'week'}),'unexpected dates rejected');ck(go('101','report',{...q,to:'2026-12-10'}).code==='REQUEST','future date');
 ck(go('202','report_export',{scope:'mine',period:'today'}).code==='FORBIDDEN','no employee export');
 ck(go('101','report',{...q,employee:'999'}).code==='FORBIDDEN','unknown employee');
 ck(go('101','report',{...q,campaignKey:'campaign:999'}).code==='REQUEST','unknown campaign');
 for(const [a,channel,at] of [['101','wa','2026-12-03T08:00:00Z'],['202','tg','2026-12-07T08:00:00Z']]){
  const c=go(a,'next',{},at).snapshot.card;ck(go(a,'sent',{contactId:c.id,rev:c.rev,channel},at).ok,'send');
 }
 const before=JSON.stringify(s),r=go('101','report',q).report;ck(r.trend.length===8&&r.trend[0].day===q.from&&r.trend.at(-1).day===q.to,'custom inclusive trend');
 ck(r.summary.confirmedClients===2&&r.funnel.horizons[7].observed.entered===2,'custom period');
 ck(r.comparison.period.from==='2026-11-23'&&r.comparison.period.to==='2026-11-30'&&!r.comparison.partialToday,'equal disjoint window');
 ck(r.comparison.summary.confirmedClients===0,'no invented previous activity');
 ck(go('101','report',{scope:'team',period:'today'}).report.comparison.partialToday,'partial day labelled');
 const ch=go('101','report',{...q,channel:'wa'}).report;
 ck(ch.summary.confirmedClients===1&&ch.summary.plan===null&&ch.followup===null,'channel quota/followup not fabricated');
 ck(ch.insights.total.confirmed===1&&ch.funnel.horizons[7].observed.entered===1,'channel semantics');
 ck(ch.trend.every(d=>d.plan===null),'daily quota omitted');ck(ch.comparison.summary.plan===null&&!ch.comparison.comparablePlan,'comparison respects channel filters');ck(ch.comparison.channels.every(x=>x.channel==='wa'||x.confirmed===0),'previous channel scope');ck(Array.isArray(ch.comparison.scripts),'script comparison groups');
 const emp=go('101','report',{...q,employee:'202'}).report;ck(emp.members.length===1&&emp.summary.confirmedClients===1&&emp.filters.employee==='202','authorized employee scope');
 const camp=go('101','report',{...q,campaignKey:'legacy-epoch:1'}).report;ck(camp.summary.confirmedClients===2&&camp.summary.plan===null,'campaign filter no cross-campaign quota');
 const ex=go('101','report_export',{...q,channel:'wa'});ck(ex.ok&&!ex.row&&!ex.report&&ex.reportExport.csv.includes('"filter","channel","wa"'),'aggregate export');
 ck(ex.reportExport.csv.includes('previous_summary'),'comparison exported');ck(!/demo-\d|Демо |SECRET/.test(ex.reportExport.csv),'no raw clients or notes');ck(JSON.stringify(s)===before,'report/export no mutation');
 ck(go('202','home').snapshot.reportOptions.employees.length===0,'employee options hidden');ck(go('101','home').snapshot.capabilities.reportExport===1,'admin export capability');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
