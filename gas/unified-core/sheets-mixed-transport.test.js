const fs=require('node:fs'),path=require('node:path');
function run(src){
 let passed=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);passed++};
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,'Fixture {name}']);
 const seeds=Array.from({length:30},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Тест','unknown','unknown']);
 const rows=[],cfg={mode:'PILOT',staff:['101','202'],admins:['101'],sheetId:'fixture'};
 let held=false,enabled=true,maintenance=false,apiFails=false,fastCalls=0,nativeCalls=0,appends=0,flushes=0;
 const props={getProperty:k=>k==='CRM_SHEETS_FAST_READ_ENABLED'?(enabled?'yes':null):k==='CRM_WORK_MAINTENANCE'?(maintenance?'yes':null):['CRM_WEB_DEMO_ENABLED','CRM_ANALYTICS_V1_ENABLED','CRM_PLAN_CREDIT_ENABLED'].includes(k)?'yes':null};
 const locks={getScriptLock:()=>({tryLock:()=>{if(held)return false;held=true;return true},releaseLock:()=>{if(!held)throw Error('double release');held=false}})};
 const content={MimeType:{JSON:'json'},createTextOutput:t=>({setMimeType:()=>JSON.parse(t)})};
 const cell=v=>{if(v==='')return {};const k=typeof v==='number'?'numberValue':typeof v==='boolean'?'boolValue':'stringValue';return {userEnteredValue:{[k]:v},effectiveValue:{[k]:v}}};
 let headers;
 const names=['Настройки','Проверка GAS','Клиенты','Скрипты','История'];
 const sheets={Spreadsheets:{get:(id,opts)=>{
  if(!held)throw Error('read outside lock');fastCalls++;if(apiFails)throw Error('quota');
  const tables=[[['key','value'],...Object.entries(settings)],[['Update ID','Время UTC','Тип','Результат']],[headers.pilot,...seeds],[['key','version','text'],...scripts],[headers.history,...rows]];
  return {spreadsheetId:id,sheets:tables.map((table,i)=>({properties:{title:names[i],sheetType:'GRID',gridProperties:{rowCount:1000,columnCount:26}},data:[{rowData:table.map(r=>({values:r.map(cell)}))}]}))};
 }}};
 const loaded=()=>{if(!held)throw Error('native read outside lock');nativeCalls++;};
 const append=r=>{if(!held)throw Error('append outside lock');appends++;rows.push(r);};
 const api=new Function('SpreadsheetApp','PropertiesService','LockService','ContentService','Sheets','cfg','settings','seeds','scripts','rows','loaded','append',src+'\nconfig_=()=>cfg;sessionAuth_=req=>cfg.staff.includes(req.initData)?{actor:req.initData,session:"fixture",expires:1}:null;webDigest_=x=>{let h=2166136261;for(const c of JSON.stringify(x))h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0).toString(16).padStart(64,"0")};loadCRM_=()=>{loaded();return {state:replayCRMJournal_(initial_(settings,seeds,scripts),rows),history:{getLastRow:()=>rows.length+1,appendRow:append}}};return {web:webCRM_,headers:{pilot:PILOT_CLIENT_HEADER_,history:HISTORY_HEADER}};')({flush:()=>{if(!held)throw Error('flush outside lock');flushes++;}},{getScriptProperties:()=>props},locks,content,sheets,cfg,settings,seeds,scripts,rows,loaded,append);
 headers=api.headers;
 let i=0;
 const request=(actor,action='home',fields={})=>({protocol:'crm-demo-v1',release:'1.2.0-r7',clientBuild:'r7.5.10',initData:actor,action,requestId:(++i).toString(16).padStart(32,'0'),...fields});
 const send=q=>api.web({postData:{contents:JSON.stringify(q)}},cfg);
 const a=request('101','plan'),b=request('202','plan');
 const first=send(a),second=send(b);
 ck(first.ok&&second.ok&&appends===2&&flushes===2&&fastCalls===0&&nativeCalls===2,'plan uses native append and flush');
 ck(first.snapshot.plan.length===10&&second.snapshot.plan.length===10&&first.snapshot.plan.every(x=>!second.snapshot.plan.some(y=>y.id===x.id)),'disjoint plan allocation');
 ck(send(a).replayed&&appends===2,'retry idempotent');
 for(const [actor,prior] of [['101',first],['202',second]]){
  const r=send(request(actor));
  ck(r.ok&&r.snapshot.plan.map(x=>x.id).join()===prior.snapshot.plan.map(x=>x.id).join(),'native home sees committed own plan');
  ck(r.snapshot.journal.used===2,'native home reports current capacity');
 }
 ck(fastCalls===0&&nativeCalls===5&&appends===2,'all production reads native, no writes');
 const q=request('101','catalog',{query:'',scope:'all',stage:'all',offset:0});
 const catalog=send(q);ck(catalog.ok&&catalog.catalog.rows.every(x=>!second.snapshot.plan.some(y=>y.id===x.id)),'foreign assigned records excluded from native catalog');
 const before=fastCalls;ck(send(request('999')).code==='AUTH'&&fastCalls===before,'unauthorized request never reads');
 ck(send(request('101','home',{clientBuild:'r7.4.3'})).code==='VERSION'&&fastCalls===before,'version rejection before read');
 held=true;ck(send(request('101')).code==='BUSY'&&fastCalls===before,'contended request never reads');held=false;
 apiFails=true;const n=nativeCalls;ck(send(request('101')).ok&&nativeCalls===n+1,'Sheets failure irrelevant to native path');apiFails=false;
 enabled=false;const f=fastCalls;ck(send(request('101')).ok&&fastCalls===f,'obsolete flag off native only');enabled=true;
 maintenance=true;const m=send(request('101'));ck(m.ok&&m.snapshot.workMaintenance===true,'native home maintenance projection');
 const denied=send(request('202','plan'));ck(!denied.ok&&denied.code==='DISABLED'&&appends===2,'maintenance prevents new writes');
 ck(!held&&rows.length===2&&fastCalls===0,'no extra journal rows, Sheets calls, or leaked lock despite old flag');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
