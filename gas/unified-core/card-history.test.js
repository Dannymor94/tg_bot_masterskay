// node gas/unified-core/card-history.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function('console',src+'\nreturn {init:initial_,plan:plan_,parse:webParse_,web:webPlan_};')({log:()=>{}});
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:12},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i===0?'Мария':i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T08:00:00.000Z';
 let seq=0;const req=(action,fields={})=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:(++seq).toString(16).padStart(32,'0'),action,...fields}));
 const go=(a,action,fields={})=>api.web({state:s},a,req(action,fields),now,staff,admins,'b'.repeat(64),true,true);
 let x=go('101','next'),c=x.snapshot.card,id=c.id;
 x=go('101','outcome',{contactId:id,rev:c.rev,selected:['talked','interest','feedback'],channel:'wa',note:'Synthetic note',stay:true});
 ck(x.ok&&x.snapshot.card.history.length===1,'grouped history');
 ck(x.snapshot.card.history[0].label.includes('Разговор состоялся')&&x.snapshot.card.history[0].channel==='WhatsApp'&&x.snapshot.card.history[0].confirmedContact,'explicit channel/facts');
 ck(x.snapshot.card.lastNote==='Synthetic note'&&x.snapshot.card.scriptVersion===1,'context note and version');
 x=go('101','undo',{undoKey:x.snapshot.undoKey});
 ck(x.ok&&x.snapshot.card.history[0].corrected&&!x.snapshot.card.lastNote,'corrected history and context');
 c=x.snapshot.card;
 for(let i=0;i<24;i++)s.activities.push({id,actor:'101',kind:'note',day:'2026-12-09',at:'2026-12-09T08:01:00Z',version:1,note:'legacy '+i});
 s.activities.push({id,actor:'202',kind:'note',day:'2026-12-09',at:now,version:1,note:'foreign note'});
 x=go('101','open',{contactId:id,rev:c.rev});ck(x.snapshot.card.history.length===20&&x.snapshot.card.historyPage.total===25,'bounded first page');
 ck(x.snapshot.card.history.every(h=>h.basis==='legacy'&&h.confirmedContact===null),'legacy not inferred');
 const before=JSON.stringify(s);x=go('101','history',{contactId:id,rev:c.rev,offset:20});
 ck(x.ok&&!x.row&&x.snapshot.card.history.length===5&&x.snapshot.card.historyPage.offset===20&&!x.snapshot.card.historyPage.hasNext,'remaining history');
 ck(JSON.stringify(s)===before,'history read only');
 ck(!JSON.stringify(x.snapshot.card).includes('foreign note'),'foreign historical actor note excluded');
 ck(!go('202','history',{contactId:id,rev:c.rev,offset:0}).ok&&!go('101','history',{contactId:id,rev:c.rev+1,offset:0}).ok,'owner and revision');
 ck(!req('history',{contactId:id,rev:c.rev,offset:1}),'invalid offset');
 const chat=(actor,input,kind='callback')=>api.plan(s,{actor,input,kind},now,staff,admins).response;
 chat('202','search');const foreign=chat('202',s.contacts[id].phone,'message');
 ck(!foreign.text.includes(s.contacts[id].fullName)&&foreign.text.includes(' · 0'),'chat foreign search');
 const direct=chat('202','o:'+id+':'+c.rev);ck(!direct.text.includes(s.contacts[id].fullName)&&!direct.text.includes('101'),'chat no owner ID');
 const free=Object.values(s.contacts).find(c=>!c.owner);const p=chat('202','o:'+free.id+':'+free.rev);
 ck(p.text.includes(free.fullName)&&!p.text.includes(free.phone)&&!(p.markup?.inline_keyboard||[]).flat().some(b=>b.copy_text),'free preview minimal');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;