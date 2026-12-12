const fs=require('node:fs'),path=require('node:path');
function run(src){
 const a=new Function(src+'\nreturn {init:initial_,replay:replayCRMJournal_,make:analyticsMake_,day:day_,capacity:journalCapacity_,workspace:dayWorkspace_};')();
 const settings={mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Fixture',goal:'Fixture goal'},scripts=['first','reply','follow','referral','clarify'].map(k=>[k,1,'Fixture {name}']);
 const seeds=Array.from({length:2583},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+(i+1),'1202555'+String(i+1).padStart(4,'0'),'new','',0,'','Тест','unknown','unknown']);
 const init=()=>a.init(settings,seeds,scripts),fixture=init(),journal=[],rev=new Map(),at='2026-12-11T09:00:00Z';let passed=0;
 const ck=(v,m)=>{if(!v)throw Error(m);passed++};
 const reject=(f,m)=>{let b=false;try{f()}catch{b=true}ck(b,m)};
 for(let i=0;i<10000;i++){
  const id=seeds[i%seeds.length][0],actor=i%seeds.length%2?'202':'101',r=rev.get(id)||0,key=actor+':'+id+':'+r,requestId=(i+1).toString(16).padStart(32,'0');
  rev.set(id,r+1);
  const c={id,phase:'first'},after={status:'ready',due:''},activity={id,actor,kind:'talked',day:a.day(at),at,version:1,actionKey:key,actualChannel:'call',analyticsIntent:{action:'multi',source:'miniapp',phase:'first',selected:['talked'],taxonomyVersion:2,reasons:[],needs:[]}};
  const record=a.make(fixture,{actor,kind:'web',web:{channel:'call'}},c,after,'multi',['talked'],[activity],at,key);
  const ops=[{type:'contact',id,patch:{rev:r+1,owner:actor,status:'ready',phase:'first',version:1,due:''}},{type:'activity',record:activity},{type:'interaction_v2',record}];
  journal.push(['m:'+actor+':'+requestId,at,'tg:'+actor,id,'outcome',1,JSON.stringify({ops,receipt:{actor,id:requestId,digest:'a'.repeat(64),action:'outcome'}}),'OK']);
 }
 const timings=[];
 for(const n of [100,1000,5000,10000]){
   const rows=journal.slice(0,n),base=init(),candidate=init();
   let t=Date.now();a.replay(base,rows,false);const baselineMs=Date.now()-t;
   t=Date.now();a.replay(candidate,rows,true);const indexedMs=Date.now()-t;
   const signature=s=>JSON.stringify([s.contacts,s.activities,s.interactions,[...s.seen],s.webReceipts]);
   ck(signature(base)===signature(candidate),'equivalent replay '+n);
   t=Date.now();const ws=a.workspace(candidate,'101',at);const workspaceMs=Date.now()-t;
   ck(candidate.seen.size===n&&Object.keys(candidate.interactions).length===n&&Array.isArray(ws.rows),'complete replay '+n);
   timings.push({events:n,baselineMs,indexedMs,workspaceMs});
 }
 const one=journal[0],x=JSON.parse(one[6]),record=x.ops[2].record,undoId='f'.repeat(32);
 const undo=['m:'+record.actor+':'+undoId,at,'tg:'+record.actor,record.clientId,'undo',1,JSON.stringify({ops:[{type:'undo_activity',actor:record.actor,key:record.actionKey,count:1},{type:'interaction_void_v1',actor:record.actor,key:record.actionKey,id:record.id,at}],receipt:{actor:record.actor,id:undoId,digest:'a'.repeat(64),action:'undo'}}),'OK'];
 const undone=a.replay(init(),[one,undo]);ck(undone.activities.length===0&&!!undone.interactionVoids[record.id],'index handles correction');
 reject(()=>a.replay(init(),[one,one]),'duplicate journal rejected');
 const malformed=one.slice();const bad=JSON.parse(malformed[6]);bad.ops[2].record.note='tampered';malformed[6]=JSON.stringify(bad);reject(()=>a.replay(init(),[malformed]),'invalid interaction evidence rejected');
 ck(!a.capacity(9000).warning&&a.capacity(9001).warning&&a.capacity(10001).full,'capacity thresholds unchanged');
 return {passed,timings,clients:seeds.length,scope:'in-memory synthetic CPU only; no GAS or Sheets latency'};
}
if(require.main===module)console.log(JSON.stringify(run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))));module.exports=run;
