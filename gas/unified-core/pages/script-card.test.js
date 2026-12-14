const assert=require('node:assert/strict'),ui=require('./workspace.js');
let n=0;const ck=(x,m)=>{assert.ok(x,m);n++};
const card={canSend:true,canContact:true,script:'',help:{version:2,goal:'',groups:[{key:'offer',label:'Предложение',texts:['Offer']}]},campaignPreview:{editorAllowed:true,campaignId:'sc-test',revision:2,role:'manual',goal:'Feedback'}};
let m=ui.cardMessageModel(card);ck(m.manual&&m.text===''&&m.help.groups[0].key==='offer'&&!m.draftOnly,'manual blank plus optional template');
m=ui.cardMessageModel({...card,script:'Recommended'});ck(m.manual&&m.text==='Recommended','recommended text');
m=ui.cardMessageModel({...card,canSend:false,help:undefined,campaignPreview:{editorAllowed:false}});ck(!m.manual&&!m.text&&!m.draftOnly,'no unapproved manual editor');
m=ui.cardMessageModel({draftScript:'draft',campaignPreview:{editorAllowed:false}});ck(m.draftOnly&&m.text==='draft','legacy draft preserved');
m=ui.cardMessageModel({script:'legacy'});ck(m.text==='legacy'&&!m.manual,'legacy unchanged');
console.log(JSON.stringify({passed:n}));
