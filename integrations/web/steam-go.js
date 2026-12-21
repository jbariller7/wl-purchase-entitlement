import {metaAttribution} from './shop/attribution.js';
import {createClickBudget} from './steam-click-budget.js';

const locales=STEAM_LOCALES;
const query=new URLSearchParams(location.search);
const auto=document.querySelector('#auto');
const select=document.querySelector('select');
const links=[...document.querySelectorAll('nav a')];
let saved;
try {saved=localStorage.getItem('wl_lang')} catch {}
function language(value){
 const base=value?.split('-')[0].toLowerCase();
 return Object.keys(locales).find(l=>l.split('-')[0].toLowerCase()===base)
   || ({jp:'ja',kr:'ko',ua:'uk'})[base];
}
function show(lang){
 const {title,labels,pageLanguage}=locales[lang];
 document.documentElement.lang=lang;
 document.documentElement.dir=lang==='ar'?'rtl':'ltr';
 if(auto)return;
 document.title=document.querySelector('h1').textContent=title;
 select.value=lang;
 select.setAttribute('aria-label',pageLanguage);
 select.hidden=false;
 links.forEach((a,i)=>{
   a.querySelector('strong').textContent=labels[i];
   const native=a.querySelector('bdi');
   native.hidden=native.textContent===labels[i];
 });
}
show([query.get('lang'),saved,...(navigator.languages||[]),navigator.language].map(language).find(Boolean)||'en');

function send(data){
 return fetch('/.netlify/functions/steam-click',{method:'POST',credentials:'omit',
  referrerPolicy:'origin',keepalive:true,headers:{'content-type':'application/json'},body:JSON.stringify(data)});
}
let budget;
function record(a,widget){
 if(navigator.globalPrivacyControl||query.get('metaOptOut')==='1'||query.has('variant')||
    /bot|crawler|spider|facebookexternalhit|meta-external|preview/i.test(navigator.userAgent))return;
 const consent=localStorage.getItem('wl_measurement');
 if(consent===null){send({action:'total',widget}).catch(()=>{});return}
 if(consent!=='yes')return;
 const appId=new URL(a.href).pathname.split('/')[2];
 const source=metaAttribution(location.search,document.cookie);
 for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','campaign_id','adset_id','ad_id']){
  const value=query.get(key);
  if(/^[\w.-]{1,100}$/.test(value||''))source[key]=value;
 }
 const utm={utm_source:source.utm_source||'wonderlang',utm_medium:source.utm_medium||'website',
  utm_campaign:source.utm_campaign||source.campaign_id||'steam_'+appId,
  utm_content:source.ad_id||source.utm_content||widget,utm_term:widget};
 const url=new URL(a.href);
 url.search=new URLSearchParams(utm);
 a.href=url.href;
 let visitorId=localStorage.getItem('wl_visitor');
 if(!/^[a-f0-9-]{36}$/i.test(visitorId||'')){
  visitorId=crypto.randomUUID();
  localStorage.setItem('wl_visitor',visitorId);
 }
 try{budget??=createClickBudget(sessionStorage)}catch{budget??=createClickBudget()}
 const ticket=budget.reserve(JSON.stringify([appId,widget,utm,source.fbc,source.fbp]));
 const release=()=>{if(ticket)budget.release(ticket)};
 return send({id:crypto.randomUUID(),visitorId,appId,widget,page:location.pathname,locale:document.documentElement.lang,
  consent:true,utm,source,...(!ticket?{repeat:true}:{})}).then(r=>{if(!r.ok)release()}).catch(release);
}
if(auto){
 const go=()=>{
  try{record(auto,'go-auto-polyglot')}catch{}
  location.replace(auto.href);
 };
 if(document.prerendering)document.addEventListener('prerenderingchange',go,{once:true});
 else go();
}else{
 select.onchange=()=>show(select.value);
 for(const a of links){
  if(a.dataset.key==='other'){
   if(query.get('metaOptOut')==='1')a.href+='?metaOptOut=1';
   continue;
  }
  a.onclick=a.onauxclick=e=>{
   if(e.isTrusted&&(e.type==='click'||e.button===1)){
    try{record(a,'go-language-'+a.dataset.key)}catch{}
   }
  };
 }
}
