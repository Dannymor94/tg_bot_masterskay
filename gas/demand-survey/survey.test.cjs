const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), crypto = require('node:crypto');
const source = fs.readFileSync(__dirname+'/Code.gs','utf8');
const headers=['Дата и время (UTC)','ID ответа','Хеш ответа','ID проверки','Версия анкеты','Интересующие направления','Удобное время и формат','Что мешает посещать','Комментарий'];
function harness() {
  const prop = new Map([['SURVEY_SHEET_ID','synthetic'],['SURVEY_TAB_ID','1'],['SURVEY_SECRET','synthetic-secret-not-a-real-credential-0000000'],['SURVEY_ENABLED','true']]);
  let rows=[headers.slice()], clock=Date.now(), busy=false, flushed=0, wrongTab=false, writeErr=false, flushErr=false, locked=false;
  class Clock extends Date { static now(){return clock;} }
  const tab={getSheetId:()=>1,getName:()=>wrongTab?'CRM':'Исследование спроса',getMaxColumns:()=>9,getMaxRows:()=>10001,getLastRow:()=>rows.length,
    getRange:(r,c,n,w)=>({getValues:()=>rows.slice(r-1,r-1+n).map(row=>row.slice(c-1,c-1+w)),
      setValues:vals=>{assert.equal(locked,true);assert.equal(r,rows.length+1);assert.equal(c,1);assert.equal(n,1);assert.equal(w,9);if(writeErr)throw Error('write');rows.push(vals[0]);}})};
  const ctx=vm.createContext({Date:Clock,Utilities:{getUuid:crypto.randomUUID,DigestAlgorithm:{SHA_256:'sha'},Charset:{UTF_8:'utf8'},
    computeDigest:(_,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),
    computeHmacSha256Signature:(s,k)=>Array.from(crypto.createHmac('sha256',k).update(s).digest())},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>prop.get(k)||null,setProperty:(k,v)=>prop.set(k,v)})},
    LockService:{getScriptLock:()=>({tryLock:()=>{if(busy)return false;locked=true;return true;},waitLock:()=>{locked=true;},releaseLock:()=>{locked=false;}})},
    SpreadsheetApp:{openById:id=>{assert.equal(id,'synthetic');return {getSheetById:id=>{assert.equal(id,1);return tab;},getSheets:()=>{throw Error('Sibling tabs must not be enumerated');}};},flush:()=>{if(flushErr)throw Error('flush');flushed++;}}});
  vm.runInContext(source,ctx);
  const challenge=id=>ctx.doGet({parameter:{action:'challenge',request_id:id}});
  function solve(ch) { for(let n=0;;n++){if(crypto.createHash('sha256').update(ch.challenge+':'+n).digest().readUInt16BE(0)<(1<<(16-ch.difficulty)))return n;} }
  const make=(request_id=crypto.randomUUID(), overrides={})=>{const ch=challenge(request_id);return {schema:1,request_id,challenge:ch.challenge,proof:solve(ch),website:'',interests:['Йога'],schedule:['Вечером'],barriers:[],comment:'',...overrides};};
  const post=p=>{const contents=JSON.stringify(p);return ctx.doPost({postData:{contents,length:Buffer.byteLength(contents),type:'text/plain;charset=utf-8'}});};
  return {ctx,prop,rows,make,post,challenge,solve,now:()=>clock,advance:t=>{clock+=t;},busy:()=>{busy=true;},wrongTab:()=>{wrongTab=true;},writeErr:()=>{writeErr=true;},flushErr:()=>{flushErr=true;},flushed:()=>flushed};
}
test('success, one row and flush; duplicate idempotent and changed payload conflict',()=>{const h=harness(),p=h.make();assert.deepEqual(h.post(p),{ok:true,request_id:p.request_id,duplicate:false});assert.equal(h.flushed(),1);assert.equal(h.rows.length,2);assert.deepEqual(h.post(p),{ok:true,request_id:p.request_id,duplicate:true});assert.equal(h.post({...p,comment:'new'}).code,'conflict');assert.equal(h.rows.length,2);});
test('same id works after expired challenge using new proof',()=>{const h=harness(),p=h.make();h.post(p);h.advance(310000);assert.equal(h.post(p).code,'invalid_challenge');assert.equal(h.post(h.make(p.request_id)).duplicate,true);});
test('proof mandatory, signature bound to request id and tamper rejected',()=>{const h=harness(),p=h.make();assert.equal(h.post({...p,request_id:crypto.randomUUID()}).code,'invalid_challenge');assert.equal(h.post({...p,challenge:p.challenge.slice(0,-1)+(p.challenge.endsWith('0')?'1':'0')}).code,'invalid_challenge');let n=p.proof+1;while(crypto.createHash('sha256').update(p.challenge+':'+n).digest().readUInt16BE(0)<4)n++;assert.equal(h.post({...p,proof:n}).code,'invalid_challenge');assert.equal(h.rows.length,1);});
test('strict schema, honeypot, bounded payload, contacts, empty or unknown fields refused',()=>{const h=harness(),p=h.make();for(const invalid of [{schema:2},{website:'bot'},{email:'x@example.com'},{comment:'x@example.com'},{comment:'+7 999 123 45 67'},{comment:'x'.repeat(501)},{interests:['a','a']},{interests:Array(9).fill('a')},{interests:7},{interests:[],schedule:[],barriers:[],comment:''},{comment:'\nfoo'},{proof:-1},{interests:[{toString:'x'}]}]) assert.equal(h.post({...p,...invalid}).code,'invalid_request',JSON.stringify(invalid));assert.equal(h.rows.length,1);});
test('formula and CSV operators rejected, normal external strings remain literal',()=>{const h=harness(),p=h.make();for(const x of ['=1+1','+123','@SUM(1)','-2','  =1+1','\u200b=1+1','a; b'])assert.equal(h.post({...p,interests:[x]}).code,'invalid_request');assert.equal(h.post(p).ok,true);assert.equal(h.rows[1][5],"'Йога");});
test('closed, unexpected target and malformed header fail without writes',()=>{const h=harness(),p=h.make();h.prop.set('SURVEY_ENABLED','false');assert.equal(h.post(p).code,'unavailable');h.prop.set('SURVEY_ENABLED','true');h.wrongTab();assert.equal(h.post(p).code,'unavailable');assert.equal(h.rows.length,1);const h2=harness();h2.rows[0][0]='Wrong';assert.equal(h2.post(h2.make()).code,'unavailable');});
test('minute/day rate caps based on durable rows, duplicates still succeed',()=>{const h=harness(),p=h.make();for(let i=0;i<20;i++)h.rows.push([new Date(h.now()).toISOString(),crypto.randomUUID(),'x',crypto.randomUUID()]);assert.equal(h.post(p).code,'rate_limit');h.advance(61000);assert.equal(h.post(p).ok,true);for(let i=h.rows.length-1;i<500;i++)h.rows.push([new Date(h.now()-61000).toISOString(),crypto.randomUUID(),'x',crypto.randomUUID()]);assert.equal(h.post(h.make()).code,'rate_limit');assert.equal(h.post(p).duplicate,true);});
test('lock contention and write/flush failure never acknowledge unsaved result; retry safe',()=>{const h=harness(),p=h.make();h.busy();assert.equal(h.post(p).code,'busy');const h2=harness();h2.writeErr();assert.equal(h2.post(h2.make()).code,'unavailable');assert.equal(h2.rows.length,1);const h3=harness(),p3=h3.make();h3.flushErr();assert.equal(h3.post(p3).code,'unavailable');assert.equal(h3.post(p3).duplicate,true);assert.equal(h3.rows.length,2);});
test('capacity bounded and health reveals no sheet data',()=>{const h=harness(),p=h.make();assert.deepEqual(h.ctx.doGet({parameter:{action:'health'}}),{ok:true,schema:1});for(let i=0;i<10000;i++)h.rows.push([new Date(h.now()-90000000).toISOString(),crypto.randomUUID(),'x',crypto.randomUUID()]);assert.equal(h.post(p).code,'capacity');assert.equal(h.rows.length,10001);});
test('initialize validates target and creates secret only once; never enables',()=>{const h=harness();h.prop.delete('SURVEY_SECRET');h.prop.delete('SURVEY_ENABLED');h.ctx.initializeSurvey();const s=h.prop.get('SURVEY_SECRET');assert.ok(s.length>=32);h.ctx.initializeSurvey();assert.equal(h.prop.get('SURVEY_SECRET'),s);assert.equal(h.prop.has('SURVEY_ENABLED'),false);});
test('landing helper real proof and checked acknowledgement; no-cors never used',async()=>{
  const {submitDemandSurvey}=await import('./client.mjs');
  const h=harness(),id=crypto.randomUUID();
  const transport=async(url,options)=>{
    assert.notEqual(options.mode,'no-cors');
    if(options.method==='POST') { const result=h.post(JSON.parse(options.body));return {ok:true,json:async()=>result}; }
    const p=new URL(url).searchParams;
    return {ok:true,json:async()=>h.challenge(p.get('request_id'))};
  };
  const args=['https://example.invalid/exec',id,{interests:['Йога']},transport];
  assert.equal((await submitDemandSurvey(...args)).duplicate,false);
  assert.equal((await submitDemandSurvey(...args)).duplicate,true);
  assert.equal(h.rows.length,2);
  const mismatch=async(url,options)=>options.method==='POST'?{ok:true,json:async()=>({ok:true,request_id:crypto.randomUUID(),duplicate:false})}:transport(url,options);
  await assert.rejects(submitDemandSurvey(args[0],id,args[2],mismatch),/unavailable/);
});
