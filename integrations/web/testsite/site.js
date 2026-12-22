import {homeContent as content, homeLanguages, homeLanguageLabel, homeLocale, pageDirection, shopLocale} from './home-locales.js';
import {installPreviews} from './language-preview.js';
import {showReviews} from './player-reviews.js';
import ios from './ios-release.json';
import funding from './funding.json';
import {variants,variantContent} from './variants.js';
import {metaAttribution,addAttribution} from '../shop/attribution.js';
const q=new URLSearchParams(location.search), $=id=>document.getElementById(id);
const storage={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}},remove(k){try{localStorage.removeItem(k)}catch{}}};
let lang=[q.get('lang'),storage.get('wl_lang'),navigator.language].map(homeLocale).find(Boolean)||'en';
const originalSections=[...$('main').children];
const preview=['A','B'].includes(q.get('variant'));
const simulate=preview&&q.get('simulate')==='accepted';
const optedOut=()=>navigator.globalPrivacyControl===true||q.get('metaOptOut')==='1';
const revised = document.body.dataset.redesign === 'home';
const design=HOMEPAGE_DESIGN,assetRoot='/testsite/versions/'+design+'/assets/';
let defaultPage={design:HOMEPAGE_FALLBACK,variant:'A'};
let variant=preview?q.get('variant'):(revised?'B':'A'), enrollment=null, consent=storage.get('wl_measurement'), revision=0;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
function cards(id,items){$(id).replaceChildren(...items.map(([title,copy],i)=>{const n=el('article');if(id==='features')n.append(el('span',String(i+1).padStart(2,'0'),'feature-number'));n.append(el('h3',title),el('p',copy));return n}))}
const demoSection=$('demo'),demoForm=$('demo-form'),originalFormParent=demoForm.parentElement;
function placeDemo(inHero){
 const actions=$('hero-actions');
 $('hero-main').hidden=inHero;
 demoSection.hidden=inHero;
 demoSection.id=inHero?'demo-original':'demo';
 if(inHero){
  if(demoForm.parentElement===originalFormParent){
   const slot=el('div',null,'hero-signup');
   slot.id='demo';
   actions.before(slot);
   slot.append(demoForm);
  }
 }else if(demoForm.parentElement!==originalFormParent){
  const slot=demoForm.parentElement;
  originalFormParent.append(demoForm);
  slot.remove();
 }
}
let legacyLayout=false;
function render(){
 if(revised){
  q.set('variant','B');
  location.replace('/testsite/versions/'+design+'/?'+q+location.hash);
  return false;
 }
 placeDemo(legacyLayout&&variant==='B');
 showReviews(lang,!legacyLayout&&variant==='B',assetRoot);
 const spec=variants[variant],t=variantContent(content[lang],spec.content[lang]);document.documentElement.lang=lang;document.documentElement.dir=pageDirection(lang);$('wl-lang-select').value=lang;
 document.querySelectorAll('[data-t]').forEach(n=>{const value=n.dataset.t.split('.').reduce((v,k)=>v?.[k],t);if(typeof value==='string')n.textContent=value});
 if(t.consentCopy&&t.noScript)$('privacy-dialog').querySelector('[data-t="privacyText"]').textContent=t.consentCopy;
 if(t.emailPlaceholder)$('newsletter-email').placeholder=t.emailPlaceholder;
 const iosLink=document.querySelector('[data-t="ios"]');
 if(iosLink){
  const link=el('a',ios[lang][0],'small');
  link.dataset.t='ios';
  link.href='https://apps.apple.com/us/app/wonderlang/id6780447024';
  iosLink.replaceWith(link);
 }
 document.querySelector('[data-t="platforms"]').textContent='Windows · macOS · Steam Deck · Android · iOS';
 t.benefits[2][1]=ios[lang][1];
 t.faq[5][1]=ios[lang][2];
 document.title='WonderLang — '+t[spec.heroKey].replace('\n',' ');document.querySelector('meta[name=description]').content=t.intro;
 for(const link of document.querySelectorAll('a[href="/account/"]'))link.href='/account/?lang='+encodeURIComponent(shopLocale(lang,navigator.language));
 $('hero-title').textContent=t[spec.heroKey];document.body.dataset.variant=variant;document.body.classList.toggle('variant-b',spec.reverseHero);
 $('hero-trailer').title='WonderLang — '+t.trailer;
 if(originalSections.some((section,i)=>$('main').children[i]!==section))for(const section of originalSections)$('main').append(section);
 for(const id of spec.sectionOrder){const section=$(id);if(section?.parentElement===$('main'))$('main').append(section)}
 [['hero-main',spec.primary==='buy'],['hero-secondary',spec.primary!=='buy']].forEach(([id,buy])=>{const n=$(id);n.textContent=t[buy?'buy':'play'];n.href=buy?'#pricing':'#demo';n.dataset.event=buy?'shop_click':'demo_click'});
 $('stats').replaceChildren(...[0,2,4].map(i=>{const n=el('div');n.append(el('strong',t.stats[i]),el('span',t.stats[i+1]));return n}));
 cards('features',t.features);cards('benefits',t.benefits);cards('funding-tiers',t.fundTiers);
 ['sentences','vocabulary'].forEach((name,i)=>{const n=el('figure'),img=window.wlCreateGameplayLoop(name,t.gifCopy[i],i?480:400,i?270:225),caption=el('figcaption');caption.append(el('h3',t.gifTitles[i]),el('p',t.gifCopy[i]));n.append(img,caption);$(i?'gameplay-writing':'gameplay-motion').replaceChildren(n)});
 const usd=n=>new Intl.NumberFormat(lang,{style:'currency',currency:'USD',currencyDisplay:'code',maximumFractionDigits:0}).format(n);
 const pools=funding.pools.map((pool,i)=>({pool,i})).sort((a,b)=>a.pool.status-b.pool.status||b.pool.amount-a.pool.amount);
 $('funding-grid').replaceChildren(...pools.map(({pool,i})=>{const card=el('article',null,'funding-card'),bar=el('progress');bar.max=funding.goal;bar.value=pool.amount;bar.setAttribute('aria-label',t.fundNames[i]);card.append(el('h3',t.fundNames[i]),el('span',t.fundStatuses[pool.status],'fund-status status-'+pool.status),bar,el('p',t.fundTotal.replace('{amount}',usd(pool.amount)).replace('{goal}',usd(funding.goal))));return card}));
 $('gallery').replaceChildren(...['dialogue','sentences','combat'].map((name,i)=>{const n=el('figure'),img=el('img');img.src=assetRoot+name+'.webp';img.alt=t.galleryAlt[i];img.loading='lazy';n.append(img);return n}));
 const codes=['FR','ES','DE','IT','EN','PT','KO','JA','ZH','AR','RU','HY','SV'];
 $('language-grid').replaceChildren(...t.languageNames.map((name,i)=>{const n=el('button',null,'language-card'),copy=el('span');n.type='button';n.setAttribute('aria-haspopup','dialog');copy.append(el('strong',name),el('small',t.languageNotes[i]));n.append(el('span',codes[i],'glyph'),copy);return n}));
 $('faq-list').replaceChildren(...t.faq.map(([question,answer])=>{const n=el('details');n.append(el('summary',question),el('p',answer));return n}));
 $('preview-notice').hidden=!preview;$('preview-notice').textContent=t.preview;
 if(frame){frame.title=t.shopLoading;frame.contentWindow?.postMessage({type:'wonderlang-shop-context',lang:shopLocale(lang,navigator.language),parentLanguage:true},location.origin)}
 updateShop();
}
let frame=null,frameContext='';
function updateShop(){
 const url=new URL('/shop/',location.origin);url.searchParams.set('storefront','app_'+variant);url.searchParams.set('lang',shopLocale(lang,navigator.language));
 const allowed=!preview&&consent==='yes'&&!optedOut();
 if(allowed){addAttribution(url.searchParams,metaAttribution(location.search,document.cookie));for(const key of ['ttclid','gclid','gbraid','wbraid']){const value=q.get(key);if(value&&value.length<=255)url.searchParams.set(key,value)}}
 else url.searchParams.set('metaOptOut','1');
 if(allowed&&enrollment){
  url.searchParams.set('experimentToken',enrollment.token);
  url.searchParams.set('experiment_id',enrollment.experimentId);
  url.searchParams.set('ab_variant',enrollment.variant);
 }
 if (revised) {
  for (const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term']) {
   const value=q.get(key);
   if(value && value.length<=255) url.searchParams.set(key,value);
  }
  document.querySelectorAll('a[data-event="shop_click"]').forEach(a => { a.href=url.href; });
  return;
 }
 $('shop-fallback').href=url.href;
 const context=variant+':'+(enrollment?.token||'')+':'+consent;
 if(!frame||context!==frameContext){url.searchParams.set('embedded','1');url.searchParams.set('parentOrigin',location.origin);url.searchParams.set('parentLanguage','1');
 const next=el('iframe');next.title=content[lang].shopLoading;next.src=url.href;next.loading='lazy';next.style.cssText='width:100%;height:1650px;border:0;display:block';next.referrerPolicy='strict-origin-when-cross-origin';$('shop-host').replaceChildren(next);frame=next;frameContext=context;}
 document.querySelectorAll('.steam-link').forEach(n=>{const u=new URL(n.href);for(const key of ['utm_source','utm_medium','utm_campaign','utm_content'])u.searchParams.delete(key);if(enrollment){u.searchParams.set('utm_source','wonderlang');u.searchParams.set('utm_medium','website');u.searchParams.set('utm_campaign',enrollment.experimentId);u.searchParams.set('utm_content',enrollment.variant)}n.href=u.href});
}
window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==frame?.contentWindow||event.data?.type!=='wonderlang-shop-height')return;const h=Number(event.data.height);if(h>=200&&h<=12000)frame.style.height=Math.ceil(h)+'px'});
async function api(data){const r=await fetch('/.netlify/functions/website-experiment',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),keepalive:true});if(!r.ok)throw Error('Measurement unavailable');return r.json()}
async function measure(name){if(!enrollment||consent!=='yes'||preview)return;try{await api({action:'event',token:enrollment.token,event:name})}catch{}}
// Count the first actual playback, using the existing consent-gated event.
const trailer=$('hero-trailer');
if(trailer){
 const origin=new URL(trailer.src).origin;
 trailer.addEventListener('load',()=>{
  trailer.contentWindow.postMessage(JSON.stringify({event:'listening',id:trailer.id}),origin);
 });
 function watchPlayback(event){
  if(event.origin!==origin||event.source!==trailer.contentWindow)return;
  let message;
  try{message=JSON.parse(event.data)}catch{return}
  if(message?.event==='infoDelivery'&&message.info?.playerState===1){
   window.removeEventListener('message',watchPlayback);
   measure('trailer_click');
  }
 }
 window.addEventListener('message',watchPlayback);
}
function displayPage(page){
 // Keep the previous inline-form treatment for existing assignments during deployment.
 legacyLayout=page.design!==design&&page.design!=='page-fabad4bfdf9b952ae968';
 if(legacyLayout&&!['page-9dca316dfa7ba9911c7f','page-9c72f4a43288f55f8c29','page-8680a5b29f5adfd5e53b'].includes(page.design)){const target=new URL('/testsite/versions/'+page.design+'/',location.origin);target.search=location.search;target.hash=location.hash;location.replace(target.href);return false;}
 variant=page.variant;
 window.wlExperiment=enrollment?{experimentId:enrollment.experimentId,variant}:null;
 window.dispatchEvent(new Event('wl-measurement-changed'));
 return render()!==false;
}
async function loadDefault(){
 let hidden=false;
 try{
  const r=await fetch('/.netlify/functions/website-experiment',{cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(r.ok){
   const data=await r.json();
   hidden=data.hideBanner===true;
   if(/^page-[a-f0-9]{20}$/.test(data.defaultPage?.design)&&['A','B'].includes(data.defaultPage.variant))defaultPage=data.defaultPage;
  }
 }catch{}
 if(hidden&&!preview&&!optedOut()&&consent!=='no'){
  consent='yes';
  storage.set('wl_measurement','yes');
  window.dispatchEvent(new Event('wl-measurement-changed'));
 }
 $('consent').hidden=hidden||preview||optedOut()||Boolean(consent);
}
async function enroll(){const current=++revision;if(preview)return;if(consent!=='yes'||optedOut()){displayPage(defaultPage);return;}
 let visitorId=storage.get('wl_visitor');if(!/^[0-9a-f-]{36}$/i.test(visitorId||'')){visitorId=crypto.randomUUID();storage.set('wl_visitor',visitorId)}
 const medium=(q.get('utm_medium')||'').toLowerCase();const source=q.has('fbclid')||q.has('gclid')||q.has('ttclid')||['cpc','ppc','paid','paid_social'].includes(medium)?'paid':medium==='email'?'email':medium==='social'?'social':medium?'other':'direct';
 try{const data=await api({action:'enroll',visitorId,locale:lang,device:matchMedia('(max-width:760px)').matches?'mobile':'desktop',source});
 if(current!==revision||consent!=='yes')return;enrollment=data.enrollment||null;if(displayPage(enrollment||defaultPage)&&enrollment&&document.visibilityState==='visible')measure('exposure');}catch{if(current===revision)displayPage(defaultPage)}
}
async function choose(value){const old=enrollment;consent=value;storage.set('wl_measurement',value);$('consent').hidden=true;$('privacy-dialog')?.close();revision++;
 window.dispatchEvent(new Event('wl-measurement-changed'));
 if(value==='yes'){await enroll()}else{enrollment=null;storage.remove('wl_visitor');if(old)try{await api({action:'withdraw',token:old.token})}catch{}displayPage(defaultPage)}
}
const languageSelect=$('wl-lang-select');
languageSelect.replaceChildren(...homeLanguages.map(code=>new Option(homeLanguageLabel(code),code)));
languageSelect.value=lang;
languageSelect.addEventListener('change',e=>{
 lang=e.target.value;storage.set('wl_lang',lang);q.set('lang',lang);
 location.assign('/testsite/?'+q+location.hash);
});
document.querySelector('.menu-toggle')?.addEventListener('click',e=>{const open=e.currentTarget.getAttribute('aria-expanded')!=='true';e.currentTarget.setAttribute('aria-expanded',String(open));$('site-nav').classList.toggle('open',open)});
document.addEventListener('click',e=>{const a=e.target.closest('[data-event]');if(a)measure(a.dataset.event);if(e.target.closest('#site-nav a')){$('site-nav').classList.remove('open');document.querySelector('.menu-toggle').setAttribute('aria-expanded','false')}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')measure('exposure')});
$('demo-form').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector('button'),error=form.querySelector('.demo-error');
 if(button.disabled)return;
 button.disabled=true;error.hidden=true;
 button.textContent=content[lang].signupLoading;
 try{
  const data=new FormData(form),payload={email:data.get('email'),consent:true};
  if(!preview&&!optedOut()&&consent==='yes'&&location.hostname==='wonderlang.app'){
   if(enrollment?.token)payload.experimentToken=enrollment.token;
   payload.measurement=metaAttribution(location.search,document.cookie);
   if(payload.measurement.fbc?.length>3000)delete payload.measurement.fbc;
  }
  for(const key of ['utm_source','utm_campaign','utm_medium']){
   const value=data.get('fields['+key+']');
   if(value)payload[key]=value;
  }
  if(simulate){window.dispatchEvent(new Event('wl-simulated-signup'));return}
  const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(24000)});
  const result=await response.json();
  if(!response.ok||result.success!==true)throw Error();
  if(!preview&&!optedOut()&&storage.get('wl_measurement')==='yes'){
   try{sessionStorage.setItem('wl-demo-receipt',JSON.stringify({id:result.eventId||crypto.randomUUID(),at:Date.now(),...window.wlExperiment}))}catch{}
  }
  location.assign('/thank-you/?lang='+encodeURIComponent(lang)+(preview||q.get('metaOptOut')==='1'?'&metaOptOut=1':''));
 }catch{error.hidden=false}
 finally{button.disabled=false;button.textContent=content[lang].demoSubmit}
});
document.querySelectorAll('[data-consent]').forEach(n=>n.addEventListener('click',()=>choose(n.dataset.consent)));
$('privacy-open')?.addEventListener('click',()=>$('privacy-dialog').showModal());$('privacy-close')?.addEventListener('click',()=>$('privacy-dialog').close());
// Keep the provider's original form ID, action and callback contract. Only a confirmed
// MailerLite response may display success; ordinary clicks never simulate a signup.
window.ml_webform_success_47615861=()=>{
 document.querySelector('#mlb2-47615861 .row-form').style.display='none';
 const success=document.querySelector('#mlb2-47615861 .row-success');success.style.display='block';success.focus();
};
fetch('https://assets.mailerlite.com/jsonp/1292227/forms/202396171826627602/takel').catch(()=>{});
// The page must remain usable if configuration is slow or unavailable.
if(render()!==false)installPreviews(lang,content[lang],revised,updateShop);
$('consent').hidden=true;
if(!preview){
 loadDefault().then(()=>{
  enroll();
  if(location.pathname==='/'&&!optedOut()&&consent!=='no'){
   const count=()=>fetch('/.netlify/functions/website-experiment',{method:'POST',credentials:'omit',referrerPolicy:'origin',headers:{'content-type':'application/json'},body:'{"action":"landing"}',keepalive:true}).catch(()=>{});
   if(document.prerendering)document.addEventListener('prerenderingchange',count,{once:true});else count();
  }
 });
}
