import {createSalesRefresh} from './sales-refresh.js';
import countdownUnits from '../../../catalog/website-sale-countdown-units.json';
import {remainingSaleTime} from './sale-countdown.js';
import locales from '../../../catalog/website-checkout-locales.json';
import prices from '../../../catalog/website-prices.json';
import ui from '../../../catalog/website-shop-ui.json';
import mobile from '../../../catalog/website-mobile-locales.json';
import discountText from '../../../catalog/website-discount-locales.json';
import adventurerText from '../../../catalog/website-adventurer-locales.json';
import {ADVENTURER_NAME,websiteLearningLanguages} from '../../../src/domain/website-offers.ts';
import {metaAttribution,browserMetaAttribution,addAttribution,marketingAllowed} from './checkout-attribution.js';
import {ensureShopMetaContext} from './shop-meta-context.js';
import {REGIONAL_PRICES,stripeMinorAmount,currencyFractionDigits} from '../../../src/domain/regional-pricing.ts';
const native={en:'English',fr:'Français',de:'Deutsch',es:'Español','es-MX':'Español (Latinoamérica)','pt-BR':'Português (Brasil)','pt-PT':'Português (Portugal)',it:'Italiano',nl:'Nederlands',sv:'Svenska',pl:'Polski',uk:'Українська',ru:'Русский',id:'Bahasa Indonesia',ko:'한국어',ja:'日本語','zh-CN':'简体中文','zh-TW':'繁體中文',ar:'العربية',hy:'Հայերեն'};
const query=new URLSearchParams(location.search);
// Preserve the entry point even when the checkout opens in a new browser.
const sourceHint=query.get('storefront');
const netOrigin=/^https:\/\/(?:(?:www|lp)\.)?wonderlang\.net(?:\/|$)/;
const storefront=query.get('gameEmbed')==='1'||sourceHint==='demo'?'demo':
 netOrigin.test(query.get('parentOrigin')||'')||netOrigin.test(document.referrer||'')?'net':
 ['app_A','app_B','net'].includes(sourceHint)?sourceHint:
 query.get('placement')==='website'&&!query.has('parentOrigin')?'demo':'unknown';
let metaContext=browserMetaAttribution();
let parentMetaContext={};
let parentMarketingAllowed=true;
function refreshBuyAttribution(){
 const allowed=parentMarketingAllowed&&marketingAllowed();
 if(!allowed){metaContext={};browserMetaAttribution('?metaOptOut=1');}
 else metaContext={...metaContext,...browserMetaAttribution(),...parentMetaContext};
 for(const buy of document.querySelectorAll('a.buy')){
  const url=new URL(buy.href);for(const key of ['fbp','fbc','fbclid'])url.searchParams.delete(key);
  addAttribution(url.searchParams,metaContext);if(!allowed)url.searchParams.set('metaOptOut','1');else url.searchParams.delete('metaOptOut');buy.href=url.href;
 }
}
document.addEventListener('pointerdown',refreshBuyAttribution,true);
document.addEventListener('click',refreshBuyAttribution,true);
window.addEventListener('focus',refreshBuyAttribution);
ensureShopMetaContext().then(refreshBuyAttribution);
const browserLocale=navigator.language;
let lang=Object.hasOwn(locales,query.get('lang'))?query.get('lang'):Object.hasOwn(locales,browserLocale)?browserLocale:Object.hasOwn(locales,browserLocale.split('-')[0])?browserLocale.split('-')[0]:'en';
let currency=Object.hasOwn(prices,query.get('currency'))?query.get('currency'):'USD';
let manualCurrency=query.has('currency');
const embedded=query.get('embedded')==='1';
const gameEmbedded=embedded&&query.get('gameEmbed')==='1'&&parent!==window;
document.documentElement.classList.toggle('embedded',embedded);
const languageSelect=document.getElementById('language'),currencySelect=document.getElementById('currency');
for(const [value,label]of Object.entries(native))languageSelect.add(new Option(label,value));
for(const value of Object.keys(prices))currencySelect.add(new Option(value,value));
languageSelect.value=lang;currencySelect.value=currency;
languageSelect.closest('label').hidden=embedded&&query.get('parentLanguage')==='1';
const rememberedOptions={};
const publicSales=!query.has('campaign');
let publicCampaigns={};
const mobilePermanentPrices=Object.fromEntries(Object.entries(prices).map(([code,values])=>[code,values[1]]));
let pricesLoading=true,pricesError=false;
let campaign=null,campaignLoading=query.has('campaign')||publicSales,campaignError=false;
let category='desktop';
let adventurer=null;
const saleBanners=document.createElement('section');saleBanners.className='sale-banners';document.querySelector('main').prepend(saleBanners);
function updateCountdowns(){
 for(const timer of saleBanners.querySelectorAll('[data-sale-end]')){
  const time=remainingSaleTime(timer.dataset.saleEnd);
  if(!time)continue;
  const units=countdownUnits[lang]||countdownUnits.en;
  const numbers=new Intl.NumberFormat(lang,{minimumIntegerDigits:2,useGrouping:false});
  const values=[time.days,time.hours,time.minutes,time.seconds];
  if(!timer.childElementCount)for(let i=0;i<4;i++){
   const cell=document.createElement('span');cell.className='countdown-cell';
   const number=document.createElement('span');number.className='countdown-number';
   const label=document.createElement('span');label.className='countdown-unit';cell.append(number,label);timer.append(cell);
  }
  [...timer.children].forEach((cell,i)=>{const value=numbers.format(values[i]);if(cell.firstChild.textContent!==value)cell.firstChild.textContent=value;cell.lastChild.textContent=units[i];});
 }
}
function offerAvailable(offer){return offer!=='adventurer'||adventurer?.available===true||Number(campaign?.adventurerPrices?.[currency])>0;}
function renderSaleBanners(campaignOffers){
 saleBanners.replaceChildren();
 if(campaign&&!campaignOffers.length){saleBanners.hidden=true;return;}
 const unique=new Set();
 const publicOffers=Object.entries(publicCampaigns).filter(([offer])=>offerAvailable(offer));
 for(const sale of campaign?[campaign]:publicOffers.map(([,sale])=>sale)){
  const key=JSON.stringify([sale.name,sale.expiresAt]);if(unique.has(key))continue;unique.add(key);
  const banner=document.createElement('div');banner.className='sale-banner';
  const name=document.createElement('strong');name.textContent=sale.name;banner.append(name);
  if(sale.expiresAt&&remainingSaleTime(sale.expiresAt)){
   const timer=document.createElement('span');timer.className='sale-countdown';timer.dataset.saleEnd=sale.expiresAt;timer.setAttribute('role','timer');banner.append(timer);
  }
  saleBanners.append(banner);
 }
 saleBanners.hidden=!saleBanners.childElementCount;updateCountdowns();
}
setInterval(()=>{
 let changed=false;
 if(campaign?.expiresAt&&remainingSaleTime(campaign.expiresAt)?.expired){campaign=null;campaignError=true;changed=true;}
 for(const [offer,sale] of Object.entries(publicCampaigns))if(sale.expiresAt&&remainingSaleTime(sale.expiresAt)?.expired){delete publicCampaigns[offer];changed=true;}
 if(changed)render();else updateCountdowns();
},1000);
function render(){
 const l=locales[lang],t=ui[lang];document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';
 if(gameEmbedded)parent.postMessage({type:'wonderlang-shop-ready'},'*');
 document.getElementById('heading').textContent=t[0];document.getElementById('language-label').textContent=t[2];document.getElementById('currency-label').textContent=t[3];
 const campaignOffers=campaign?(campaign.variants||[campaign]).map(c=>c.offer).filter(offerAvailable):[];
 renderSaleBanners(campaignOffers);
 const grid=document.getElementById('offers');grid.replaceChildren();
 const structured=document.getElementById('catalog-data');
 const listed=[];
 if(structured)structured.textContent='{}';
 if(pricesLoading||pricesError){document.getElementById('status').textContent=pricesError?discountText[lang][0]:t[5];return;}
 if(campaignLoading||campaignError||(campaign&&!campaignOffers.length)){document.getElementById('status').textContent=campaignLoading?t[5]:discountText[lang][0];return;}
 if(campaign)document.getElementById('heading').textContent=campaign.name;
 let tabs=document.getElementById('platform-tabs');
 if(!tabs){
  const row=document.createElement('div');row.className='shop-toolbar';
  tabs=document.createElement('nav');tabs.id='platform-tabs';
  const currencyControl=currencySelect.closest('label');currencyControl.classList.add('toolbar-currency');
  row.append(tabs,currencyControl);grid.before(row);
 }
 tabs.replaceChildren();
 for(const [value,label] of [['desktop','PC / Mac'],['mobile',mobile[lang][4]],['both',mobile[lang][5]]]){const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('aria-pressed',String(category===value));button.onclick=()=>{category=value;render()};tabs.append(button)}
 tabs.hidden=Boolean(campaign);tabs.style.display=campaign?"none":"";
 const bundles=['adventurer','premium'].filter(offerAvailable);
 const offers=campaign?campaignOffers:category==='desktop'?['single','polyglot',...bundles]:category==='mobile'?['mobile_monthly','mobile_permanent',...bundles]:bundles;
 grid.classList.toggle('offers--four',offers.length===4);
 const explicitCampaign=campaign;
 offers.forEach(offer=>{
 const isAdventurer=offer==='adventurer';
 const campaign=explicitCampaign?.variants?.find(c=>c.offer===offer)||explicitCampaign||publicCampaigns[offer];
 const card=document.createElement('article'),heading=document.createElement('h2'),price=document.createElement('div'),description=document.createElement('p'),buy=document.createElement('a'),options=rememberedOptions[offer]||{};rememberedOptions[offer]=options;
 const isMonthly=offer==='mobile_monthly',isMobile=offer.startsWith('mobile_'),index=['single','polyglot','premium'].indexOf(offer);
 heading.textContent=isAdventurer?ADVENTURER_NAME:isMobile?mobile[lang][isMonthly?0:1]:l[offer];
 const amount=isAdventurer?(explicitCampaign?.adventurerPrices??adventurer.prices)[currency]:isMonthly?REGIONAL_PRICES.monthly[currency]:isMobile?mobilePermanentPrices[currency]:prices[currency][index];
 price.className='price';price.textContent=new Intl.NumberFormat(lang,{style:'currency',currency}).format(stripeMinorAmount(currency,amount)/10**currencyFractionDigits(currency))+(isMonthly?mobile[lang][6]:'');
 if(campaign){price.classList.add('sale-price');const regular=document.createElement('del');regular.textContent=price.textContent;regular.style.fontSize='0.6em';const minor=stripeMinorAmount(currency,amount);price.textContent=new Intl.NumberFormat(lang,{style:'currency',currency}).format((minor-Math.round(minor*campaign.percentOff/100))/10**currencyFractionDigits(currency))+(isMonthly?mobile[lang][6]:'');price.append(document.createTextNode(` (−${campaign.percentOff}%) `),regular);}
 description.className='description';description.textContent=isAdventurer?adventurerText[lang]:isMobile?mobile[lang][isMonthly?2:3]:l[offer+'Description'];
 card.append(heading,price,description);
 if(campaign&&publicSales){const name=document.createElement('p');name.textContent=campaign.name;card.append(name);}
 if(campaign&&isMonthly){const terms=document.createElement('p');terms.textContent=discountText[lang][campaign.duration==='once'?1:campaign.duration==='forever'?2:3].replace('{MONTHS}',String(campaign.durationMonths));card.append(terms);}
 function update(){const params=new URLSearchParams({offer,lang,currency,...options,storefront});if(/^[a-f0-9]{64}$/.test(query.get('experimentToken')||''))params.set('experimentToken',query.get('experimentToken'));if((window===window.parent || query.get('parentOrigin')===location.origin)&&location.hostname==='wonderlang.app'&&parentMarketingAllowed&&marketingAllowed()){
  params.set('wlSite','1');
  for(const key of ['experiment_id','ab_variant'])if(query.has(key))params.set(key,query.get(key));
 }else if(!parentMarketingAllowed||!marketingAllowed())params.set('metaOptOut','1');
 if(campaign)params.set('campaign',campaign.id);addAttribution(params,metaContext);for(const key of ['ttclid','gclid','gbraid','wbraid']){const value=query.get(key);if(value&&value.length<=255)params.set(key,value)}buy.href='/shop/checkout/?'+params}
 function choice(key,label,values){const wrapper=document.createElement('label'),text=document.createElement('span'),select=document.createElement('select');text.textContent=label;for(const [value,name]of values)select.add(new Option(name,value));if(campaign?.[key])options[key]=campaign[key];if(options[key])select.value=options[key];select.disabled=Boolean(campaign?.[key]);options[key]=select.value;select.onchange=()=>{options[key]=select.value;update()};wrapper.append(text,select);card.append(wrapper)}
 if(offer==='single')choice('learningLanguage',l.language,websiteLearningLanguages.map((x,i)=>[x,l.languages[i]]));
 if(!isMobile)choice('delivery',l.delivery,[['steam',l.steam],['direct',l.direct]]);
 if(isMobile)choice('mobilePlatform',mobile[lang][4],[['android','Android']]);
 if(isMonthly){const trial=document.createElement('p');trial.textContent=mobile[lang][7];card.append(trial)}
 buy.className='buy';buy.textContent=t[1];buy.target='_blank';buy.rel='noopener';update();
 if(gameEmbedded)buy.addEventListener('click',event=>{
  event.preventDefault();
  // The game validates this iframe's origin/source and opens its system browser.
  // No payment, auth or private browser storage is hosted inside the game.
  parent.postMessage({type:'wonderlang-shop-checkout',url:buy.href},'*');
 });
 card.append(buy);grid.append(card);
 // Use the same unit rounding and sale as the visible card. Keep private
 // campaigns, session tokens and personalized URLs out of public offers.
 if(structured&&!explicitCampaign&&!embedded){
  const minor=stripeMinorAmount(currency,amount);
  const due=campaign?minor-Math.round(minor*campaign.percentOff/100):minor;
  listed.push({'@type':'Product',name:heading.textContent,description:description.textContent,
   image:'https://wonderlang.app/wonderlang-logo.png',brand:{'@type':'Brand',name:'WonderLang'},
   offers:{'@type':'Offer',price:due/10**currencyFractionDigits(currency),priceCurrency:currency,
    availability:'https://schema.org/InStock',url:'https://wonderlang.app/shop/'+(lang==='en'?'':'?lang='+encodeURIComponent(lang)),
    ...(isMonthly?{priceSpecification:{'@type':'UnitPriceSpecification',billingDuration:'P1M',price:due/10**currencyFractionDigits(currency),priceCurrency:currency}}:{})}});
 }
 });
 if(structured&&listed.length)structured.textContent=JSON.stringify({'@context':'https://schema.org','@graph':listed});
 document.getElementById('status').textContent='';refreshBuyAttribution();
}
if(gameEmbedded)document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&event.target.tagName!=='SELECT'){event.preventDefault();parent.postMessage({type:'wonderlang-shop-close'},'*');}
});
languageSelect.onchange=()=>{lang=languageSelect.value;render()};currencySelect.onchange=()=>{manualCurrency=true;currency=currencySelect.value;render()};render();
if(query.has('campaign'))fetch('/.netlify/functions/website-discount?id='+encodeURIComponent(query.get('campaign'))).then(async response=>{if(!response.ok)throw Error('Offer unavailable');campaign=await response.json();campaignLoading=false;render();}).catch(()=>{campaignLoading=false;campaignError=true;render();});
if(publicSales){
 const refreshSales=createSalesRefresh({load:async()=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch('/.netlify/functions/website-discount?placement=website&id=public-sales-v2',{signal:controller.signal});
   if(!response.ok)throw Error('Unavailable');
   const data=await response.json();
   publicCampaigns=Object.fromEntries(data.campaigns.filter(c=>!c.expiresAt||Date.parse(c.expiresAt)>Date.now()).map(c=>[c.offer,c]));
   const ttl=Number(response.headers.get('x-discount-cache-seconds')??60);
   const age=Number(response.headers.get('age')??0);
   return Math.max(1,Math.min(60,Number.isFinite(ttl-age)?ttl-age:60));
  }catch(error){publicCampaigns={};throw error;}
  finally{clearTimeout(timeout);campaignLoading=false;render();}
 }});
 refreshSales();setInterval(refreshSales,60000); // Local eligibility check, not a network request.
 window.addEventListener('focus',refreshSales);
 window.addEventListener('online',refreshSales);
 document.addEventListener('visibilitychange',refreshSales);
}
const expectedParent=query.get('parentOrigin');
window.addEventListener('message',event=>{
 if(event.source!==parent||!expectedParent||event.origin!==expectedParent||event.data?.type!=='wonderlang-shop-context')return;
 if('marketingAllowed' in event.data)parentMarketingAllowed=event.data.marketingAllowed!==false;
 if(websiteLearningLanguages.includes(event.data.learningLanguage)&&!campaign){
  category='desktop';
  rememberedOptions.single={...rememberedOptions.single,learningLanguage:event.data.learningLanguage};
  render();
 }
 if(event.data.meta&&typeof event.data.meta==='object'){
  const params=new URLSearchParams();addAttribution(params,event.data.meta);
  parentMetaContext=metaAttribution(params.toString());
 }
 refreshBuyAttribution();
 if(Object.hasOwn(locales,event.data.lang)){const changed=lang!==event.data.lang;lang=event.data.lang;languageSelect.value=lang;languageSelect.closest('label').hidden=event.data.parentLanguage===true;if(changed){render();refreshBuyAttribution()}}
});
if(embedded&&parent!==window&&expectedParent)parent.postMessage({type:'wonderlang-shop-ready'},expectedParent);
new ResizeObserver(()=>{if(parent!==window)parent.postMessage({type:'wonderlang-shop-height',height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)+4},expectedParent||'*')}).observe(document.querySelector('main'));
if(!manualCurrency)fetch('/shop/location.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(x=>{if(!manualCurrency&&x&&Object.hasOwn(prices,x.currency)){currency=x.currency;currencySelect.value=currency;render()}}).catch(()=>{});

let priceRefreshRunning=false,lastPriceRefresh=0;
async function refreshWebsitePrices(){
 if(priceRefreshRunning||Date.now()-lastPriceRefresh<60000)return;
 priceRefreshRunning=true;
 try{
  const response=await fetch('/.netlify/functions/website-prices',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Prices unavailable');
  const data=await response.json();
  for(const code of Object.keys(prices))if(!Array.isArray(data.prices?.[code])||data.prices[code].length!==3||data.prices[code].some(v=>!Number.isFinite(Number(v))||Number(v)<=0))throw Error('Invalid prices');
  adventurer=Object.keys(prices).every(code=>Number(data.adventurer?.prices?.[code])>0)?data.adventurer:null;
  Object.assign(prices,data.prices);pricesError=false;lastPriceRefresh=Date.now();
 }catch{pricesError=true;}finally{pricesLoading=false;priceRefreshRunning=false;render();}
}
refreshWebsitePrices();window.addEventListener('focus',refreshWebsitePrices);window.addEventListener('online',refreshWebsitePrices);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshWebsitePrices();});
setInterval(refreshWebsitePrices,60000);
