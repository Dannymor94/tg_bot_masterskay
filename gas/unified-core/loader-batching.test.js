const fs=require('node:fs'),path=require('node:path');
function run(src){
 let passed=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);passed++};
 const calls={open:0,reads:{}};
 const data={};
 const app={openById:id=>{if(id!=='fixture')throw Error('wrong workbook');calls.open++;return book;}};
 const book={getSheetByName:name=>data[name]?{getLastRow:()=>data[name].length,getRange:(r,c,h=1,w=1)=>({getValues:()=>{calls.reads[name]=(calls.reads[name]||0)+1;return Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>data[name][r-1+i]?.[c-1+j]??''));}})}:null};
 const api=new Function('SpreadsheetApp',src+'\nreturn {load:loadCRM_,init:initial_,headers:{pilot:PILOT_CLIENT_HEADER_,history:HISTORY_HEADER},scripts:SCRIPTS};')(app);
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'};
 const seeds=Array.from({length:2583},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Тест','unknown','unknown','2026-12-01']);
 const scripts=api.scripts.map(k=>[k,1,'Fixture {name}']);
 Object.assign(data,{'Настройки':[['key','value',''],...Object.entries(settings).map(r=>[...r,''])],'Проверка GAS':[['Update ID','Время UTC','Тип','Результат']],'Клиенты':[[...api.headers.pilot,'last_visit_day'],...seeds],'Скрипты':[['key','version','text'],...scripts],'История':[api.headers.history]});
 const cfg={mode:'PILOT',sheetId:'fixture'},metrics={};
 const reset=()=>{calls.open=0;calls.reads={};};
 let actual=api.load(cfg,undefined,metrics).state;
 const fingerprint=x=>JSON.stringify({...x,seen:[...x.seen]});
 ck(fingerprint(actual)===fingerprint(api.init(settings,seeds,scripts)),'same complete initial state');
 ck(calls.open===1,'one workbook open');ck(Object.values(calls.reads).every(n=>n===1)&&Object.keys(calls.reads).length===5,'one values read per sheet');
 ck(metrics.readPath==='batched-native-v1'&&metrics.clients===2583&&metrics.events===0&&metrics.capacity.used===0,'instrumented metrics');
 ck(!Object.hasOwn(metrics,'forecast'),'regular diagnostic metrics unchanged');
 // The physical last row counts toward capacity even when the bounded journal row is empty.
 data['История'].push(['','','','','','','','']);reset();const measured={};
 const diagnostic=api.load(cfg,undefined,measured,'2026-12-15T08:00:00Z');
 ck(calls.open===1&&calls.reads['История']===1,'forecast uses exactly one journal values read');
 ck(measured.events===0&&measured.capacity.used===1&&measured.forecast.remaining===9999&&measured.forecast.estimatedCalendarDaysToFull===null,'forecast and capacity reflect same physical snapshot');
 ck(fingerprint(diagnostic.state)===fingerprint(actual),'diagnostics do not change state');data['История'].pop();
 data['Клиенты'][0]=api.headers.pilot;data['Клиенты']=data['Клиенты'].map(r=>r.slice(0,10));
 reset();actual=api.load(cfg).state;
 ck(fingerprint(actual)===fingerprint(api.init(settings,seeds.map(r=>r.slice(0,10)),scripts)),'legacy width preserved');
 reset();ck(Object.keys(api.load(cfg,seeds.slice(0,1)).state.contacts).length===1,'explicit seed override preserved');
 const fails=(f,msg)=>{let failed=false;try{f()}catch(e){failed=true}ck(failed,msg)};
 const mode=data['Настройки'][1];data['Настройки'][1]=['',''];data['Настройки'].push(mode);
 fails(()=>api.load(cfg),'physical mode row must be valid');data['Настройки'].pop();data['Настройки'][1]=mode;
 data['История'][0]=['wrong'];fails(()=>api.load(cfg),'journal header mismatch');
 data['История'][0]=api.headers.history;data['История'].length=10002;fails(()=>api.load(cfg),'capacity fail closed');data['История'].length=1;
 data['Клиенты'][0]=['wrong'];fails(()=>api.load(cfg),'client header mismatch');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
