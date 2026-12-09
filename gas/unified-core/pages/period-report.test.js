// node gas/unified-core/pages/period-report.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'workspace.js'),'utf8');
async function run(src){
 const m={exports:{}};new Function('module',src)(m);const api=m.exports;
 let n=0,calls=[],seq=0,mode='ok';const ck=(x,msg)=>{if(!x)throw Error(msg);n++;};
 const snap={mode:'DEMO',day:'2026-12-09',progress:{count:0,quota:10},capabilities:{reports:1,teamReports:1,reportFilters:1,reportExport:1},card:{id:'demo-01',canRecord:true},report:{channels:{}}};
 const send=async q=>{calls.push(q);if(q.action==='report'){if(mode==='lost')throw Error('offline');if(mode==='forbidden')return {requestId:q.requestId,ok:false,code:'FORBIDDEN'};return {requestId:q.requestId,ok:true,report:{schema:1,scope:q.scope,periodKey:q.period,period:{timezone:'Europe/Moscow'},summary:{},followup:{},trend:Array(({today:1,week:7,month:30})[q.period]).fill({}),members:[]}};}return {requestId:q.requestId,ok:true,snapshot:snap};};
 ck(!api.reportFields({scope:'mine',period:'custom',from:'',to:''},snap),'empty dates rejected');
 ck(!api.reportFields({scope:'mine',period:'custom',from:'2026-12-01',to:'2026-12-09'},{...snap,capabilities:{reports:1}}),'old server cannot select custom');
 ck(api.reportFields({scope:'mine',period:'custom',from:'2026-12-01',to:'2026-12-09'},snap).from==='2026-12-01','valid custom');
 const c=api.createController(send,()=>String(++seq),()=>{});
 await c.act('home');c.navigate('report');ck(calls.length===1,'tab local');await c.act('report',{scope:'mine',period:'week'});ck(calls.length===2&&c.read().periodReport.periodKey==='week'&&c.read().snapshot===snap,'one read preserves snapshot');
 c.navigate('home');ck(!c.read().periodReport,'clear on exit');c.navigate('report');
 mode='lost';const q={scope:'team',period:'today'};await c.act('report',q);ck(c.read().pending&&!c.read().periodReport,'lost response no stale result');mode='ok';await c.retry();ck(calls.at(-1).requestId===calls.at(-2).requestId&&c.read().periodReport.scope==='team','safe retry');
 mode='forbidden';await c.act('report',q);ck(!c.read().periodReport&&!c.read().pending,'forbidden clears report');
 snap.capabilities.teamReports=0;const before=calls.length;await c.act('report',q);ck(calls.length===before,'staff client blocks team');c.navigate('card');c.navigate('outcomes');c.select('talked');c.navigate('report');await c.act('report',{scope:'mine',period:'today'});ck(calls.length===before&&c.read().dirty,'draft protected');
 return n;
}
if(require.main===module)run(src).then(n=>console.log(JSON.stringify({passed:n}))).catch(e=>{console.error(e);process.exitCode=1;});module.exports={run};
