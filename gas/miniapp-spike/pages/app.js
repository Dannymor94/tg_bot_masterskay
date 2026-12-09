/* V0.9.4: synthetic test only. GAS public endpoint is not a credential. */
(function(){
'use strict';
const API='https://script.google.com/macros/s/AKfycby6vDkJwf36DYrlZC8frb75-jgJYbtn3ozxUV6hkqtni2BkBOUMlgOGGtF6z0Kdosg3/exec';
const protocol='miniapp-perf-v1';
const labels=['Разговор состоялся','Нет ответа','Есть интерес','Запись оформлена','Получен отзыв','Сомнения','Не сейчас','Рекомендация'];
const tg=window.Telegram&&window.Telegram.WebApp;
const initData=tg&&typeof tg.initData==='string'?tg.initData:'';
const get=id=>document.getElementById(id);
const status=get('status'),ticket=get('ticket'),login=get('login'),note=get('note'),save=get('save'),again=get('again'),buttons=[];
let mask=0,busy=false,accepted=false,requests=0,demoCount=0;
let delight=null;try{if(window.CRMDelight)delight=window.CRMDelight.mount(document,tg,window.localStorage,window.matchMedia?.("(prefers-reduced-motion: reduce)"));}catch(_){}
function effect(fn){try{if(delight)fn(delight);}catch(_){}}
function toggle(m,i){const bit=1<<i;if(m&bit)return m&~bit;if(i===1)return 2;m&=~2;if(i===3)m&=~64;if(i===6)m&=~8;return m|bit;}
function render(){
 buttons.forEach((b,i)=>{const on=!!(mask&(1<<i));b.className=on?'on':'';b.textContent=(on?'✓ ':'')+labels[i];b.setAttribute('aria-pressed',String(on));b.disabled=busy||accepted;});
 note.disabled=ticket.disabled=busy||accepted;
 save.disabled=!mask||busy||accepted||(!initData&&!ticket.value.trim());
 save.textContent=accepted?'Проверка пройдена':busy?'Проверяем…':'Подтвердить';
 again.hidden=!accepted;get('count').textContent='Запросов подтверждения: '+requests;
}
function environment(){login.hidden=!!initData;status.textContent=initData?'Подписанные данные Telegram получены. Авторизация — при подтверждении.':'Подписанные данные отсутствуют. Откройте через Telegram или используйте код входа.';}
labels.forEach((label,i)=>{const b=document.createElement('button');b.type='button';b.addEventListener('click',()=>{if(!busy&&!accepted){mask=toggle(mask,i);effect(d=>d.selection());render();}});buttons.push(b);get('choices').append(b);});
ticket.addEventListener('input',render);
again.addEventListener('click',()=>{mask=0;note.value='';accepted=false;requests=0;environment();render();});
save.addEventListener('click',async()=>{
 if(save.disabled)return;
 busy=true;requests++;render();
 const started=performance.now(),controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
 try{
  const requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  const res=await fetch(API,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({protocol,requestId,initData,mask,noteLength:note.value.length,ticket:ticket.value.trim()}),credentials:'omit',redirect:'follow',cache:'no-store',signal:controller.signal});
  if(!res.ok)throw Error('HTTP');
  const r=await res.json();
  if(!r||r.protocol!==protocol||r.requestId!==requestId||typeof r.ok!=='boolean')throw Error('PROTOCOL');
  accepted=r.ok;
  if(accepted){ticket.value='';login.hidden=true;
   const before=demoCount;demoCount++;
   // Only the synthetic confirmation has succeeded. Never label it as a CRM write.
   effect(d=>d.confirmed({confirmed:true,eventId:requestId,before,after:demoCount,quota:10,outcomes:['talked','call_missed','interest','booked','feedback','objection','not_now','referral'].filter((_,i)=>mask&(1<<i))}));
  }
  const reasons={AUTH:'Авторизация не пройдена. Откройте приложение заново или получите код.',CONFIG:'Свойства GAS не настроены.',VALIDATION:'Проверьте выбранные результаты.',BUSY:'Сервер занят. Повторите подтверждение.',USED:'Код уже использован для другого результата.',EXPIRED:'Код истёк.',LIMIT:'Лимит тестовых кодов.',SERVER:'Ошибка GAS.',REQUEST:'Неверный формат запроса.'};
  status.textContent=(accepted?'Авторизация подтверждена. ':((reasons[r.code]||'Сервер отклонил запрос.')+' '))+'Ответ: '+Math.round(performance.now()-started)+' мс. Сервер: '+(Number.isFinite(r.serverMs)?r.serverMs:0)+' мс.';
  if(!accepted&&r.code==='AUTH'){login.hidden=false;}
 }catch(_){status.textContent='Не удалось получить подтверждение GAS. Возможны блокировка CORS, перенаправление или сбой сети. Повторите тест.';}
 finally{clearTimeout(timeout);busy=false;render();}
});
if(tg){try{tg.ready();tg.expand();}catch(_){}}
environment();render();
})();