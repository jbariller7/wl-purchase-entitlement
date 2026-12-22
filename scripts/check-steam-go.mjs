import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const read=p=>readFileSync('public/go/steam/'+p,'utf8');
const code=process.env.STEAM_LIVE?await (await fetch('https://wonderlang.app/go/steam/go.js')).text():read('go.js'),html=read('all/index.html');
const ids=[3035140,3408810,3428790,3460680,4205110,3456730,3531760,3506220,4028830,4786520,5185460,3599480,3599480,3599480];
const languages=[...html.matchAll(/option value="([^"]+)"/g)].map(m=>m[1]);
assert.equal(languages.length,15);
function load(auto,lang,consent,gpc=false,config=false,search='?fbclid=test_click&ad_id=123&next=https://invalid.example'){
 const links=[...html.matchAll(/data-key="([^"]+)" href="([^"]+)"/g)].map(([,key,href])=>{
  const nodes={strong:{},bdi:{}};
  return {href,dataset:{key},querySelector:k=>nodes[k]};
 });
 const sent=[],root={},select={setAttribute(){}};
 const target=auto?{href:read('polyglot/index.html').match(/id="auto" href="([^"]+)"/)[1]}:null;
 const document={documentElement:root,cookie:'_fbp=fb.1.111.222',querySelectorAll:()=>links,
  querySelector:k=>k==='#auto'?target:k==='select'?select:{}};
 let redirect;
 runInNewContext(code,{document,AbortSignal,URL,URLSearchParams,crypto:webcrypto,navigator:{languages:[lang],globalPrivacyControl:gpc},
  location:{search,assign:u=>redirect=u,pathname:'/go/steam/'+(auto?'polyglot':'all'),replace:u=>redirect=u},
  localStorage:{getItem:k=>{if(consent==='blocked')throw Error();return k==='wl_measurement'?consent:null},setItem(){}},
  sessionStorage:{getItem:()=>null,setItem(){}},fetch:async(path,init)=>{if(path.endsWith('website-experiment')){if(config==='fail')throw Error();return {ok:true,json:async()=>({hideBanner:config})}}sent.push(JSON.parse(init.body));return {ok:true}}});
 assert.equal(root.lang,lang);
 assert.equal(root.dir,lang==='ar'?'rtl':'ltr');
 return {get redirect(){return redirect},links,sent,document};
}
const titles=new Set();
for(const lang of languages){
 const {links,sent,document}=load(false,lang,'yes');
 titles.add(document.title);
 assert.equal(links.length,15);
 assert.equal(sent.length,0);
 links.forEach((a,i)=>{
  assert.ok(a.querySelector('strong').textContent);
  a.onclick?.({isTrusted:true,type:'click'});
  assert.equal(a.href.split('?')[0],i===14?'https://wonderlang.app/':'https://store.steampowered.com/app/'+ids[i]+'/');
  assert.ok(!a.href.includes('test_click'));
 });
 assert.deepEqual(sent.map(s=>Number(s.appId)),ids);
}
assert.equal(titles.size,15);
const expected=JSON.parse(read('../../'+'../src/analytics/steam-go.json'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const anon=load(false,'en',null);await tick();
anon.links.forEach(a=>a.onclick?.({isTrusted:true,type:'click'}));
assert.deepEqual(anon.sent.map(e=>Number(expected[e.widget])),ids);
assert.ok(anon.sent.every(e=>e.action==='total'&&Object.keys(e).length===2));
for(const [choice,gpc] of [['yes',false],['no',false],[null,false],['blocked',false],['yes',true]]){
 const page=load(true,'en',choice,gpc);await tick();const {redirect,sent}=page;
 assert.equal(redirect.split('?')[0],'https://store.steampowered.com/app/3599480/');
 assert.ok(!redirect.includes('test_click'));
 if(choice===null)assert.deepEqual(sent,[{action:'total',widget:'go-auto-polyglot'}]);
 else if(choice==='yes'&&!gpc){
  assert.equal(sent[0].source.ad_id,'123');
  assert.match(sent[0].source.fbc,/\.test_click$/);
  assert.equal(sent[0].source.fbp,'fb.1.111.222');
 }else assert.equal(sent.length,0);
}
for(const lang of languages)for(const auto of [true,false]){
 const page=load(auto,lang,null,false,true,'?utm_content=120252471018320511.test&fbclid=test_click&campaign_id=321&adset_id=456');
 if(!auto)page.links[0].onclick({type:'click',isTrusted:true,preventDefault(){}});
 await tick();
 assert.equal(page.sent.length,1);
 const [hit]=page.sent;
 assert.equal(hit.source.ad_id,'120252471018320511');
 assert.equal(hit.source.adset_id,'456');
 assert.equal(hit.source.campaign_id,'321');
 assert.match(hit.source.fbc,/\.test_click$/);
 assert.equal(hit.appId,auto?'3599480':String(ids[0]));
 assert.ok(page.redirect.includes('utm_content=120252471018320511.test'));
 assert.ok(!page.redirect.includes('test_click'));
}
for(const q of ['?metaOptOut=1','?variant=B']){
 const page=load(true,'en',null,false,true,q);await tick();assert.equal(page.sent.length,0);
}
const failed=load(true,'en',null,false,'fail');await tick();
assert.equal(failed.sent[0].action,'total');assert.ok(failed.redirect);
console.log('Passed direct entry on both routes in all 15 locales, exclusions and fallback');
console.log('Passed 15 locales × 15 destinations and 5 automatic redirect scenarios');
