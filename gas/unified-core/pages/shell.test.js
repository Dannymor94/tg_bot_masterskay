// node gas/unified-core/pages/shell.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'workspace.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
async function run(src,html){
 const m={exports:{}};
 // Network and clock are explicit test doubles; no real outbound HTTP or timers.
 new Function('module','AbortController','setTimeout','clearTimeout',src)(m,class{constructor(){this.signal={}}abort(){}},()=>1,()=>{});
 const api=m.exports;
 let n=0;const ck=(x,msg)=>{if(!x)throw Error(msg);n++};
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);ck(ids.length>=70&&ids.length===new Set(ids).size,'unique IDs');
 const refs=[...src.matchAll(/get\('([^']+)'\)/g)].map(x=>x[1]);ck(refs.every(x=>ids.includes(x)),'all literal DOM refs exist');
 function node(){return {textContent:'',value:'',dataset:{},hidden:false,disabled:false,children:[],attrs:{},className:'',handlers:{},addEventListener(k,f){this.handlers[k]=f},setAttribute(k,v){this.attrs[k]=v},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},focus(){this.focused=true},click(){if(!this.disabled)return this.handlers.click?.()},change(){return this.handlers.change?.()},input(){return this.handlers.input?.()}};}
 const nodes=Object.fromEntries(ids.map(k=>[k,node()])),doc={documentElement:node(),getElementById:k=>{if(!nodes[k])throw Error('missing '+k);return nodes[k]},createElement:()=>node()};
 const data={},storage={getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=v};
 let calls=0,mode='ok',closing=false,effects=0,lastRequest=null,copied='';
 const plan=[{id:'demo-01',rev:1,name:'Демо Анна',done:false,stage:'Новый',status:'claimed',canOpen:true},{id:'demo-02',rev:1,name:'Демо Мария',done:true,stage:'Есть интерес',status:'waiting',canOpen:true}];
 const outside={id:'demo-03',rev:1,name:'Демо Елена',done:false,stage:'Ждём ответа',status:'waiting',canOpen:true,group:'overdue',inPlan:false,dueDay:'2026-12-08'};
 const dayWorkspace={schema:1,activeId:'demo-01',rows:[{...plan[0],group:'active',inPlan:true},{...plan[1],group:'done',inPlan:true},outside],groups:{overdue:1,today:0,remaining:0},planSize:2,planDone:1,hiddenOffPlan:0};
 const card={...plan[0],phone:'+12025550100',canRecord:true,canSend:true,canSchedule:true,nextDueDay:'2026-12-10',followup:{goal:'reply',originalDue:'2026-12-08T21:00:00Z'},taskTimeline:[{day:'2026-12-09',kind:'reschedule',from:'2026-12-09',to:'2026-12-10',goal:'Уточнить ответ'}],history:[],script:'Test'};
 const win={navigator:{clipboard:{writeText:async v=>{copied=v;}}},document:doc,localStorage:storage,scrollTo(){},matchMedia:()=>({matches:false}),crypto:{getRandomValues:a=>a.fill(calls+1)},Telegram:{WebApp:{initData:'synthetic',ready(){},expand(){},enableClosingConfirmation(){closing=true},disableClosingConfirmation(){closing=false}}},CRMDelight:{mount:()=>({show(){},selection(){},confirmed(){effects++}})},fetch:async(url,opt)=>{calls++;const q=JSON.parse(opt.body);lastRequest=q;if(mode==='lost')throw Error('offline');
 if(q.action==='report'){
  const plan={knownPersonDays:1,achieved:1,quota:10,rate:0.1},summary={interactions:1,attempts:1,messagesSent:1,confirmedClients:1,repliedClients:0,interestClients:0,feedbackClients:0,bookingReportedClients:0,missedCallAttempts:0,plan,quality:{legacyActivityRows:0}};
  const report={schema:1,scope:q.scope,periodKey:q.period,period:{from:'2026-12-09',to:'2026-12-09',timezone:'Europe/Moscow'},asOf:'2026-12-09T08:00:00.000Z',summary,trend:Array.from({length:({today:1,week:7,month:30})[q.period]},()=>({day:'2026-12-09',confirmedClients:1,plan})),funnel:{schema:1,quality:{priorLegacyExcluded:0},horizons:Object.fromEntries([7,30].map(days=>{const v={entered:2,replied:1,interest:1,booked:0,allBookings:1,withoutInterest:1,withoutOrderedPath:1,excludedAfterEntry:0,rates:{replied:0.5,interest:0.5,booked:0,allBookings:0.5},transitions:{replyToInterest:1,interestToBooking:0}};return [days,{observed:v,mature:{...v,entered:0,rates:{},transitions:{}},stillObserving:2,byDay:[],campaigns:[],omittedCampaigns:0}];}))},insights:{schema:1,total:{confirmed:1},channels:[{channel:'tg',confirmed:1}],scripts:[{version:1,phase:'first',confirmed:1}],omittedScriptGroups:0,quality:{unknownChannelInteractions:0},feedback:{feedbackClients:1},reasons:{eligibleClients:2,knownClients:1,unknownClients:1,coverage:0.5,byCode:{price:{label:'Стоимость',clients:1,rate:1}}},needs:{eligibleClients:0,knownClients:0,unknownClients:0,coverage:null,byCode:{}}},followup:{backlog:{open:1,overdue:0,originalPromiseOverdue:0},cohort:{onTime:0,completed:0,rate:null},reschedules:0},members:q.scope==='team'?[{actor:'101',summary}]:[]};
  return {ok:true,json:async()=>({protocol:q.protocol,release:q.release,requestId:q.requestId,ok:true,report})};
 }return {ok:true,json:async()=>({protocol:q.protocol,release:q.release,requestId:q.requestId,ok:true,snapshot:{mode:'DEMO',day:'2026-12-09',capabilities:{scheduling:1,reports:1,teamReports:1},plan,dayWorkspace,planCreated:true,goal:'Test',due:1,card:q.action==='open'&&q.contactId==='demo-03'?{...card,...outside}:card,progress:{count:1,quota:10,basis:'confirmed'},report:{channels:{}},undoKey:null},receipt:q.action==='outcome'?{id:q.requestId,action:'outcome',before:0,after:1,quota:10,outcomes:q.selected}:q.action==='schedule'?{id:q.requestId,action:'schedule',before:1,after:1,quota:10}:null})}}};
 const settle=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
 const c=api.mount(win);await settle();
 ck(calls===1&&!nodes.home.hidden&&!nodes.delight.hidden,'authenticated home');
 ck(nodes['day-summary'].children.length===3&&nodes['day-plan'].children.length===3,'day groups rendered');
 const nBefore=calls;await c.act('open',outside);ck(c.read().snapshot.card.id===outside.id&&calls===nBefore+1,'off-plan card');c.navigate('home');nodes.start.click();await settle();ck(c.read().snapshot.card.id==='demo-01'&&calls===nBefore+2,'continue actual active');c.navigate('home');
 const baselineCalls=calls;
 nodes['nav-clients'].click();ck(!nodes.clients.hidden&&nodes.delight.hidden&&calls===baselineCalls,'local clients tab');
 nodes['client-search'].value='МАРИЯ';nodes['client-search'].input();ck(nodes['client-list'].children.length===1,'search narrows');
 nodes['filter-open'].click();ck(nodes['client-list'].children.length===0,'filter empty');
 nodes['filter-all'].click();nodes['client-search'].value='';nodes['client-search'].input();ck(nodes['client-list'].children.length===2,'reset filter');
 nodes.theme.value='dark';nodes.theme.change();ck(doc.documentElement.dataset.theme==='dark'&&data['masterskaya-theme-v1']==='dark'&&calls===baselineCalls,'theme local');
 nodes.font.click();ck(doc.documentElement.dataset.font==='large','font local');
 await c.act('open',plan[0]);ck(!nodes.card.hidden&&!nodes['compact-progress'].hidden&&nodes.delight.hidden,'compact card');
 nodes['card-back'].click();ck(!nodes.clients.hidden,'back to list');
 c.navigate('card');nodes.outcome.click();nodes.choices.children[0].click();ck(nodes.save.disabled&&nodes['save-hint'].textContent.includes('канал'),'missing channel explained');nodes['outcome-pick-wa'].click();ck(!nodes.save.disabled&&nodes['save-hint'].textContent==='','quick channel enables save');nodes.note.value='Synthetic';nodes.note.input();
 const before=calls;nodes['nav-report'].click();ck(!nodes['draft-banner'].hidden&&closing&&calls===before,'draft retained across tab');
 nodes['return-draft'].click();ck(!nodes.outcomes.hidden&&nodes.note.value==='Synthetic','return to draft');
 mode='lost';nodes.save.click();await settle();ck(effects===0&&!nodes.retry.hidden&&nodes['nav-home'].disabled&&nodes['action-toast'].className.includes('bad'),'failed save no effect, retry offered');
 mode='ok';nodes.retry.click();await settle();ck(effects===1&&!nodes.card.hidden&&nodes['draft-banner'].hidden&&!closing,'confirmed effect once');ck(nodes['action-toast'].textContent.includes('Итог общения сохранён'),'visible confirmed toast');await nodes['copy-script'].click();ck(copied==='Test'&&nodes['copy-script'].textContent.includes('Скопировано')&&nodes['action-toast'].textContent.includes('Текст скопирован'),'copy acknowledgement');
 const sc=calls;nodes['schedule-open'].click();ck(!nodes.schedule.hidden&&nodes['schedule-date'].value==='2026-12-10'&&nodes['schedule-save'].disabled,'schedule prefill and unchanged');
 nodes['schedule-d7'].click();nodes['schedule-goal'].value='feedback';nodes['schedule-goal'].change();ck(nodes['schedule-date'].value==='2026-12-16'&&!nodes['schedule-save'].disabled&&calls===sc,'date preset local');
 nodes['nav-home'].click();ck(!nodes['draft-banner'].hidden&&closing,'schedule draft protected');nodes['return-draft'].click();ck(!nodes.schedule.hidden,'return schedule draft');
 nodes['schedule-save'].click();await settle();ck(calls===sc+1&&lastRequest.action==='schedule'&&lastRequest.dueDay==='2026-12-16'&&lastRequest.goal==='feedback','one schedule request');
 ck(!nodes.home.hidden&&!closing&&effects===1&&nodes.status.textContent.includes('Задача сохранена'),'confirmed schedule no celebration');
 const rc=calls;nodes['nav-report'].click();await settle();ck(calls===rc+1&&lastRequest.action==='report'&&lastRequest.scope==='mine'&&!nodes['period-result'].hidden&&nodes['legacy-report'].hidden,'report default one request');
 ck(nodes['period-metrics'].children.length===10&&nodes['period-follow'].children.length===6,'report metrics rendered');
 nodes['report-period'].value='week';nodes['report-period'].change();ck(nodes['period-result'].hidden&&calls===rc+1,'filter local and old result hidden');
 nodes['report-scope'].value='team';nodes['report-scope'].change();nodes['report-load'].click();await settle();ck(calls===rc+2&&lastRequest.scope==='team'&&lastRequest.period==='week','team one query');
 ck(!nodes['funnel-section'].hidden&&nodes['funnel-stages'].children.length===10,'funnel rendered');
 const fc=calls;nodes['funnel-horizon'].value='30';nodes['funnel-horizon'].change();nodes['funnel-mature'].checked=true;nodes['funnel-mature'].change();ck(calls===fc&&nodes['funnel-coverage'].textContent.includes('ещё наблюдаем: 2'),'horizon and maturity local');
 ck(!nodes['insight-section'].hidden&&nodes['insight-channels'].children.length===1&&nodes['insight-scripts'].children.length===1,'insights activity rendered');
 ck(nodes['insight-reason-note'].textContent.includes('не указано: 1')&&nodes['insight-reasons'].children.length===1,'taxonomy coverage rendered');
 ck(nodes['insight-cohort-note'].textContent.includes('30 дней')&&calls===fc,'attribution horizon local');
 ck(nodes['period-trend'].children.length===7&&nodes['period-members'].children.length===1&&!nodes['period-members-wrap'].hidden,'team detail and trend rendered');
 nodes['nav-home'].click();ck(!c.read().periodReport&&nodes['period-result'].hidden,'leave report clears data');
 const sc2=calls;nodes['sync-home'].click();await settle();ck(calls===sc2+1&&lastRequest.action==='home','explicit clean refresh');ck(!api.safeRefresh({...c.read(),dirty:true})&&!api.safeRefresh({...c.read(),pending:{}})&&!api.safeRefresh({...c.read(),view:'card'}),'no automatic refresh while editing or pending');
 ck(html.indexOf('id="delight-burst"')>html.indexOf('</nav>'),'effect overlay outside hidden main plant');
 return n;
}
if(require.main===module)run(src,html).then(n=>console.log(JSON.stringify({passed:n}))).catch(e=>{console.error(e);process.exitCode=1;});
module.exports=run;