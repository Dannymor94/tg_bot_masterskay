// node gas/unified-core/chat-hub.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,plan:plan_,hub:chatHub_,due:chatDue_,flag:chatCompactEnabled_,crm:selfTestCRM,spike:selfTestSpike};')({log:()=>{}});
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z';
 const go=(actor,input,kind='callback',compact=true)=>api.plan(s,{actor,input,kind,compact},now,staff,admins);
 const home=go('101','/start','message');
 ck(home.ops.length===0&&home.response.resetKeyboard,'home read only and clear old keyboard');
 const buttons=home.response.markup.inline_keyboard.flat();
 ck(buttons.filter(x=>x.web_app).length===1&&buttons[0].web_app.url==='https://dannymor94.github.io/tg_bot_masterskay/','inline app launch');
 ck(buttons.some(x=>x.callback_data==='report')&&buttons.some(x=>x.callback_data==='chat:due')&&buttons.some(x=>x.callback_data==='legacy'),'functional destinations');
 ck(!buttons.some(x=>x.callback_data?.includes('admin')),'no visible admin');
 ck(go('101','legacy').response.markup.keyboard.flat().length===4,'legacy available');
 ck(go('101','/menu','message').response.markup.inline_keyboard[0][0].web_app,'return to hub');
 ck(go('101','/start','message',false).response.markup.keyboard.flat().length===4,'flag off preserves old menu');
 ck(go('101','report').response.markup.inline_keyboard.flat().some(x=>x.callback_data==='home'),'report back');
 ck(go('101','chat:due').response.text.includes('Пока нет'),'empty due');
 go('101','next');const c=s.contacts['demo-01'];go('101','a:'+c.id+':'+c.rev+':interest');
 const own=go('101','chat:due');ck(own.response.markup.inline_keyboard.flat().some(x=>x.callback_data==='o:'+c.id+':'+c.rev),'due opens actual owned card');
 ck(!go('202','chat:due').response.markup.inline_keyboard.flat().some(x=>x.callback_data?.includes(c.id)),'no foreign due cards');
 ck(go('101','o:'+c.id+':'+c.rev).response.cardId===c.id,'due navigation');
 ck(go('202','/admin','message').response.text.includes('администратору'),'admin unchanged');
 let flags={};const f=new Function('PropertiesService',src+'\nreturn chatCompactEnabled_;')({getScriptProperties:()=>({getProperty:k=>flags[k]})});
 ck(!f(),'default off');flags.CRM_CHAT_HUB_ENABLED='yes';ck(!f(),'requires web flag');flags.CRM_WEB_DEMO_ENABLED='yes';ck(f(),'both flags');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;