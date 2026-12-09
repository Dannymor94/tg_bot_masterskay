// Real Chromium, local static files and synthetic core. No production network.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_};')();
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
      return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({protocol,release:'1.2.0-r7',requestId:input.requestId,...result})});
    }
    return route.abort();
   });
   await page.goto(origin+'/index.html');
   await page.locator('#nav-report').waitFor();
   await page.waitForFunction(()=>!document.getElementById('nav-report').disabled);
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
   await page.locator('#settings summary').click();
   for(const theme of ['light','dark']){
    await page.locator('#theme').selectOption(theme);
    for(let i=0;i<4;i++){
     await page.locator('#font').click();
     ck(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no document horizontal overflow');
     ck(await page.locator('#report-period').evaluate(e=>e.getBoundingClientRect().height>=44),'large report control');
    }
   }
   ck(!errors.length,'no JavaScript exceptions: '+errors.join(';'));
   await ctx.close();
  }
  console.log(JSON.stringify({browser:'Chromium',passed:n}));
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
