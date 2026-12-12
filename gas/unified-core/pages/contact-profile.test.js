const fs=require('node:fs'),path=require('node:path');
async function run(src){
 const m={exports:{}};new Function('module',src)(m);const api=m.exports;
 let n=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++};
 const profile={fullName:'Тест Мария',firstName:'Мария',phone:'+79000000001',wa:'+79000000002',tg:'@example_test',max:'https://max.ru/u/fixture_123',lastVisitDay:'2026-12-01'};
 const card={id:'pilot-000001',rev:1,name:profile.fullName,phone:profile.phone,status:'claimed',phase:'first',canContact:true,canRecord:true,canEditContact:true,contactProfile:profile};
 const snap={mode:'PILOT',card,progress:{count:0,quota:10},capabilities:{},plan:[]};
 const state={snapshot:snap,view:'card'};
 ck(api.contactDestination(state,'wa').url==='https://wa.me/79000000002','separate WA');
 ck(api.contactDestination(state,'tg').url==='https://t.me/example_test','TG username');
 ck(api.contactDestination(state,'max').url===profile.max,'MAX profile');
 ck(api.contactDestination(state,'call').url==='tel:'+profile.phone,'main phone');
 ck(api.contactDestination({...state,snapshot:{...snap,card:{...card,contactProfile:{...profile,wa:'-'}}}},'wa')===null,'disabled WA');
 ck(api.contactDestination({...state,snapshot:{...snap,card:{...card,contactProfile:{...profile,max:'https://evil.example/u/x'}}}},'max')===null,'unsafe link');
 ck(api.contactDestination({...state,snapshot:{...snap,card:{...card,communicationUnverified:true}}},'wa')===null,'no permission');
 ck(api.contactDestination({...state,snapshot:{...snap,workMaintenance:true}},'wa')===null,'maintenance');
 ck(api.contactDestination({...state,dirty:true},'wa')===null,'draft');
 let calls=[],mode='ok',seq=0;
 const c=api.createController(async q=>{calls.push(q);if(q.action==='home')return {ok:true,requestId:q.requestId,snapshot:snap};if(mode==='duplicate')return {ok:false,code:'DUPLICATE_CONTACT',requestId:q.requestId};return {ok:true,requestId:q.requestId,snapshot:{...snap,card:{...card,rev:2,contactProfile:q.profile}},receipt:{id:q.requestId,action:'contact_edit'}};},()=>String(++seq),()=>{});
 await c.act('home');c.navigate('card');c.beginContactEdit();ck(c.read().contactDraft&&c.read().dirty,'draft begins');
 c.editContact('wa','+79000000003');c.navigate('home');ck(c.read().view==='card'&&c.read().contactDraft.profile.wa==='+79000000003','navigation protected');
 mode='duplicate';await c.act('contact_edit');ck(!c.read().pending&&c.read().contactDraft&&c.read().dirty,'duplicate retains draft');
 mode='ok';await c.act('contact_edit');ck(!c.read().contactDraft&&c.read().snapshot.card.rev===2&&calls.at(-1).profile.wa==='+79000000003','save and clear');
 c.beginContactEdit();c.editContact('tg','-');c.cancelContact();ck(!c.read().dirty,'cancel');
 return n;
}
if(require.main===module)run(fs.readFileSync(path.join(__dirname,'workspace.js'),'utf8')).then(n=>console.log(JSON.stringify({passed:n}))).catch(e=>{console.error(e);process.exitCode=1;});module.exports=run;
