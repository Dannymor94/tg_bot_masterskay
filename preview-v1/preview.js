/* Synthetic, in-memory demo. Never call fetch or persist client information. */
(function(root){
 const names=['Анна','Мария','Елена','Ольга','Ирина','Наталья','Светлана','Виктория','Алексей','Дмитрий','Павел','Татьяна'];
 const labels={talked:'Разговор состоялся',call_missed:'Нет ответа',interest:'Есть интерес',booked:'Запись оформлена',feedback:'Получен отзыв',objection:'Сомнения',not_now:'Не сейчас',referral:'Рекомендация'};
 const fresh=()=>({clients:names.map((name,i)=>({id:'demo-'+String(i+1).padStart(2,'0'),rev:0,name:'Демо '+name,first:name,phone:'+1 202 555 '+String(100+i).padStart(4,'0'),stage:'Первое касание',status:'new',history:[]})),active:null,touched:[],report:{sent:0,follow:0,answers:0,interest:0,feedback:0,booked:0,missed:0}});
 let state=fresh(),undo=null,seq=0;const receipts=new Map(),copy=x=>JSON.parse(JSON.stringify(x));
 function next(){const c=state.clients.find(x=>x.status==='new');if(c){c.status='claimed';c.rev++;state.active=c.id;}else state.active=null;}
 function snapshot(){const c=state.clients.find(x=>x.id===state.active);return {mode:'DEMO',day:'2026-12-09',goal:'Узнаём потребности клиентов и поддерживаем связь.',paused:false,progress:{count:state.touched.length,quota:10},due:state.clients.filter(x=>x.status==='ready').length,report:copy(state.report),card:c?{...copy(c),canRecord:true,canSend:true,script:c.first+', добрый день! Подскажите, пожалуйста, как у Вас дела? Получается ли находить время для практики?'}:null,undoKey:undo?.key||null};}
 function send(q){
  const res=x=>({requestId:q.requestId,...x}),old=receipts.get(q.requestId);
  if(old)return res({...old,replayed:true,snapshot:snapshot()});
  if(q.action==='home')return res({ok:true,snapshot:snapshot()});
  const before=state.touched.length;
  if(q.action==='next'){if(!state.active)next();else{const c=state.clients.find(x=>x.id===state.active);if(c.status==='ready')next();}}
  else if(q.action==='undo'){if(!undo||q.undoKey!==undo.key)return res({ok:false,code:'STALE'});state=undo.state;undo=null;}
  else {
   const c=state.clients.find(x=>x.id===q.contactId);
   if(!c||state.active!==c.id||c.rev!==q.rev)return res({ok:false,code:'STALE'});
   undo={key:'preview-'+(++seq),state:copy(state)};
   const selected=q.selected||[],missed=selected.includes('call_missed'),skip=q.action==='skip';
   if(!missed&&!skip&&!state.touched.includes(c.id)){state.touched.push(c.id);state.report.sent++;}
   if(missed)state.report.missed++;
   if(selected.some(k=>!['call_missed','not_now'].includes(k)))state.report.answers++;
   for(const k of ['interest','feedback','booked'])if(selected.includes(k))state.report[k]++;
   c.history.unshift({day:'Сегодня',label:skip?'Отложено':q.action==='sent'?'Отправлено':selected.map(k=>labels[k]).join(', '),note:q.note||''});c.rev++;
   c.stage=skip?'Отложено':missed?'Нет ответа':selected.length?labels[selected[0]]:'Ждём ответа';
   if(q.stay&&!missed&&!skip&&!selected.includes('booked')&&!selected.includes('not_now'))c.status='ready';
   else {c.status='waiting';state.active=null;if(state.touched.length<10)next();}
  }
  const receipt={id:q.requestId,action:q.action,before,after:state.touched.length,quota:10,outcomes:q.selected||[]};
  const result={ok:true,receipt,snapshot:snapshot()};receipts.set(q.requestId,copy(result));return res(result);
 }
 root.CRMPreview={send};
})(typeof window==='object'?window:this);