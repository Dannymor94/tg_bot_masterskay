// Synthetic regression for #137. No network, clipboard, or real contact data.
const assert=require('node:assert/strict');
const ui=require('./pages/workspace.js');
async function run(){
 let n=0;const ck=(ok,msg)=>{assert.ok(ok,msg);n++;};
 const message=('Синтетическая реплика для проверки длинного русского сообщения. '.repeat(8)+'https://example.test/').trim();
 const now=100000,day='2026-12-24',baseCard={id:'pilot-000001',rev:1,status:'claimed',phase:'first',phone:'+12025550101',canContact:true,canRecord:true};
 const state=card=>({view:'card',channel:'',snapshot:{mode:'PILOT',day,card}});
 const prep=(s,lookup=false)=>({id:s.snapshot.card.id,rev:s.snapshot.card.rev,day:s.snapshot.day,channel:'wa',previousChannel:s.channel,message,prefill:true,target:lookup?ui.lookupDraftTarget(s,'wa',message):ui.composeTarget(s,'wa',message),at:now,explicit:true,...(lookup?{lookup:true}:{})});
 const approved=state({...baseCard,script:message}),lookup=state({...baseCard,canContact:false,communicationUnverified:true,lookupChannels:['wa'],draftScript:message});
 ck(message.length<=600&&encodeURIComponent(message).length>1800,'long template fits matrix but not prefill');
 ck(ui.composeTarget(approved,'wa','Привет').prefilled&&!ui.composeTarget(approved,'wa',message).prefilled,'short prefill unchanged, long falls back');
 for(const [s,isLookup] of [[approved,false],[lookup,true]]){
  const p=prep(s,isLookup),valid=(st=s,m=message,time=now)=>ui.readyCompose(st,p,m,time),card=s.snapshot.card;
  ck(valid(),'fresh authorized/lookup token accepted');
  ck(!valid(s,message+'!'),'changed text denied');
  ck(!valid(s,message,now+10001),'expired token denied');
  for(const [change,label] of [[{id:'pilot-000002'},'card'],[{rev:2},'revision'],[{phone:'+12025550102'},'recipient'],[{status:'optout'},'opt out']]){
   ck(!valid({...s,snapshot:{...s.snapshot,card:{...card,...change}}}),'changed '+label+' denied');
  }
  for(const change of [{workMaintenance:true},{staffPaused:true}])ck(!valid({...s,snapshot:{...s.snapshot,...change}}),'maintenance or staff pause denies retry');
  for(const change of [{stale:true},{dirty:true},{view:'home'},{channel:'tg'}])ck(!valid({...s,...change}),'changed UI context denies retry');
  if(isLookup){
   ck(!valid({...s,snapshot:{...s.snapshot,day:'2026-12-25'}}),'lookup day change denied');
   ck(!valid({...s,snapshot:{...s.snapshot,card:{...card,lookupChannels:[]}}}),'lookup revocation denied');
   ck(!valid({...s,snapshot:{...s.snapshot,card:{...card,draftScript:'',script:message,canContact:true,communicationUnverified:false}}}),'lookup cannot become authorized handoff');
  }else ck(!valid({...s,snapshot:{...s.snapshot,card:{...card,canContact:false,communicationUnverified:true}}}),'authorization loss denies retry');
 }
 function fixture(write,exec=true){
  const events=[],prior={focus:()=>{events.push('restore-focus');doc.activeElement=prior;}},el={value:message,disabled:false,selectionStart:2,selectionEnd:5,selectionDirection:'forward',focus(){doc.activeElement=this;},select(){this.selectionStart=0;this.selectionEnd=this.value.length;},setSelectionRange(a,b,d){this.selectionStart=a;this.selectionEnd=b;this.selectionDirection=d;}};
  const doc={activeElement:prior,getElementById:()=>el,execCommand(cmd){events.push(['exec',cmd,el.value,el.selectionStart,el.selectionEnd]);return exec;}};
  const win={navigator:{clipboard:{writeText:async v=>{events.push(['modern',v]);return write(v);}}}};
  return {win,doc,el,events,prior};
 }
 const success=fixture(()=>{});ck(await ui.writeHandoffText(success.win,success.doc,message,()=>true)&&success.events.length===1&&success.events[0][1]===message,'modern exact one copy');
 const fail=fixture(()=>{throw Error('denied')},false);ck(!await ui.writeHandoffText(fail.win,fail.doc,message,()=>true),'both denied returns false');
 ck(fail.el.selectionStart===2&&fail.el.selectionEnd===5&&fail.doc.activeElement===fail.prior,'selection/focus restored on denial');
 const fallback=fixture(()=>{throw Error('denied')});ck(await ui.writeHandoffText(fallback.win,fallback.doc,message,()=>true)&&fallback.events[1][0]==='exec'&&fallback.events[1][3]===0&&fallback.events[1][4]===message.length,'fallback copies full visible draft');
 const direct=fixture(()=>{throw Error('async denied')});ck(await ui.writeHandoffText(direct.win,direct.doc,message,()=>true,true)&&direct.events[0][0]==='exec'&&!direct.events.some(x=>x[0]==='modern'),'fresh gesture prefers synchronous fallback');
 const stale=fixture(()=>{});ck(!await ui.writeHandoffText(stale.win,stale.doc,message,()=>false,true)&&stale.events.length===0,'stale before copy never writes');
 let active=true;const revoked=fixture(()=>{active=false;throw Error('denied')});ck(!await ui.writeHandoffText(revoked.win,revoked.doc,message,()=>active)&&revoked.events.length===1,'revocation during rejected modern copy prevents fallback');
 const mismatch=fixture(()=>{throw Error('denied')});mismatch.el.value='another card';ck(!await ui.writeHandoffText(mismatch.win,mismatch.doc,message,()=>true)&&mismatch.events.length===1,'never fallback to mismatched visible text');
 const unavailable=fixture(()=>{});delete unavailable.win.navigator.clipboard;ck(await ui.writeHandoffText(unavailable.win,unavailable.doc,message,()=>true)&&unavailable.events[0][0]==='exec','unavailable clipboard API uses checked fallback');
 return n;
}
if(require.main===module)run().then(passed=>console.log(JSON.stringify({passed}))).catch(e=>{console.error(e);process.exitCode=1;});
module.exports=run;
