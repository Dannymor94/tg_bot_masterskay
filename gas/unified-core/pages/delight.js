/* UX-DELIGHT: local presentation only; never owns CRM state. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.CRMDelight=api;
})(typeof window==='object'?window:this,function(){
 'use strict';
 const phrases={
 welcome:['Великие дела начинаются с простого «Здравствуйте!»','Новый день — новая возможность услышать друг друга.','Сначала вдох. Потом общение.','Без спешки, но с вниманием.','Пусть сегодня будет место хорошим разговорам.'],
 first:['Первый шаг сделан. Вселенная в курсе.','Начало есть. Уже неплохо.','Первый росток дня.','Тише едешь — внимательнее слушаешь.','Один шаг — тоже путь.'],
 half:['Половина пути. Дышим дальше.','Середина пути — хороший момент выдохнуть.','Половина дела без лишней суеты.','Росток уже заметен.','Ритм найден. Можно продолжать.'],
 done:['План выполнен. Можно выдыхать.','Даже заботе нужен отдых.','На сегодня достаточно. Чай по желанию.','Хорошая работа. Коврик ждёт.','Дела сделаны. Пора и о себе позаботиться.'],
 booked:['Хорошая новость. Место для практики нашлось.','Ещё одна возможность встретиться.','От разговора к делу.','Договорились — это уже здорово.','Путь к практике начинается с решения.'],
 feedback:['Слушать — тоже практика.','Хорошо, когда нас слышат. И когда мы слышим.','Обратная связь — пища для размышлений.','У каждого разговора свой урок.','Узнали чуть больше. Уже полезно.'],
 missed:['У каждого свой ритм.','Пока не встретились. Бывает.','Тишина — тоже часть разговора.','Вернёмся к разговору позже.','Не всё случается с первого раза.'],
 deferred:['У каждого своё время.','Не торопим ни людей, ни события.','Договорились вернуться позже.','Пусть всё идёт своим чередом.','Иногда пауза — самое полезное действие.'],
 ordinary:['Маленькие шаги тоже ведут вперёд.','Меньше суеты, больше общения.','Забота — дело практическое.','Слово сказано. Отпускаем результат.','Один разговор за раз.'],
 undo:['Даже у мудрецов есть кнопка отмены.','Ошибки — часть практики.','Исправить — тоже полезный навык.','Теперь всё на своих местах.','Можно спокойно продолжить.']
 };
 const defaults={motion:true,haptic:true,humor:true};
 const key='masterskaya-ux-prefs-v1';
 function readPrefs(storage){
  try{const x=JSON.parse(storage.getItem(key)||'{}');return Object.fromEntries(Object.keys(defaults).map(k=>[k,typeof x?.[k]==='boolean'?x[k]:defaults[k]]));}
  catch(_){return {...defaults};}
 }
 function writePrefs(storage,p){try{storage.setItem(key,JSON.stringify(Object.fromEntries(Object.keys(defaults).map(k=>[k,p[k]===true]))));}catch(_){}}
 function validProgress(n,q){return Number.isSafeInteger(q)&&q>0&&q<=50&&Number.isSafeInteger(n)&&n>=0;}
 function chooseEvent(x){
  if(!x||x.confirmed!==true||!validProgress(x.before,x.quota)||!validProgress(x.after,x.quota))return null;
  const {before,after,quota}=x;
  if(x.undo===true)return after<=before?'undo':null;
  if(after<before)return null;
  if(before<quota&&after>=quota)return 'done';
  if(x.outcomes?.includes('booked'))return 'booked';
  if(before<Math.ceil(quota/2)&&after>=Math.ceil(quota/2))return 'half';
  if(before===0&&after>0)return 'first';
  if(x.outcomes?.includes('feedback'))return 'feedback';
  if(x.outcomes?.includes('call_missed'))return 'missed';
  if(x.outcomes?.includes('not_now'))return 'deferred';
  return 'ordinary';
 }
 function phrase(event,last,index){
  const pool=phrases[event]||phrases.ordinary;
  let i=((Number.isSafeInteger(index)?index:0)%pool.length+pool.length)%pool.length;
  if(pool[i]===last)i=(i+1)%pool.length;
  return pool[i];
 }
 function mount(doc,tg,storage,media){
  let prefs=readPrefs(storage),last='',i=0;
  const seen=new Set(),el=id=>doc.getElementById(id);
  const panel=el('delight'),plant=el('plant'),progress=el('delight-progress'),message=el('delight-message'),burst=el('delight-burst');
  function reduced(){return !!media?.matches;}
  function applyPrefs(){
   panel.classList.toggle('no-motion',!prefs.motion||reduced());if(doc.documentElement)doc.documentElement.dataset.motion=prefs.motion&&!reduced()?'on':'off';
   for(const k of Object.keys(defaults))el('pref-'+k).checked=prefs[k];
   if(!prefs.humor)message.textContent='';
   else if(!message.textContent)message.textContent=last||phrase('welcome','',i++);
   if(!prefs.motion||reduced())burst.classList.remove('celebrate');
  }
  for(const k of Object.keys(defaults))el('pref-'+k).addEventListener('change',()=>{prefs[k]=el('pref-'+k).checked;writePrefs(storage,prefs);applyPrefs();});
  if(media?.addEventListener)media.addEventListener('change',applyPrefs);
  function haptic(method,arg){
   if(!prefs.haptic)return;
   try{const h=tg?.HapticFeedback;if(typeof h?.[method]==='function')h[method](arg);}catch(_){}
  }
  function show(n,q){
   if(!validProgress(n,q))return;
   const percent=Math.min(100,Math.round(n/q*100));
   progress.value=Math.min(n,q);progress.max=q;el('delight-count').textContent=n+' / '+q;
   plant.dataset.growth=String(percent>=100?3:percent>=50?2:percent>0?1:0);
  }
  function confirmed(x){
   const event=chooseEvent(x);
   if(!event||typeof x.eventId!=='string'||!x.eventId||seen.has(x.eventId))return false;
   seen.add(x.eventId);if(seen.size>256)seen.delete(seen.values().next().value);
   show(x.after,x.quota);
   last=phrase(event,last,i++);message.textContent=prefs.humor?last:'';
   haptic('notificationOccurred','success');
   if(prefs.motion&&!reduced()&&['done','booked'].includes(event)){
    burst.classList.remove('celebrate');void burst.offsetWidth;burst.classList.add('celebrate');
   }
   return true;
  }
  burst.addEventListener('animationend',e=>{if(e.target===burst.lastElementChild)burst.classList.remove('celebrate');});
  last=phrase('welcome','',i++);applyPrefs();show(0,10);
  return {confirmed,selection(){haptic('selectionChanged');},show};
 }
 return {phrases,defaults,readPrefs,writePrefs,chooseEvent,phrase,mount};
});