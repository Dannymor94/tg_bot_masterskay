const fs=require('node:fs'),path=require('node:path');
function run(src){
 const api=new Function(src+'\nreturn {lookup:crmContactLookupChannels_,parse:webParse_,maintenance:maintenanceProjection_,web:webPlan_,gate:workTransportGate_};')();
 let n=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++;};
 const d='2026-12-13',a='202',s={mode:'PILOT',cfg:{paused:false},contacts:{}},c={id:'pilot-000001',owner:a,status:'claimed',phase:'first',eligible:false,phone:'+12025550101'};
 ck(api.lookup(s,c,a,d).join()==='wa,tg,max,call','unknown existing record: valid read-only preparation destinations');
 ck(api.lookup(s,{...c,contactAddresses:{wa:'-',tg:'@example_test',max:'https://max.ru/u/fixture'}},a,d).join()==='tg,max,call','explicit address and disabled channel');
 for(const change of [{owner:'101'},{status:'optout'},{status:'invalid'},{status:'closed'},{testArchived:true},{permissionEvidence:{evidence:null}},{workGrant:null}]){
  ck(!api.lookup(s,{...c,...change},a,d).length,'lookup rejects '+JSON.stringify(change));
 }
 ck(api.lookup(s,{...c,contactAddresses:{max:'-'}},a,d).join()==='wa,tg,call','explicit MAX disable preserved');
 ck(!api.lookup(s,{...c,phone:'bad'},a,d).length,'invalid phone rejected');
 ck(!api.lookup({...s,mode:'DEMO'},c,a,d).length&&!api.lookup({...s,cfg:{paused:true}},c,a,d).length,'mode and campaign guard');
 const raw={protocol:'crm-demo-v1',initData:'synthetic',requestId:'a'.repeat(32),action:'contact_lookup',contactId:c.id,rev:1,channel:'wa'};
 ck(!!api.parse(JSON.stringify(raw))&&!!api.parse(JSON.stringify({...raw,channel:'call'}))&&!api.parse(JSON.stringify({...raw,channel:'other'}))&&!api.parse(JSON.stringify({...raw,text:'hello'})),'read-only command shape');
 const state={...s,contacts:{[c.id]:{...c,rev:1}},seen:new Set()};
 const request=api.parse(JSON.stringify(raw)),call=(st,enabled,req=request)=>api.web({state:st},a,req,'2026-12-13T09:00:00Z',['202','101'],['101'],'f'.repeat(64),false,false,false,enabled);
 ck(call(state,false).code==='DISABLED','server lookup default off');
 ck(call(state,true,{...request,command:{...request.command,rev:2}}).code==='STALE','server stale revision rejected');
 ck(call({...state,contacts:{[c.id]:{...c,rev:1,owner:'101'}}},true).code==='STALE','server ownership rejected');
 ck(call({...state,contacts:{[c.id]:{...c,rev:1,permissionEvidence:{evidence:null}}}},true).code==='STALE','server revocation rejected');
 ck(api.gate({mode:'PILOT'},{clientBuild:'r7.5.12',command:{action:'contact_lookup'}},{getProperty:()=> 'yes'})==='DISABLED','server maintenance blocks lookup');
 ck(api.gate({mode:'PILOT'},{clientBuild:'r7.5.5',command:{action:'contact_lookup'}},{getProperty:()=>null})==='VERSION','old UI rejected');
 const result={snapshot:{card:{lookupChannels:['wa'],script:'x'},capabilities:{}}};
 api.maintenance(result,true);ck(!result.snapshot.card.lookupChannels,'maintenance clears lookup channels');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
