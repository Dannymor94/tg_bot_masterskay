// Run: node gas/widget-spike.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
async function run(src){
 const api=new Function('console',src+'\nreturn {crm:selfTestCRM(),webhook:selfTestSpike(),widget:selfTestWidgetSpike(),html:wsHtml_(\'a\'.repeat(32)),accept:wsAccept_,snapshot:wsSnapshot_,matches:wsMatches_,desired:wsExperimentConfig_};')({log:()=>{}});
 const script=api.html.split('<script>')[1].split('</script>')[0],nonce='a'.repeat(32);
 let passed=0;const check=(v,m)=>{if(!v)throw Error(m);passed++};
 let nodes={},storage={},calls=[],handler,mode='saved',chatData=null,clock=0;
 const doc={getElementById:id=>nodes[id]||(nodes[id]={addEventListener:(_,fn)=>nodes[id].click=fn})};
 const ls={getItem:k=>storage[k],setItem:(k,v)=>storage[k]=v};
 const tg={get chatData(){return chatData},onEvent:(_,fn)=>handler=fn,ready:()=>{},request:data=>{calls.push(data);clock+=250;if(mode==='timeout')return Promise.reject({code:'TIMEOUT'});return Promise.resolve({result:JSON.stringify({nonce,status:mode,mask:mode==='saved'?21:null})})}};
 const boot=()=>new Function('document','localStorage','TelegramWidget','Date',script)(doc,ls,tg,{now:()=>clock});
 boot();nodes.b0.click();nodes.b2.click();nodes.b4.click();check(calls.length===0,'zero requests');check(nodes.b4.className==='on','green');
 nodes.ok.click();nodes.ok.click();await Promise.resolve();check(calls.length===1,'one request');check(nodes.ok.textContent==='Сохранено','confirmed');check(nodes.hint.textContent.includes('250 мс'),'measured');
 storage={};chatData=JSON.stringify({nonce,status:'saved',mask:21});boot();check(nodes.ok.disabled&&nodes.b4.className==='on','new device synchronized');
 chatData=null;storage={};boot();chatData=JSON.stringify({nonce,status:'saved',mask:21});handler();check(nodes.ok.disabled,'push sync');
 chatData=null;storage={};mode='reject';boot();nodes.b0.click();nodes.ok.click();await Promise.resolve();check(nodes.ok.disabled,'reject');boot();check(nodes.ok.disabled,'reject survives reload');mode='open';nodes.status.click();await Promise.resolve();check(!nodes.ok.disabled,'authoritative open unlocks');
 storage={};mode='timeout';boot();nodes.b0.click();nodes.ok.click();await Promise.resolve();const sent=calls.at(-1);mode='saved';nodes.ok.click();await Promise.resolve();check(calls.at(-1)===sent,'same mask retry');check(nodes.ok.textContent==='Сохранено','retry recovered');
 const cfg={secret:'a'.repeat(64)},info={url:'https://script.google.com/macros/s/test/exec?key='+cfg.secret,has_custom_certificate:false,max_connections:1,allowed_updates:['message','callback_query']};
 const wa=new Function('PropertiesService',src+'\nreturn {snapshot:wsSnapshot_,matches:wsMatches_,desired:wsExperimentConfig_};')({getScriptProperties:()=>({getProperty:()=> 'https://script.google.com/macros/s/test/exec'})});
 const snap=wa.snapshot(info,cfg),desired=wa.desired(snap);check(wa.matches(info,snap,cfg),'snapshot matches');check(desired.allowed_updates.includes('shared_widget_query'),'both updates');check(!wa.matches({...info,max_connections:2},snap,cfg),'drift rejected');
 let refused=false;try{wa.snapshot({...info,has_custom_certificate:true},cfg)}catch(e){refused=true}check(refused,'custom certificate rejected');
 return {crm:api.crm.passed,webhook:api.webhook.passed,widget:api.widget.passed,ui:passed,html:api.html};
}
if(require.main===module)run(src).then(r=>console.log(JSON.stringify({...r,html:undefined}))).catch(e=>{console.error(e);process.exitCode=1});
module.exports=run;