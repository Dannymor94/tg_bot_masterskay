// CFG-03/04/07 server integration with real planner, immutable historical tags.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const api=new Function(src+'\nreturn {init:initial_,seed:dynConfigSeed_,tables:dynConfigTables_,draft:dynDraft_,applyConfig:dynJournalApply_,parse:webParse_,web:webPlan_,apply:apply_,taxonomy:analyticsTaxonomy_,history:cardHistory_};')();
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++;};
 const settings={mode:'DEMO',storage:'event_log_v1',daily_goal:'3',follow_days:'3',campaign:'Test',goal:'Feedback'},contacts=Array.from({length:6},(_,i)=>['demo-'+String(i+1).padStart(2,'0'),'Демо '+(i+1),'','new','',0,'']),scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}']);
 const init=()=>api.init(settings,contacts,scripts),s=init(),staff=['101'],admins=['101'],now='2026-12-10T08:00:00.000Z',rows=[];
 const seed=api.seed(),table=api.tables(seed);
 const config=api.draft([...table.dictionaries,['need.pilates','direction','Пилатес',5,true],['reason.parking','reason','Парковка',5,true]],table.menu,seed);
 function applyConfig(state,c){const key='d:'+c.version,payload={ops:[{type:'dynamic_config_v1',config:c}]};api.applyConfig(state,key,'owner:config',payload);state.seen.add(key);}
 let seq=0;const req=(action,fields={},id=(++seq).toString(16).padStart(32,'0'))=>api.parse(JSON.stringify({protocol:'crm-demo-v1',initData:'fixture',requestId:id,action,...fields}));
 const digest=q=>require('node:crypto').createHash('sha256').update(JSON.stringify(q.command)).digest('hex');
 const go=(q)=>{const r=api.web({state:s},'101',q,now,staff,admins,digest(q),true,true);if(r.row){rows.push(r.row);const p=JSON.parse(r.row[6]);s.seen.add(r.row[0]);s.webReceipts[r.row[0]]=p.receipt;}return r;};
 const first=go(req('next')).snapshot.card;
 const legacy=go(req('outcome',{contactId:first.id,rev:first.rev,channel:'tg',selected:['talked'],note:'',stay:false,needs:['yoga']}));
 ck(legacy.ok,'legacy record before config');const card=legacy.snapshot.card;
 applyConfig(s,config);const prior=rows.length;
 const base={contactId:card.id,rev:card.rev,channel:'tg',selected:['talked','objection'],note:'Test',stay:false};
 ck(go(req('outcome',{...base,needs:['yoga']})).code==='CONFIG_STALE','old client must not bypass accepted dictionary');
 ck(go(req('outcome',{...base,dictionaryVersion:1+2,needs:['pilates']})).code==='CONFIG_STALE','wrong version');
 ck(go(req('outcome',{...base,dictionaryVersion:2,needs:['unknown']})).code==='REQUEST','unknown option');
 ck(!req('outcome',{...base,dictionaryVersion:2,needs:['pilates','pilates']}),'duplicate option rejected');
 ck(rows.length===prior,'invalid options no append');
 const valid=req('outcome',{...base,dictionaryVersion:2,needs:['yoga','pilates'],reasons:['parking']});
 const equivalent=req('outcome',{...base,dictionaryVersion:2,needs:['pilates','yoga'],reasons:['parking']},valid.requestId);
 ck(digest(valid)===digest(equivalent),'stable canonical dynamic digest');
 const result=go(valid);ck(result.ok&&rows.length===prior+1,'dynamic outcome committed');
 const record=Object.values(s.interactions).find(r=>r.clientId===card.id&&r.taxonomyVersion===3);
 ck(record?.dictionaryVersion===2&&record.needs.join(',')==='pilates,yoga'&&record.reasons[0]==='parking','versioned facts saved');
 const projection=api.taxonomy(Object.values(s.interactions),s);
 ck(projection.needs.byCode.pilates.clients===1&&projection.needs.byCode.pilates.denominator===1&&projection.needs.byCode.yoga.denominator===2,'new option denominator excludes legacy unoffered population');
 const edited=api.tables(config);edited.dictionaries.find(r=>r[0]==='need.pilates')[2]='Пилатес и растяжка';edited.dictionaries.find(r=>r[0]==='need.pilates')[4]=false;
 const next=api.draft(edited.dictionaries,edited.menu,config);applyConfig(s,next);
 ck(go(valid).replayed&&rows.length===prior+1,'exact retry after configuration changed');
 ck(api.history(s,s.contacts[card.id],'101').rows.some(r=>r.needs.includes('Пилатес')),'historical label from accepted revision');
 const after=api.taxonomy(Object.values(s.interactions),s);
 ck(after.needs.byCode.pilates.clients===1&&!after.needs.byCode.pilates.active,'retired option remains in analytics');
 const active=result.snapshot.card;
 ck(go(req('outcome',{contactId:active.id,rev:active.rev,channel:'tg',selected:['talked'],note:'',stay:false,dictionaryVersion:3,needs:['pilates']})).code==='REQUEST','retired option cannot be recorded');
 const replay=init();for(const [i,row] of rows.entries()){if(i===prior)applyConfig(replay,config);JSON.parse(row[6]).ops.forEach(op=>api.apply(replay,op));}
 applyConfig(replay,next);
 ck(JSON.stringify(replay.interactions)===JSON.stringify(s.interactions),'legacy plus dynamic history replay');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
