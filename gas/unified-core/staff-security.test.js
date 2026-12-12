// Synthetic security acceptance; no network or production data.
const fs=require('node:fs'),path=require('node:path');
function run(src){
 const store={CRM_STAFF_IDS:'101',CRM_ADMIN_IDS:'101'},rows=[];let fail='',passed=0;
 const ck=(v,m)=>{if(!v)throw Error(m);passed++};
 const hit=k=>{if(fail===k){fail='';throw Error('injected '+k)}};
 const p={getProperty:k=>store[k]??null,setProperty:(k,v)=>{store[k]=v;if(k==='CRM_STAFF_ACCESS_PENDING')hit('intent')},deleteProperty:k=>delete store[k],setProperties:o=>{hit('beforeWrite');Object.assign(store,o);hit('afterWrite')}};
 const sheet={appendRow:r=>{rows.push(r.slice());if(r[6]==='PENDING')hit('append')},setFrozenRows:()=>{},getLastRow:()=>rows.length,getRange:(r,c,n=1,m=1)=>({getValues:()=>rows.slice(r-1,r-1+n).map(x=>x.slice(c-1,c-1+m)),setValue:v=>{hit('status');rows[r-1][c-1]=v},createTextFinder:q=>({matchEntireCell:()=>({findAll:()=>rows.slice(r-1,r-1+n).flatMap((x,i)=>x[c-1]===q?[{getRow:()=>r+i}]:[])})})})};
 const SpreadsheetApp={openById:()=>({getSheetByName:()=>rows.length?sheet:null,insertSheet:()=>sheet}),flush:()=>{}};
 const PropertiesService={getScriptProperties:()=>p};
 const config=()=>({staff:store.CRM_STAFF_IDS.split(','),admins:['101'],sheetId:'synthetic',secret:'synthetic',mode:'PILOT',staffEpochs:Object.fromEntries(store.CRM_STAFF_IDS.split(',').map(id=>[id,Number(store['CRM_STAFF_EPOCH_'+id]||0)]))});
 // Replace environment-only bindings with deterministic test doubles.
 const a=new Function('SpreadsheetApp','PropertiesService','configMock','LockService','console',src+'\nconfig_=configMock;webDigest_=x=>JSON.stringify(x).split("").reduce((h,c)=>(Math.imul(h,31)+c.charCodeAt(0))|0,0).toString(16).replace("-","f").padStart(64,"0");return {commit:staffAccessCommit_,recover:staffAuditRecover_,web:staffWeb_,project:staffWebProjection_,auth:sessionAuth_,parse:webParse_,consistency:staffConsistency_,preview:previewCRMStaffConsistency,repair:repairCRMStaffConsistency,legacy:applyCRMStaffChange,pendingTarget:staffPendingTarget_,recoverEditor:recoverCRMStaffAudit};')(SpreadsheetApp,PropertiesService,config,{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},{log:()=>{}});
 const now=Date.now(),state={contacts:{},webReceipts:{},seen:new Set()},loaded={state};
 const request=id=>{store.CRM_STAFF_REQUESTS=JSON.stringify({[id]:{name:'Synthetic',expires:now+86400000}})};
 request('202');
 const view=a.web(loaded,config(),p,'101',{command:{action:'staff_view'}},false);
 ck(view.ok&&view.staffManagement.pending.length===1,'admin sees request');
 ck(a.web(loaded,config(),p,'202',{command:{action:'staff_view'}},false).code==='FORBIDDEN','employee denied');
 const req={requestId:'a'.repeat(32),command:{action:'staff_access',target:'202',operation:'add',expected:view.staffManagement.expected}};
 ck(a.web(loaded,config(),p,'101',req,true).code==='DISABLED','maintenance denied');
 ck(a.web(loaded,config(),p,'101',{...req,command:{...req.command,expected:'bad'}},false).code==='STALE','stale denied');
 ck(a.web(loaded,config(),p,'101',req,false).ok&&config().staff.includes('202'),'approved');
 ck(a.web(loaded,config(),p,'101',req,false).replayed&&rows.length===2,'retry no duplicate');
 ck(a.web(loaded,config(),p,'101',{...req,command:{...req.command,target:'303'}},false).code==='CONFLICT','request collision');
 const sign=()=> 'a'.repeat(64),epoch=config().staffEpochs['202'],raw=t=>'auth_date='+t+'&user='+encodeURIComponent(JSON.stringify({id:202}))+'&hash='+sign();
 const login=a.auth({initData:raw(epoch)},epoch,config(),sign);ck(!!login,'fresh session');
 a.commit(config(),p,'101','202','remove',now+2000,'telegram','2');
 ck(!a.auth({initData:raw(epoch),session:login.session},epoch+3,config(),sign),'revoked session');
 a.commit(config(),p,'101','202','add',now+4000,'telegram','3');
 ck(!a.auth({initData:raw(epoch),session:login.session},epoch+5,config(),sign),'old session after re-enrollment');
 const fresh=config().staffEpochs['202'];ck(!!a.auth({initData:raw(fresh)},fresh,config(),sign),'new session');
 for(const [stage,applied] of [['intent',false],['append',false],['beforeWrite',false],['afterWrite',true],['status',true]]){
   const target=String(300+passed);request(target);fail=stage;
   try{a.commit(config(),p,'101',target,'add',now,'telegram',target);throw Error('no injection')}catch(e){ck(e.message.startsWith('injected'),'injected '+stage)}
   a.recover(config(),p);
   ck(config().staff.includes(target)===applied,'membership '+stage);
   ck(rows.at(-1)[6]===(applied?'APPLIED':'ABORTED')&&!store.CRM_STAFF_ACCESS_PENDING,'audit '+stage);
   a.recover(config(),p);ck(rows.at(-1)[6]===(applied?'APPLIED':'ABORTED'),'recovery repeat '+stage);
 }
 const base={protocol:'crm-demo-v1',initData:'synthetic',requestId:'b'.repeat(32),action:'staff_access',target:'202',operation:'remove',expected:'a'.repeat(64)};
 ck(!!a.parse(JSON.stringify(base)),'valid API');ck(!a.parse(JSON.stringify({...base,target:'bad'})),'invalid id');ck(!a.parse(JSON.stringify({...base,role:'admin'})),'extra field rejected');
 // Review regression: historical add is not proof of present authorization.
 rows.length=1;store.CRM_STAFF_IDS='101';store.CRM_ADMIN_IDS='101';store.CRM_WORK_MAINTENANCE='yes';
 delete store.CRM_STAFF_ACCESS_PENDING;delete store.CRM_STAFF_CHANGE_JSON;
 const added=[new Date(now).toISOString(),'tg:101','tg:202','add','telegram','telegram:review-fixture','APPLIED'];
 rows.push(added);
 const first=a.preview();ck(first.missingApproved===1&&first.repairEligible&&!first.consistent&&first.readOnly,'detect real audit drift');
 ck(store.CRM_STAFF_IDS==='101','preview never grants');
 ck(!JSON.stringify(first).includes('tg:202'),'aggregate only');
 const rejects=(fn,m)=>{let rejected=false;try{fn()}catch(e){rejected=true;}ck(rejected,m);};
 rejects(()=>a.repair(),'explicit approval required');
 store.CRM_STAFF_REPAIR_JSON=JSON.stringify({target:'303',digest:first.digest});rejects(()=>a.repair(),'wrong target rejected');
 store.CRM_STAFF_REPAIR_JSON=JSON.stringify({target:'202',digest:'stale'});rejects(()=>a.repair(),'stale digest rejected');
 store.CRM_STAFF_REPAIR_JSON=JSON.stringify({target:'202',digest:first.digest});
 delete store.CRM_WORK_MAINTENANCE;rejects(()=>a.repair(),'repair maintenance required');store.CRM_WORK_MAINTENANCE='yes';
 const epochBefore=Number(store.CRM_STAFF_EPOCH_202||0),result=a.repair();
 ck(result.consistent&&result.repaired&&result.staff===2&&result.admins===1,'repair restores only explicit employee');
 ck(rows.at(-1)[4]==='editor_repair'&&rows.at(-1)[6]==='APPLIED','repair audited');
 ck(Number(store.CRM_STAFF_EPOCH_202)>epochBefore&&!store.CRM_STAFF_REPAIR_JSON,'old sessions invalidated and approval consumed');
 rejects(()=>a.repair(),'repeat repair blocked');
 store.CRM_STAFF_IDS='101';rows.push([new Date(now+1000).toISOString(),'tg:101','tg:202','remove','telegram','telegram:review-remove','APPLIED']);
 ck(a.preview().consistent&&!a.preview().repairEligible,'later revocation supersedes add');
 store.CRM_STAFF_IDS='101,202';ck(a.preview().unexpectedActive===1&&!a.preview().repairEligible,'unexpected active detected no auto repair');
 store.CRM_STAFF_IDS='101';rows.push([new Date(now+2000).toISOString(),'tg:101','tg:202','add','telegram','telegram:review-pending','PENDING']);
 ck(a.preview().pendingRows===1&&!a.preview().repairEligible,'pending blocks repair');
 rows.pop();rows.push(added);rejects(()=>a.preview(),'duplicate audit key rejected');rows.pop();
 delete store.CRM_WORK_MAINTENANCE;store.CRM_STAFF_CHANGE_JSON=JSON.stringify({staff:['101','303'],admins:['101'],expectedStaff:['101'],expectedAdmins:['101']});
 rejects(()=>a.legacy(),'legacy unaudited PILOT change blocked');
 ck(store.CRM_STAFF_IDS==='101','legacy path did not mutate');
 // Mixed property write: preserve intent, deny target access, no implicit grant.
 delete store.CRM_STAFF_CHANGE_JSON;store.CRM_WORK_MAINTENANCE='yes';
 store.CRM_STAFF_IDS='101,202';
 const pending={sheetId:'synthetic',actor:'101',target:'202',action:'add',source:'editor_repair',key:'mixed-fixture',epoch:String(Number(store.CRM_STAFF_EPOCH_202||0)+1),at:new Date(now).toISOString()};
 store.CRM_STAFF_ACCESS_PENDING=JSON.stringify(pending);
 ck(a.pendingTarget(p,'synthetic')==='202','pending target loaded');
 rejects(()=>a.pendingTarget(p,'different'),'pending workbook mismatch');
 ck(!a.auth({initData:raw(Number(pending.epoch)+1)},Number(pending.epoch)+1,{...config(),staffPendingTarget:'202'},sign),'pending target denied signed session');
 rejects(()=>a.recoverEditor(),'mixed membership without epoch fails closed');
 ck(!!store.CRM_STAFF_ACCESS_PENDING&&rows.at(-1)[6]==='PENDING','mixed write preserves intent');
 store.CRM_STAFF_EPOCH_202=pending.epoch;
 const recovered=a.recoverEditor();ck(!store.CRM_STAFF_ACCESS_PENDING&&rows.at(-1)[6]==='APPLIED'&&recovered.consistent,'clean intent reconciled in maintenance');
 delete store.CRM_WORK_MAINTENANCE;rejects(()=>a.recoverEditor(),'editor recovery requires maintenance');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
