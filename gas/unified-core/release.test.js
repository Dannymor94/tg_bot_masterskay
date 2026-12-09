// Release handshake is additive for the prior API clients; new clients require exact version.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {parse:webParse_,release:CRM_RELEASE_};')();
 const base={protocol:'crm-demo-v1',initData:'fixture',requestId:'a'.repeat(32),action:'home'};
 const ck=(x,m)=>{if(!x)throw Error(m);};
 ck(api.release==='1.2.0-r4','release');ck(api.parse(JSON.stringify(base)),'legacy clients');
 ck(api.parse(JSON.stringify({...base,release:api.release})),'matched');
 ck(!api.parse(JSON.stringify({...base,release:'wrong'})),'mismatch rejected');
 ck(!api.parse(JSON.stringify({...base,release:null})),'null rejected');
 ck(!api.parse(JSON.stringify({...base,release:api.release,unknown:true})),'strict fields');
 const command={...base,action:'sent',contactId:'demo-01',rev:1,channel:'tg'};
 ck(!api.parse(JSON.stringify({...command,release:'wrong'})),'write rejected before mutation');
 ck(JSON.stringify(api.parse(JSON.stringify(command)).command)===JSON.stringify(api.parse(JSON.stringify({...command,release:api.release})).command),'request identity unchanged');
 return 8;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
