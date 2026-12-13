// RELEASE-AUTO-01: read-only, exact deployed source comparison. No credentials in files/logs.
'use strict';
const assets=['Code.gs','pages/index.html','pages/workspace.js','pages/style.css','pages/delight.js'];
const pageRoot='https://dannymor94.github.io/tg_bot_masterskay/crm-v12/';
function insist(x,msg){if(!x)throw Error(msg);}
function candidate(files){
 const code=files['Code.gs'],ui=files['pages/workspace.js'],html=files['pages/index.html'];
 insist(assets.every(k=>typeof files[k]==='string'&&files[k].length>0),'Incomplete release assets');
 const build=code.match(/CRM_BUILD_='1\.2\.0-(r7\.(?:4|5)\.\d+)'/)?.[1],client=ui.match(/uiRelease='(r7\.(?:4|5)\.\d+)'/)?.[1];
 insist(build&&build===client&&code.includes("if(req.clientBuild!=='"+build+"')return 'VERSION';"),'Candidate version mismatch');
 for(const k of ['style.css','workspace.js','delight.js'])insist(html.includes(k+'?v='+build),'Asset cache version mismatch');
 const endpoint=ui.match(/const API='(https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec)'/)?.[1];
 insist(endpoint,'Candidate endpoint missing');
 return {build,endpoint};
}
function validId(s){return typeof s==='string'&&/^[A-Za-z0-9_-]{10,250}$/.test(s);}
async function verifyGas(files,config,readJson){
 const expected=candidate(files),{scriptId,deploymentId}=config;
 insist(validId(scriptId)&&validId(deploymentId),'Configure project and existing deployment ID privately');
 insist(expected.endpoint.endsWith('/'+deploymentId+'/exec'),'Deployment ID differs from candidate endpoint');
 const root='https://script.googleapis.com/v1/projects/'+scriptId;
 const deployment=await readJson(root+'/deployments/'+deploymentId);
 const version=deployment?.deploymentConfig?.versionNumber;
 insist(deployment?.deploymentId===deploymentId&&Number.isSafeInteger(version)&&version>0,'Deployment is not a versioned target');
 insist(deployment?.entryPoints?.some(e=>e.entryPointType==='WEB_APP'&&e.webApp?.url===expected.endpoint),'Existing Web App URL mismatch');
 const content=await readJson(root+'/content?versionNumber='+version);
 insist(content?.scriptId===scriptId&&Array.isArray(content.files),'Cannot read exact deployed version');
 const matches=content.files.filter(f=>f.type==='SERVER_JS'&&f.name==='Code');
 insist(matches.length===1&&matches[0].source===files['Code.gs'],'Deployed Code.gs differs from candidate');
 const again=await readJson(root+'/deployments/'+deploymentId);
 insist(again?.deploymentId===deploymentId&&again?.deploymentConfig?.versionNumber===version,'Deployment changed during check');
 return {gasMatches:true,build:expected.build,versionNumber:version};
}
async function verifyPages(files,readText,nonce){
 const expected=candidate(files);
 insist(typeof nonce==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(nonce),'Invalid cache probe nonce');
 const checks=await Promise.all(assets.slice(1).map(async k=>{
  const name=k.slice(6),url=pageRoot+name+'?verify='+nonce;
  const actual=await readText(url);
  return {file:name,matches:actual===files[k]};
 }));
 return {pagesMatches:checks.every(x=>x.matches),build:expected.build,checks};
}
module.exports={candidate,verifyGas,verifyPages,assets};
if(require.main===module){
 (async()=>{
  const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
  const args=process.argv.slice(2),mode=args[0],sha=args[1];
  insist(args.length===2&&['--manifest','--gas','--pages','--both'].includes(mode)&&/^[a-f0-9]{40}$/.test(sha||''),'Usage: node gas/unified-core/release-verify.cjs --manifest|--gas|--pages|--both <full commit SHA>');
  const repo=cp.execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
  const actual=cp.execFileSync('git',['rev-parse',sha+'^{commit}'],{cwd:repo,encoding:'utf8'}).trim();
  insist(actual===sha,'Commit mismatch');
  const blobs=Object.fromEntries(assets.map(k=>[k,cp.execFileSync('git',['show',sha+':gas/unified-core/'+k],{cwd:repo,maxBuffer:2*1024*1024})]));
  const files=Object.fromEntries(assets.map(k=>[k,blobs[k].toString('utf8')]));
  const expected=candidate(files),report={schema:1,sourceCommit:sha,build:expected.build,assets:assets.map(file=>({file,bytes:blobs[file].length,sha256:crypto.createHash('sha256').update(blobs[file]).digest('hex')}))};
  const get=async(url,token)=>{const response=await fetch(url,{headers:{...(token?{Authorization:'Bearer '+token}:{}),'Cache-Control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(20000)});insist(response.ok,'Read failed (HTTP '+response.status+')');return response;};
  if(mode==='--gas'||mode==='--both'){
   const token=process.env.CRM_GOOGLE_ACCESS_TOKEN;insist(typeof token==='string'&&token.length>20,'Authorize Google API locally; never paste credentials into chat or Git');
   report.gas=await verifyGas(files,{scriptId:process.env.CRM_GAS_SCRIPT_ID,deploymentId:process.env.CRM_GAS_DEPLOYMENT_ID},async url=>(await get(url,token)).json());
  }
  if(mode==='--pages'||mode==='--both'){report.pages=await verifyPages(files,async url=>(await get(url)).text(),sha.slice(0,12)+'-'+Date.now());}
  console.log(JSON.stringify(report,null,2));
  if(report.pages&&!report.pages.pagesMatches)process.exitCode=2;
 })().catch(e=>{console.error('RELEASE VERIFY BLOCKED: '+(e instanceof Error?e.message:'Unknown failure'));process.exitCode=1;});
}
