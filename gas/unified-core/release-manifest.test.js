// r7.5.14 immutable publication manifest, generated from actual checked-out files in CI.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(path.join(__dirname,p));
const source=read('Code.gs').toString('utf8'),ui=read('pages/workspace.js').toString('utf8'),html=read('pages/index.html').toString('utf8');
assert(source.includes("CRM_RELEASE_='1.2.0-r7',CRM_BUILD_='1.2.0-r7.5.14'"));
assert(source.includes("CRM_CLIENT_GENERATION_='r7.5.13'"));
assert(source.includes("if(req.clientBuild!==CRM_CLIENT_GENERATION_)return 'VERSION';"));
assert(ui.includes("wireClientBuild='r7.5.13'"));
assert(ui.includes('clientBuild:wireClientBuild'));
assert(ui.includes("release='1.2.0-r7',uiRelease='r7.5.14',uiRevision='r7.5.14'"));
for(const name of ['style.css','delight.js','workspace.js'])assert(html.includes(name+'?v=r7.5.14'));
assert((source+ui+html).match(/r7\.5\.\d+/g).every(v=>v==='r7.5.14'||v==='r7.5.13'));
const assets=['Code.gs','pages/index.html','pages/workspace.js','pages/style.css','pages/delight.js'].map(file=>{const data=read(file);return {file,bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')};});
console.log(JSON.stringify({schema:1,sourceCommit:process.env.GITHUB_SHA||null,build:'1.2.0-r7.5.14',uiBuild:'r7.5.14',uiRevision:'r7.5.14',wireClientBuild:'r7.5.13',apiRelease:'1.2.0-r7',protocol:'crm-demo-v1',assets}));
