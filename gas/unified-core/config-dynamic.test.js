// CONFIG-DYNAMIC: pure validation, no Sheets / Telegram / network.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {seed:dynConfigSeed_,tables:dynConfigTables_,draft:dynDraft_,project:dynConfigProjection_,read:dynReadDraft_,replay:dynReplay_,apply:dynJournalApply_,setup:dynSetupTables_,preview:dynPreview_,prepare:dynPrepareCommit_,commit:dynCommit_};')();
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
 const fake=(dictRows,menuRows,formula=false,extra=false)=>({getSheetByName:name=>{
  const rows=name==='Справочники'?dictRows:name==='Меню'?menuRows:null;if(!rows)return null;
  return {getLastRow:()=>rows.length,getLastColumn:()=>rows[0].length+(extra?1:0),getRange:()=>({getValues:()=>rows,getFormulas:()=>rows.map((r,i)=>r.map((_,j)=>formula&&i===1&&j===2?'=1+1':''))})};
 }});
 ck(api.read(fake(added,t.menu),seed).version===2,'bounded sheet read');
 ck(denied(()=>api.read(fake(added,t.menu,true),seed)),'reject actual formulas');
 ck(denied(()=>api.read(fake(added,t.menu,false,true),seed)),'reject extra columns');
 ck(denied(()=>api.read({getSheetByName:()=>null},seed)),'missing sheet rejected');
 ck(denied(()=>draft([...t.dictionaries,'broken'])),'malformed rows rejected');
 const state={};api.apply(state,'d:2','owner:config',{ops:[{type:'dynamic_config_v1',config:v2}]});
 ck(state.dynamicConfig.version===2&&state.dynamicConfig.dictionaries.some(x=>x.id==='need.pilates'),'journal accepted revision');
 api.apply(state,'d:3','owner:config',{ops:[{type:'dynamic_config_v1',config:v3}]});
 ck(state.dynamicConfig.version===3&&state.dynamicConfig.dictionaries.find(x=>x.id==='need.yoga').label==='Хатха-йога','journal replay renamed label');
 ck(state.dynamicVersions[1].dictionaries.find(x=>x.id==='need.yoga').label==='Йога'&&state.dynamicVersions[2].dictionaries.find(x=>x.id==='need.pilates').label==='Пилатес'&&state.dynamicVersions[2].dictionaries.find(x=>x.id==='need.yoga').label==='Йога','immutable history of revisions');
 ck(denied(()=>api.apply(state,'d:3','owner:config',{ops:[{type:'dynamic_config_v1',config:v3}]})),'duplicate revision rejected');
 ck(denied(()=>api.apply(state,'d:4','tg:101',{ops:[{type:'dynamic_config_v1',config:v4}]})),'non-owner provenance denied');
 ck(denied(()=>api.apply(state,'d:5','owner:config',{ops:[{type:'dynamic_config_v1',config:v4}]})),'key/version mismatch');
 ck(denied(()=>api.apply(state,'d:4','owner:config',{ops:[{type:'dynamic_config_v1',config:v4}],receipt:{}})),'cannot mix web receipt');
 ck(denied(()=>api.replay(v3,{...v4,extra:true})),'canonical snapshot only');
 ck(state.dynamicConfig.version===3,'invalid draft leaves accepted state intact');
 const sha=x=>require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('hex');
 const accepted={cfg:{version:1},seen:new Set()};
 const preview=api.preview(fake(added,t.menu),accepted,sha);
 ck(preview.changed&&preview.currentVersion===1&&preview.nextVersion===2&&preview.digest.length===64,'preview binds exact content');
 const loaded={state:accepted,history:{getLastRow:()=>10}};
 const prepared=api.prepare(fake(added,t.menu),loaded,preview.digest,'2026-12-10T08:00:00.000Z',sha);
 ck(prepared.changed&&prepared.row[0]==='d:2'&&prepared.row[2]==='owner:config'&&JSON.parse(prepared.row[6]).ops[0].config.version===2&&!accepted.dynamicConfig,'prepare no write or state mutation');
 const modified=added.map(r=>r[0]==='need.pilates'?[...r.slice(0,2),'Пилатес плюс',...r.slice(3)]:r);
 ck(denied(()=>api.prepare(fake(modified,t.menu),loaded,preview.digest,'2026-12-10T08:00:00.000Z',sha)),'changed draft rejected after preview');
 ck(denied(()=>api.prepare(fake(added,t.menu),{...loaded,history:{getLastRow:()=>10001}},preview.digest,'2026-12-10T08:00:00.000Z',sha)),'full journal blocks config');
 ck(!api.prepare(fake(t.dictionaries,t.menu),loaded,'','2026-12-10T08:00:00.000Z',sha).changed,'unchanged no event');
 // Sheet setup fixture: existing data is not overwritten; missing sheets get seed.
 const sheets=new Map();let writes=0,protection=0;
 const mockSheet=(initial=[])=>{let rows=initial.map(r=>r.slice());return {
   getLastRow:()=>rows.length,getLastColumn:()=>rows[0]?.length||0,setFrozenRows:()=>{},
   getRange:(row,col,h,w)=>typeof row==='string'?{protect:()=>({setDescription:()=>({setWarningOnly:v=>{if(v)protection++;}})})}:{
     getValues:()=>rows.map(r=>r.slice()),getFormulas:()=>rows.map(r=>r.map(()=>'')),
     setValues:values=>{writes++;if(row===1)rows=values.map(r=>r.slice());else for(let i=0;i<values.length;i++)rows[row+i-1][col-1]=values[i][0];},
     insertCheckboxes:()=>{}
   }
 };};
 const book={getSheetByName:name=>sheets.get(name)||null,insertSheet:name=>{const sh=mockSheet();sheets.set(name,sh);return sh;}};
 ck(api.setup(book,seed).length===2&&writes===4&&protection===2,'setup seeds only missing sheets');
 ck(api.setup(book,seed).length===0&&writes===4,'setup idempotent and preserves edits');
 const invalidBook={getSheetByName:name=>name==='Меню'?mockSheet([['bad']]):null,insertSheet:()=>{throw Error('must not create');}};
 ck(denied(()=>api.setup(invalidBook,seed)),'validate existing sheet before creation');
 const savedRows=[],journalState={cfg:{version:1},seen:new Set()};
 const transport={state:journalState,history:{getLastRow:()=>savedRows.length+1,appendRow:r=>savedRows.push(r)}};
 function reload(){const current={cfg:{version:1},seen:new Set()};for(const row of savedRows){api.apply(current,row[0],row[2],JSON.parse(row[6]));current.seen.add(row[0]);}return {...transport,state:current};}
 const ts='2026-12-10T08:00:00.000Z',book2=fake(added,t.menu),hash2=api.preview(book2,journalState,sha).digest;
 ck(denied(()=>api.commit(book2,transport,hash2,ts,sha,()=>{throw Error('uncertain flush')},reload))&&savedRows.length===1,'ambiguous flush retains committed event');
 const recovered=api.commit(book2,reload(),hash2,ts,sha,()=>{},reload);
 ck(!recovered.changed&&recovered.version===2&&savedRows.length===1,'retry after uncertain flush is no-op');
 const book3=fake(renamed.dictionaries,renamed.menu),before3=reload(),hash3=api.preview(book3,before3.state,sha).digest;
 ck(api.commit(book3,before3,hash3,ts,sha,()=>{},reload).version===3&&savedRows.length===2,'next config append readback');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
