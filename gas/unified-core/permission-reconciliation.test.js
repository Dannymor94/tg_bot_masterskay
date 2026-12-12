const fs=require('node:fs'),path=require('node:path');
function run(src){
 const a=new Function(src+'\nreturn {preview:permissionPreview_,phone:permissionPhone_};')();
 let n=0;const ck=(x,m)=>{if(!x)throw Error(m);n++};
 const h=['id','phone','name','contact_allowed','personal_data_allowed'];
 const e=['Имя','Фамилия','Отчество','Телефон','Согласен на получение рассылок','Согласен на обработку персональных данных'];
 const t=['Имя','Фамилия','Отчевство','Телефон','Согласие на рассылку','Дата согласия','Как получено'];
 const ph=i=>'790000000'+String(i).padStart(2,'0');
 const row=(i,p='unknown')=>[String(i),ph(i),'Тест Иван',p,p];
 const ex=(i,f='нет',name='Тест')=>['Иван',name,'',ph(i),f,f];
 const tr=(i,f='true')=>['Иван','Тест','',ph(i),f,'2026-12-01','fixture'];
 const seed=[h,row(1),row(2),row(3),row(4),row(5),row(6,'да'),row(7),['8','bad','Тест Иван','да','да'],['9',ph(7),'Тест Иван','unknown','unknown']];
 const sources=[{kind:'export',rows:[e,ex(1),ex(2),ex(3,'да','Другой'),ex(5,'unknown'),ex(7),ex(7),ex(99)]},{kind:'tracker',rows:[t,tr(2),tr(4)]}];
 const before=JSON.stringify({seed,sources}),r=a.preview(seed,sources),c=r.counts;
 ck(c.clients===9,'all seed rows');ck(c.negativeEvidence===1,'negative');
 ck(c.sourceConflict===1,'conflict');ck(c.identityConflict===1,'identity');
 ck(c.positiveNeedsReview===1,'positive candidate');ck(c.unknownEvidence===1,'unknown');
 ck(c.unmatched===1,'unmatched');ck(c.invalidPhone===1,'invalid');
 ck(c.duplicatePhone===2,'duplicate seed');ck(c.seedPositive===2&&c.seedPositiveNeedsReview===2,'positive seed recheck');
 ck(c.automaticallyApproved===0&&!r.readyToApply&&r.readOnly,'fail closed');
 ck(r.sources[0].duplicates===1&&r.sources[0].unmatchedPhones===1,'source duplicates/unmatched');
 ck(JSON.stringify({seed,sources})===before,'immutable input');
 ck(a.phone('8 (900) 000-00-01')===ph(1),'normalize');
 ck(a.phone('+8 (900) 000-00-01')!==ph(1),'international prefix not rewritten');
 ck(a.phone('79000000001 ext 9')==='','extension rejected');
 try{a.preview([h,row(1),row(1)],sources);throw Error('accepted duplicate ID')}catch(e){ck(e.message!=='accepted duplicate ID','duplicate ID rejected')}
 try{a.preview(seed,[{kind:'tracker',rows:[['Телефон']]}]);throw Error('accepted invalid header')}catch(e){ck(e.message!=='accepted invalid header','header rejected')}
 return n;
}
if(require.main===module)console.log(JSON.stringify({passed:run(fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8'))}));module.exports=run;
