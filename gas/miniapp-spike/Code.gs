// Separate GAS project ONLY. No CRM sheet access, no webhook changes.
// Script properties: MINIAPP_TEST_TOKEN, MINIAPP_STAFF_IDS (comma separated).
function doGet(){return HtmlService.createHtmlOutput("<!doctype html><html lang=\"ru\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><script src=\"https://telegram.org/js/telegram-web-app.js\"></script><style>\n:root{color-scheme:light dark}body{font:16px system-ui;margin:0;padding:16px;background:var(--tg-theme-bg-color,Canvas);color:var(--tg-theme-text-color,CanvasText)}main{max-width:520px;margin:auto;min-width:0}*{box-sizing:border-box}html{overflow-x:hidden}h2{font-size:20px;margin:10px 0}.grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}button,textarea,input{font:inherit;border:0;border-radius:10px;padding:12px;box-sizing:border-box}button{min-height:54px;min-width:0;overflow-wrap:anywhere;background:var(--tg-theme-secondary-bg-color,#dde3e8);color:var(--tg-theme-text-color,#202730);cursor:pointer}button.on{background:#34773b;color:#fff}button:disabled{opacity:.55}textarea,input{width:100%;margin:8px 0;background:var(--tg-theme-secondary-bg-color,#dde3e8);color:inherit}#save{width:100%;background:#286d94;color:#fff}p{line-height:1.45}#status{white-space:pre-wrap;overflow-wrap:anywhere}small{opacity:.8}\n</style></head><body><main><small>V0.9.2 · тест скорости</small><h2>Как прошло общение?</h2><p id=\"status\">Проверка среды…</p><div id=\"login\"><p>Отправьте /mini в личном чате с ботом и вставьте полученный код. Код действует 5 минут.</p><input id=\"ticket\" type=\"password\" autocomplete=\"off\" spellcheck=\"false\" maxlength=\"160\" placeholder=\"Одноразовый код\" aria-label=\"Одноразовый код\"></div><div class=\"grid\" id=\"choices\"></div><textarea id=\"note\" maxlength=\"240\" rows=\"2\" placeholder=\"Тестовая заметка (необязательно)\"></textarea><button id=\"save\" disabled>Подтвердить</button><p id=\"count\"></p><small>Не вводите реальные сведения. Данные не записываются в CRM.</small></main>\n<script>\n(function(){\nconst labels=['Разговор состоялся','Нет ответа','Есть интерес','Запись оформлена','Получен отзыв','Сомнения','Не сейчас','Рекомендация'];\nconst tg=window.Telegram&&window.Telegram.WebApp,bridge=typeof google!=='undefined'&&google.script&&google.script.run;\nlet mask=0,busy=false,requests=0,accepted=false,initData=tg&&tg.initData||'',source=initData?'SDK':'нет';const buttons=[],ticket=document.getElementById('ticket'),login=document.getElementById('login'),status=document.getElementById('status'),save=document.getElementById('save'),note=document.getElementById('note');\nfunction toggle(m,i){const bit=1<<i;if(m&bit)return m&~bit;if(i===1)return 2;m&=~2;if(i===3)m&=~64;if(i===6)m&=~8;return m|bit;}\nfunction render(){buttons.forEach((b,i)=>{const on=!!(mask&(1<<i));b.className=on?'on':'';b.textContent=(on?'✓ ':'')+labels[i];b.setAttribute('aria-pressed',String(on));b.disabled=busy||accepted});note.disabled=busy||accepted;ticket.disabled=busy||accepted;save.disabled=!mask||busy||accepted||(!initData&&!ticket.value.trim())||!bridge;save.textContent=accepted?'Проверка пройдена':busy?'Проверяем…':'Подтвердить';document.getElementById('count').textContent='Запросов подтверждения: '+requests;}\nlabels.forEach((label,i)=>{const b=document.createElement('button');b.type='button';b.addEventListener('click',()=>{if(!busy&&!accepted){mask=toggle(mask,i);render()}});buttons.push(b);document.getElementById('choices').append(b)});\nfunction environment(){login.hidden=!!initData;status.textContent='Telegram SDK: '+(tg?'да':'нет')+' · подписанные данные: '+(initData?'есть':'нет')+' · GAS RPC: '+(bridge?'да':'нет')+' · источник: '+source;}\nfunction extractLaunchData(location){try{let value='';for(const part of String(location&&location.hash||'').replace(/^#/,'').split('&')){const i=part.indexOf('=');if(i>0&&part.slice(0,i)==='tgWebAppData'){value=decodeURIComponent(part.slice(i+1).replace(/\\+/g,' '));break;}}\nvalue=value||(location&&location.parameter&&location.parameter.tgWebAppData)||'';\nreturn typeof value==='string'&&value.length<=8192&&value.includes('hash=')?value:'';}catch(e){return '';}}\nenvironment();\nif(!initData&&typeof google!=='undefined'&&google.script&&google.script.url){\nstatus.textContent='Проверяем параметры внешнего окна…';\ngoogle.script.url.getLocation(location=>{if(accepted||busy||initData)return;const found=extractLaunchData(location);if(found){initData=found;source='GAS URL';}else source='GAS URL: пусто';environment();render();});}\nif(tg){try{tg.ready();tg.expand()}catch(e){}}\nticket.addEventListener('input',render);\nsave.addEventListener('click',()=>{if(save.disabled)return;busy=true;requests++;render();const start=performance.now();\ngoogle.script.run.withSuccessHandler(r=>{busy=false;accepted=r.ok===true;if(accepted){ticket.value='';login.hidden=true;}status.textContent=(accepted?'Авторизация подтверждена. ':'Отказ: '+r.code+'. ')+'Ответ: '+Math.round(performance.now()-start)+' мс. Сервер: '+(r.serverMs||0)+' мс.';render()}).withFailureHandler(()=>{busy=false;status.textContent='GAS не ответил. Можно повторить.';render()}).probeConfirm(initData,mask,note.value.length,ticket.value.trim());\n});render();\n})();\n</script></body></html>").setTitle('CRM · тест скорости').addMetaTag('viewport','width=device-width, initial-scale=1');}
function miniParse_(raw){
 if(typeof raw!=='string'||raw.length<1||raw.length>8192)return null;
 const fields=Object.create(null);
 try{for(const part of raw.split('&')){const i=part.indexOf('=');if(i<=0)return null;const k=decodeURIComponent(part.slice(0,i).replace(/\+/g,' ')),v=decodeURIComponent(part.slice(i+1).replace(/\+/g,' '));if(!/^[a-z_]+$/.test(k)||Object.prototype.hasOwnProperty.call(fields,k))return null;fields[k]=v;}}catch(_){return null;}
 if(!/^[a-f0-9]{64}$/.test(fields.hash||'')||!/^\d{1,12}$/.test(fields.auth_date||'')||!fields.user)return null;
 return {fields,check:Object.keys(fields).filter(k=>k!=='hash').sort().map(k=>k+'='+fields[k]).join('\n')};
}
function miniEqual_(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function miniVerify_(raw,now,staff,sign){
 const parsed=miniParse_(raw);if(!parsed)return false;
 const f=parsed.fields,age=now-Number(f.auth_date);
 if(!Number.isFinite(age)||age< -30||age>600||!miniEqual_(f.hash,sign(parsed.check)))return false;
 try{const u=JSON.parse(f.user);return Number.isSafeInteger(u.id)&&u.id>0&&!u.is_bot&&staff.includes(String(u.id));}catch(_){return false;}
}
function miniSign_(check,token){
 const bytes=s=>Utilities.newBlob(s).getBytes();
 const secret=Utilities.computeHmacSha256Signature(bytes(token),bytes('WebAppData'));
 return Utilities.computeHmacSha256Signature(bytes(check),secret).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}
function miniMask_(m){return Number.isInteger(m)&&m>0&&m<256&&(!(m&2)||m===2)&&!((m&8)&&(m&64));}
function probeConfirm(initData,mask,noteLength,ticket){
 const start=Date.now(),reject=code=>({ok:false,code,serverMs:Date.now()-start});
 try{
 const p=PropertiesService.getScriptProperties(),token=p.getProperty('MINIAPP_TEST_TOKEN'),staff=(p.getProperty('MINIAPP_STAFF_IDS')||'').split(',').map(s=>s.trim()).filter(s=>/^[1-9]\d{0,15}$/.test(s));
 if(!token||!staff.length)return reject('CONFIG');
 if(!miniMask_(mask)||!Number.isInteger(noteLength)||noteLength<0||noteLength>240)return reject('VALIDATION');
 const now=Math.floor(Date.now()/1000);
 if(miniVerify_(initData,now,staff,c=>miniSign_(c,token)))return {ok:true,serverMs:Date.now()-start};
 const parsed=miniTicketVerify_(ticket,now,staff,c=>miniTicketSign_(c,token));
 if(!parsed)return reject('AUTH');
 const lock=LockService.getScriptLock();if(!lock.tryLock(1500))return reject('BUSY');
 try{
   const fresh=Math.floor(Date.now()/1000);
   if(parsed.exp<=fresh)return reject('EXPIRED');
   const result=miniConsume_(p,parsed,fresh,mask,noteLength);
   if(result==='USED'||result==='LIMIT')return reject(result);
   return {ok:true,serverMs:Date.now()-start};
 }finally{lock.releaseLock();} // synthetic ledger only; no note content or CRM data
 }catch(_){return reject('SERVER');}
}

// Domain-separated signed login ticket. Never log ticket, nonce or signature.
function miniTicketSign_(body,token){
 const bytes=s=>Utilities.newBlob(s).getBytes();
 return Utilities.computeHmacSha256Signature(bytes('CRM-MINIAPP-PERF-01\n'+body),bytes(token))
   .map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}

function miniTicketVerify_(ticket,now,staff,sign){
 if(typeof ticket!=='string'||ticket.length>160)return null;
 const m=/^m9\.([1-9]\d{0,15})\.(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(ticket);
 if(!m||!staff.includes(m[1]))return null;
 const exp=Number(m[2]);if(exp<=now||exp>now+300)return null;
 const body=m.slice(1,4).join('.');
 if(!miniEqual_(m[4],sign(body)))return null;
 return {actor:m[1],exp,nonce:m[3]};
}
function miniConsume_(p,t,now,mask,noteLength){
 const key='MINIAPP_USED_'+t.actor;
 const old=JSON.parse(p.getProperty(key)||'[]');
 if(!Array.isArray(old))throw Error('Invalid ticket ledger');
 const recent=old.filter(x=>x.exp>now);
 const found=recent.find(x=>x.nonce===t.nonce);
 if(found)return found.mask===mask&&found.noteLength===noteLength?'RETRY':'USED';
 if(recent.length>=32)return 'LIMIT';
 recent.push({nonce:t.nonce,exp:t.exp,mask,noteLength});
 p.setProperty(key,JSON.stringify(recent));return 'NEW';
}


// Public Pages transport: synthetic probe only. No CRM data or arbitrary RPC dispatch.
const PERF_PROTOCOL_='miniapp-perf-v1';
function perfRequest_(e,confirm){
 const reject=(requestId,code)=>({protocol:PERF_PROTOCOL_,requestId,ok:false,code});
 const p=e&&e.postData;
 if(!p||typeof p.contents!=='string'||p.contents.length>12000||
   !/^text\/plain(?:\s*;|$)/i.test(String(p.type||'')))return reject(null,'REQUEST');
 let v;try{v=JSON.parse(p.contents);}catch(_){return reject(null,'REQUEST');}
 if(!v||typeof v!=='object'||Array.isArray(v))return reject(null,'REQUEST');
 const id=typeof v.requestId==='string'&&/^[a-f0-9]{32}$/.test(v.requestId)?v.requestId:null;
 const keys=['protocol','requestId','initData','mask','noteLength','ticket'];
 if(!id||v.protocol!==PERF_PROTOCOL_||Object.keys(v).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(v,k))||
   typeof v.initData!=='string'||v.initData.length>8192||typeof v.ticket!=='string'||v.ticket.length>160||
   !miniMask_(v.mask)||!Number.isInteger(v.noteLength)||v.noteLength<0||v.noteLength>240)return reject(id,'REQUEST');
 const result=confirm(v.initData,v.mask,v.noteLength,v.ticket);
 return {protocol:PERF_PROTOCOL_,requestId:id,ok:result.ok===true,code:result.ok===true?undefined:result.code,serverMs:result.serverMs};
}
function doPost(e){
 const result=perfRequest_(e,probeConfirm);
 return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
