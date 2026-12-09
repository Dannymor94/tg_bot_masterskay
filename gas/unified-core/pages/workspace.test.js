// node gas/unified-core/pages/workspace.test.js
const api=require('./workspace.js');
async function run(api){
 let n=0;const ck=(v,m)=>{if(!v)throw Error(m);n++};
 let calls=[],id=0,mode='ok',nextCard={id:'demo-02',rev:2,name:'Демо Анна',canRecord:true};
 const card={id:'demo-01',rev:1,name:'Демо Мария',canRecord:true};
 const snap=(c,count)=>({mode:'DEMO',card:c,progress:{count,quota:10},undoKey:'101:demo-01:1'});
 const send=async q=>{calls.push(JSON.parse(JSON.stringify(q)));if(mode==='lost')throw Error('offline');if(mode==='stale')return {ok:false,code:'STALE',requestId:q.requestId};return {ok:true,requestId:q.requestId,snapshot:q.action==='home'?snap(null,0):q.action==='next'?snap(card,0):snap(nextCard,1),receipt:{id:q.requestId}}};
 const c=api.createController(send,()=>String(++id).padStart(32,'0'),()=>{});
 await c.act('home');ck(c.read().view==='home'&&calls.length===1,'home');
 await c.act('next');ck(c.read().view==='card'&&c.read().snapshot.card.id===card.id,'card');
 c.navigate('outcomes');c.setChannel('wa');c.select('talked');c.select('interest');c.select('feedback');c.select('feedback');c.edit('note','Test');
 ck(calls.length===2&&c.read().draft.selected.length===2,'zero requests for selection/note');
 c.setChannel('call');c.select('call_missed');ck(c.read().draft.selected.join(',')==='call_missed','exclusive missed');c.setChannel('wa');c.select('booked');c.select('not_now');ck(c.read().draft.selected.join(',')==='not_now','exclusive booking');
 c.select('talked');mode='lost';const p=c.act('outcome');await c.act('outcome');await p;
 ck(calls.length===3&&!!c.read().pending,'single in-flight, retry retained');const frozen=JSON.stringify(calls.at(-1));c.edit('note','Changed');c.select('interest');c.navigate('report');ck(c.read().draft.note==='Test'&&c.read().view==='outcomes','freeze pending');
 mode='ok';await c.retry();ck(JSON.stringify(calls.at(-1))===frozen,'same request on retry');ck(c.read().view==='card'&&c.read().snapshot.card.id===nextCard.id&&!c.read().draft.note,'automatic next');
 const count=calls.length;c.navigate('report');c.navigate('home');ck(calls.length===count,'local navigation');
 c.navigate('card');c.navigate('outcomes');c.setChannel('tg');c.select('talked');c.edit('note','Draft');c.navigate('report');c.navigate('outcomes');ck(c.read().draft.note==='Draft','draft survives local nav');
 mode='stale';await c.act('outcome');ck(c.read().stale&&c.read().draft.note==='Draft'&&!c.read().pending,'stale retains draft');
 const k=calls.length;await c.act('sent');ck(calls.length===k,'stale blocks writes');mode='ok';await c.act('home');ck(!c.read().stale&&!c.read().draft.note,'explicit refresh');
 await c.act('next');c.navigate('card');c.navigate('outcomes');c.setChannel('tg');c.select('talked');c.edit('note','Keep draft');c.back();ck(c.read().dirty&&c.read().view==='card','back keeps draft');const prev=calls.length;await c.act('sent');await c.act('skip');await c.act('next');await c.act('undo');ck(calls.length===prev,'draft blocks competing writes');c.navigate('outcomes');ck(c.read().draft.note==='Keep draft','reopen draft');c.reset();ck(!c.read().dirty&&!c.read().draft.note,'explicit reset');
 c.navigate('card');c.setChannel('');const prev2=calls.length;await c.act('sent');ck(calls.length===prev2,'channel required');c.setChannel('call');await c.act('sent');ck(calls.length===prev2,'phone cannot be message');c.setChannel('tg');await c.act('sent');ck(calls.at(-1).channel==='tg','actual channel sent');ck(api.nextFont('normal')==='large'&&api.nextFont('xlarge')==='compact','font cycle');ck(api.fontSize({getItem:()=> 'invalid'})==='normal','invalid font fallback');
 c.navigate('clients');ck(c.read().view==='clients'&&api.tabFor('clients','home')==='clients','clients tab local');const beforeNav=calls.length;c.navigate('card');ck(api.tabFor('card',c.read().origin)==='clients','card remembers origin');c.backToList();ck(c.read().view==='clients'&&calls.length===beforeNav,'back to origin without request');
 const rows=[{name:'Демо Анна',done:true},{name:'Демо Мария',done:false}];
 ck(api.visibleClients(rows,'АННА','all').length===1,'case insensitive search');ck(api.visibleClients(rows,'демо','open')[0].name==='Демо Мария','open filter');ck(api.visibleClients(rows,'демо','done')[0].name==='Демо Анна','done filter');ck(api.visibleClients(rows,'нет','all').length===0,'empty search');
 ck(api.themePref({getItem:()=> 'dark'})==='dark','theme restored');ck(api.themePref({getItem:()=> 'bad'})==='system','invalid theme');ck(api.themePref({getItem(){throw Error()}})==='system','blocked storage');
 const ws={dayWorkspace:{schema:1,activeId:'demo-02',rows:[{id:'demo-02',rev:1,canOpen:true,group:'active'},{id:'demo-03',rev:1,canOpen:true,group:'overdue'}]},card:{id:'demo-03'}};
 ck(api.continueTarget(ws).kind==='open'&&api.continueTarget(ws).row.id==='demo-02','resume active not viewed card');
 ck(api.continueTarget({...ws,card:{id:'demo-02'}}).kind==='card','active already loaded');
 ck(api.continueTarget({...ws,dayWorkspace:{...ws.dayWorkspace,activeId:null}}).kind==='next','no active next');
 ck(api.daySections(ws).map(x=>x.key).join(',')==='active,overdue','group order');
 ck(api.dayRows({plan:[{status:'waiting',done:false}]} )[0].group==='waiting','legacy safe fallback');
 ck(api.toggle(['talked'],'talked').length===0,'deselect');
 return n;
}
if(require.main===module)run(api).then(n=>console.log(JSON.stringify({passed:n}))).catch(e=>{console.error(e);process.exitCode=1;});
module.exports=run;