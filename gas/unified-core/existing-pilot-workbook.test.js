// Mocked Sheets integration: same production functions, synthetic workbook, no real API calls.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const today='2026-12-10',now=today+'T08:00:00Z',h=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных','Последний визит'];
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Test',goal:'Feedback'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const clientHeader=['id','name','phone','status','owner','rev','due','first_name','contact_allowed','personal_data_allowed',''];
 const seed=['pilot-000003','Тест Один','12025550001','new','',0,'','Один','да','да',''];
 const source=[h,['Один','Тест','','+12025550001','да','да',today],['Два','Тест','','+12025550002','да','да','2026-12-09']];
 const json=JSON.stringify,clone=v=>JSON.parse(json(v));
 let n=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++};const fail=(fn,rx,msg)=>{let err;try{fn()}catch(e){err=e}ck(err&&rx.test(String(err)),msg+': '+err)};
 function setup(){
  let valueWrites=0,formatWrites=0,rowAdds=0,lockHeld=false,corrupt=false,botCheck=null;
  const logs=[],properties={CRM_WORK_MAINTENANCE:'yes',CRM_IMPORT_SOURCE_TAB:'Импорт клиентов',CRM_IMPORT_LAST_VISIT_HEADER:h[6],CRM_PILOT_IMPORT_LIMIT:'2200',CRM_DEMO_SHEET_ID:'demo'};
  const data={
   'Настройки':[['Ключ','Значение','Описание'],...Object.entries(settings).map(([k,v])=>[k,v,''])],
   'Скрипты':[['key','version','text'],...scripts],
   'Клиенты':[clientHeader.slice(),seed.slice()],
   'История':[['Событие','Время UTC','Сотрудник','Клиент','Действие','Версия','Данные события JSON','Доставка']],
   'Проверка GAS':[['Update ID','Время UTC','Тип','Результат']],
   'Справочники':[['ID','Группа','Название','Порядок','Активно'],['reason:other','reason','Другое',1,true]],
   'Меню':[['ID','Название','Порядок','Активно']],
   'Импорт клиентов':clone(source)
  };
  const maxRows={},formulaCells={};Object.keys(data).forEach(k=>maxRows[k]=Math.max(2,data[k].length));
  const read=(name,r,c,n,m)=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>data[name][r+i-1]?.[c+j-1]??''));
  const lastRow=name=>{let i=data[name].length;while(i>0&&!data[name][i-1].some(v=>v!==''))i--;return i};
  const lastCol=name=>Math.max(0,...data[name].map(r=>{let i=r.length;while(i>0&&r[i-1]==='')i--;return i}));
  function range(name,r,c,nn,mm){
   return {getValues:()=>read(name,r,c,nn,mm),getDisplayValues:()=>read(name,r,c,nn,mm).map(row=>row.map(String)),getValue:()=>read(name,r,c,1,1)[0][0],
    getFormulas:()=>Array.from({length:nn},(_,i)=>Array.from({length:mm},(_,j)=>formulaCells[name+':'+(r+i)+':'+(c+j)]||'')),
    setNumberFormat:()=>{formatWrites++;return range(name,r,c,nn,mm);},
    setValues:rows=>{valueWrites++;if(name!=='Клиенты')throw Error('protected write');if(rows.length!==nn||rows.some(row=>row.length!==mm))throw Error('bad dimensions');for(let i=0;i<nn;i++){if(!data[name][r+i-1])data[name][r+i-1]=[];for(let j=0;j<mm;j++)data[name][r+i-1][c+j-1]=rows[i][j];}if(corrupt)data[name][1][1]='Corrupted';return range(name,r,c,nn,mm);}
   };
  }
  const sheet=name=>!Object.prototype.hasOwnProperty.call(data,name)?null:{
   getLastRow:()=>lastRow(name),getLastColumn:()=>lastCol(name),getMaxRows:()=>maxRows[name],getMaxColumns:()=>26,
   getDataRange:()=>range(name,1,1,lastRow(name),lastCol(name)),
   getRange:(r,c,nn=1,mm=1)=>typeof r==='string'?range(name,Number(r.slice(1)),r.charCodeAt(0)-64,1,1):range(name,r,c,nn,mm),
   insertRowsAfter:(r,k)=>{if(name!=='Клиенты')throw Error('protected insert');rowAdds+=k;maxRows[name]+=k;}
  };
  let backup=null;
  const book={getSheetByName:sheet},copySheet=(name,table)=>{
   if(!table?.[name])return null;const rows=table[name],n=rows.length,w=Math.max(0,...rows.map(row=>{let i=row.length;while(i>0&&row[i-1]==='')i--;return i;}));
   const range=(r,c,nr=1,nc=1)=>{if(typeof r==='string'){c=r.charCodeAt(0)-64;r=Number(r.slice(1));}return {getValue:()=>rows[r-1]?.[c-1]??'',getValues:()=>Array.from({length:nr},(_,i)=>Array.from({length:nc},(_,j)=>rows[r+i-1]?.[c+j-1]??'')),getFormulas:()=>Array.from({length:nr},()=>Array(nc).fill(''))};};
   return {getLastRow:()=>n,getLastColumn:()=>w,getRange:range,getDataRange:()=>range(1,1,n,w)};
  };
  const app={openById:id=>{if(id==='pilot')return book;if(id==='source')return {getSheetByName:sheet};if(id==='backup'&&backup)return {getSheetByName:name=>copySheet(name,backup)};throw Error('unexpected workbook');},flush:()=>{}};
  const prop={getProperty:k=>properties[k]??null,deleteProperty:k=>{delete properties[k];}};
  const lock={tryLock:()=>{if(lockHeld)return false;lockHeld=true;return true;},releaseLock:()=>{lockHeld=false;}};
  const digestMap=new Map(),hash=cmd=>{const k=json(cmd);if(!digestMap.has(k))digestMap.set(k,String(digestMap.size+1).padStart(64,'0'));return digestMap.get(k);};
  const api=new Function('SpreadsheetApp','PropertiesService','LockService','console','hash','botCheck',src+
   '\nconfig_=()=>({mode:"PILOT",sheetId:"pilot",staff:["101"],admins:["101"]});assertTestBot_=()=>botCheck();webDigest_=hash;day_=()=> "2026-12-10";return {preview:previewCRMExistingPilotImport,apply:applyCRMExistingPilotImport,syncPreview:previewCRMVisitSync,syncApply:applyCRMVisitSync,load:loadCRM_,parse:webParse_,web:webPlan_};')
   (app,{getScriptProperties:()=>prop},{getScriptLock:()=>lock},{log:v=>logs.push(v)},hash,()=>{if(botCheck)botCheck();});
  const cfg={mode:'PILOT',sheetId:'pilot'},state=api.load(cfg).state;
  const req=api.parse(json({protocol:'crm-demo-v1',release:'1.2.0-r7',initData:'synthetic',requestId:'1'.padStart(32,'0'),action:'next'}));
  const res=api.web({state},'101',req,now,['101'],['101'],'f'.repeat(64),true,true);data['История'].push(res.row);
  const original=clone(data);
  const approve=p=>{properties.CRM_PILOT_EXTEND_APPROVED_DIGEST=p.digest;properties.CRM_PILOT_EXTEND_MAINTENANCE='yes';};
  return {api,cfg,data,original,properties,logs,formulaCells,approve,backup:()=>{backup=clone(data);properties.CRM_RECOVERY_COPY_ID='backup';return backup;},corrupt:()=>{corrupt=true},onBotCheck:fn=>{botCheck=fn},hold:()=>{lockHeld=true},stats:()=>({valueWrites,formatWrites,rowAdds,lockHeld})};
 }
 let x=setup(),p=x.api.preview();
 ck(p.ready&&p.added===1&&p.datesUpdated===1&&p.headerUpgrade,'preview old pilot');
 {const y=setup();y.data['Импорт клиентов'].splice(1,2,['Три','Тест','','+12025550003','нет','нет',today]);const q=y.api.preview();ck(!q.ready&&!q.changed&&!q.headerUpgrade&&q.added===0&&q.sourceEligible===0,'zero eligible source not ready or changed');y.approve(q);fail(()=>y.api.apply(),/Resolve import conflicts/,'zero eligible apply rejected even with approval');ck(y.stats().valueWrites===0&&y.stats().formatWrites===0&&json(y.data['Клиенты'])===json(y.original['Клиенты']),'zero eligible no seed mutation');}
 ck(x.stats().valueWrites===0&&x.stats().formatWrites===0&&json(x.data)===json(x.original),'preview no mutations');
 ck(!json(p).includes('1202555')&&!json(x.logs).includes('Тест Один'),'preview logs aggregate only');
 fail(()=>x.api.apply(),/Approve exact/,'approval missing');
 ck(x.stats().valueWrites===0&&!x.stats().lockHeld,'missing approval no write, lock released');
 x.approve(p);delete x.properties.CRM_PILOT_EXTEND_MAINTENANCE;fail(()=>x.api.apply(),/Approve exact/,'maintenance required');
 x.approve(p);x.data['Импорт клиентов'][2][6]='2026-12-08';fail(()=>x.api.apply(),/Approve exact/,'source digest stale');
 ck(x.stats().valueWrites===0,'stale source no writes');
 p=x.api.preview();x.approve(p);x.data['Меню'].push(['test','changed',1,true]);fail(()=>x.api.apply(),/Approve exact/,'protected draft stale');
 p=x.api.preview();x.approve(p);x.onBotCheck(()=>{x.data['Клиенты'][1][1]='Тест Изменён';});
 fail(()=>x.api.apply(),/Workbook changed after preview/,'detect external edit during bot check');
 ck(x.stats().valueWrites===0,'no write after concurrent edit');
 x=setup();p=x.api.preview();x.approve(p);x.onBotCheck(()=>{x.data['Импорт клиентов'][2][6]='2026-12-08';});
 fail(()=>x.api.apply(),/Import source changed/,'source recheck immediately before write');ck(x.stats().valueWrites===0,'source race no write');
 x=setup();x.data['Выгрузка']=x.data['Импорт клиентов'];delete x.data['Импорт клиентов'];x.properties.CRM_IMPORT_SOURCE_TAB='Выгрузка';ck(x.api.preview().ready,'existing non-operational source tab accepted');
 x=setup();p=x.api.preview();x.approve(p);const before=x.api.load(x.cfg).state;
 const protectedBefore=Object.keys(x.data).filter(k=>k!=='Клиенты').map(k=>[k,json(x.data[k])]);
 const applied=x.api.apply(),after=x.api.load(x.cfg).state;
 ck(applied.applied&&x.stats().valueWrites===1&&x.stats().rowAdds===1,'single value write in same workbook');
 ck(protectedBefore.every(([k,v])=>json(x.data[k])===v),'all other tabs byte-for-byte values preserved');
 ck(json(x.data['Клиенты'][1].slice(0,10))===json(seed.slice(0,10))&&x.data['Клиенты'][2][0]==='pilot-000004','stable old ID and append new');
 ck(before.contacts[seed[0]].owner===after.contacts[seed[0]].owner&&before.contacts[seed[0]].rev===after.contacts[seed[0]].rev&&after.contacts[seed[0]].lastVisitDay===today,'replay retains ownership/revision');
 ck(!x.properties.CRM_PILOT_EXTEND_APPROVED_DIGEST&&!x.properties.CRM_PILOT_EXTEND_MAINTENANCE&&!x.stats().lockHeld,'approval consumed, lock released');
 const again=x.api.apply();ck(again.noop&&x.stats().valueWrites===1,'completed repeat no-op without new write');
 x=setup();x.formulaCells['Клиенты:2:2']='=A1';fail(()=>x.api.preview(),/formulas/,'formula target rejected');
 x=setup();x.properties.CRM_IMPORT_SOURCE_TAB='Клиенты';fail(()=>x.api.preview(),/dedicated/,'operational tab rejected as import source');
 x=setup();x.hold();fail(()=>x.api.preview(),/CRM busy/,'concurrent script lock');
 x=setup();p=x.api.preview();x.approve(p);x.corrupt();fail(()=>x.api.apply(),/readback failed/,'uncertain readback stops');
 ck(!x.properties.CRM_PILOT_EXTEND_APPROVED_DIGEST&&!x.stats().lockHeld&&x.stats().valueWrites===1,'uncertain write cannot automatically retry');
 x=setup();x.data['Импорт клиентов'].splice(1,2,['Три','Тест','','+12025550003','нет','нет',today]);
 const strict=x.api.preview();ck(!strict.ready,'ordinary mode still blocked');
 x.properties.CRM_PILOT_IMPORT_MODE='catalog_only';p=x.api.preview();ck(p.ready&&p.sourceEligible===0&&p.sourceCatalogOnly===1&&p.addedCatalogOnly===1&&p.digest!==strict.digest,'explicit catalog mode bound into digest');
 x.approve(p);fail(()=>x.api.apply(),/Confirm authorized internal storage/,'storage attestation required');ck(x.stats().valueWrites===0&&x.stats().formatWrites===0,'no unapproved storage writes');
 x.properties.CRM_PILOT_STORAGE_CONFIRMED='yes';const protectedCatalog=Object.keys(x.data).filter(k=>k!=='Клиенты').map(k=>[k,json(x.data[k])]);
 const catalogApplied=x.api.apply(),catalogState=x.api.load(x.cfg).state;ck(catalogApplied.applied&&catalogApplied.addedCatalogOnly===1&&catalogState.contacts['pilot-000004'].eligible===false,'catalog apply restores unverified profile');
 ck(x.data['Клиенты'][2].slice(8,10).join('|')==='unknown|unknown'&&protectedCatalog.every(([k,v])=>json(x.data[k])===v),'existing data and source untouched');
 ck(!x.properties.CRM_PILOT_STORAGE_CONFIRMED&&!x.properties.CRM_PILOT_EXTEND_APPROVED_DIGEST&&!x.properties.CRM_PILOT_EXTEND_MAINTENANCE,'all approvals consumed');
 ck(x.api.apply().noop&&x.stats().valueWrites===1,'repeat no write');
 x=setup();x.data['Импорт клиентов'][1][0]='Другое';x.data['Импорт клиентов'][1][4]='нет';x.data['Импорт клиентов'][1][5]='нет';x.properties.CRM_PILOT_IMPORT_MODE='catalog_only';
 const conflict=x.api.preview();ck(!conflict.ready&&conflict.identityConflicts===1,'catalog conflict fails closed');
 x.properties.CRM_PILOT_CATALOG_SKIP_CONFLICTS='yes';p=x.api.preview();ck(p.ready&&p.skippedIdentityConflicts===1&&p.digest!==conflict.digest,'explicit skip bound to digest');
 x.approve(p);x.properties.CRM_PILOT_STORAGE_CONFIRMED='yes';const skipApplied=x.api.apply();ck(skipApplied.applied&&skipApplied.skippedIdentityConflicts===1&&json(x.data['Клиенты'][1])===json(seed)&&!x.properties.CRM_PILOT_CATALOG_SKIP_CONFLICTS,'skip writes only new rows, no identity change, flag consumed');
 x=setup();x.properties.CRM_PILOT_IMPORT_MODE='unknown';fail(()=>x.api.preview(),/Invalid import mode/,'unknown import mode rejected');
 const stageSync=y=>Object.assign(y.properties,{CRM_IMPORT_SOURCE_ID:'source',CRM_PILOT_IMPORT_MODE:'catalog_only',CRM_SYNC_SOURCE_EXPORTED_DAY:today});
 x=setup();stageSync(x);
 delete x.properties.CRM_WORK_MAINTENANCE;const read=x.api.syncPreview();ck(read.ready&&read.readOnly&&read.automaticallyApproved===0,'sync preview while live is read-only');
 x.approve(read);x.properties.CRM_PILOT_STORAGE_CONFIRMED='yes';fail(()=>x.api.syncApply(),/maintenance required/,'sync requires global maintenance');
 x.properties.CRM_WORK_MAINTENANCE='yes';fail(()=>x.api.syncApply(),/private recovery copy/,'sync requires fresh backup');
 x.backup();const snap=x.api.syncPreview();x.approve(snap);x.properties.CRM_PILOT_STORAGE_CONFIRMED='yes';
 const appliedSync=x.api.syncApply();ck(appliedSync.applied&&x.data['Клиенты'][2].slice(8,10).join('|')==='unknown|unknown','sync applies catalog-only');
 ck(x.api.syncApply().noop&&x.stats().valueWrites===1,'sync repeat no duplicate');
 x=setup();stageSync(x);x.backup();p=x.api.syncPreview();x.approve(p);x.properties.CRM_PILOT_STORAGE_CONFIRMED='yes';x.data['История'].push(['u:123',now,'tg:101','','view',1,JSON.stringify({ops:[]}),'OK']);p=x.api.syncPreview();x.approve(p);
 fail(()=>x.api.syncApply(),/Recovery copy differs/,'stale backup blocked');
 ck(x.stats().valueWrites===0,'stale backup no writes');
 x=setup();stageSync(x);x.properties.CRM_SYNC_SOURCE_EXPORTED_DAY='2026-12-01';fail(()=>x.api.syncPreview(),/older than 7 days/,'stale export blocked');
 x.properties.CRM_SYNC_SOURCE_EXPORTED_DAY='2026-12-11';fail(()=>x.api.syncPreview(),/future/,'future export blocked');
 x.properties.CRM_SYNC_SOURCE_EXPORTED_DAY=today;x.properties.CRM_PILOT_IMPORT_MODE='authorized';fail(()=>x.api.syncPreview(),/catalog_only/,'sync cannot authorize new profiles');
 stageSync(x);x.properties.CRM_IMPORT_SOURCE_ID='pilot';fail(()=>x.api.syncPreview(),/distinct private export/,'same workbook rejected in sync');
 x=setup();p=x.api.preview();x.approve(p);delete x.properties.CRM_WORK_MAINTENANCE;fail(()=>x.api.apply(),/maintenance required/,'legacy import requires real maintenance');
 ck(x.stats().valueWrites===0,'maintenance off no writes');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
