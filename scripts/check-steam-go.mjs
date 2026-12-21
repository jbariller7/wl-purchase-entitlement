import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
const read=p=>readFileSync('public/go/steam/'+p,'utf8');
const code=read('go.js'),html=read('all/index.html');
const ids=[3035140,3408810,3428790,3460680,4205110,3456730,3531760,3506220,4028830,4786520,5185460,3599480,3599480,3599480];
const languages=[...html.matchAll(/option value="([^"]+)"/g)].map(m=>m[1]);
assert.equal(languages.length,15);
function load(auto,lang,consent,gpc=false){
 const links=[...html.matchAll(/data-key="([^"]+)" href="([^"]+)"/g)].map(([,key,href])=>{
  const nodes={strong:{},bdi:{}};
  return {href,dataset:{key},querySelector:k=>nodes[k]};
 });
 const sent=[],root={},select={setAttribute(){}};
 const target=auto?{href:read('polyglot/index.html').match(/id="auto" href="([^"]+)"/)[1]}:null;
 const document={documentElement:root,cookie:'_fbp=fb.1.111.222',querySelectorAll:()=>links,
  querySelector:k=>k==='#auto'?target:k==='select'?select:{}};
 let redirect;
 runInNewContext(code,{document,URL,URLSearchParams,crypto:webcrypto,navigator:{languages:[lang],globalPrivacyControl:gpc},
  location:{search:'?fbclid=test_click&ad_id=123&next=https://invalid.example',pathname:'/go/steam/'+(auto?'polyglot':'all'),replace:u=>redirect=u},
  localStorage:{getItem:k=>{if(consent==='blocked')throw Error();return k==='wl_measurement'?consent:null},setItem(){}},
  sessionStorage:{getItem:()=>null,setItem(){}},fetch:async(_,init)=>{sent.push(JSON.parse(init.body));return {ok:true}}});
 assert.equal(root.lang,lang);
 assert.equal(root.dir,lang==='ar'?'rtl':'ltr');
 return {redirect,links,sent,document};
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
const anon=load(false,'en',null);
anon.links.forEach(a=>a.onclick?.({isTrusted:true,type:'click'}));
assert.deepEqual(anon.sent.map(e=>Number(expected[e.widget])),ids);
assert.ok(anon.sent.every(e=>e.action==='total'&&Object.keys(e).length===2));
for(const [choice,gpc] of [['yes',false],['no',false],[null,false],['blocked',false],['yes',true]]){
 const {redirect,sent}=load(true,'en',choice,gpc);
 assert.equal(redirect.split('?')[0],'https://store.steampowered.com/app/3599480/');
 assert.ok(!redirect.includes('test_click'));
 if(choice===null)assert.deepEqual(sent,[{action:'total',widget:'go-auto-polyglot'}]);
 else if(choice==='yes'&&!gpc){
  assert.equal(sent[0].source.ad_id,'123');
  assert.match(sent[0].source.fbc,/\.test_click$/);
  assert.equal(sent[0].source.fbp,'fb.1.111.222');
 }else assert.equal(sent.length,0);
}
console.log('Passed 15 locales × 15 destinations and 5 automatic redirect scenarios');
