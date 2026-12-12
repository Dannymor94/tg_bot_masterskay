const fs=require('node:fs'),path=require('node:path');
function run(src){
 let passed=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);passed++};
 const api=new Function(src+'\nreturn {batch:batchCRMReadCandidate_,init:initial_,headers:{pilot:PILOT_CLIENT_HEADER_,history:HISTORY_HEADER},scripts:SCRIPTS};')();
 const cfg={mode:'PILOT',sheetId:'fixture'},settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'};
 const seeds=Array.from({length:2583},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Тест','unknown','unknown','2026-12-01']);
 const scripts=api.scripts.map(k=>[k,1,'Fixture {name}']);
 const names=['Настройки','Проверка GAS','Клиенты','Скрипты','История'];
 const tables=[[['key','value'],...Object.entries(settings)],[['Update ID','Время UTC','Тип','Результат']],[[...api.headers.pilot,'last_visit_day'],...seeds],[['key','version','text'],...scripts],[api.headers.history]];
 let requests=0;
 const response=()=>({spreadsheetId:'fixture',valueRanges:tables.map((values,i)=>({range:"'"+names[i]+"'!A1",majorDimension:'ROWS',values}))});
 const read=()=>api.batch(cfg,(id,opts)=>{requests++;ck(id==='fixture'&&opts.ranges.length===5&&opts.valueRenderOption==='UNFORMATTED_VALUE'&&opts.dateTimeRenderOption==='SERIAL_NUMBER','exact batch options');return response();});
 const fingerprint=x=>JSON.stringify({...x,seen:[...x.seen]});
 const a=read();ck(requests===1,'one request');ck(fingerprint(a.state)===fingerprint(api.init(settings,seeds,scripts)),'same complete initial state');ck(a.metrics.clients===2583&&a.metrics.events===0&&a.metrics.capacity.used===0,'counts');
 const fails=(f,msg)=>{let failed=false;try{f()}catch(e){failed=true}ck(failed,msg)};
 tables[2]=[api.headers.pilot,...seeds.map(r=>r.slice(0,10))];
 ck(fingerprint(read().state)===fingerprint(api.init(settings,seeds.map(r=>r.slice(0,10)),scripts)),'legacy width and padding');
 const mode=tables[0][1];tables[0][1]=[];fails(read,'physical mode row');tables[0][1]=mode;
 const head=tables[4][0];tables[4][0]=['wrong'];fails(read,'wrong history header');tables[4][0]=head;
 tables[4]=[head,...Array.from({length:10001},()=>[])];fails(read,'capacity overflow');tables[4]=[head];
 fails(()=>api.batch(cfg,()=>({...response(),spreadsheetId:'wrong'})),'wrong workbook');
 fails(()=>api.batch(cfg,()=>({...response(),valueRanges:response().valueRanges.reverse()})),'wrong order');
 fails(()=>api.batch(cfg,()=>({...response(),valueRanges:response().valueRanges.slice(1)})),'missing range');
 tables[2][1][5]=false;fails(()=>api.batch(cfg,()=>({...response(),valueRanges:response().valueRanges.map((x,i)=>i===2?{...x,values:[x.values[0],[...x.values[1],1,2,3]]}:x)})),'excess width');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
