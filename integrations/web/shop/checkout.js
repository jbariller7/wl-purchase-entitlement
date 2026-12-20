import {fields} from './experiment-fields.js';
import ui from '../../../catalog/website-shop-ui.json';
import discountText from '../../../catalog/website-discount-locales.json';
import {browserMetaAttribution,marketingAllowed} from './checkout-attribution.js';
import {saveRecovery} from './purchase-recovery.js';
import {ensureShopMetaContext} from './shop-meta-context.js';
const q=new URLSearchParams(location.search),locale=Object.hasOwn(ui,q.get('lang'))?q.get('lang'):'en',t=ui[locale];
document.documentElement.lang=locale;document.documentElement.dir=locale==='ar'?'rtl':'ltr';document.getElementById('heading').textContent=t[5];
try{
 await ensureShopMetaContext({waitMs:4500});
 const selection={offer:q.get('offer'),locale,currency:q.get('currency')||'USD'};
 if(q.has('campaign'))selection.campaignId=q.get('campaign');
 if(/^[a-f0-9]{64}$/.test(q.get('experimentToken')||''))selection.experimentToken=q.get('experimentToken');
 for(const key of ['delivery','learningLanguage','mobilePlatform'])if(q.has(key))selection[key]=q.get(key);
 const storefront=q.get('storefront');
 if(['app_A','app_B','net','demo','unknown'].includes(storefront))selection.storefront=storefront;
 const storageKey='wl-checkout-attempt:'+JSON.stringify(selection);
 let attempt;try{attempt=JSON.parse(sessionStorage.getItem(storageKey)||'null')}catch{}
 // A new ad visit must not reuse an older attempt's attribution. Keep retries
 // immutable by creating a fresh request ID when the genuine click changes.
 const incoming=browserMetaAttribution();
 if(attempt&&incoming.fbc&&incoming.fbc!==attempt.attribution?.fbc)attempt=null;
 if(attempt&&incoming.fbp&&!attempt.attribution?.fbp)attempt=null;
 if(attempt&&!marketingAllowed()&&attempt.attribution?.metaOptOut!=='1')attempt=null;
 if(!attempt){
  const attribution=browserMetaAttribution();
  if(!marketingAllowed())attribution.metaOptOut='1';
  const gaCookie=document.cookie.split('; ').find(x=>x.startsWith('_ga='));
  const gaMatch=gaCookie?.match(/^_ga=GA\d+\.\d+\.(\d+\.\d+)$/);
  if(gaMatch)attribution.gaClientId=gaMatch[1];
  // Only carry identifiers already present; do not create tracking cookies.
  for(const [key,cookie] of [['ttp','_ttp']]){
   const raw=document.cookie.split('; ').find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);
   if(raw){try{const value=decodeURIComponent(raw);if(value.length<=255)attribution[key]=value;}catch{}}
  }
  const ttclid=q.get('ttclid');if(ttclid&&ttclid.length<=255)attribution.ttclid=ttclid;
  attempt={requestId:crypto.randomUUID(),claimSecret:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''),...(Object.keys(attribution).length?{attribution}:{})};try{sessionStorage.setItem(storageKey,JSON.stringify(attempt))}catch{}
 }
 let siteMeasurement=false;try{siteMeasurement=q.get('wlSite')==='1'&&marketingAllowed()&&location.hostname==='wonderlang.app'&&localStorage.getItem('wl_measurement')==='yes'}catch{}
 const response=await fetch('/.netlify/functions/website-checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...selection,...attempt,...(siteMeasurement?{siteMeasurement:true}:{})})});
 if(!response.ok){if(response.status===409)try{sessionStorage.removeItem(storageKey)}catch{}throw new Error(response.status===410?'campaign-unavailable':'Checkout unavailable');}
 const result=await response.json();
 if(!/^cs_[A-Za-z0-9_]+$/.test(result.sessionId||''))throw new Error('Invalid checkout reference');
 const googleClick={};for(const key of ['gclid','gbraid','wbraid']){const value=q.get(key);if(value&&value.length<=255)googleClick[key]=value;}
 saveRecovery(result.sessionId,{claimSecret:attempt.claimSecret,locale,googleClick,marketingAllowed:marketingAllowed()});
 if(result.completed===true){location.replace('/shop/complete/?session_id='+encodeURIComponent(result.sessionId));}
 else{const url=new URL(result.url);if(url.origin!=='https://checkout.stripe.com')throw new Error('Invalid checkout destination');
  try{
   const meta=result.meta;
   if(siteMeasurement&&marketingAllowed()&&meta?.eventId&&window.__wlShopMetaInitialized){
    const key='wl-init:'+meta.eventId;
    if(!sessionStorage.getItem(key)){
     window.fbq('trackSingle','552284573796131','InitiateCheckout',{
      ...fields(meta),content_type:'product',content_ids:[meta.product],
      ...(meta.currency?{currency:meta.currency,value:meta.value}:{})
     },{eventID:meta.eventId});
     sessionStorage.setItem(key,'1');
    }
   }
  }catch{/* Tracking cannot block checkout. */}
  location.replace(url.href);}
}catch(error){document.getElementById('heading').textContent=t[0];document.getElementById('status').textContent=error.message==='campaign-unavailable'?discountText[locale][0]:t[4];}
