// R7.2 fixed session and capacity tests; use deterministic keyed mock, real GAS HMAC remains miniSign_.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {auth:sessionAuth_,parse:webParse_,cap:journalCapacity_,legacy:webActor_};')();
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const hash='a'.repeat(64),initData='auth_date=1000&user='+encodeURIComponent(JSON.stringify({id:101,is_bot:false}))+'&hash='+hash;
 const cfg={staff:['101'],mode:'PILOT',sheetId:'private-A',secret:'b'.repeat(64)};
 const sign=s=>{if(!s.startsWith('['))return hash;let h=2166136261;for(const c of s){h=Math.imul(h^c.charCodeAt(0),16777619);}return (h>>>0).toString(16).padStart(8,'0').repeat(8);};
 const req={initData,session:''},a=api.auth(req,1001,cfg,sign);
 ck(a?.actor==='101'&&a.expires===29800,'fresh login fixed deadline');
 ck(!api.auth(req,1601,cfg,sign)&&!api.legacy(initData,1601,cfg.staff,sign),'no stale login mint');
 const r={...req,session:a.session};
 ck(api.auth(r,1601,cfg,sign)?.actor==='101'&&api.auth(r,29799,cfg,sign)?.session===a.session,'continued shift no sliding');
 ck(!api.auth(r,29800,cfg,sign),'hard expiration');
 ck(!api.auth(r,1601,{...cfg,staff:[]},sign),'revoked staff');
 ck(!api.auth(r,1601,{...cfg,sheetId:'private-B'},sign)&&!api.auth(r,1601,{...cfg,mode:'DEMO'},sign)&&!api.auth(r,1601,{...cfg,secret:'c'.repeat(64)},sign),'bound workbook mode and secret');
 ck(!api.auth({...r,session:a.session.slice(0,-1)+(a.session.endsWith('0')?'1':'0')},1601,cfg,sign),'tampered token');
 ck(!api.auth({...r,initData:initData.replace('1000','1001')},1601,cfg,sign),'different login');
 const base={protocol:'crm-demo-v1',release:'1.2.0-r7',initData,requestId:'b'.repeat(32),action:'home'};
 ck(api.parse(JSON.stringify({...base,session:a.session})).session===a.session,'parse token');
 ck(JSON.stringify(api.parse(JSON.stringify(base)).command)===JSON.stringify(api.parse(JSON.stringify({...base,session:a.session})).command),'auth excluded from operation identity');
 ck(!api.parse(JSON.stringify({...base,session:'bad'})),'invalid token shape');
 ck(!api.cap(9000).warning&&api.cap(9001).warning&&!api.cap(10000).full&&api.cap(10001).full,'capacity thresholds');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;