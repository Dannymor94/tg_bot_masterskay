// R4: versioned reply helper library, not outbound messages or facts.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,parse:webParse_,web:webPlan_,apply:apply_,helpParse:helpParse_};')();
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'2',follow_days:'3',campaign:'Original',goal:'Feedback'},contacts=Array.from({length:8},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const s=api.init(settings,contacts,scripts),staff=['101','202'],admins=['101'],now='2026-12-09T12:00:00Z';let seq=0,n=0;
 const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const go=(a,action,fields={},id)=>{const q=req(action,fields,id),r=api.web({state:s},a,q,now,staff,admins,JSON.stringify(q.command),true,true);if(r.row){s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=JSON.parse(r.row[6]).receipt;}return r;};
 const card=go('202','next').snapshot.card;
 const before=JSON.stringify(s.interactions),id='e'.repeat(32),edit={version:1,field:'help_first',value:'Привет, {name}!\n\nКак дела?\n---\nДобрый день!'};
 ck(!card.help.groups.length,'initial no library');
 ck(go('202','admin_config',edit).code==='FORBIDDEN','staff cannot edit');
 ck(!req('admin_config',{...edit,field:'help_unknown'}),'unknown goal denied');
 ck(!req('admin_config',{...edit,value:'a\n---\na'}),'duplicate denied');
 ck(!req('admin_config',{...edit,value:'x'.repeat(401)}),'length denied');
 ck(!req('admin_config',{...edit,value:'a\n---\nb\n---\nc\n---\nd'}),'variant count');
 ck(!req('admin_config',{...edit,value:'a\u0000'}),'control rejected');
 ck(api.helpParse('\uFEFFone\r\n---\r\ntwo').join('|')==='one|two','BOM CRLF import');
 let r=go('101','admin_config',edit,id);
 ck(r.ok&&r.snapshot.admin.helpTemplates.first.length===2,'stored variants');
 ck(go('101','admin_config',edit,id).replayed&&s.cfg.version===2,'retry no version duplication');
 ck(go('101','admin_config',edit).code==='STALE','stale edit');
 let staffView=go('202','home').snapshot;
 ck(!staffView.admin&&staffView.card.help.goal==='first'&&staffView.card.help.groups[0].texts[0].includes('\n\nКак дела?')&&!staffView.card.help.groups[0].texts[0].includes('{name}'),'live helper with name and paragraphs');
 ck(staffView.card.scriptVersion===card.scriptVersion&&staffView.card.script===card.script&&JSON.stringify(s.interactions)===before,'no effect on assigned script or facts');
 r=go('101','admin_config',{version:2,field:'help_feedback',value:'Спасибо за ответ!'});
 ck(r.ok&&r.snapshot.admin.helpTemplates.first.length===2&&r.snapshot.admin.helpTemplates.feedback.length===1,'other goal retained');
 const scheduled=go('202','schedule',{contactId:card.id,rev:card.rev,dueDay:'2026-12-10',goal:'feedback'});
 ck(scheduled.ok,'scheduled');
 const c=s.contacts[card.id];c.phase='follow';staffView=go('202','open',{contactId:c.id,rev:c.rev}).snapshot;
 ck(staffView.card.help.goal==='feedback','goal suggestion from task');
 r=go('101','admin_config',{version:3,field:'help_first',value:''});ck(r.ok&&!r.snapshot.admin.helpTemplates.first&&r.snapshot.admin.helpTemplates.feedback.length===1,'clear one group');
 ck(!go('101','admin_config',{version:4,field:'help_first',value:''}).ok,'empty no-op');
 const t=api.init(settings,contacts,scripts),bad={...t.cfg,version:2,helpTemplates:{other:['x'.repeat(401)]}};let rejected=false;try{api.apply(t,{type:'config',config:bad});}catch(_){rejected=true;}ck(rejected,'invalid journal library rejected');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;