// Pilot preparation and shared journal — synthetic fixture only.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,plan:plan_,apply:apply_,row:analyticsCheckRow_,source:pilotSource_};')();
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Original',goal:'Feedback'},contacts=Array.from({length:6},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест Имя '+(i+1),'12025550'+String(100+i),'new','',0,'','Имя','да','да']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101','202'],admins=['101'],now='2026-12-09T12:00:00Z';let seq=0,n=0;const journal=[];
 const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const denied=f=>{try{f();return false;}catch(_){return true;}};
 ck(s.mode==='PILOT'&&s.contacts['pilot-000001'].phone==='+12025550100','actual validated profile');
 ck(denied(()=>api.init({...settings,mode:'DEMO'},contacts,scripts)),'pilot not demo');
 ck(denied(()=>api.init(settings,[['demo-01','Демо Анна','','new','',0,'']],scripts)),'demo not pilot');
 ck(denied(()=>api.init(settings,[contacts[0],['pilot-000010',...contacts[0].slice(1)]],scripts)),'duplicate phone');
 ck(denied(()=>api.init(settings,[contacts[0].map((v,i)=>i===8?'нет':v)],scripts)),'authorization required');
 const h=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных'];
 const source=api.source([h,['Имя','Тест','','+12025550100','да','да'],['Имя','Тест','','+12025550100','нет','да'],['Имя','Другой','','+12025550101','да','да'],['Имя','=bad','','+12025550102','да','да']]);
 ck(source.summary.eligible===1&&source.summary.blockedNumbers===2&&source.eligible[0].phone==='12025550101','denied duplicate and invalid name excluded');
 const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',release:'1.2.0-r7',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,action,fields={},id)=>{const q=req(action,fields,id),r=api.web({state:s},a,q,now,staff,admins,JSON.stringify(q.command),true,true);if(r.row){journal.push(r.row);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 ck(go('101','home').snapshot.mode==='PILOT','mode snapshot');
 const c=go('101','next').snapshot.card;ck(c.phone==='+12025550100'&&c.canExclude,'owner real profile');
 ck(!go('202','open',{contactId:c.id,rev:c.rev}).ok,'foreign read denied');
 ck(!go('202','optout',{contactId:c.id,rev:c.rev}).ok,'foreign exclusion denied');
 const id='e'.repeat(32),out=go('101','optout',{contactId:c.id,rev:c.rev},id);
 ck(out.ok&&s.contacts[c.id].status==='optout'&&!out.snapshot.undoKey,'irreversible optout');
 ck(go('101','optout',{contactId:c.id,rev:c.rev},id).replayed,'optout retry');
 ck(!go('101','open',{contactId:c.id,rev:s.contacts[c.id].rev}).ok,'excluded hidden');
 ck(!go('101','sent',{contactId:c.id,rev:s.contacts[c.id].rev,channel:'wa'}).ok,'excluded cannot send');
 const d=out.snapshot.card;const p=api.plan(s,{actor:'101',kind:'callback',input:'a:'+d.id+':'+d.rev+':sent',analyticsEnabled:true,creditEnabled:true},now,staff,admins);
 const row=['u:123',now,'tg:101',d.id,'sent',1,JSON.stringify({ops:p.ops}),'OK'];journal.push(row);
 ck(!go('101','sent',{contactId:d.id,rev:d.rev,channel:'wa'}).ok,'cross channel stale');
 const replay=init();for(const r of journal){const x=JSON.parse(r[6]);api.row(replay,x.ops,r[0],r[2],x.receipt);x.ops.forEach(o=>api.apply(replay,o));replay.seen.add(r[0]);if(x.receipt)replay.webReceipts[r[0]]=x.receipt;}
 ck(JSON.stringify(replay.contacts)===JSON.stringify(s.contacts)&&JSON.stringify(replay.interactions)===JSON.stringify(s.interactions),'mixed pilot journal replay');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;