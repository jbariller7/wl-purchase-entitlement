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
    // Keep signup and contact form data out of automatic event matching.
    window.fbq('set', 'autoConfig', false, pixel);
    window.fbq('init', pixel);
    window.fbq('trackSingle', pixel, 'PageView');
    viewed = true;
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
  void syncPixel();
}
if (eligible) {
  if (document.prerendering) document.addEventListener('prerenderingchange', start, {once:true});
  else start();
}
