(function(){
 const staff=['101','202'],admins=['101'],protocol='crm-demo-v1',actor=typeof location!=='undefined'&&location.hash==='#staff'?'202':'101',now='2026-12-09T12:00:00.000Z';
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Возвращение клиентов',goal:'Узнать, как у клиента дела, и помочь подобрать подходящее занятие.'};
 const names=['Анна','Мария','Ольга','Ирина','Светлана','Татьяна','Елена','Наталья','Виктория','Юлия','Екатерина','Сергей'];
 const contacts=Array.from({length:48},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+names[i%names.length],'','new','',0,'']);
 const scripts=[['first',1,'Здравствуйте, {name}! Подскажите, пожалуйста, как у Вас дела? Получается ли сейчас заниматься?'],['reply',1,'Спасибо за ответ, {name}. Подскажите, пожалуйста, чем мы можем Вам помочь?'],['follow',1,'{name}, добрый день! Возвращаюсь к нашему разговору. Подскажите, пожалуйста, удалось ли определиться?'],['referral',1,'{name}, спасибо за рекомендацию!'],['clarify',1,'{name}, подскажите, пожалуйста, какой формат занятий Вам был бы удобен?']];
 let state=initial_(settings,contacts,scripts),seq=0;
 function dispatch(a,action,fields={},at=now,id=(++seq).toString(16).padStart(32,'0')){
   const q=webParse_(JSON.stringify({protocol,initData:'synthetic-local',requestId:id,action,...fields}));
   if(!q)return {protocol,release:CRM_RELEASE_,requestId:id,ok:false,code:'REQUEST'};
   const copy=structuredClone(state),digest=JSON.stringify(q.command);
   const r=webPlan_({state:copy},a,q,at,staff,admins,digest,true,true);
   if(r.row){const payload=JSON.parse(r.row[6]);copy.seen.add(r.row[0]);copy.webReceipts[r.row[0]]=payload.receipt;state=copy;}
   delete r.row;
   if(r.receipt){const x=r.receipt;r.receipt={id:x.id,action:x.action,before:x.before,after:x.after,quota:x.quota,outcomes:x.outcomes,channel:x.channel||null};}
   return {protocol,release:CRM_RELEASE_,requestId:id,...r};
 }
 // Fictional guidance only; seed through the same admin API.
 for(const [field,value] of [['help_first','Здравствуйте, {name}! Как у Вас дела?\n---\n{name}, добрый день! Получается ли сейчас заниматься?'],['help_feedback','Спасибо, {name}, за Ваш ответ. Что было бы удобно изменить?'],['help_schedule','Подскажите, пожалуйста, в какое время Вам удобнее заниматься?']]){
   const r=dispatch('101','admin_config',{version:state.cfg.version,field,value});if(!r.ok)throw Error('seed helper '+r.code);
 }
 for(const [a,day,ch] of [['101','2026-11-25','wa'],['202','2026-11-26','tg'],['101','2026-12-04','tg'],['202','2026-12-05','max']]){
   const at=day+'T09:00:00.000Z',r=dispatch(a,'next',{},at),c=r.snapshot.card;
   const result=dispatch(a,'sent',{contactId:c.id,rev:c.rev,channel:ch},at);if(!result.ok)throw Error('seed send '+a+' '+ch+' '+result.code);
   if(day<'2026-12-01'){const current=state.contacts[c.id];const r=dispatch(a,'outcome',{contactId:c.id,rev:current.rev,channel:ch,selected:a==='101'?['reply','interest','booked']:['reply','objection'],reasons:a==='101'?[]:['schedule'],needs:a==='101'?['evening','yoga']:['weekends','meditation'],note:'Синтетический пример.',stay:false},day+'T10:00:00.000Z');if(!r.ok)throw Error('seed early outcome '+r.code);}
 }
 for(const a of staff){
   const c=Object.values(state.contacts).find(c=>c.owner===a&&c.status==='waiting');
   if(c){const r=dispatch(a,'outcome',{contactId:c.id,rev:c.rev,channel:'tg',selected:['reply','interest','feedback'],reasons:[],needs:['schedule','evening','yoga'],note:'Синтетический отзыв: удобнее вечерние занятия.',stay:true},'2026-12-06T09:00:00.000Z');if(!r.ok)throw Error('seed outcome '+r.code);}
   if(!dispatch(a,'next').ok)throw Error('seed next');
 }
 if(typeof window==='undefined')return {dispatch,getState:()=>state};
 window.Telegram={WebApp:{initData:'synthetic-local',ready(){},expand(){},enableClosingConfirmation(){},disableClosingConfirmation(){},HapticFeedback:{notificationOccurred(){},impactOccurred(){}}}};
 let calls=0,failNext=false;
 window.fetch=async (url,options)=>{
   if(url!=='https://offline.invalid/crm'||options?.method!=='POST')throw Error('Offline demo: network blocked');
   const {protocol:_p,initData:_i,requestId,action,...fields}=JSON.parse(options.body);
   document.getElementById('offline-requests').textContent=String(++calls);
   const response=dispatch(actor,action,fields,now,requestId);
   if(failNext){failNext=false;document.getElementById('offline-failure').textContent='Имитировать потерю ответа';throw Error('Synthetic lost response');}
   return {ok:true,json:async()=>response};
 };
 window.addEventListener('DOMContentLoaded',()=>{
   document.getElementById('offline-role').value=actor;
   document.getElementById('offline-role').addEventListener('change',e=>{location.hash=e.target.value==='202'?'staff':'admin';location.reload();});
   document.getElementById('offline-reset').addEventListener('click',()=>location.reload());
   document.getElementById('offline-failure').addEventListener('click',()=>{failNext=!failNext;document.getElementById('offline-failure').textContent=failNext?'Следующий ответ будет потерян':'Имитировать потерю ответа';});
 });
})();