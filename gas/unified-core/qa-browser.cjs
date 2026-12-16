// Real Chromium, local static files and synthetic core. No production network.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const crypto=require('node:crypto');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,seed:dynConfigSeed_,tables:dynConfigTables_,draft:dynDraft_,applyConfig:dynJournalApply_,scriptDraft:scriptMigrationDraft_,scriptPublish:scriptPublishCandidate_,scriptRegistry:scriptRegistryApply_,scriptMatrixWeb:scriptMatrixWeb_,scriptHeaders:SCRIPT_MATRIX_HEADERS_,replay:replayCRMJournal_};')();
const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Test campaign',goal:'Feedback'};
const contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']);
const scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
const staff=['101','202'],admins=['101'],now='2026-12-09T12:00:00Z',protocol='crm-demo-v1';
const makeState=()=>{
 const s=api.init(settings,contacts,scripts);let id=0;
 const action=(a,act,fields={},at=now)=>{
   const q=api.parse(JSON.stringify({protocol,initData:'synthetic',requestId:(++id).toString(16).padStart(32,'0'),action:act,...fields}));
   return api.web({state:s},a,q,at,staff,admins,'b'.repeat(64),true,true);
 };
 for(const [a,channel,at] of [['101','wa','2026-12-03T08:00:00Z'],['202','tg','2026-12-07T08:00:00Z']]){
   const c=action(a,'next',{},at).snapshot.card;assert.ok(action(a,'sent',{contactId:c.id,rev:c.rev,channel},at).ok);
 }
 return s;
};
async function main(){
 const allowed={'/index.html':'text/html','/style.css':'text/css','/workspace.js':'application/javascript','/delight.js':'application/javascript'};
 const server=http.createServer((req,res)=>{
   const pathname=new URL(req.url,'http://127.0.0.1').pathname;
   const type=allowed[pathname];if(!type){res.writeHead(404);res.end();return;}
   res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,'pages',pathname.slice(1))));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser,n=0;
 const ck=(v,m)=>{assert.ok(v,m);n++;};
 try{
  browser=await chromium.launch({headless:true});
  for(const [actor,width] of [['101',320],['101',390],['101',1024],['202',320]]){
   const ctx=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce',acceptDownloads:true});
   const page=await ctx.newPage(),errors=[],calls=[],state=makeState();
   page.on('pageerror',e=>errors.push(String(e)));
   await page.route('**/*',async route=>{
    const url=route.request().url();
    if(url.startsWith(origin+'/'))return route.continue();
    if(url==='https://telegram.org/js/telegram-web-app.js')return route.fulfill({contentType:'application/javascript',body:"window.Telegram={WebApp:{initData:'synthetic',ready(){},expand(){},enableClosingConfirmation(){},disableClosingConfirmation(){}}};"});
    if(url.startsWith('https://script.google.com/macros/s/')&&route.request().method()==='POST'){
      const input=route.request().postDataJSON();calls.push(input);
      assert.ok(['home','report','report_export'].includes(input.action),'unexpected mutation');
      const q=api.parse(JSON.stringify(input));
      const result=q?api.web({state},actor,q,now,staff,admins,'b'.repeat(64),true,true):{ok:false,code:'REQUEST'};
      delete result.row;
      return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({protocol,release:'1.2.0-r7',build:'1.2.0-r7.5.10',requestId:input.requestId,...result})});
    }
    return route.abort();
   });
   await page.goto(origin+'/index.html');
   await page.locator('#nav-report').waitFor();
   await page.waitForFunction(()=>!document.getElementById('nav-report').disabled);
   ck(await page.locator('header #font').count()===0,'font not in header');
   if(actor==='101'){
     ck(!await page.locator('#appearance-fallback').isVisible(),'admin home free of appearance controls');
     await page.locator('#nav-admin').click();
     ck(!await page.locator('#font').isVisible(),'appearance initially collapsed');await page.locator('#settings summary').first().click();
     ck(await page.locator('#appearance-admin #font').isVisible(),'font accessible in Settings');
     await page.locator('#font').click();
     ck(await page.locator('html').getAttribute('data-font')==='large','font changed locally');
     await page.locator('#font').click();await page.locator('#font').click();await page.locator('#font').click();
     ck(await page.locator('html').getAttribute('data-font')==='normal','font cycle preserved');
   }else{
     ck(!await page.locator('#appearance-fallback').isVisible(),'staff home free of appearance controls');
     await page.locator('#nav-admin').click();
     ck(!await page.locator('#font').isVisible(),'appearance initially collapsed');await page.locator('#settings summary').first().click();
     ck(await page.locator('#appearance-admin #font').isVisible()&&await page.locator('#admin-body').isHidden(),'staff preferences only, no admin data');
   }
   ck(calls.length===1,'appearance does not write or read server');
   await page.locator('#nav-report').click();
   await page.locator('#period-result').waitFor({state:'visible'});
   ck(calls.length===2,'one home and one report request');
   ck(await page.locator('#report-custom-option').count()===1,'custom option exists');
   await page.locator('#report-period').selectOption('custom');
   ck(await page.locator('#report-custom').isVisible(),'custom dates outside collapsed filters');
   await page.locator('#report-from').fill('');
   ck(await page.locator('#report-load').isDisabled(),'cleared date invalid');
   await page.locator('#report-from').fill('2026-12-01');
   await page.locator('#report-to').fill('2026-12-08');
   ck(!(await page.locator('#report-load').isDisabled()),'valid date enables report');
   if(actor==='101'){
    await page.locator('#report-scope').selectOption('team');
    await page.locator('#report-advanced summary').click();
    await page.locator('#report-channel').selectOption('wa');
   }
   await page.locator('#report-load').click();
   await page.locator('#period-result').waitFor({state:'visible'});
   ck(calls.length===3&&calls.at(-1).period==='custom','one custom request');
   const count=calls.length;
   await page.locator('#funnel-horizon').selectOption('30');
   await page.locator('#funnel-mature').check();
   ck(calls.length===count,'local cohort filters');
   if(actor==='101'){
    ck(await page.locator('#report-export').isVisible(),'admin export visible');
    await page.locator('#report-export').click();
    await page.locator('#report-export-text').waitFor({state:'visible'});
    const csv=await page.locator('#report-export-text').inputValue();
    ck(csv.includes('"filter","channel","wa"')&&!/demo-\d|Демо /.test(csv),'aggregate CSV only');
    ck(calls.length===count+1&&calls.at(-1).from==='2026-12-01'&&calls.at(-1).to==='2026-12-08','export dates frozen');
   }else{
    ck(await page.locator('#report-export').isHidden(),'staff export hidden');
    ck(await page.locator('#report-team-option').getAttribute('hidden')!==null,'team option hidden');
   }
   await page.locator('#nav-admin').click();
   if(await page.locator('#settings').getAttribute('open')===null)await page.locator('#settings summary').click();
   for(const theme of ['light','dark']){
    await page.locator('#nav-admin').click();
    await page.locator('#theme').selectOption(theme);
    for(let i=0;i<4;i++){
     await page.locator('#nav-admin').click();
     await page.locator('#font').click();
     ck(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no settings horizontal overflow');
     await page.locator('#nav-report').click();await page.locator('#period-result').waitFor({state:'visible'});
     ck(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no report horizontal overflow');
     ck(await page.locator('#report-period').evaluate(e=>e.getBoundingClientRect().height>=44),'large report control');
    }
   }
   ck(!errors.length,'no JavaScript exceptions: '+errors.join(';'));
   await ctx.close();
  }

  // Full card workflow against actual pure GAS planner. No external navigation.
  {
   const ctx=await browser.newContext({viewport:{width:390,height:800},reducedMotion:'reduce'}),page=await ctx.newPage(),errors=[],calls=[],journal=[];
   const pilotRows=[['pilot-000001','Анна Тестовая','+12025550101','new','',0,'','Анна','да','да'],['pilot-000002','Мария Тестовая','+12025550102','new','',0,'','Мария','да','да']];
   let state=api.init({...settings,mode:'PILOT'},pilotRows,scripts),drop=false;
   page.on('pageerror',e=>errors.push(String(e)));
   const token='v1.1796846400.'+'a'.repeat(64);
   await page.route('**/*',async route=>{
    const url=route.request().url();
    if(url.startsWith(origin+'/'))return route.continue();
    if(url==='https://telegram.org/js/telegram-web-app.js')return route.fulfill({contentType:'application/javascript',body:"window.opened=[];window.Telegram={WebApp:{initData:'synthetic',ready(){},expand(){},enableClosingConfirmation(){},disableClosingConfirmation(){},openTelegramLink(u){window.opened.push(u)},openLink(u){window.opened.push(u)}}};"});
    if(url.startsWith('https://script.google.com/macros/s/')&&route.request().method()==='POST'){
      const input=route.request().postDataJSON();calls.push(input);
      const q=api.parse(JSON.stringify(input));
      if(!q)throw Error('invalid browser command');
      const working=structuredClone(state),digest=require('node:crypto').createHash('sha256').update(JSON.stringify(q.command)).digest('hex');
      const r=api.web({state:working},'101',q,now,staff,admins,digest,true,true);
      if(r.row){const payload=JSON.parse(r.row[6]);working.seen.add(r.row[0]);working.webReceipts[r.row[0]]=payload.receipt;state=working;journal.push(r.row);}
      delete r.row;
      if(drop&&['outcome','sent'].includes(input.action)){drop=false;return route.abort();}
      return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({protocol,release:'1.2.0-r7',build:'1.2.0-r7.5.10',session:token,sessionExpires:1796846400,requestId:input.requestId,...r})});
    }
    return route.abort();
   });
   await page.goto(origin+'/index.html');await page.waitForFunction(()=>!document.getElementById('start').disabled);
   await page.locator('#start').click();await page.locator('#card').waitFor({state:'visible'});
   const first=await page.locator('#name').textContent(),before=journal.length;
   ck(await page.locator('#copy-script').count()===1&&await page.locator('#help-copy').count()===0,'one message copy action');
   ck(await page.locator('#sent').count()===0&&!(await page.locator('#mode-footer').textContent()).includes('Демонстрационная'),'single outcome action and correct pilot mode');
   await page.locator('#pick-tg').click();await page.waitForFunction(()=>window.opened.length===1);
   ck((await page.evaluate(()=>window.opened)).length===1&&journal.length===before,'Telegram opening not a write');
   ck(await page.locator('#pick-tg').getAttribute('aria-pressed')==='true','channel selected');
   await page.locator('#outcome').click();
   ck(await page.locator('#outcome-channel').getAttribute('open')===null,'already selected channel collapsed');
   await page.getByRole('button',{name:'Написал, жду ответа',exact:true}).click();
   ck(await page.locator('#save-stay').isHidden()&&await page.locator('#note-box').isVisible()&&await page.locator('#outcome-followup').isVisible()&&journal.length===before,'send-only draft has no fabricated response or write');
   await page.locator('#choices button').filter({hasText:'Написал, жду ответа'}).click();
   await page.locator('#outcome-channel-title').click();await page.locator('#outcome-pick-call').click();
   await page.locator('#choices button').filter({hasText:'Нет ответа'}).click();
   await page.locator('#outcome-channel-title').click();await page.locator('#outcome-pick-tg').click();
   ck((await page.locator('#outcome-channel-title').textContent()).includes('Звонок')&&(await page.locator('#choices button').filter({hasText:'Нет ответа'}).getAttribute('aria-pressed'))==='true','incompatible channel change preserves result');
   await page.locator('#choices button').filter({hasText:'Нет ответа'}).click();
   await page.locator('#outcome-pick-tg').click();
   await page.locator('#choices button').filter({hasText:'Разговор состоялся'}).click();
   ck(await page.locator('#tags-needs').isVisible()&&await page.locator('#save-stay').isVisible(),'demand and explicit stay visible after conversation');
   ck(await page.locator('#extra-choices').isHidden()&&await page.locator('#tag-list-needs-detail').isHidden(),'optional fields initially folded');
   await page.locator('#extra-outcomes summary').click();await page.locator('#extra-choices button').filter({hasText:'Получен отзыв'}).click();await page.locator('#extra-outcomes summary').click();ck((await page.locator('#extra-outcomes-label').textContent()).includes('1'),'collapsed result still counted');
   await page.setViewportSize({width:320,height:800});
   for(const font of ['compact','normal','large','xlarge']){await page.evaluate(v=>document.documentElement.dataset.font=v,font);ck(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&['save','save-stay','outcome-due-mode','note'].every(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.height>=44;})),'320px outcome controls accessible '+font);}
   await page.evaluate(()=>document.documentElement.dataset.font='normal');await page.setViewportSize({width:390,height:800});
   await page.locator('#tag-list-needs button').filter({hasText:'Йога'}).click();
   await page.locator('#needs-more summary').click();await page.locator('#tag-list-needs-detail button').filter({hasText:'Вечер'}).click();
   ck(await page.locator('#tag-list-needs button').filter({hasText:'Йога'}).getAttribute('aria-pressed')==='true','explicit direction selected');
   await page.evaluate(()=>{window.dayNodeBeforeTyping=document.getElementById('day-plan').firstElementChild;});
   await page.locator('#note').fill('Синтетический');
   await page.locator('#note').fill('Синтетический тест');
   ck(await page.evaluate(()=>!!window.dayNodeBeforeTyping&&window.dayNodeBeforeTyping===document.getElementById('day-plan').firstElementChild),'unchanged disabled daily list is not rebuilt while typing');
   drop=true;await page.locator('#save').click();await page.locator('#retry').waitFor({state:'visible'});
   const failed=calls.at(-1),rows=journal.length;
   ck(rows===before+1&&failed.session===token,'committed once before lost response');
   ck(failed.needs?.includes('yoga')&&failed.needs?.includes('evening'),'demand saved in existing command');
   ck(failed.stay===false,'save and next sent explicitly');
   await page.locator('#retry').click();await page.locator('#retry').waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('подтверждено'));
   ck(JSON.stringify(calls.at(-1))===JSON.stringify(failed)&&journal.length===rows,'exact replay no duplicate');
   ck(await page.locator('#name').textContent()!==first,'save and next advances to a distinct client');
   ck(!errors.length,'workflow JS errors: '+errors.join(';'));
   // Server plan now has the first contact recorded; test an existing waiting card through UI.
   await page.locator('#nav-home').click();await page.locator('#day-plan button').filter({hasText:first}).click();
   await page.locator('#card').waitFor({state:'visible'});
   ck(await page.locator('#name').textContent()===first,'reopen original card');
   const last=journal.length;await page.locator('#pick-wa').click();await page.waitForFunction(()=>window.opened.at(-1)?.startsWith('https://wa.me/'));
   ck((await page.evaluate(()=>window.opened)).at(-1).startsWith('https://wa.me/')&&journal.length===last,'existing conversation opens without journal mutation');
   ck(!errors.length,'reopen no JS errors');
   await page.locator('#outcome').click();
   await page.locator('#choices button').filter({hasText:'Разговор состоялся'}).click();
   await page.locator('#tag-list-needs button').filter({hasText:'Йога'}).click();
   await page.locator('#note').fill('Черновик до смены справочника');
   const seed=api.seed(),tables=api.tables(seed);
   tables.dictionaries.find(r=>r[0]==='need.yoga')[4]=false;
   tables.dictionaries.push(['need.pilates','direction','Пилатес',1,true]);
   const next=api.draft(tables.dictionaries,tables.menu,seed);
   api.applyConfig(state,'d:2','owner:config',{ops:[{type:'dynamic_config_v1',config:next}]});state.seen.add('d:2');
   await page.locator('#save').click();
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Справочник изменился'));
   ck(await page.locator('#note').inputValue()==='Черновик до смены справочника'&&await page.locator('#save').isDisabled()&&journal.length===last,'stale dictionary retains draft and blocks save');
   ck(await page.locator('#unavailable-tags').isVisible()&&await page.getByRole('button',{name:'Недоступно: yoga · снять отметку'}).isVisible(),'retired tag visible outside collapsed details');
   await page.getByRole('button',{name:'Недоступно: yoga · снять отметку'}).click();ck(await page.locator('#unavailable-tags').isHidden(),'retired-tag warning clears after removal');
   await page.locator('#tag-list-needs button').filter({hasText:'Пилатес'}).click();
   await page.locator('#save').click();
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('сохран'));
   ck(calls.at(-1).dictionaryVersion===2&&calls.at(-1).needs.includes('pilates')&&journal.length===last+1,'dynamic option committed on explicit resave');
   ck(!errors.length,'dynamic demand no JS errors');
   // Fresh one-contact pilot: debounced search, manual send, lost receipt, no next.
   state=api.init({...settings,mode:'PILOT',daily_goal:'1'},[pilotRows[0]],scripts);journal.length=0;calls.length=0;
   await page.reload();await page.waitForFunction(()=>!document.getElementById('start').disabled);
   const quickBefore=calls.length;
   await page.locator('#quick-search').click();
   ck(await page.locator('#client-search').isEnabled()&&await page.locator('#client-search').evaluate(el=>document.activeElement===el),'quick search focuses editable input immediately');
   ck(calls.length===quickBefore,'quick search makes no unfiltered request');
   await page.locator('#nav-home').click();await page.locator('#nav-clients').click();
   await page.waitForFunction(()=>!document.getElementById('catalog-load').disabled&&document.getElementById('client-list').children.length===1);
   ck(calls.length===quickBefore+1&&calls.at(-1).action==='catalog'&&calls.at(-1).query==='','normal catalog still loads automatically');
   await page.reload();await page.waitForFunction(()=>!document.getElementById('start').disabled);
   const searchBefore=calls.length,journalBefore=journal.length;
   await page.locator('#quick-search').click();
   await page.locator('#client-search').fill('А');await page.locator('#client-search').fill('Ан');await page.locator('#client-search').fill('Анна');
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('показано')&&!document.getElementById('catalog-load').disabled);
   await page.waitForFunction(()=>document.getElementById('client-list').children.length===1&&document.getElementById('client-list').querySelector('button')&&!document.getElementById('client-list').querySelector('button').disabled);
   ck(calls.length===searchBefore+1&&calls.at(-1).action==='catalog'&&calls.at(-1).query==='Анна'&&journal.length===journalBefore,'quick search sends only final query, one read and no mutation');
   const explicitBefore=calls.length;
   await page.locator('#client-search').fill('');await page.locator('#catalog-load').click();
   await page.waitForFunction(()=>!document.getElementById('catalog-load').disabled&&document.getElementById('status').textContent.includes('показано'));
   ck(calls.length===explicitBefore+1&&calls.at(-1).action==='catalog'&&calls.at(-1).query==='','explicit unfiltered refresh still works');
   await page.locator('#nav-home').click();await page.locator('#start').click();await page.locator('#card').waitFor({state:'visible'});
   await page.evaluate(()=>{window.flowClicks=[];document.addEventListener('click',e=>{const b=e.target.closest('button');if(b)window.flowClicks.push(b.id||b.textContent.trim());},true);});
   await page.locator('#pick-tg').click();await page.waitForFunction(()=>window.opened.at(-1)?.startsWith('https://t.me/'));await page.locator('#outcome').click();
   await page.getByRole('button',{name:'Написал, жду ответа',exact:true}).click();
   await page.locator('#note').fill('Синтетическая заметка к отправке');await page.locator('#outcome-due-mode').selectOption('7');await page.locator('#outcome-next-goal').selectOption('feedback');
   const sendBefore=journal.length;drop=true;await page.locator('#save').click();await page.locator('#retry').waitFor({state:'visible'});
   ck((await page.evaluate(()=>window.flowClicks)).join('|')==='pick-tg|outcome|Написал, жду ответа|save','four explicit button clicks from card through send and save; note/date/goal are input events');
   const frozen=calls.at(-1),interaction=Object.values(state.interactions).at(-1);
   ck(frozen.action==='sent'&&frozen.channel==='tg'&&!('selected' in frozen)&&journal.length===sendBefore+1&&interaction.action==='sent'&&interaction.note==='Синтетическая заметка к отправке'&&frozen.nextDueDay==='2026-12-16'&&state.followups[interaction.clientId].goal==='feedback'&&state.followups[interaction.clientId].due==='2026-12-15T21:00:00.000Z','manual sent and deadline recorded exactly once');
   await page.locator('#retry').click();await page.locator('#retry').waitFor({state:'hidden'});await page.locator('#home').waitFor({state:'visible'});
   ck(JSON.stringify(calls.at(-1))===JSON.stringify(frozen)&&journal.length===sendBefore+1,'sent replay no duplicate and returns home with no next');
   ck(!errors.length,'one-contact send workflow no JS errors');
   await ctx.close();
  }


  // r7.5: actual DOM and synthetic server for administrator evidence and team availability.
  {
   const crypto=require('node:crypto'),hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
   const cfg={mode:'PILOT',staff:['101','202'],admins:['101'],sheetId:'synthetic'};
   const props={getProperty:k=>({'CRM_PERMISSION_EVIDENCE_ENABLED':'yes','CRM_STAFF_NAME_202':'Тест Сотрудник','CRM_STAFF_NAME_101':'Тест Администратор'}[k]||null)};
   const api75=new Function('SpreadsheetApp','configMock','hash',src+'\nconfig_=configMock;staffAuditRecover_=()=>{};webDigest_=hash;return {init:initial_,parse:webParse_,web:webPlan_,evidence:permissionEvidenceWeb_,staff:staffWeb_,day:day_};')({flush(){}},()=>cfg,hash);
   const at=new Date().toISOString(),expiry=api75.day(new Date(Date.parse(at)+3*86400000).toISOString());
   const seed=[['pilot-000001','Анна Тестовая','+12025550101','new','',0,'','Анна','unknown','unknown'],['pilot-000002','Мария Тестовая','+12025550102','new','',0,'','Мария','unknown','unknown']];
   const state=api75.init({...settings,mode:'PILOT'},seed,scripts),journal=[],calls=[],errors=[];
   const loaded={state,history:{appendRow:r=>journal.push(r),getLastRow:()=>journal.length+1}};
   async function connect(actor,lookup=false){
    const ctx=await browser.newContext({viewport:{width:390,height:800},reducedMotion:'reduce'}),page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(String(e)));
    await page.addInitScript(()=>{window.copied=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async v=>{window.copied.push(v);}}});});
    await page.route('**/*',async route=>{
     const url=route.request().url();
     if(url.startsWith(origin+'/'))return route.continue();
     if(url==='https://telegram.org/js/telegram-web-app.js')return route.fulfill({contentType:'application/javascript',body:"window.opened=[];window.Telegram={WebApp:{initData:'synthetic',ready(){},expand(){},enableClosingConfirmation(){},disableClosingConfirmation(){},showConfirm(m,f){f(true)},openLink(u){window.opened.push(u)},openTelegramLink(u){window.opened.push(u)}}};"});
     if(url.startsWith('https://script.google.com/macros/s/')&&route.request().method()==='POST'){
      const input=route.request().postDataJSON();calls.push({actor,action:input.action});const q=api75.parse(JSON.stringify(input));
      if(!q)throw Error('invalid r75 browser command '+input.action);
      const digest=hash(q.command),action=q.command.action;
      const result=['evidence_search','evidence_view','evidence_verify','evidence_revoke'].includes(action)?api75.evidence(loaded,cfg,props,actor,q,at,false,digest):['staff_view','staff_availability','staff_transfer'].includes(action)?api75.staff(loaded,cfg,props,actor,q,false):api75.web(loaded,actor,q,at,cfg.staff,cfg.admins,digest,true,true,true,lookup);
      if(result.row)journal.push(result.row);for(const row of journal)if(!state.seen.has(row[0])){state.seen.add(row[0]);state.webReceipts[row[0]]=JSON.parse(row[6]).receipt;}
      delete result.row;
      return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({protocol,release:'1.2.0-r7',build:'1.2.0-r7.5.10',requestId:input.requestId,...result})});
     }
     return route.abort();
    });
    await page.goto(origin+'/index.html');await page.waitForFunction(()=>!document.getElementById('nav-admin').disabled);return {ctx,page};
   }
   const admin=await connect('101'),p=admin.page;
   await p.locator('#nav-admin').click();await p.locator('#admin-evidence summary').click();
   await p.locator('#admin-evidence-filter').selectOption('review');await p.locator('#admin-evidence-search').click();await p.waitForFunction(()=>document.getElementById('admin-evidence-count').textContent.includes('Найдено: 2'));ck(journal.length===0&&(await p.locator('#admin-evidence-stats').textContent()).includes('без подтверждения 2'),'CRM-755 review queue read-only');
   await p.locator('#admin-evidence-query').fill('Анна');await p.locator('#admin-evidence-search').click();await p.waitForFunction(()=>document.getElementById('admin-evidence-count').textContent.includes('Найдено: 1'));
   await p.locator('#admin-evidence-results button').first().click();
   await p.locator('#admin-evidence-editor').waitFor({state:'visible'});
   await p.locator('#admin-evidence-basis').selectOption('request');
   await p.locator('#admin-evidence-check-wa').check();
   await p.locator('#admin-evidence-purpose').fill('Ответ на запрос клиента');
   await p.locator('#admin-evidence-evidence').fill('Синтетический запрос 1');
   await p.locator('#admin-evidence-expiresDay').fill(expiry);
   await p.locator('#admin-evidence-script').fill('Здравствуйте, {name}! Вот запрошенная информация.');
   ck(await p.locator('#nav-home').isDisabled(),'r75 dirty evidence navigation blocked');
   await p.locator('#admin-evidence-save').click();
   await p.waitForFunction(()=>document.getElementById('admin-evidence-target').textContent.includes('Ответ на запрос клиента')&&!document.getElementById('admin').hidden);
   ck(state.contacts['pilot-000001'].permissionEvidence.evidence.channels.join()==='wa'&&!state.contacts['pilot-000001'].owner,'r75 admin verify without ownership');
   const employee=await connect('202'),e=employee.page;
   await e.locator('#start').click();await e.locator('#card').waitFor({state:'visible'});
   ck(await e.locator('#name').textContent()==='Анна Тестовая','r75 eligible client priority');
   ck(await e.locator('#pick-tg').isDisabled()&&!await e.locator('#pick-wa').isDisabled(),'r75 scoped channel buttons');
   ck((await e.locator('#help-text').inputValue()).includes('Здравствуйте, Анна'),'r75 approved script');
   const beforeCombined=journal.length;await e.locator('#help-text').fill('Синтетический уточнённый текст');await e.locator('#pick-wa').click();await e.waitForFunction(()=>window.opened.length===1||document.getElementById('pick-wa').textContent.includes('· открыть'));if(await e.evaluate(()=>window.opened.length===0))await e.locator('#pick-wa').click();await e.waitForFunction(()=>window.opened.length===1);
   ck(calls.some(x=>x.actor==='202'&&x.action==='evidence_use')&&await e.evaluate(()=>window.opened[0].startsWith('https://wa.me/')&&new URL(window.opened[0]).searchParams.get('text')==='Синтетический уточнённый текст'&&window.copied.length===1&&window.copied[0]==='Синтетический уточнённый текст'),'comfort one-click copy and checked WA');
   ck(journal.length===beforeCombined+1&&await e.locator('#help-text').inputValue()==='Синтетический уточнённый текст','grant once and same script draft preserved');
   await e.evaluate(()=>{const el=document.getElementById('auto-fastConfirm');el.checked=false;el.dispatchEvent(new Event('change'));});const quickBefore=journal.length;await e.locator('#quick-sent').click();ck(await e.locator('#choices button').filter({hasText:'Написал, жду ответа'}).getAttribute('aria-pressed')==='true'&&journal.length===quickBefore,'comfort quick result preselected no write');await e.locator('#reset').click();await e.locator('#cancel').click();
   await p.locator('summary').filter({hasText:'Сотрудники и доступ'}).click();
   await p.getByRole('button',{name:'Открыть управление сотрудниками',exact:true}).click();
   await p.getByRole('button',{name:'Временно приостановить',exact:true}).click();
   await p.getByRole('button',{name:'Возобновить работу',exact:true}).waitFor({state:'visible'});
   ck(state.staffAvailability['202'].paused&&!state.contacts['pilot-000001'].workGrant,'r75 pause clears grant');
   await e.locator('#pick-wa').click();await e.waitForFunction(()=>document.getElementById('status').textContent.includes('Разрешение изменилось'));
   ck(await e.evaluate(()=>window.opened.length)===1,'r75 stale card cannot open channel after pause');
   await e.reload();await e.waitForFunction(()=>document.getElementById('work-maintenance').textContent.includes('на паузе')&&!document.getElementById('work-maintenance').hidden);
   ck(await e.locator('#start').isDisabled(),'r75 paused employee read-only');
   await p.getByRole('button',{name:'Передать до 20 задач',exact:true}).click();
   await p.waitForFunction(()=>document.getElementById('admin-staff').textContent.includes('Нет задач для передачи.'));
   ck(state.contacts['pilot-000001'].owner==='101','r75 transfer from absent employee');
   await p.getByRole('button',{name:'Возобновить работу',exact:true}).click();
   await p.getByRole('button',{name:'Временно приостановить',exact:true}).waitFor({state:'visible'});
   ck(!state.staffAvailability['202'].paused&&state.contacts['pilot-000001'].owner==='101','r75 resume does not return transferred clients');
   // CONTACT: real DOM editing on the assigned card, duplicate rejection and save.
   await p.locator('#nav-clients').click();
   await p.locator('#client-list button').filter({hasText:'Анна Тестовая'}).click();
   if(!await p.locator('#contact-edit').isVisible())await p.locator('#card-settings summary').first().click();await p.locator('#contact-edit').waitFor({state:'visible'});
   const quickRows=journal.filter(r=>r[4]==='contact_edit').length;
   await p.locator('#contact-quick-tg').click();await p.locator('#contact-quick-username').fill('Fixture_Quick');await p.locator('#contact-quick-save').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Карточка сохранена'&&document.getElementById('contact-quick-editor').hidden);
   ck(state.contacts['pilot-000001'].contactAddresses.tg==='@fixture_quick'&&state.contacts['pilot-000001'].permissionEvidence.evidence.channels.join()==='wa','quick TG keeps existing WA evidence');
   await p.locator('#contact-quick-max').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Карточка сохранена'&&document.getElementById('contact-quick-max').hidden);
   ck(state.contacts['pilot-000001'].contactAddresses.max===state.contacts['pilot-000001'].phone&&journal.filter(r=>r[4]==='contact_edit').length===quickRows+2,'quick MAX persists existing phone exactly once');
   ck(state.contacts['pilot-000001'].permissionEvidence.evidence.channels.join()==='wa'&&await p.locator('#pick-tg').isDisabled()&&await p.locator('#pick-max').isDisabled(),'no permission gained by quick additions');
   await p.locator('#contact-edit').click();
   await p.locator('#contact-field-wa').fill('+12025550102');
   ck(await p.locator('#card-back').isDisabled()&&await p.locator('#nav-home').isDisabled()&&await p.locator('#nav-clients').isDisabled(),'contact draft blocks leaving card');
   await p.locator('#contact-save').click();
   await p.waitForFunction(()=>document.getElementById('status').textContent.includes('уже есть у другого клиента'));
   ck(await p.locator('#contact-field-wa').inputValue()==='+12025550102','duplicate retains input');
   await p.locator('#contact-field-wa').fill('+12025550109');
   await p.locator('#contact-field-tg').fill('@fixture_person');
   await p.locator('#contact-field-max').fill('https://max.ru/u/fixture_person');
   const editsBefore=journal.filter(r=>r[4]==='contact_edit').length;
   await p.locator('#contact-save').click();
   await p.waitForFunction(()=>document.getElementById('status').textContent==='Карточка сохранена');
   ck(journal.filter(r=>r[4]==='contact_edit').length===editsBefore+1,'profile one journal row');
   ck(state.contacts['pilot-000001'].contactAddresses.wa==='+12025550109'&&state.contacts['pilot-000001'].permissionEvidence.evidence===null,'profile address updates and revokes old evidence');
   ck(await p.locator('#pick-wa').isDisabled(),'new address not authorized by old evidence');
   ck(await p.locator('#card-contact-actions').isVisible()&&await p.locator('#pick-tg').isVisible()&&await p.locator('#pick-max').isVisible()&&await p.locator('#pick-call').isVisible(),'unverified profile shows all channel buttons');
   ck((await p.locator('#contact-mode').textContent()).includes('подтвердите основание')&&await p.locator('#pick-call').isDisabled(),'unverified profile explains disabled transitions in settings');
   ck((await p.locator('#contact-profile-summary').textContent()).includes('@fixture_person'),'saved channels visible');
   await p.locator('#contact-edit').click();
   await p.locator('#contact-field-fullName').fill('Не сохранять');
   await p.locator('#contact-cancel').click();
   ck(await p.locator('#name').textContent()==='Анна Тестовая','cancel does not change profile');
   const backReads=calls.filter(x=>x.actor==='101'&&x.action==='catalog').length,backRows=journal.length;
   ck(await p.locator('header #card-back').isVisible(),'UI4 back in top-left header');await p.locator('#card-back').click();
   await p.locator('#client-list button').filter({hasText:'Анна Тестовая'}).waitFor({state:'visible'});
   ck(calls.filter(x=>x.actor==='101'&&x.action==='catalog').length===backReads+1&&journal.length===backRows,'profile back reloads invalidated catalog exactly once without mutation');
   await p.locator('#client-list button').filter({hasText:'Анна Тестовая'}).click();
   if(!await p.locator('#contact-edit').isVisible())await p.locator('#card-settings summary').first().click();await p.locator('#contact-edit').waitFor({state:'visible'});
   ck((await p.locator('#contact-profile-summary').textContent()).includes('@fixture_person'),'reopened card has saved profile');
   ck(!errors.length,'r75 browser JS errors: '+errors.join(';'));
   await employee.ctx.close();await admin.ctx.close();
   // Isolate a fresh synthetic first-contact workflow, independent of evidence/transfer fixtures above.
   Object.assign(state,api75.init({...settings,mode:'PILOT'},seed,scripts));journal.length=0;calls.length=0;
   const fresh=await connect('202',true),u=fresh.page;
   await u.locator('#start').click();await u.locator('#card').waitFor({state:'visible'});
   ck(await u.locator('#pick-wa').isVisible()&&await u.locator('#pick-tg').isVisible()&&await u.locator('#pick-max').isVisible()&&await u.locator('#pick-call').isVisible()&&await u.locator('#card-channels button').count()===4&&await u.locator('#wa-compose').count()===0,'UAT four visible channel tiles, no duplicate button');
   ck(await u.locator('#script-box').isVisible()&&(await u.locator('#help-text').inputValue()).trim().length>0&&(await u.locator('#message-title').textContent())==='Черновик сообщения','UAT production unknown displays script draft');
   const prepRows=journal.length;
   ck(!await u.locator('#pick-max').isDisabled()&&!await u.locator('#pick-call').isDisabled(),'r758 both existing phone preparation tiles enabled');
   await u.locator('#pick-max').click();
   await u.waitForFunction(()=>window.opened.includes('https://web.max.ru/'));
   ck(await u.evaluate(()=>window.copied.length===1&&/^\+[1-9]\d{7,14}$/.test(window.copied[0])&&window.opened[0]==='https://web.max.ru/')&&journal.length===prepRows&&calls.at(-1).action==='contact_lookup','r758 MAX copies phone and opens fixed URL without journal write');
   await u.evaluate(()=>{window.copied.length=0;window.opened.length=0;});
   await u.locator('#pick-call').click();
   await u.waitForFunction(()=>window.copied.length===1&&document.getElementById('status').textContent.includes('Номер'));
   ck(await u.evaluate(()=>/^\+[1-9]\d{7,14}$/.test(window.copied[0]))&&journal.length===prepRows&&calls.at(-1).action==='contact_lookup','r758 call copies phone and does not record contact; native dialer untested');
   await u.evaluate(()=>{window.copied.length=0;window.opened.length=0;});
   const draft=await u.locator('#help-text').inputValue();await u.locator('#help-text').fill(draft+' Проверка');await u.locator('#copy-script').click();await u.waitForFunction(()=>window.copied.length===1);ck(await u.evaluate(()=>window.copied[0]===document.getElementById('help-text').value),'UAT explicit draft copy');await u.evaluate(()=>{window.copied.length=0;});
   const lookupBefore=journal.length;await u.locator('#pick-wa').click();await u.waitForFunction(()=>window.opened.length===1);ck(await u.evaluate(()=>window.opened[0].startsWith('https://wa.me/')&&new URL(window.opened[0]).searchParams.get('text')===document.getElementById('help-text').value&&window.copied.length===1&&window.copied[0]===document.getElementById('help-text').value)&&journal.length===lookupBefore&&calls.at(-1).action==='contact_lookup','UAT draft copied and prefilled on explicit click without journal write');
   ck(await u.locator('#quick-sent').isVisible()&&(await u.locator('#selected-channel').textContent())===''&&journal.length===lookupBefore,'UAT lookup prepares optional actual result but does not choose channel or write');await u.evaluate(()=>{window.opened.length=0;});
   ck(!await u.locator('#contact-edit').isVisible()&&!await u.locator('#policy-purpose').isVisible()&&await u.locator('#pick-wa').isVisible()&&!await u.locator('#contact-mode').isVisible(),'UAT compact default card');
   ck(!await u.locator('#prep-basis').isVisible()&&await u.locator('#prep-skip').isVisible(),'UAT no required questionnaire in daily card');
   await u.locator('#card-settings summary').first().click();await u.locator('#prep-basis').click();
   ck(!await u.locator('#contact-edit').isDisabled()&&!await u.locator('#contact-cancel-policy').isVisible()&&(await u.locator('#outcome').textContent())==='Другой результат','opening permission section is not a draft');
   await u.locator('#policy-basis').selectOption('request');
   ck(await u.locator('#policy-save').isDisabled()&&(await u.locator('#policy-form-hint').textContent()).includes('цель'),'UAT incomplete grant explained');
   ck(await u.locator('#contact-edit').isDisabled()&&await u.locator('#contact-cancel-policy').isVisible(),'UAT edit conflict explained');
   await u.locator('#contact-cancel-policy').click();
   ck(!await u.locator('#contact-edit').isDisabled(),'UAT cancel restores editing');
   await u.locator('#contact-edit').click();await u.locator('#contact-cancel').click();
   await u.locator('#prep-basis').click();await u.locator('#policy-basis').selectOption('request');
   await u.locator('#policy-purpose').fill('Ответ на запрос клиента');
   await u.locator('#policy-evidence').fill('Синтетический запрос 123');
   const grants=journal.length;
   await u.locator('#policy-save').click();await u.waitForFunction(()=>document.getElementById('status').textContent.includes('Основание подтверждено'));
   ck(!await u.locator('#contact-edit').isVisible()&&await u.locator('#pick-wa').isVisible(),'UAT grant returns to compact work screen');
   ck(journal.length===grants+1&&!await u.locator('#pick-wa').isDisabled()&&await u.locator('#pick-tg').isDisabled(),'UAT one genuine fixture grant and scoped channel');
   ck((await u.locator('#help-text').inputValue()).trim().length>0&&(await u.locator('#message-title').textContent())==='Сообщение'&&!(await u.locator('#help-text').inputValue()).endsWith(' Проверка'),'UAT authorized script replaces unapproved edited draft');
   await u.locator('#pick-wa').click();await u.waitForFunction(()=>window.opened.length===1||document.getElementById('pick-wa').textContent.includes('· открыть'));
   if(await u.evaluate(()=>window.opened.length===0))await u.locator('#pick-wa').click();
   await u.waitForFunction(()=>window.opened.length===1);
   ck(await u.evaluate(()=>new URL(window.opened[0]).searchParams.get('text')===document.getElementById('help-text').value),'UAT exact prefilled message no send');
   const beforeSent=journal.length;await u.locator('#quick-sent').click();await u.waitForFunction(()=>!document.getElementById('operation-progress').hidden||document.getElementById('status').textContent.length>0);await u.waitForFunction(()=>document.documentElement.dataset.busy==='no');ck(journal.length===beforeSent+1&&calls.at(-1).action==='sent','UAT explicit one tap sent result persists');
   await fresh.ctx.close();
   Object.assign(state,api75.init({...settings,mode:'PILOT'},seed,scripts));journal.length=0;calls.length=0;
   const lookupWork=await connect('202',true),lw=lookupWork.page;await lw.locator('#start').click();await lw.locator('#card').waitFor({state:'visible'});
   const beforeLookupResult=journal.length;await lw.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('clipboard denied')};});await lw.locator('#pick-wa').click();await lw.waitForFunction(()=>window.opened.length===1);ck(journal.length===beforeLookupResult&&await lw.evaluate(()=>new URL(window.opened[0]).searchParams.get('text')===document.getElementById('help-text').value),'clipboard denied still prefill, no write');
   const initialName=await lw.locator('#name').textContent();await lw.locator('#quick-sent').click();await lw.waitForFunction(()=>document.documentElement.dataset.busy==='no');ck(journal.length===beforeLookupResult+1&&calls.at(-1).action==='sent'&&(await lw.locator('#name').textContent())!==initialName,'lookup actual result one tap and next client');
   ck(!await lw.locator('#quick-outcomes').isVisible(),'lookup context never leaks to next card');await lookupWork.ctx.close();
   const freshAdmin=await connect('101'),v=freshAdmin.page;
   await v.locator('#nav-admin').click();ck(!await v.locator('#admin-value').isVisible()&&!await v.locator('#font').isVisible()&&await v.locator('#campaign-settings summary').isVisible(),'UI3 settings compact by default');ck(await v.locator('#admin-import-jump').isVisible()&&await v.locator('header #card-back').isVisible(),'UI4 scripts and back immediately accessible');await v.locator('#admin-import-jump').click();ck(await v.locator('#admin-import').isVisible(),'UI4 direct scripts opens import editor');
   const importBefore=journal.length;await v.locator('#admin-import').setInputFiles({name:'first.txt',mimeType:'text/plain',buffer:Buffer.from('Привет, {name}!\n---\nДобрый день, {name}!')});
   await v.waitForFunction(()=>document.getElementById('admin-value').value.includes('Добрый день'));
   ck(journal.length===importBefore&&!await v.locator('#admin-save').isDisabled()&&await v.locator('header #card-back').isDisabled(),'UAT import creates draft only, back protects draft');
   await v.locator('#admin-save').click();await v.waitForFunction(()=>document.getElementById('status').textContent.includes('Настройки сохранены'));
   ck(journal.length===importBefore+1,'UAT template import persists exactly once');await v.locator('header #card-back').click();ck(await v.locator('#home').isVisible()&&!await v.locator('header #card-back').isVisible()&&journal.length===importBefore+1,'UI4 back to home without writes');
   ck(!errors.length,'UAT browser errors: '+errors.join(';'));await freshAdmin.ctx.close();
  }
  // Actual DEMO campaign allocation and matrix-backed editor on the existing card.
  {
   const state=api.init(settings,contacts,scripts),row=api.scriptDraft(state).row;
   row[2]='Матрица, {name}!\n---\nВариант, {name}!';row[5]='Предложение, {name}!';row[7]='purchase';row[6]='Спасибо за приобретение';
   const snapshot=api.scriptPublish(row,0,1);
   api.scriptRegistry(state,{type:'script_registry_v1',action:'publish',base:0,id:snapshot.id,revision:1,snapshot});
   const ctx=await browser.newContext({viewport:{width:390,height:800},reducedMotion:'reduce'}),page=await ctx.newPage(),errors=[],calls=[];
   page.on('pageerror',e=>errors.push(String(e)));
   await page.route('**/*',async route=>{
    const url=route.request().url();
    if(url.startsWith(origin+'/'))return route.continue();
    if(url==='https://telegram.org/js/telegram-web-app.js')return route.fulfill({contentType:'application/javascript',body:"window.Telegram={WebApp:{initData:'synthetic',ready(){},expand(){},enableClosingConfirmation(){},disableClosingConfirmation(){}}};"});
    if(url.startsWith('https://script.google.com/macros/s/')&&route.request().method()==='POST'){
     const input=route.request().postDataJSON();calls.push(input.action);assert.ok(['home','next','plan','resume','open','script_fact','script_fact_undo','sent'].includes(input.action),'unexpected campaign mutation');
     const q=api.parse(JSON.stringify(input)),result=api.web({state},'101',q,now,staff,admins,'b'.repeat(64),true,true);delete result.row;
     return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({protocol,release:'1.2.0-r7',build:'1.2.0-r7.5.10',requestId:input.requestId,...result})});
    }
    return route.abort();
   });
   await page.goto(origin+'/index.html');await page.locator('#start').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('start').disabled);
   await page.locator('#start').click();await page.locator('#card').waitFor({state:'visible'});
   ck((await page.locator('#help-text').inputValue()).startsWith('Матрица,'),'campaign default text rendered from actual API');
   ck(await page.locator('#script-box').isVisible()&&await page.locator('#help-box').isVisible(),'campaign uses existing editor');
   await page.locator('#help-box summary').click();const before=calls.length;
   await page.locator('#help-goal').selectOption('first');await page.locator('#help-variant').selectOption('1');
   ck((await page.locator('#help-text').inputValue()).startsWith('Вариант,'),'campaign variant selection');
   await page.locator('#help-goal').selectOption('__manual');ck(await page.locator('#help-text').inputValue()==='','manual blank not legacy text');
   await page.locator('#help-text').fill('Свой ответ');ck(await page.locator('#help-text').inputValue()==='Свой ответ'&&calls.length===before,'manual typing no journal request');
   ck(await page.locator('#script-facts-box').isVisible()&&!await page.locator('#script-fact-purchase').isVisible(),'lifecycle actions collapsed by default');await page.locator('#script-facts-box summary').click();
   await page.locator('#script-fact-purchase').click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Факт сохранён'));
   ck((await page.locator('#help-text').inputValue())==='Спасибо за приобретение'&&calls.at(-1)==='script_fact','purchase result updates actual post-result text');
   ck(await page.locator('#script-fact-purchase').isHidden()&&await page.locator('#script-fact-undo').isVisible(),'duplicate hidden and correction accessible');
   await page.locator('#script-fact-undo').click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Факт отменён'));
   ck((await page.locator('#help-text').inputValue()).startsWith('Матрица,')&&calls.at(-1)==='script_fact_undo','undo returns original campaign stage');
   await page.locator('#help-box > summary').click();await page.locator('#help-goal').selectOption('first');await page.locator('#help-variant').selectOption('1');
   const sentBefore=calls.length;
   await page.locator('#pick-tg').click();
   await page.locator('#help-text').fill('Edited fixture');
   await page.locator('#pick-tg').click();
   ck(calls.length===sentBefore,'selection and editing never write a send');
   await page.locator('#quick-sent').click();ck(calls.length===sentBefore,'quick outcome is not yet confirmation');
   await page.locator('#save').click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Отправка отмечена'));
   const attributed=Object.values(state.interactions).find(r=>r.scriptUse);
   ck(attributed?.scriptUse.kind==='edited'&&attributed.scriptUse.role==='first'&&attributed.scriptUse.variant===1&&attributed.channel==='tg','confirmed send persists chosen edited variant via actual server');
   ck(!JSON.stringify(attributed).includes('Edited fixture')&&calls.filter(x=>x==='sent').length===1,'one confirmation no message body');
   ck(!errors.length,'campaign browser errors: '+errors.join(';'));await ctx.close();
  }
  // Admin UI: same real adapter for DEMO and opt-in PILOT; no real Google writes.
  for(const mode of ['DEMO','PILOT']){
   const matrixSettings={...settings,mode},matrixContacts=mode==='DEMO'?contacts:Array.from({length:6},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест Имя '+(i+1),'1202555010'+i,'new','',0,'','Имя','unknown','unknown']);
   const init=()=>api.init(matrixSettings,matrixContacts,scripts);
   let state=init(),journal=[],data=[api.scriptHeaders.slice(),api.scriptDraft(state).row],calls=[],errors=[];
   const cfg={mode,sheetId:'synthetic-book',staff,admins},props={getProperty:k=>({CRM_SCRIPT_MATRIX_WEB_ENABLED:'yes',CRM_SCRIPT_MATRIX_WEB_TARGET_ID:'synthetic-book',...(mode==='DEMO'?{CRM_SCRIPT_PUBLICATION_REHEARSAL:'yes',CRM_WORK_MAINTENANCE:'yes'}:{CRM_PILOT_ENABLED:'yes',CRM_SCRIPT_MATRIX_PILOT_ENABLED:'yes'})}[k]||null)};
   const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex'),reload=()=>({state:api.replay(init(),journal)});
   const sheet={getSheetId:()=>123,appendRow:r=>data.push(JSON.parse(JSON.stringify(r))),getLastRow:()=>data.length,getLastColumn:()=>14,getRange:()=>({getValues:()=>JSON.parse(JSON.stringify(data)),getFormulas:()=>data.map(r=>r.map(()=>''))})},book={getId:()=>cfg.sheetId,getSheetByName:()=>sheet};
   const ctx=await browser.newContext({viewport:{width:390,height:800},reducedMotion:'reduce'}),page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
   await page.route('**/*',async route=>{
    const url=route.request().url();
    if(url.startsWith(origin+'/'))return route.continue();
    if(url==='https://telegram.org/js/telegram-web-app.js')return route.fulfill({contentType:'application/javascript',body:"window.Telegram={WebApp:{initData:'synthetic',ready(){},expand(){},enableClosingConfirmation(){},disableClosingConfirmation(){}}};"});
    if(url.startsWith('https://script.google.com/macros/s/')&&route.request().method()==='POST'){
     const input=route.request().postDataJSON(),q=api.parse(JSON.stringify(input));calls.push(input.action);
     let result;
     if(input.action.startsWith('script_matrix_')){result=api.scriptMatrixWeb({state,history:{getLastRow:()=>journal.length+1,appendRow:r=>journal.push(JSON.parse(JSON.stringify(r)))}},cfg,props,'101',q,now,hash,()=>book,()=>{},reload);state=reload().state;}
     else {assert.ok(['home','next','plan','open'].includes(input.action));result=api.web({state},'101',q,now,staff,admins,hash(q.command),true,true,true,true,mode==='PILOT');if(result.row){journal.push(result.row);state=reload().state;delete result.row;}result.snapshot.capabilities.scriptMatrixAdmin=1;}
     return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({protocol,release:'1.2.0-r7',build:'1.2.0-r7.5.10',requestId:input.requestId,...result})});
    }
    return route.abort();
   });
   await page.goto(origin+'/index.html');await page.waitForFunction(()=>!document.getElementById('nav-admin').disabled);
   if(mode==='PILOT'){
    ck(await page.locator('#home-campaign-change').isVisible()&&(await page.locator('#home-campaign-name').textContent()).includes('Кампания не выбрана'),'home shows honest campaign state and shortcut');
    await page.locator('#home-campaign-change').click();
    await page.locator('#script-matrix-list').getByRole('button',{name:'Проверить и опубликовать'}).waitFor();
    ck(await page.locator('#script-matrix-box').isVisible()&&!await page.locator('#admin-import-jump').isVisible()&&calls.at(-1)==='script_matrix_view','one click opens and loads primary campaign manager');
   }else{
    await page.locator('#nav-admin').click();
    ck(await page.locator('#script-matrix-box').isVisible()&&await page.locator('#admin-import-jump').isVisible(),'DEMO legacy editor preserved');
    await page.locator('#script-matrix-box > summary').click();await page.locator('#script-matrix-load').click();await page.locator('#script-matrix-list').getByRole('button',{name:'Проверить и опубликовать'}).waitFor();
   }
   ck((await page.locator('#script-matrix-open').getAttribute('href')).endsWith('#gid=123')&&journal.length===0,'direct sheet and read-only list');
   await page.locator('#script-matrix-list').getByRole('button',{name:'Проверить и опубликовать'}).click();await page.locator('#script-matrix-preview').getByRole('button',{name:'Подтвердить публикацию'}).waitFor();
   ck((await page.locator('#script-matrix-preview').textContent()).includes('first {name}')&&journal.length===0,'full text preview no write');
   data[1][2]='updated {name}';await page.locator('#script-matrix-preview').getByRole('button',{name:'Подтвердить публикацию'}).click();await page.waitForFunction(()=>document.getElementById('status').className==='bad');
   ck(journal.length===0&&await page.locator('#script-matrix-preview').getByRole('button',{name:'Подтвердить публикацию'}).count()===0,'conflict clears old approval');
   await page.locator('#script-matrix-list').getByRole('button',{name:'Проверить и опубликовать'}).click();await page.locator('#script-matrix-preview').getByRole('button',{name:'Подтвердить публикацию'}).click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Кампания опубликована'));
   ck(journal.length===1&&(await page.locator('#script-matrix-list').textContent()).includes(mode==='PILOT'?'Активна':'Активна · версия 1'),'explicit publish and status');
   await page.locator('#script-matrix-list').getByRole('button',{name:'Остановить кампанию'}).click();await page.locator('#script-matrix-preview').getByRole('button',{name:'Подтвердить остановку'}).click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Кампания остановлена'));
   ck(journal.length===2&&(await page.locator('#script-matrix-list').textContent()).includes(mode==='PILOT'?'Готова к работе':'Неактивна'),'explicit archive');
   await page.locator('#script-matrix-create-box summary').click();await page.locator('#script-matrix-name').fill('Новая кампания');await page.locator('#script-matrix-goal').fill('Отзывы');await page.locator('#script-matrix-create').click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Черновик создан'));
   ck(data.length===3&&data[2][0]==='Новая кампания'&&data[2][2]===''&&journal.length===2&&(await page.locator('#script-matrix-list').textContent()).includes('Новая кампания'),'create draft in same sheet without publish');
   if(mode==='PILOT'){
    data[1][2]='Рабочий текст {name}';
    await page.locator('#script-matrix-load').click();await page.locator('#script-matrix-list').getByRole('button',{name:'Проверить и опубликовать'}).waitFor();
    await page.locator('#script-matrix-list').getByRole('button',{name:'Проверить и опубликовать'}).click();await page.locator('#script-matrix-preview').getByRole('button',{name:'Подтвердить публикацию'}).click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Кампания опубликована'));
    await page.locator('#nav-home').click();await page.locator('#start').click();await page.locator('#card').waitFor({state:'visible'});
    ck(await page.locator('#help-text').inputValue()==='Рабочий текст Имя'&&(await page.locator('#message-title').textContent())==='Черновик сообщения','PILOT published Sheets text in real card without implied consent');
    ck(await page.locator('#help-box').isVisible(),'PILOT existing editor available');
    ck(!Object.values(state.contacts).some(c=>c.workGrant),'publication did not grant outreach');
    // Simulate another authorized administrator changing the campaign while
    // this employee's same card is open. No external service is contacted.
    ck((await page.locator('#script-version').textContent()).includes(data[1][0]),'card displays actual published campaign name');
    await page.locator('#help-text').fill('Мой несохранённый текст');
    data[2][2]='Фестиваль {name}';
    const bid=data[2][11],external=(action,fields,id)=>{
      const q=api.parse(JSON.stringify({protocol,initData:'synthetic',requestId:id.repeat(32),action,...fields}));
      const result=api.scriptMatrixWeb({state,history:{getLastRow:()=>journal.length+1,appendRow:r=>journal.push(JSON.parse(JSON.stringify(r)))}},cfg,props,'101',q,now,hash,()=>book,()=>{},reload);state=reload().state;return result;
    };
    const f={campaignId:bid,operation:'publish'},bp=external('script_matrix_preview',f,'d').scriptPreview;
    ck(bp.requiresReview===true&&external('script_matrix_apply',{...f,approval:bp.digest},'e').publication.confirmed,'other admin explicitly publishes new campaign');
    await page.locator('#copy-script').click();await page.locator('#help-review').waitFor({state:'visible'});
    ck(await page.locator('#help-previous').inputValue()==='Мой несохранённый текст'&&await page.locator('#help-text').inputValue()==='Фестиваль Имя'&&await page.locator('#copy-script').isDisabled(),'fresh read preserves previous manual text and blocks stale copy');
    ck(await page.locator('#pick-wa').isDisabled()&&await page.locator('#help-keep-old').isVisible(),'manual review blocks handoff and offers explicit choice');
    await page.locator('#help-use-new').click();
    ck(await page.locator('#help-review').isHidden()&&await page.locator('#help-text').inputValue()==='Фестиваль Имя','explicit new text selection resumes work');
    await page.locator('#nav-home').click();await page.locator('#home-campaign-change').click();
    const ready=page.locator('#script-matrix-list').getByRole('button',{name:'Сделать активной'});await ready.waitFor();
    const journalBefore=journal.length,callsBefore=calls.length;
    await ready.click();await page.waitForFunction(name=>document.getElementById('script-matrix-state').textContent.includes('Активная: '+name),data[1][0]);
    ck(journal.length===journalBefore+1&&calls.slice(callsBefore).join(',')==='script_matrix_preview,script_matrix_apply','ready campaign switches on one selection with exact preview and commit');
    await page.locator('#script-matrix-list').getByRole('button',{name:'Сделать активной'}).waitFor();
    data[2][2]='Непроверенный текст {name}';const beforeDrift=journal.length;
    await page.locator('#script-matrix-list').getByRole('button',{name:'Сделать активной'}).click();
    await page.locator('#script-matrix-preview').getByRole('button',{name:'Подтвердить публикацию'}).waitFor();
    ck(journal.length===beforeDrift&&(await page.locator('#script-matrix-preview').textContent()).includes('Непроверенный текст'),'sheet drift requires explicit approval, no automatic switch');
    await page.locator('#script-matrix-preview').getByRole('button',{name:'Отмена / обновить'}).click();
    await page.locator('#script-matrix-list').getByRole('button',{name:'Проверить и опубликовать'}).waitFor();
    ck(journal.length===beforeDrift&&!Object.values(state.contacts).some(c=>c.workGrant),'cancel and repeated switches preserve permissions');
   }
   ck(!errors.length,'matrix UI errors '+errors.join(';'));await ctx.close();
  }
  console.log(JSON.stringify({browser:'Chromium',passed:n}));
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
