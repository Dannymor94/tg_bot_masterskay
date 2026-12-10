// Capacity boundary and replay stress: synthetic journal, not a Google API latency benchmark.
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8');
function run(src){
 const today='2026-12-10',now=today+'T08:00:00Z',actor='101';
 const header=['id','name','phone','status','owner','rev','due','first_name','contact_allowed','personal_data_allowed','last_visit_day'];
 const clients=Array.from({length:2200},(_,i)=>['pilot-'+String(i+1).padStart(6,'0'),'Тест '+i,'1202555'+String(i).padStart(4,'0'),'new','',0,'','Тест','да','да',today]);
 const hist=[['Событие','Время UTC','Сотрудник','Клиент','Действие','Версия','Данные события JSON','Доставка']];
 const data={'Клиенты':[header,...clients],'История':hist,'Настройки':[['Ключ','Значение','Описание'],...Object.entries({mode:'PILOT',storage:'event_log_v1',daily_goal:'10',follow_days:'3',campaign:'Test',goal:'Feedback'}).map(([k,v])=>[k,v,''])],'Скрипты':[['key','version','text'],...['first','reply','follow','referral','clarify'].map(k=>[k,1,k+' {name}'])],'Проверка GAS':[['Update ID','Время UTC','Тип','Результат']]};
 const sheet=name=>data[name]?{getLastRow:()=>data[name].length,getRange:(r,c,n=1,m=1)=>{
   if(typeof r==='string'){c=r.charCodeAt(0)-64;r=Number(r.slice(1));}
   return {getValue:()=>data[name][r-1][c-1],getValues:()=>data[name].slice(r-1,r-1+n).map(row=>Array.from({length:m},(_,j)=>row[c-1+j]??''))};
 }}:null;
 const api=new Function('SpreadsheetApp',src+'\nreturn {load:loadCRM_,capacity:journalCapacity_};')({openById:()=>({getSheetByName:sheet})});
 const cfg={mode:'PILOT',sheetId:'synthetic'};
 let n=0,id=0;const ck=(ok,msg)=>{if(!ok)throw Error(msg);n++};
 const add=(contact,kind,ops)=>hist.push(['u:'+ ++id,now,'tg:'+actor,contact,kind,1,JSON.stringify({ops}),'RECEIVED']);
 for(const row of clients){
  const cid=row[0];
  const patches=[{owner:actor,status:'claimed',version:1,rev:1},{status:'waiting',phase:'follow',due:'2026-12-13T08:00:00Z',rev:2},{status:'ready',rev:3},{status:'closed',phase:'reply',due:'',rev:4}];
  const kinds=['claim','first_sent','follow_sent','booked'];
  patches.forEach((patch,i)=>add(cid,kinds[i],[{type:'contact',id:cid,patch},...(i?[{type:'activity',record:{id:cid,actor,kind:kinds[i],day:today,at:now,version:1}}]:[])]));
 }
 while(id<9000)add('','next',[]);
 let s=api.load(cfg).state;
 ck(s.seen.size===9000&&Object.keys(s.contacts).length===2200,'9000 replay / 2200 clients');
 ck(Object.values(s.contacts).every(c=>c.rev===4&&c.status==='closed'&&c.lastVisitDay===today),'all revisions and dates preserved');
 ck(s.activities.length===6600,'activity history intact');
 ck(api.capacity(hist.length).warning&&!api.capacity(hist.length).full,'warning at 9000');
 while(id<10000)add('','next',[]);
 s=api.load(cfg).state;ck(s.seen.size===10000&&api.capacity(hist.length).full,'full journal still readable');
 add('','next',[]);let rejected=false;try{api.load(cfg)}catch(e){rejected=/capacity/.test(String(e));}ck(rejected,'oversized journal rejected');
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(src)}));module.exports=run;
