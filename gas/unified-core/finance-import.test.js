// Synthetic export only. Verify explicit uncertainty and repeatable dry-run.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const f=require('./finance-import.cjs');let n=0;const ck=(x,m)=>{assert.ok(x,m);n++};
const m=(id,text,date='2026-12-20T18:00:00')=>({type:'message',id,date,text});
const source={id:123,messages:[m(1,'20.12🌸\nНал: 1.740 ₽\nБ.нал: 70 637 ₽\nВыручка: 6 650,50 ₽'),m(2,['20.12\nНал: 0\n',{type:'bold',text:'Безнал: 0\nВыручка: 0'}]),m(3,'21.12\nНал: 123\nБезнал: 200+300\nВыручка: 1 000'),m(4,'20..12\nНал: 123\nБезнал: 200\nВыручка: 100 и 200'),m(5,'2026 is not a report'),m(6,'19.12\nНал: -123\nБезнал: 1\nВыручка: 50'),m(7,'31.02\nНал: 1\nБезнал: 2\nВыручка: 3'),m(8,'20.12.25\nНал: 1\nБезнал: 2\nВыручка: 3'),m(9,'18.12\nНал: 1\nБезнал: 2\nВыручка: 3'),m(9,'18.12\nНал: 5\nБезнал: 2\nВыручка: 3'),m(1,'20.12🌸\nНал: 1.740 ₽\nБ.нал: 70 637 ₽\nВыручка: 6 650,50 ₽')]};
const r=f.extract(source),row=id=>r.rows.find(x=>x.message_id===id);
ck(r.rows.length===8&&r.summary.candidates===8,'report extraction and stable ID dedup');
ck(row(1).cash===174000&&row(1).cashless===7063700&&row(1).revenue===665050,'thousands and exact cents');
ck(row(1).flags.includes('duplicate_day')&&row(2).flags.includes('duplicate_day'),'duplicate day BOTH flagged');
ck(row(2).revenue===0&&row(2).flags.includes('zero_revenue'),'explicit zero flagged');
ck(row(3).cashless===null&&row(3).flags.includes('cashless_ambiguous')&&row(3).flags.includes('date_mismatch'),'arithmetic not guessed');
ck(row(4).day===null&&row(4).revenue===null,'malformed date and amount');
ck(row(6).cash===null&&row(6).flags.includes('cash_ambiguous'),'negative not transformed to positive');
ck(row(7).day===null,'impossible date');
ck(row(8).flags.includes('date_outside_review_year'),'old year not silently rewritten');
ck(row(9).flags.includes('source_id_conflict')&&row(9).revenue===null,'conflicting ID unresolved');
ck(f.extract({id:123,messages:[m(1,'20.12\nНал - 100\nБезнал: 0\nВыручка: 10')]}).rows[0].cash===null,'spaced minus remains ambiguous');
ck(f.extract({id:123,messages:[m(1,'20.12\nНал: 100\nБезнал: 0\nВыручка: 10'),m(1,'not a report')]}).rows[0].flags.includes('source_id_conflict'),'ID conflicts with nonreport');
ck(f.parseDay('31.12','2027-01-01')==='2026-12-31','nearest year inference');
ck(f.register(r.rows).includes('Не подтверждено')===false&&f.register(r.rows).includes('Требует проверки'),'all fixture disputes marked');
ck(!f.register(r.rows).includes('2026 is not a report'),'no chat text');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'finance-import-')),input=path.join(folder,'input.json'),out=path.join(folder,'review');
try{fs.writeFileSync(input,JSON.stringify(source));f.main(input,out);const files=fs.readdirSync(out),first=files.map(x=>fs.readFileSync(path.join(out,x),'utf8'));f.main(input,out);ck(JSON.stringify(first)===JSON.stringify(files.map(x=>fs.readFileSync(path.join(out,x),'utf8'))),'repeatable output no append');}finally{fs.rmSync(folder,{recursive:true,force:true});}
console.log(JSON.stringify({suite:'finance-import',passed:n}));
