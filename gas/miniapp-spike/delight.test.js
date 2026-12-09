// node gas/miniapp-spike/delight.test.js
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'pages/delight.js'),'utf8');
const app=fs.readFileSync(path.join(__dirname,'pages/app.js'),'utf8');
async function run(src,app){
 const m={exports:{}};new Function('module',src)(m);const d=m.exports;let n=0;const ck=(x,msg)=>{if(!x)throw Error(msg);n++};
 const e={confirmed:true,before:0,after:1,quota:10,outcomes:[],eventId:'a'};
 ck(d.chooseEvent(e)==='first','first');ck(d.chooseEvent({...e,confirmed:false})===null,'unconfirmed');ck(d.chooseEvent({...e,before:4,after:5})==='half','half');ck(d.chooseEvent({...e,before:9,after:10})==='done','done');ck(d.chooseEvent({...e,before:10,after:11})==='ordinary','not repeat done');ck(d.chooseEvent({...e,before:3,after:3,outcomes:['call_missed']})==='missed','missed');ck(d.chooseEvent({...e,before:3,after:3,outcomes:['booked']})==='booked','booking');ck(d.chooseEvent({...e,before:3,after:3,outcomes:['feedback']})==='feedback','feedback');ck(d.chooseEvent({...e,before:3,after:3,outcomes:['not_now']})==='deferred','deferred');ck(d.chooseEvent({...e,undo:true,before:3,after:2})==='undo','undo');ck(d.chooseEvent({...e,before:3,after:2})===null,'bad transition');ck(d.chooseEvent({...e,quota:0})===null,'invalid quota');ck(d.chooseEvent({...e,before:2,after:3,quota:5})==='half','variable quota');
 ck(Object.values(d.phrases).flat().length===50,'phrase count');ck(d.phrase('first',d.phrase('first','',0),0)!==d.phrase('first','',0),'no immediate repeat');
 let stored={},nodes={},haptics=[],media={matches:false,addEventListener(_,f){this.change=f}};
 const storage={getItem:k=>stored[k],setItem:(k,v)=>stored[k]=v};
 function mk(){const set=new Set();return {textContent:'',value:'',checked:false,hidden:false,disabled:false,dataset:{},classList:{add:k=>set.add(k),remove:k=>set.delete(k),contains:k=>set.has(k),toggle(k,v){if(v)set.add(k);else set.delete(k)}},addEventListener(k,f){this[k]=f},setAttribute(){},append(){}}}
 const doc={getElementById:id=>nodes[id]||(nodes[id]=mk()),createElement:()=>mk()};
 const tg={HapticFeedback:{notificationOccurred:v=>haptics.push(v),selectionChanged:()=>haptics.push('selection')}};
 const ui=d.mount(doc,tg,storage,media);
 ck(nodes['delight-count'].textContent==='0 / 10','initial');ui.selection();ck(haptics[0]==='selection','native selection');ck(!ui.confirmed({...e,confirmed:false}),'no effect before confirmation');ck(nodes['delight-count'].textContent==='0 / 10','no false progress');ck(ui.confirmed(e),'confirmed');ck(nodes['delight-count'].textContent==='1 / 10'&&nodes.plant.dataset.growth==='1','growth');ck(!ui.confirmed(e)&&haptics.length===2,'dedup effect');ck(ui.confirmed({...e,eventId:'b',before:9,after:10})&&nodes['delight-burst'].classList.contains('celebrate'),'confetti');nodes['delight-burst'].animationend();ck(!nodes['delight-burst'].classList.contains('celebrate'),'cleanup');
 nodes['pref-motion'].checked=false;nodes['pref-motion'].change();ui.confirmed({...e,eventId:'c',before:9,after:10});ck(!nodes['delight-burst'].classList.contains('celebrate'),'motion disabled');
 nodes['pref-motion'].checked=true;nodes['pref-motion'].change();media.matches=true;media.change();ui.confirmed({...e,eventId:'d',before:9,after:10});ck(!nodes['delight-burst'].classList.contains('celebrate'),'system reduced motion');
 nodes['pref-haptic'].checked=false;nodes['pref-haptic'].change();const h=haptics.length;ui.selection();ui.confirmed({...e,eventId:'e'});ck(haptics.length===h,'haptics disabled');
 nodes['pref-humor'].checked=false;nodes['pref-humor'].change();ui.confirmed({...e,eventId:'f'});ck(nodes['delight-message'].textContent==='','humor disabled');ck(d.readPrefs(storage).humor===false&&d.readPrefs(storage).haptic===false,'prefs persisted');ck(d.readPrefs({getItem(){throw Error()}}).motion===true,'blocked storage fallback');
 // Real app hook: mock only network and DOM; effects must follow a valid server response.
 nodes={};let buttons=[],requests=0,events=[],mode='error';doc.getElementById('choices').append=b=>buttons.push(b);
 const fetch=async(_url,opt)=>{requests++;if(mode==='error')throw Error('offline');const q=JSON.parse(opt.body);return {ok:true,json:async()=>({protocol:q.protocol,requestId:q.requestId,ok:mode==='ok',code:'AUTH',serverMs:1})}};
 const window={Telegram:{WebApp:{initData:'synthetic',ready(){},expand(){}}},CRMDelight:{mount:()=>({selection(){},confirmed:x=>events.push(x)})}};
 new Function('window','document','fetch','performance','crypto','AbortController','setTimeout','clearTimeout',app)(window,doc,fetch,{now:()=>1},{getRandomValues:a=>a.fill(requests+1)},class{constructor(){this.signal={}}abort(){}},()=>1,()=>{});
 buttons[0].click();buttons[2].click();ck(requests===0&&events.length===0,'no network or success on toggle');await nodes.save.click();ck(events.length===0,'no effects on network failure');mode='denied';await nodes.save.click();ck(events.length===0,'no effects on auth failure');mode='ok';await nodes.save.click();ck(events.length===1&&events[0].before===0&&events[0].after===1,'effect after accepted response');ck(events[0].outcomes.join(',')==='talked,interest','correct selected facts');
 nodes.again.click();buttons[3].click();await nodes.save.click();ck(events.length===2&&events[1].after===2&&events[1].outcomes[0]==='booked','second probe increments demo only');
 return n;
}
if(require.main===module)run(src,app).then(n=>console.log(JSON.stringify({passed:n}))).catch(e=>{console.error(e);process.exitCode=1;});
module.exports=run;