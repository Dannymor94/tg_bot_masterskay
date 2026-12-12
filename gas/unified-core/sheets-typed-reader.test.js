const fs=require('node:fs'),path=require('node:path');
function run(src){
 let passed=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);passed++};
 const api=new Function(src+'\nreturn {grid:crmGridCandidate_,value:crmGridValue_,init:initial_,headers:{pilot:PILOT_CLIENT_HEADER_,history:HISTORY_HEADER},scripts:SCRIPTS};')();
 const cfg={mode:'PILOT',sheetId:'fixture'},settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'};
 const seeds=Array.from({length:2583},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Тест','unknown','unknown','2026-12-01']);
 const scripts=api.scripts.map(k=>[k,1,'Fixture {name}']);
 const names=['Настройки','Проверка GAS','Клиенты','Скрипты','История'];
 const tables=[[['key','value'],...Object.entries(settings)],[['Update ID','Время UTC','Тип','Результат']],[[...api.headers.pilot,'last_visit_day'],...seeds],[['key','version','text'],...scripts],[api.headers.history]];
 const cell=v=>{if(v==='')return {};const k=typeof v==='number'?'numberValue':typeof v==='boolean'?'boolValue':'stringValue';return {userEnteredValue:{[k]:v},effectiveValue:{[k]:v}}};
 const response=()=>({spreadsheetId:'fixture',sheets:tables.map((rows,i)=>({properties:{title:names[i],sheetType:'GRID',gridProperties:{rowCount:Math.max(1000,rows.length),columnCount:26}},data:[{rowData:rows.map(r=>({values:r.map(cell)}))}]}))});
 // Validate exact REST field selection, not just presence of a field name.
 const maskExpected='spreadsheetId,sheets(properties(title,sheetType,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue,effectiveFormat(numberFormat(type)),note))))';
 let reads=0;
 const read=(mutate=x=>x)=>api.grid(cfg,(id,opts)=>{reads++;ck(id==='fixture'&&opts.ranges.length===5&&opts.fields===maskExpected&&opts.ranges.every((range,i)=>range==="'"+names[i]+"'"),'grid request');return mutate(response());});
 const actual=read(),fp=x=>JSON.stringify({...x,seen:[...x.seen]});
 ck(reads===1,'one request');ck(fp(actual.state)===fp(api.init(settings,seeds,scripts)),'same full state');ck(actual.metrics.capacity.used===0&&actual.metrics.clients===2583,'counts');
 const fails=(f,msg)=>{let failed=false;try{f()}catch(e){failed=true}ck(failed,msg)};
 const row=x=>x.sheets[2].data[0].rowData[1].values;
 fails(()=>read(x=>{row(x)[5].effectiveFormat={numberFormat:{type:'DATE'}};return x}),'numeric date fallback');
 fails(()=>read(x=>{row(x)[5].userEnteredValue={formulaValue:'=0'};return x}),'formula fallback');
 fails(()=>read(x=>{row(x)[5].effectiveValue={errorValue:{type:'REF'}};return x}),'error fallback');
 fails(()=>read(x=>{row(x)[5].effectiveValue={numberValue:1};return x}),'unexpected calculated value');
 fails(()=>read(x=>{row(x)[12]=cell('outside');return x}),'outside schema');
 fails(()=>read(x=>{x.sheets[2].data[0].startRow=1;return x}),'bad offset');
 fails(()=>read(x=>{x.sheets[2].data[0].rowData[1].values[0].note='note';return x}),'annotated cell');
 fails(()=>read(x=>{x.sheets[2].data[0].rowData[1].values[0]={userEnteredValue:{stringValue:''},effectiveValue:{stringValue:''}};return x}),'explicit empty');
 const tail=read(x=>{x.sheets[4].data[0].rowData.push({values:[]},{values:[{}]});return x});
 ck(tail.metrics.capacity.used===0,'format-only tail not counted');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
