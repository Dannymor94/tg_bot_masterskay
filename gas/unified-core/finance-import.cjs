// FIN-02: offline Telegram export -> unconfirmed, deterministically rebuilt review register.
// No network or operational workbook access; no raw chat text or names in the output.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const LABELS={cash:/^(?:нал(?:ичн(?:ые|ый|ы)?)?)(?=\s|[:\-–—]|\d|$)\s*:?\s*/iu,cashless:/^(?:без\s*нал(?:ичн(?:ые|ый)?)?|б\.?\s*нал|бн)(?=\s|[:\-–—]|\d|$)\s*:?\s*/iu,revenue:/^выручка(?=\s|[:\-–—]|\d|$)\s*:?\s*/iu};
const FIELDS=Object.keys(LABELS);
const hash=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
function textOf(t){return typeof t==='string'?t:Array.isArray(t)?t.map(x=>typeof x==='string'?x:typeof x?.text==='string'?x.text:'').join(''):'';}
function postedDay(m){const epoch=String(m.date_unixtime??'');if(/^\d{9,11}$/.test(epoch)){const t=new Date(Number(epoch)*1000+10800000);if(Number.isFinite(t.getTime()))return t.toISOString().slice(0,10);}const d=String(m.date||'').slice(0,10);return validDay(d)?d:null;}
function parseDay(line,posted){
 const match=/^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?![\d./])(?:\s|\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|\u200D)*$/u.exec(line||'');
 if(!match)return null;const [,d,m,y]=match;const year=y?Number(y)+(y.length===2?2000:0):Number(posted?.slice(0,4));if(!year)return null;
 const years=y?[year]:[year,year-1,year+1],days=years.map(v=>String(v)+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')).filter(validDay);
 if(!days.length)return null;return days.sort((a,b)=>Math.abs(Date.parse(a)-Date.parse(posted))-Math.abs(Date.parse(b)-Date.parse(posted)))[0];
}
function minor(value){
 let t=value.trim().replace(/\s*(?:₽|руб\.?|р\.?)\s*$/iu,'').trim();
 if(/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(t))t=t.replace(/\./g,'');
 if(!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/u.test(t))return null;
 const [r,k='']=t.replace(/[ \u00a0\u202f]/g,'').replace(',','.').split('.'),n=Number(r)*100+Number(k.padEnd(2,'0'));return Number.isSafeInteger(n)&&n<=10000000000?n:null;
}
function extract(data,year=2026){
 if(!Number.isInteger(year)||year<2000||year>2100)throw Error('Invalid review year');
 if(!data||!Array.isArray(data.messages)||!['string','number'].includes(typeof data.id))throw Error('Expected single Telegram chat JSON export with stable chat id');
 const source=hash('telegram-chat:'+data.id).slice(0,24),byId=new Map(),nonReports=new Set();
 const conflict=id=>({source,message_id:id,posted_day:null,day:null,cash:null,cashless:null,revenue:null,flags:['source_id_conflict']});
 for(const m of data.messages){
  if(m.type!=='message')continue;
  const lines=textOf(m.text).split(/\r?\n/).map(x=>x.trim()).filter(Boolean),found=Object.fromEntries(FIELDS.map(k=>[k,lines.filter(l=>LABELS[k].test(l))]));
  if(!FIELDS.some(k=>found[k].length)){if(Number.isSafeInteger(m.id)&&m.id>0){nonReports.add(m.id);if(byId.has(m.id))byId.set(m.id,conflict(m.id));}continue;}
  if(!Number.isSafeInteger(m.id)||m.id<=0)throw Error('Candidate lacks valid stable message id');
  const sent=postedDay(m),day=parseDay(lines[0],sent),flags=[];
  if(!sent)flags.push('message_date_unknown');if(!day)flags.push('date_missing_or_invalid');else {if(!sent||day!==sent)flags.push('date_mismatch');if(!day.startsWith(year+'-'))flags.push('date_outside_review_year');}
  const values={};
  for(const k of FIELDS){values[k]=found[k].length===1?minor(found[k][0].replace(LABELS[k],'')):null;if(values[k]===null)flags.push(k+(found[k].length>1?'_multiple':found[k].length?'_ambiguous':'_missing'));}
  if(values.revenue===0)flags.push('zero_revenue');
  const row={source,message_id:m.id,posted_day:sent,day, ...values,flags};
  const prev=byId.get(m.id);if(nonReports.has(m.id)||prev&&JSON.stringify(prev)!==JSON.stringify(row))byId.set(m.id,conflict(m.id));else if(!prev)byId.set(m.id,row);
 }
 const rows=[...byId.values()].sort((a,b)=>a.message_id-b.message_id),dates=new Map();
 for(const row of rows)if(row.day){if(!dates.has(row.day))dates.set(row.day,[]);dates.get(row.day).push(row);}
 for(const group of dates.values())if(group.length>1)for(const r of group)r.flags.push('duplicate_day');
 const incomes=rows.map(r=>r.revenue).filter(n=>n>0).sort((a,b)=>a-b),median=incomes.length?incomes[Math.floor(incomes.length/2)]:null;
 if(median!==null)for(const r of rows)if(r.revenue>5*median)r.flags.push('revenue_outlier_5x_median');
 // Gaps only within the observed declared-date range, not assumed business days.
 const known=[...dates.keys()].filter(day=>day.startsWith(year+'-')).sort(),gaps=[];
 if(known.length){for(let t=Date.parse(known[0]),end=Date.parse(known[known.length-1]);t<=end;t+=86400000){const day=new Date(t).toISOString().slice(0,10);if(!dates.has(day))gaps.push(day);}}
 for(const r of rows)r.flags=[...new Set(r.flags)].sort();
 return {rows,gaps,summary:{year,messages:data.messages.length,candidates:rows.length,review_required:rows.filter(r=>r.flags.length).length,unverified_complete:rows.filter(r=>!r.flags.length).length,missing_calendar_dates:gaps.length,first_declared_day:known[0]??null,last_declared_day:known[known.length-1]??null,flags:Object.fromEntries([...new Set(rows.flatMap(r=>r.flags))].sort().map(f=>[f,rows.filter(r=>r.flags.includes(f)).length]))}};
}
const rub=n=>n===null?'':String(Math.floor(n/100))+','+String(n%100).padStart(2,'0');
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\n')+'\n';
function register(rows){return csv([['Источник','ID сообщения','Дата публикации (МСК при наличии epoch)','Дата отчёта','Нал, ₽','Безнал, ₽','Выручка, ₽','Проверка','Причины'],...rows.map(r=>['tg-'+r.source,r.message_id,r.posted_day,r.day,rub(r.cash),rub(r.cashless),rub(r.revenue),r.flags.length?'Требует проверки':'Не подтверждено',r.flags.join(', ')])]);}
function main(input,out){
 const result=extract(JSON.parse(fs.readFileSync(input,'utf8')));
 fs.mkdirSync(out,{recursive:true});
 // Dedicated output file names: atomic replace only this review register; never append duplicates.
 for(const [name,content] of Object.entries({'finance-review.csv':register(result.rows),'finance-disputed.csv':register(result.rows.filter(r=>r.flags.length)),'finance-gaps.csv':csv([['Дата без распознанного отчёта'],...result.gaps.map(d=>[d])]),'finance-import-summary.json':JSON.stringify(result.summary,null,2)+'\n'})){const filename=path.join(out,name),tmp=filename+'.tmp-'+process.pid;fs.writeFileSync(tmp,content,{mode:0o600,flag:'wx'});fs.renameSync(tmp,filename);}
 return result.summary;
}
if(require.main===module){if(process.argv.length!==4){console.error('Usage: node finance-import.cjs INPUT.json REVIEW_DIR');process.exit(2);}console.log(JSON.stringify(main(process.argv[2],process.argv[3])));}
module.exports={extract,minor,parseDay,register,main};
