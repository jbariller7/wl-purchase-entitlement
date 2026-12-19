import {fields} from '../shop/experiment-fields.js';
import {loadMetaPixel} from '../shop/purchase-tracking.js';
import {marketingAllowed} from '../shop/checkout-attribution.js';

const pixel = '552284573796131';
const query = new URLSearchParams(location.search);
const eligible = window.top === window && location.hostname === 'wonderlang.app'
  && !query.has('variant');

function allowed() {
  try {
    return localStorage.getItem('wl_measurement') === 'yes' && marketingAllowed();
  } catch {
    return false;
  }
}

let viewed = false;
let revoked = false;
function receiptData(){
 try{return JSON.parse(sessionStorage.getItem('wl-demo-receipt')||'null')}catch{return null}
}
function registration(){
 if(!/^\/thank-you\/?$/.test(location.pathname))return;
 try{
  const key='wl-demo-receipt';
  const receipt=JSON.parse(sessionStorage.getItem(key)||'null');
  sessionStorage.removeItem(key);
  if(!receipt||!allowed()||!/^[a-f0-9-]{36}$/.test(receipt.id)||!(Date.now()-receipt.at>=0&&Date.now()-receipt.at<120000))return;
  window.fbq('trackSingle',pixel,'CompleteRegistration',{content_name:'WonderLang demo',...fields(receipt)},{eventID:receipt.id});
 }catch{}
}
async function syncPixel() {
  if (!allowed()) {
    if (viewed && !revoked) {
      window.fbq('consent', 'revoke');
      revoked = true;
    }
    return;
  }
  if (revoked) {
    window.fbq('consent', 'grant');
    revoked = false;
  }
  if (viewed) return;
  try {
    await loadMetaPixel(window, document);
    if (viewed || !allowed()) return;
    if(document.getElementById?.('consent') && window.wlExperiment===undefined)return;
    // Keep signup and contact form data out of automatic event matching.
    window.fbq('set', 'autoConfig', false, pixel);
    window.fbq('init', pixel);
    window.fbq('trackSingle', pixel, 'PageView',fields(window.wlExperiment||receiptData()));
    viewed = true;
    registration();
  } catch {
    // A blocked Pixel must never interfere with the page or checkout.
  }
}

function start() {
  // Homepage buttons save the decision synchronously before the click bubbles.
  document.addEventListener('click', event => {
    if (event.target.closest?.('[data-consent]')) void syncPixel();
  });
  window.addEventListener('storage', syncPixel);
  window.addEventListener('pageshow', syncPixel);
  window.addEventListener('wl-measurement-changed', syncPixel);
  void syncPixel();
  // Supporting pages can be a visitor's first entry point. They do not load
  // the homepage controller, so apply the shared banner setting here too.
  if (!document.getElementById('consent') && !query.has('variant') &&
      navigator.globalPrivacyControl !== true && query.get('metaOptOut') !== '1') {
    fetch('/.netlify/functions/website-experiment', {cache:'no-store',signal:AbortSignal.timeout(6000)})
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (data?.hideBanner !== true) return;
        try { if(localStorage.getItem('wl_measurement')==='no')return; localStorage.setItem('wl_measurement', 'yes'); } catch { return; }
        void syncPixel();
      }).catch(() => {});
  }
}
if (eligible) {
  if (document.prerendering) document.addEventListener('prerenderingchange', start, {once:true});
  else start();
}
// No real Pixel, consent changes, email collection or ad identifiers in the simulator.
if(window.top===window&&['A','B'].includes(query.get('variant'))&&query.get('simulate')==='accepted'){
 const panel=document.createElement('output');
 panel.style.cssText='display:block;position:sticky;top:0;z-index:101;padding:10px;background:#231738;color:white;text-align:center';
 document.body.prepend(panel);
 const events=[];
 const log=name=>{events.push(name);panel.textContent='Test only · '+events.join(' → ')};
 log('PageView');
 window.addEventListener('wl-simulated-signup',()=>log('CompleteRegistration'));
}
