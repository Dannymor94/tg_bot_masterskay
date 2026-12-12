'use strict';
const api=require('./release-verify.cjs');
async function run(api){
 let n=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++};
 const deploymentId='fixtureDeployment123',scriptId='fixtureScript12345',endpoint='https://script.google.com/macros/s/'+deploymentId+'/exec';
 const files={'Code.gs':"const CRM_BUILD_='1.2.0-r7.5.2';if(req.clientBuild!=='r7.5.2')return 'VERSION';",'pages/index.html':'style.css?v=r7.5.2 workspace.js?v=r7.5.2 delight.js?v=r7.5.2','pages/workspace.js':"const API='"+endpoint+"';const uiRelease='r7.5.2';",'pages/style.css':'body{}','pages/delight.js':'test'};
 const config={scriptId,deploymentId},deploy={deploymentId,deploymentConfig:{versionNumber:9},entryPoints:[{entryPointType:'WEB_APP',webApp:{url:endpoint}}]},body={scriptId,files:[{type:'SERVER_JS',name:'Code',source:files['Code.gs']}]};
 let calls=[];
 const read=async u=>{calls.push(u);return u.includes('/content?')?body:deploy;};
 const fail=async(fn,msg)=>{let blocked=false;try{await fn();}catch(_){blocked=true;}ck(blocked,msg);};
 ck(api.candidate(files).build==='r7.5.2','candidate identity');
 await fail(()=>api.candidate({...files,'pages/index.html':'style.css?v=r7.5.1'}),'old cache blocked');
 await fail(()=>api.candidate({...files,'pages/workspace.js':files['pages/workspace.js'].replace('r7.5.2','r7.5.1')}),'mixed build blocked');
 ck((await api.verifyGas(files,config,read)).gasMatches&&calls[1].endsWith('/content?versionNumber=9')&&calls.length===3,'exact public deployed version checked and rechecked');
 await fail(()=>api.verifyGas(files,{...config,deploymentId:'otherDeployment123'},read),'wrong deployment blocked');
 await fail(()=>api.verifyGas(files,config,async u=>u.includes('/content?')?{...body,files:[{...body.files[0],source:files['Code.gs']+' '}]}:deploy),'same version changed source blocked');
 let checks=0;await fail(()=>api.verifyGas(files,config,async u=>u.includes('/content?')?body:++checks===1?deploy:{...deploy,deploymentConfig:{versionNumber:10}}),'concurrent deployment blocked');
 const pages=await api.verifyPages(files,async u=>files['pages/'+u.split('/').at(-1).split('?')[0]],'fixture');ck(pages.pagesMatches&&pages.checks.length===4,'four published files verified');
 ck(!(await api.verifyPages(files,async u=>u.includes('index.html')?'old':files['pages/'+u.split('/').at(-1).split('?')[0]],'fixture')).pagesMatches,'stale HTML detected');
 return n;
}
if(require.main===module)run(api).then(n=>console.log(JSON.stringify({passed:n}))).catch(e=>{console.error(e.message);process.exitCode=1;});module.exports=run;
