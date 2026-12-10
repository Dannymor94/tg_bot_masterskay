// CONFIG-DYNAMIC: pure validation, no Sheets / Telegram / network.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {seed:dynConfigSeed_,tables:dynConfigTables_,draft:dynDraft_,project:dynConfigProjection_};')();
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const denied=fn=>{try{fn();return false;}catch(_){return true;}};
 const seed=api.seed(),t=api.tables(seed),draft=(d=t.dictionaries,m=t.menu,p=seed)=>api.draft(d,m,p);
 ck(draft().version===1,'same data keeps version');
 const added=[...t.dictionaries,['need.pilates','direction','Пилатес',5,true]];
 const v2=draft(added);ck(v2.version===2&&api.project(v2,false).dictionaries[0].id==='need.pilates','new option ordered');
 const renamed=api.tables(v2);renamed.dictionaries.find(r=>r[0]==='need.yoga')[2]='Хатха-йога';
 const v3=api.draft(renamed.dictionaries,renamed.menu,v2);ck(v3.version===3&&v2.dictionaries.find(x=>x.id==='need.yoga').label==='Йога','immutable prior label');
 const hidden=api.tables(v3);hidden.dictionaries.find(r=>r[0]==='need.pilates')[4]=false;
 const v4=api.draft(hidden.dictionaries,hidden.menu,v3);ck(!api.project(v4,false).dictionaries.some(x=>x.id==='need.pilates')&&v4.dictionaries.some(x=>x.id==='need.pilates'),'retire without deleting');
 ck(denied(()=>draft(t.dictionaries.filter(r=>r[0]!=='need.yoga'))),'cannot delete legacy');
 ck(denied(()=>api.draft(hidden.dictionaries.filter(r=>r[0]!=='need.pilates'),hidden.menu,v4)),'cannot delete custom historical ID');
 ck(denied(()=>draft([...added,added.at(-1)])),'duplicate ID');
 ck(denied(()=>draft([...added,['need.same','direction','пилатес',8,true]])),'duplicate active label');
 ck(denied(()=>draft([...t.dictionaries,['need.x','reason','Test',1,true]])),'wrong namespace');
 ck(denied(()=>draft([...t.dictionaries,['need.x','direction','=1+1',1,true]])),'formula-like label');
 ck(denied(()=>draft([...t.dictionaries,['need.x','direction','Test',0,true]])),'invalid order');
 ck(denied(()=>draft([...t.dictionaries,['need.x','direction','Test',2,'maybe']])),'invalid active');
 const changed=api.tables(seed);changed.dictionaries.find(r=>r[0]==='need.yoga')[1]='format';ck(denied(()=>draft(changed.dictionaries)),'stable group');
 ck(!api.project(seed,false).menu.some(x=>x.id==='web.admin'||x.id==='chat.admin')&&api.project(seed,true).menu.some(x=>x.id==='web.admin'),'roles not editable');
 const bad=api.tables(seed);bad.menu.find(r=>r[0]==='web.home')[3]=false;ck(denied(()=>draft(t.dictionaries,bad.menu)),'home required');
 ck(denied(()=>draft(t.dictionaries,[...t.menu,['chat.evil','Click',1,true]])),'no invented commands');
 ck(denied(()=>draft(t.dictionaries,t.menu.filter(r=>r[0]!=='chat.more'))),'fallback required');
 const menu=api.tables(seed);menu.menu.find(r=>r[0]==='web.clients')[1]='Клиентская база';menu.menu.find(r=>r[0]==='web.report')[3]=false;
 const vm=draft(menu.dictionaries,menu.menu);ck(api.project(vm,false).menu.some(x=>x.label==='Клиентская база')&&!api.project(vm,false).menu.some(x=>x.id==='web.report'),'editable label/visibility');
 ck(denied(()=>draft([['wrong'],...t.dictionaries.slice(1)])),'exact header');
 ck(denied(()=>draft([...t.dictionaries,['need.__proto__','direction','Test',1,true]])),'invalid unsafe ID');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
