import {it,expect} from 'vitest';
import {websiteSessionSchema,websiteSessionParams} from '../src/providers/stripe/website-session.js';
import locales from '../catalog/website-checkout-locales.json';
it.each(['app_A','app_B','net','demo'])('preserves %s without marketing identifiers',storefront=>{
 for(const locale of Object.keys(locales)){
  for(const selection of [{offer:'premium',delivery:'steam'},{offer:'mobile_monthly',mobilePlatform:'android'}]){
   const req=websiteSessionSchema.parse({storefront,locale,currency:'EUR',requestId:'11111111-1111-4111-8111-111111111111',attribution:{metaOptOut:'1'},...selection});
   const params=websiteSessionParams(req,'price_example','https://wonderlang.app');
   expect(params.metadata?.wl_storefront).toBe(storefront);
   expect((params.payment_intent_data??params.subscription_data)?.metadata?.wl_storefront).toBe(storefront);
  }
 }
});
