/* Synthetic, in-memory demo. No backend requests, no stored client data. */
(function(root){
 const names=['Анна','Мария','Елена','Ольга','Ирина','Наталья','Светлана','Виктория','Алексей','Дмитрий','Павел','Татьяна'];
 const labels={talked:'Разговор состоялся',call_missed:'Нет ответа на звонок',interest:'Есть интерес',booked:'Запись оформлена',feedback:'Получен отзыв',objection:'Сомнения',not_now:'Не сейчас',referral:'Рекомендация'};
 const channels={wa:'WhatsApp',tg:'Telegram',max:'MAX',call:'Звонок',other:'Другой'};
 const fresh=()=>({clients:names.map((name,i)=>({id:'demo-'+String(i+1).padStart(2,'0'),rev:0,name:'Демо '+name,first:name,phone:'+1 202 555 '+String(100+i).padStart(4,'0'),stage:'Первое касание',status:i<10?'queued':'new',history:[]})),plan:names.slice(0,10).map((_,i)=>'demo-'+String(i+1).padStart(2,'0')),active:null,touched:[],facts:[]});
 let state=fresh(),undo=null,seq=0;const receipts=new Map(),copy=x=>JSON.parse(JSON.stringify(x));
 const day=()=>new Date().toISOString().slice(0,10);
 const find=id=>state.clients.find(x=>x.id===id);
 function claim(c){const active=find(state.active);if(active&&active.id!==c.id){if(active.status==='claimed')active.status='queued';active.rev++;}c.status='claimed';c.rev++;state.active=c.id;}
 function next(){if(state.touched.length>=10){state.active=null;return;}let c=state.clients.find(x=>x.status==='queued'&&!state.touched.includes(x.id));if(!c){c=state.clients.find(x=>x.status==='new');if(c)state.plan.push(c.id);}if(c)claim(c);else state.active=null;}
 function report(){const n=k=>new Set(state.facts.filter(x=>x.kinds.some(y=>k.includes(y))).map(x=>x.id)).size;return {sent:n(['sent','talked','interest','feedback','booked','referral','objection','not_now']),follow:0,answers:n(['talked','interest','feedback','booked','referral','objection']),interest:n(['interest']),feedback:n(['feedback']),booked:n(['booked']),missed:n(['call_missed']),channels:Object.fromEntries([...Object.keys(channels),'unknown'].map(k=>[k,new Set(state.facts.filter(x=>x.channel===k).map(x=>x.id)).size]))};}
 function snapshot(cardId){const c=find(cardId===undefined?state.active:cardId),canRecord=c&&['claimed','ready'].includes(c.status);return {mode:'DEMO',day:day(),goal:'Узнаём потребности клиентов и поддерживаем связь.',paused:false,progress:{count:state.touched.length,quota:10},planCreated:true,plan:state.plan.map(id=>{const x=find(id);return {id,rev:x.rev,name:x.name,stage:x.stage,status:x.status,due:x.due||'',done:state.touched.includes(id),canOpen:true};}),due:state.clients.filter(x=>x.status==='ready').length,report:report(),card:c?{...copy(c),canRecord:!!canRecord,canSend:!!canRecord,canResume:['queued','waiting','ready'].includes(c.status),script:canRecord?c.first+', добрый день! Подскажите, пожалуйста, как у Вас дела? Получается ли находить время для практики?':''}:null,undoKey:undo?.key||null};}
 function send(q){
  const res=x=>({requestId:q.requestId,...x}),old=receipts.get(q.requestId);
  if(old){if(old.command!==JSON.stringify(q))return res({ok:false,code:'CONFLICT'});return res({...old.result,replayed:true,snapshot:snapshot()});}
  if(q.action==='home'||q.action==='plan')return res({ok:true,snapshot:snapshot()});
  if(q.action==='open'){const c=find(q.contactId);return c&&c.rev===q.rev&&state.plan.includes(c.id)?res({ok:true,snapshot:snapshot(c.id)}):res({ok:false,code:'STALE'});}
  const before=state.touched.length;
  if(q.action==='next'){const c=find(state.active);if(!c||c.status!=='claimed'){state.active=null;next();}}
  else if(q.action==='resume'){const c=find(q.contactId);if(!c||c.rev!==q.rev||!['queued','waiting','ready'].includes(c.status))return res({ok:false,code:'STALE'});claim(c);}
  else if(q.action==='undo'){if(!undo||q.undoKey!==undo.key)return res({ok:false,code:'STALE'});state=undo.state;undo=null;}
  else {
   const c=find(q.contactId),selected=q.selected||[],missed=selected.includes('call_missed'),skip=q.action==='skip';
   if(!c||!['claimed','ready'].includes(c.status)||c.rev!==q.rev)return res({ok:false,code:'STALE'});
   if(!skip&&(!Object.prototype.hasOwnProperty.call(channels,q.channel)||(q.action==='sent'&&q.channel==='call')||(missed&&q.channel!=='call')))return res({ok:false,code:'REQUEST'});
   undo={key:'preview-'+(++seq),state:copy(state)};
   if(!missed&&!skip&&!state.touched.includes(c.id))state.touched.push(c.id);
   if(!skip)state.facts.push({id:c.id,channel:q.channel,kinds:q.action==='sent'?['sent']:selected});
   c.history.unshift({day:'Сегодня',label:skip?'Отложено':q.action==='sent'?'Отправлено':selected.map(k=>labels[k]).join(', '),channel:skip?'':channels[q.channel],note:q.note||''});c.rev++;
   c.stage=skip?'Отложено':missed?'Нет ответа на звонок':selected.length?labels[selected[0]]:'Ждём ответа';
   if(q.stay&&!missed&&!skip&&!selected.includes('booked')&&!selected.includes('not_now')){c.status='ready';state.active=c.id;}
   else{c.status=selected.includes('booked')?'closed':'waiting';state.active=null;next();}
  }
  const receipt={id:q.requestId,action:q.action,before,after:state.touched.length,quota:10,outcomes:q.selected||[],channel:q.channel||null};
  const result={ok:true,receipt,snapshot:snapshot()};receipts.set(q.requestId,{command:JSON.stringify(q),result:copy(result)});return res(result);
 }
 root.CRMPreview={send};
})(typeof window==='object'?window:this);