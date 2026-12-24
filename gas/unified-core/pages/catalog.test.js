// node gas/unified-core/pages/catalog.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'workspace.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
async function run(src,html){
 const m={exports:{}};new Function('module','AbortController','setTimeout','clearTimeout',src)(m,class{constructor(){this.signal={}}abort(){}},()=>1,()=>{});
 let n=0;const ck=(x,msg)=>{if(!x)throw Error(msg);n++};
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 function node(){return {textContent:'',value:'',dataset:{},hidden:false,disabled:false,children:[],attrs:{},className:'',handlers:{},addEventListener(k,f){this.handlers[k]=f},setAttribute(k,v){this.attrs[k]=v},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},focus(){this.focused=true},click(){if(!this.disabled)return this.handlers.click?.()},change(){return this.handlers.change?.()},input(){return this.handlers.input?.()}};}
 const nodes=Object.fromEntries(ids.map(k=>[k,node()])),doc={documentElement:node(),getElementById:k=>{if(!nodes[k])throw Error('missing '+k);return nodes[k]},createElement:()=>node()};
 const data={},storage={getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=v};
 const free={id:'demo-30',rev:0,name:'Демо Анна',stage:'Нужно написать',stageKey:'write',scope:'available',canTake:true,canOpen:false},own={id:'demo-01',rev:2,name:'Демо Мария',stage:'Есть интерес',stageKey:'interest',scope:'mine',canTake:false,canOpen:true};
 let calls=[],confirm=null,claimed=false,mode='ok',gen='2026-12-09:1',extended=false;
 const snap=card=>({mode:'DEMO',day:'2026-12-09',capabilities:{catalog:1,...(extended?{catalogMore:1,extraClients:1}:{})},extra:{available:15,aboveGoal:0},plan:[],planCreated:true,goal:'Test',due:0,card,progress:{count:extended?10:0,quota:10,basis:'confirmed'},report:{channels:{}}});
 const ownedCard={...own,phone:'+12025550100',canRecord:true,canSend:true,history:[],script:'Test'};
 const win={document:doc,localStorage:storage,scrollY:0,scrollTo(x,y){this.scrollY=y;},matchMedia:()=>({matches:false}),crypto:{getRandomValues:a=>a.fill(calls.length+1)},Telegram:{WebApp:{initData:'synthetic',ready(){},expand(){},showConfirm(text,fn){confirm=fn;}}},CRMDelight:{mount:()=>({show(){},selection(){},confirmed(){throw Error('no reward for take');}})},fetch:async(url,opt)=>{
   const q=JSON.parse(opt.body);calls.push(q);if(mode==='lost')throw Error('offline');
   let r={protocol:q.protocol,release:mode==='version'?'1.1':q.release,requestId:q.requestId,ok:true,snapshot:snap(null)};
   if(q.action==='catalog'){const rows=q.query==='missing'?[]:q.offset===20?[free]:[own,free];r.catalog={schema:1,query:q.query,scope:q.scope,stage:q.stage,offset:q.offset,pageSize:20,total:q.query==='missing'?0:21,hasPrevious:q.offset>0,hasNext:q.offset===0,counts:{write:20,interest:1},rows};}
   if(q.action==='catalog'&&extended){
     const rows=Array.from({length:25},(_,i)=>({...own,id:'demo-'+String(i+1).padStart(2,'0'),name:'Демо '+(i+1)}));
     const reset=q.offset>0&&q.generation!==gen,offset=reset?0:q.offset;
     r.catalog={schema:1,query:q.query,scope:q.scope,stage:q.stage,offset,pageSize:10,total:25,hasPrevious:offset>0,hasNext:offset+10<25,counts:{interest:25},rows:rows.slice(offset,offset+10),generation:gen,reset};
   }
   if(q.action==='extra')r.receipt={id:q.requestId,action:'extra',before:10,after:10,quota:10};
   if(q.action==='open')r.snapshot=snap(ownedCard);
   if(q.action==='take'){claimed=true;r.snapshot=snap({...ownedCard,...free,canTake:false,canOpen:true});r.receipt={id:q.requestId,action:'take',before:0,after:0,quota:10};}
   if(q.action==='sent'){r.snapshot=snap(ownedCard);r.receipt={id:q.requestId,action:'sent',before:0,after:1,quota:10};}
   return {ok:true,json:async()=>r};}};
 const settle=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
 const c=m.exports.mount(win);await settle();ck(calls.length===1,'initial home');
 nodes['nav-clients'].click();await settle();ck(calls.length===2&&calls.at(-1).action==='catalog'&&nodes['client-list'].children.length===2,'first entry loads page');
 nodes['nav-home'].click();nodes['nav-clients'].click();await settle();ck(calls.length===2,'cached navigation');
 nodes['client-search'].value='missing';nodes['client-search'].input();ck(calls.length===2&&nodes['client-list'].children.every(b=>b.disabled),'typing local, stale rows blocked');
 nodes['catalog-load'].click();await settle();ck(calls.at(-1).query==='missing'&&nodes['client-list'].children.length===0,'submit query');
 nodes['client-search'].value='';nodes['client-search'].input();nodes['catalog-load'].click();await settle();
 nodes['catalog-next'].click();await settle();ck(calls.at(-1).offset===20&&nodes['catalog-range'].textContent==='21–21 из 21','paging');
 nodes['catalog-prev'].click();await settle();ck(calls.at(-1).offset===0,'previous');
 nodes['client-list'].children[0].click();await settle();ck(c.read().view==='card'&&c.read().snapshot.card.id===own.id,'open owned');
 nodes['card-back'].click();ck(c.read().view==='clients'&&nodes['client-list'].children.length===2,'back cached list');
 nodes['client-list'].children[1].click();ck(typeof confirm==='function'&&!claimed,'take confirms');
 nodes['client-search'].value='new query';nodes['client-search'].input();confirm(true);await settle();ck(!claimed,'delayed confirm cannot claim changed results');
 nodes['client-search'].value='';nodes['client-search'].input();nodes['client-list'].children[1].click();confirm(false);ck(!claimed,'cancel take');
 nodes['client-list'].children[1].click();confirm(true);await settle();ck(claimed&&calls.at(-1).action==='take'&&c.read().view==='card'&&!c.read().catalog,'take invalidates page');
 nodes['card-back'].click();ck(!nodes.clients.hidden&&nodes['client-list'].children.length===0,'back requires fresh list');
 nodes['catalog-load'].click();await settle();ck(c.read().catalog&&nodes['client-list'].children.length===2,'refresh list');
 nodes['catalog-stage'].value='interest';nodes['catalog-stage'].change();const before=calls.length;ck(nodes['client-list'].children.every(b=>b.disabled)&&calls.length===before,'filter change local');
 nodes['catalog-load'].click();await settle();ck(calls.at(-1).stage==='interest','filter submitted');
 mode='lost';nodes['catalog-load'].click();await settle();const frozen=JSON.stringify(calls.at(-1));ck(!nodes.retry.hidden&&c.read().pending,'lost catalog retry');
 mode='ok';nodes.retry.click();await settle();ck(JSON.stringify(calls.at(-1))===frozen&&!c.read().pending,'same request retry');
 mode='version';nodes['nav-home'].click();nodes['sync-home'].click();await settle();ck(c.read().stale&&!c.read().pending&&nodes.start.disabled&&nodes.status.textContent.includes('совместимое обновление'),'mismatched release blocks work');mode='ok';nodes.refresh.click();await settle();ck(!c.read().stale&&!nodes.start.disabled,'matched version restores work');
 extended=true;nodes['sync-home'].click();await settle();
 ck(!nodes['extra-box'].hidden&&!nodes['extra-5'].disabled,'extra visible after goal');
 nodes['extra-5'].click();await settle();ck(calls.at(-1).action==='extra'&&calls.at(-1).count===5&&c.read().snapshot.progress.quota===10&&nodes['action-toast'].textContent.includes('Дневная цель не изменена'),'extra explicit confirmation');
 nodes['nav-clients'].click();await settle();ck(calls.at(-1).pageSize===10&&nodes['client-list'].children.length===10&&nodes['catalog-prev'].hidden,'first ten UI');
 nodes['catalog-next'].click();await settle();ck(calls.at(-1).offset===10&&calls.at(-1).generation===gen&&nodes['client-list'].children.length===20&&nodes['catalog-range'].textContent==='Показано 20 из 25','append ten');
 win.scrollY=321;nodes['client-list'].children[0].click();await settle();ck(c.read().view==='card'&&win.scrollY===0,'card starts top');
 nodes['card-back'].click();ck(win.scrollY===321&&nodes['client-list'].children.length===20,'return retains scroll and rows');
 gen='2026-12-09:2';nodes['catalog-next'].click();await settle();ck(c.read().catalog.reset&&nodes['client-list'].children.length===10&&nodes['client-empty'].textContent.includes('База обновилась'),'changed generation resets');
 nodes['catalog-next'].click();await settle();nodes['catalog-next'].click();await settle();ck(nodes['client-list'].children.length===25&&nodes['catalog-next'].disabled,'last partial page');
 return n;
}
if(require.main===module)run(src,html).then(n=>console.log(JSON.stringify({passed:n}))).catch(e=>{console.error(e);process.exitCode=1;});
module.exports=run;