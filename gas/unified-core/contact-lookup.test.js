const fs=require('node:fs'),path=require('node:path');
function run(src){
 const api=new Function(src+'\nreturn {lookup:crmContactLookupChannels_,parse:webParse_,maintenance:maintenanceProjection_};')();
 let n=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++;};
 const d='2026-12-13',a='202',s={mode:'PILOT',cfg:{paused:false},contacts:{}},c={id:'pilot-000001',owner:a,status:'claimed',phase:'first',eligible:false,phone:'+12025550101'};
 ck(api.lookup(s,c,a,d).join()==='wa,tg','unknown existing record: only valid messenger destinations');
 ck(api.lookup(s,{...c,contactAddresses:{wa:'-',tg:'@example_test',max:'https://max.ru/u/fixture'}},a,d).join()==='tg,max','explicit address and disabled channel');
 for(const change of [{owner:'101'},{status:'optout'},{status:'invalid'},{status:'closed'},{testArchived:true},{permissionEvidence:{evidence:null}},{workGrant:null}]){
  ck(!api.lookup(s,{...c,...change},a,d).length,'lookup rejects '+JSON.stringify(change));
 }
 ck(!api.lookup({...s,mode:'DEMO'},c,a,d).length&&!api.lookup({...s,cfg:{paused:true}},c,a,d).length,'mode and campaign guard');
 const raw={protocol:'crm-demo-v1',initData:'synthetic',requestId:'a'.repeat(32),action:'contact_lookup',contactId:c.id,rev:1,channel:'wa'};
 ck(!!api.parse(JSON.stringify(raw))&&!api.parse(JSON.stringify({...raw,channel:'call'}))&&!api.parse(JSON.stringify({...raw,text:'hello'})),'read-only command shape');
 const result={snapshot:{card:{lookupChannels:['wa'],script:'x'},capabilities:{}}};
 api.maintenance(result,true);ck(!result.snapshot.card.lookupChannels,'maintenance clears lookup channels');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
