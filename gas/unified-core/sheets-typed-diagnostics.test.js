const fs=require('node:fs'),path=require('node:path');
function run(src){
 let passed=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);passed++};
 const api=new Function(src+'\nreturn {failure:crmTypedFailure_,grid:crmGridCandidate_};')();
 const f=(msg,trace)=>api.failure(new Error(msg),trace);
 ck(f('Unsupported annotated cell',{phase:'cell',sheet:'Клиенты',row:2,column:3}).reason==='CELL_NOTE','known reason');
 ck(f('Unsupported numeric cell format',{phase:'cell'}).reason==='CELL_NUMBER_FORMAT','numeric format');
 ck(f('Invalid grid offsets',{phase:'sheet'}).reason==='GRID_OFFSETS','grid offsets');
 ck(f('Unexpected cells outside schema',{phase:'cell'}).reason==='OUTSIDE_SCHEMA','schema extent');
 for(const [msg,expected] of [['429 secret','API_QUOTA'],['permission denied secret','API_AUTH'],['invalid field secret','API_REQUEST'],['timeout secret','API_TRANSIENT'],['secret private ID','API_OTHER']]){
  const x=f(msg,{phase:'api'});ck(x.reason===expected&&!JSON.stringify(x).includes('secret'),'sanitized API error');
 }
 const x=f('private customer data',{phase:'replay',sheet:'private customer data',row:2,column:3,apiMs:20,sheetCount:5});
 ck(x.reason==='VALIDATION_OR_REPLAY'&&!JSON.stringify(x).includes('private')&&x.row===2&&x.apiMs===20,'unknown error is not exposed');
 const t={};let err;
 try{api.grid({mode:'PILOT',sheetId:'fixture'},()=>{throw Error('429 private')},t)}catch(e){err=e}
 ck(t.phase==='api'&&api.failure(err,t).reason==='API_QUOTA','capture API stage');
 const t2={};try{api.grid({mode:'PILOT',sheetId:'fixture'},()=>({spreadsheetId:'fixture',sheets:[]}),t2)}catch(e){err=e}
 ck(t2.phase==='response'&&api.failure(err,t2).reason==='GRID_RESPONSE'&&t2.sheetCount===0,'capture response stage');
 return passed;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
