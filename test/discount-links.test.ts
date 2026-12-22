import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import type { Firestore } from "firebase-admin/firestore";
import { DiscountLinks, discountLinkSchema, assertDiscountAvailable, applyDiscountToSession, discountForOffer, type DiscountLink } from "../src/providers/stripe/discount-links.js";
import { websitePriceId } from '../src/providers/stripe/website-config.js';
import { websiteSessionSchema, websiteSessionParams } from "../src/providers/stripe/website-session.js";
import prices from "../catalog/website-prices.json" with {type:"json"};
import locales from "../catalog/website-checkout-locales.json" with {type:"json"};
import text from "../catalog/website-discount-locales.json" with {type:"json"};

const now=new Date("2026-09-23T10:00:00Z"),id="550e8400-e29b-41d4-a716-446655440001";
const input=discountLinkSchema.parse({id,name:"Autumn newsletter",offer:"premium",percentOff:25,locale:"fr",currency:"EUR",delivery:"steam",expiresAt:"2026-10-01T10:00:00Z"});
const link:DiscountLink={...input,active:true,ready:true,couponId:"coupon_campaign",createdAt:now.toISOString(),updatedAt:now.toISOString()};
const actor={uid:"admin",email:"owner@example.com"};
function fixture(){
 const records=new Map<string,any>();let next=0;
 const ref=(path:string):any=>({id:path.split('/').at(-1),path,get:async()=>({exists:records.has(path),data:()=>records.get(path)}),set:async(v:any)=>records.set(path,v),create:async(v:any)=>{if(records.has(path))throw Error('Exists');records.set(path,v);},update:async(v:any)=>records.set(path,{...records.get(path),...v}),delete:async()=>records.delete(path)});
 const collection=(path:string,filters:any[]=[]):any=>({doc:(key:string)=>ref(path+'/'+(key||String(++next))),where:(...f:any[])=>collection(path,[...filters,f]),orderBy:()=>collection(path,filters),limit:()=>collection(path,filters),get:async()=>{const docs=[...records].filter(([p,v])=>p.startsWith(path+'/')&&!p.slice(path.length+1).includes('/')&&filters.every(([key,op,value])=>op==='=='?v[key]===value:v[key]<=value)).map(([p,v])=>({id:p.split('/').at(-1),ref:ref(p),data:()=>v}));return {docs,size:docs.length};}});
 const db={collection,runTransaction:async(fn:any)=>fn({get:(r:any)=>r.get(),create:(r:any,v:any)=>r.create(v),update:(r:any,v:any)=>r.update(v),set:(r:any,v:any)=>r.set(v)})};
 const stripe={prices:{retrieve:vi.fn(async()=>({active:true,livemode:true,product:'prod_premium'}))},coupons:{create:vi.fn(async(..._args:unknown[])=>({id:'coupon'})),retrieve:vi.fn()},checkout:{sessions:{retrieve:vi.fn(async(id:string)=>({id,status:'open'})),expire:vi.fn(async()=>({status:'expired'}))}}};
 return {records,stripe,service:new DiscountLinks(db as unknown as Firestore,stripe as unknown as Stripe,'https://wonderlang.app')};
}
describe('discount campaigns',()=>{
 it('requires valid percentages for exactly the selected website products',()=>{
  const sale={...input,channel:'website',offers:['premium','polyglot'],percentOffByOffer:{premium:25,polyglot:40}};
  expect(discountLinkSchema.safeParse(sale).success).toBe(true);
  for(const map of [{premium:25},{premium:25,polyglot:40,single:10},{premium:20,polyglot:40},{premium:25,polyglot:0},{premium:25,polyglot:101},{premium:25,polyglot:12.5}])expect(discountLinkSchema.safeParse({...sale,percentOffByOffer:map}).success).toBe(false);
  expect(discountLinkSchema.safeParse({...input,percentOffByOffer:{premium:25}}).success).toBe(false);
 });
 it('uses each product percentage in Stripe, public sales and checkout text in every currency',async()=>{
  const f=fixture(),rates={premium:25,polyglot:40,mobile_monthly:10};
  const offers=Object.keys(rates) as (keyof typeof rates)[];
  const sale=discountLinkSchema.parse({...input,channel:'website',offers,percentOffByOffer:rates,mobilePlatform:'android'});
  const created=await f.service.create(sale,actor,now);
  await f.service.setWebsiteSale(id,true,actor,now);
  expect((await f.service.saleCampaigns(now)).map(c=>[c.offer,c.percentOff])).toEqual(offers.map(o=>[o,rates[o]]));
  for(const [i,offer] of offers.entries()){
   expect(f.stripe.coupons.create.mock.calls[i]![0]).toMatchObject({percent_off:rates[offer]});
   for(const currency of Object.keys(prices)){
    const request=websiteSessionSchema.parse({offer,delivery:offer==='mobile_monthly'?undefined:'steam',mobilePlatform:offer==='mobile_monthly'?'android':undefined,locale:'en',currency,requestId:id});
    const params=websiteSessionParams(request,websitePriceId(offer),'https://wonderlang.app');
    applyDiscountToSession(params,created,'https://wonderlang.app',now);
    expect(params.discounts).toEqual([{coupon:created.couponIds![offer]}]);
    expect(params.custom_text?.submit?.message).toContain('−'+rates[offer]+'%');
   }
  }
 });

 it('reads a shared campaign once while preserving every published offer',async()=>{
  const f=fixture();
  const multi={...link,channel:'website',offers:['premium','polyglot'],couponIds:{premium:'coupon_p',polyglot:'coupon_l'}} as DiscountLink;
  f.records.set('websiteSaleSelections/premium',{campaignId:id});
  f.records.set('websiteSaleSelections/polyglot',{campaignId:id});
  f.records.set('websiteDiscountLinks/'+id,multi);
  const get=vi.spyOn(f.service,'get');
  const results=await f.service.saleCampaigns(now);
  expect(get).toHaveBeenCalledTimes(1);
  expect(results.map(r=>r.offer)).toEqual(['premium','polyglot']);
 });
 it('validates multiple website products without broadening newsletter links',()=>{
  const multi={...input,channel:'website',offers:['premium','mobile_monthly'],duration:'repeating',durationMonths:3,mobilePlatform:'android'};
  expect(discountLinkSchema.safeParse(multi).success).toBe(true);
  for(const changes of [{offers:[]},{offers:['premium','premium']},{offers:['polyglot']},{channel:'newsletter'},{offers:['premium'],duration:'forever'}])expect(discountLinkSchema.safeParse({...multi,...changes}).success).toBe(false);
 });
 it('provisions each product once with separate monthly terms and currency-independent coupons',async()=>{
  const f=fixture(),offers=['premium','mobile_monthly','mobile_permanent'] as const;
  f.stripe.prices.retrieve.mockImplementation(async(...args:unknown[])=>({active:true,livemode:true,product:'prod_'+args[0]}));
  const multi=discountLinkSchema.parse({...input,channel:'website',offers:[...offers],duration:'repeating',durationMonths:3,mobilePlatform:'android'});
  const created=await f.service.create(multi,actor,now);
  await f.service.create({...multi,offers:[...offers]},actor,now);
  expect(f.stripe.coupons.create).toHaveBeenCalledTimes(3);
  for(const [i,offer] of offers.entries()){
   expect(f.stripe.coupons.create.mock.calls[i]![0]).toMatchObject({id:created.couponIds![offer],name:input.name,percent_off:25,duration:offer==='mobile_monthly'?'repeating':'once',applies_to:{products:['prod_'+websitePriceId(offer)]}});
   const projected=discountForOffer(created,offer);
   expect(projected.durationMonths).toBe(offer==='mobile_monthly'?3:undefined);
   expect(projected.delivery).toBe(offer==='premium'?'steam':undefined);
   expect(projected.mobilePlatform).toBe(offer==='premium'?undefined:'android');
   for(const currency of Object.keys(prices)){
    const request=websiteSessionSchema.parse({offer,delivery:offer==='premium'?'steam':undefined,mobilePlatform:offer==='premium'?undefined:'android',locale:'en',currency,requestId:id});
    expect(()=>assertDiscountAvailable(created,now,request)).not.toThrow();
    const params=websiteSessionParams(request,websitePriceId(offer),'https://wonderlang.app');
    applyDiscountToSession(params,created,'https://wonderlang.app',now);
    expect(params.discounts).toEqual([{coupon:created.couponIds![offer]}]);
    expect(params.metadata).toMatchObject({wl_website_offer:offer,wl_discount_link:id,wl_ads_owner:'entitlement-v2',wl_checkout_flow:'website-session-v1'});
    expect((params.payment_intent_data??params.subscription_data)?.metadata).toMatchObject({
     wl_discount_link:id,wl_discount_name:created.name,wl_discount_channel:'website',wl_discount_percent:String(projected.percentOff)
    });
    expect(params.currency).toBe(currency.toLowerCase());
    if(offer==='mobile_monthly')expect(params.subscription_data?.trial_period_days).toBe(3);
   }
  }
  const other=websiteSessionSchema.parse({offer:'polyglot',delivery:'steam',locale:'en',currency:'USD',requestId:id});
  expect(()=>assertDiscountAvailable(created,now,other)).toThrow('does not match');
 });
 it('keeps incomplete multi-product setup unpublished and recovers an interrupted Stripe creation',async()=>{
  const f=fixture(),multi=discountLinkSchema.parse({...input,channel:'website',offers:['premium','mobile_permanent']});
  f.stripe.coupons.create.mockResolvedValueOnce({id:'coupon'}).mockRejectedValueOnce(Error('network error'));
  f.stripe.coupons.retrieve.mockRejectedValueOnce(Error('coupon not found'));
  await expect(f.service.create(multi,actor,now)).rejects.toThrow('network error');
  expect(await f.service.get(id)).toMatchObject({ready:false,active:false});
  await expect(f.service.setWebsiteSale(id,true,actor,now)).rejects.toThrow('no longer');
  f.stripe.coupons.create.mockRejectedValueOnce(Error('coupon already exists'));
  f.stripe.coupons.retrieve.mockResolvedValueOnce({valid:true,metadata:{wl_discount_link:id},percent_off:25,duration:'once',applies_to:{products:['prod_premium']}});
  expect(await f.service.provision(id,actor,now)).toMatchObject({ready:true,active:true,couponIds:{premium:`wl_campaign_${id}`,mobile_permanent:`wl_campaign_${id}_mobile_permanent`}});
 });
 it('publishes all selected products and replaces only overlapping product sessions',async()=>{
  const f=fixture(),second='550e8400-e29b-41d4-a716-446655440002';
  const multi=await f.service.create(discountLinkSchema.parse({...input,channel:'website',offers:['premium','mobile_monthly'],duration:'forever',mobilePlatform:'android'}),actor,now);
  await f.service.setWebsiteSale(id,true,actor,now);
  const publicSales=await f.service.saleCampaigns(now);
  expect(publicSales.map(c=>[c.offer,c.duration])).toEqual([['premium','once'],['mobile_monthly','forever']]);
  for(const offer of ['premium','mobile_monthly'] as const){
   const projected=discountForOffer(multi,offer);
   await expect(f.service.assertPublished(projected)).resolves.toBeUndefined();
   await f.service.registerSession(projected,{id:'cs_'+offer,status:'open',expires_at:now.getTime()/1000+3600} as Stripe.Checkout.Session,now);
  }
  f.records.set('websiteDiscountLinks/'+second,{...link,id:second,channel:'website'});
  await f.service.setWebsiteSale(second,true,actor,now);
  expect(f.stripe.checkout.sessions.expire).toHaveBeenCalledExactlyOnceWith('cs_premium');
  expect(f.records.has('websiteDiscountSessions/cs_mobile_monthly')).toBe(true);
  expect((await f.service.saleCampaigns(now)).map(c=>[c.offer,c.id])).toEqual([['premium',second],['mobile_monthly',id]]);
  await expect(f.service.assertPublished(discountForOffer(multi,'premium'))).rejects.toThrow('no longer published');
  await f.service.setWebsiteSale(id,false,actor,now);
  expect((await f.service.saleCampaigns(now)).map(c=>c.id)).toEqual([second]);
  expect(f.stripe.checkout.sessions.expire).toHaveBeenCalledWith('cs_mobile_monthly');
 });
 it('deactivation and expiry stop every product in a campaign',async()=>{
  const f=fixture();await f.service.create(discountLinkSchema.parse({...input,channel:'website',offers:['premium','mobile_permanent']}),actor,now);
  await f.service.setWebsiteSale(id,true,actor,now);
  expect(await f.service.saleCampaigns(now)).toHaveLength(2);
  expect(await f.service.saleCampaigns(new Date(input.expiresAt!))).toEqual([]);
  await f.service.setActive(id,false,actor,now);
  expect(await f.service.saleCampaigns(now)).toEqual([]);
  await f.service.setActive(id,true,actor,now);
  expect(await f.service.saleCampaigns(now)).toHaveLength(2);
 });
 it('extends a published sale in place and prepares Stripe coupons for the new deadline',async()=>{
  const f=fixture();
  const sale=discountLinkSchema.parse({...input,channel:'website',offers:['premium','polyglot'],percentOffByOffer:{premium:25,polyglot:40}});
  const created=await f.service.create(sale,actor,now);
  await f.service.setWebsiteSale(id,true,actor,now);
  const expiresAt='2026-10-14T10:00:00.000Z';
  const edited=await f.service.editWebsiteSale(id,{sale:{...sale,expiresAt},expectedUpdatedAt:created.updatedAt},actor,now);
  expect(edited).toMatchObject({id,expiresAt,active:true,ready:true,url:created.url,createdAt:created.createdAt});
  expect(edited.couponId).not.toBe(created.couponId);
  expect(f.stripe.coupons.create.mock.calls.slice(2).map(([params])=>params)).toEqual([
   expect.objectContaining({percent_off:25,redeem_by:Date.parse(expiresAt)/1000}),
   expect.objectContaining({percent_off:40,redeem_by:Date.parse(expiresAt)/1000}),
  ]);
  expect((await f.service.saleCampaigns(new Date(input.expiresAt!))).map(c=>[c.offer,c.couponId])).toEqual([
   ['premium',edited.couponIds!.premium],['polyglot',edited.couponIds!.polyglot],
  ]);
  expect((await f.service.list()).saleSelections).toEqual({premium:id,polyglot:id});
  expect([...f.records.values()].find(row=>row.action==='discount-link.edit-website-sale')).toMatchObject({targetId:id,metadata:{previousExpiry:input.expiresAt,expiresAt}});
 });
 it('shortens open checkout deadlines and leaves newly added products unpublished',async()=>{
  const f=fixture();
  const sale=discountLinkSchema.parse({...input,channel:'website',offers:['premium','polyglot'],expiresAt:null});
  const created=await f.service.create(sale,actor,now);
  await f.service.setWebsiteSale(id,true,actor,now);
  for(const offer of ['premium','polyglot'] as const){
   await f.service.registerSession(discountForOffer(created,offer),{id:'cs_'+offer,status:'open',expires_at:now.getTime()/1000+3600} as Stripe.Checkout.Session,now);
  }
  const expiresAt='2026-09-23T10:15:00.000Z';
  const edit={...sale,offers:['premium','single'] as ('premium'|'single')[],expiresAt};
  const updated=await f.service.editWebsiteSale(id,{sale:edit,expectedUpdatedAt:created.updatedAt},actor,now);
  expect((await f.service.saleCampaigns(now)).map(c=>c.offer)).toEqual(['premium']);
  expect(f.records.get('websiteDiscountSessions/cs_premium')).toMatchObject({closeAfter:expiresAt});
  await f.service.closeDueSessions(new Date(Date.parse(updated.updatedAt)));
  expect(f.stripe.checkout.sessions.expire).toHaveBeenCalledExactlyOnceWith('cs_polyglot');
  await f.service.closeDueSessions(new Date(expiresAt));
  expect(f.stripe.checkout.sessions.expire).toHaveBeenLastCalledWith('cs_premium');
  await expect(f.service.registerSession(created,{id:'cs_stale_terms',status:'open',expires_at:now.getTime()/1000+3600} as Stripe.Checkout.Session,now)).rejects.toThrow('sale has changed');
  expect(f.stripe.checkout.sessions.expire).toHaveBeenLastCalledWith('cs_stale_terms');
 });
 it('keeps the original public sale if Stripe preparation fails and rejects stale or newsletter edits',async()=>{
  const f=fixture();
  const sale=discountLinkSchema.parse({...input,channel:'website'});
  const created=await f.service.create(sale,actor,now);
  await f.service.setWebsiteSale(id,true,actor,now);
  const edit={sale:{...sale,percentOff:35,expiresAt:null},expectedUpdatedAt:created.updatedAt};
  f.stripe.coupons.create.mockRejectedValueOnce(Error('temporary Stripe error'));
  f.stripe.coupons.retrieve.mockRejectedValueOnce(Error('coupon not found'));
  await expect(f.service.editWebsiteSale(id,edit,actor,now)).rejects.toThrow('temporary Stripe error');
  expect(await f.service.saleCampaigns(now)).toEqual([expect.objectContaining({percentOff:25,couponId:created.couponId})]);
  const updated=await f.service.editWebsiteSale(id,edit,actor,now);
  expect(f.stripe.coupons.create.mock.calls[1]).toEqual(f.stripe.coupons.create.mock.calls[2]);
  expect(updated).toMatchObject({percentOff:35,expiresAt:null});
  expect(f.stripe.coupons.create.mock.calls[2]![0]).not.toHaveProperty('redeem_by');
  await expect(f.service.editWebsiteSale(id,edit,actor,now)).rejects.toThrow('changed while you were editing');
  f.records.set('websiteDiscountLinks/'+id,link);
  await expect(f.service.editWebsiteSale(id,edit,actor,now)).rejects.toThrow('Only the selected website sale');
 });
 it('retains an already issued checkout deadline when the published sale is extended',async()=>{
  const f=fixture(),sale=discountLinkSchema.parse({...input,channel:'website',expiresAt:'2026-09-23T10:15:00.000Z'});
  const created=await f.service.create(sale,actor,now);
  await f.service.setWebsiteSale(id,true,actor,now);
  const session={id:'cs_before_extension',status:'open',expires_at:now.getTime()/1000+1800} as Stripe.Checkout.Session;
  await f.service.registerSession(created,session,now);
  const extended=await f.service.editWebsiteSale(id,{sale:{...sale,expiresAt:null},expectedUpdatedAt:created.updatedAt},actor,now);
  await f.service.registerSession(extended,session,new Date('2026-09-23T10:05:00.000Z'));
  expect(f.records.get('websiteDiscountSessions/'+session.id).closeAfter).toBe(sale.expiresAt);
 });
 it('selects demo sales per product and falls back after deactivation or expiry',async()=>{
  const f=fixture();f.records.set('websiteDiscountLinks/'+id,{...link,channel:"website"});
  await f.service.setWebsiteSale(id,true,actor,now);
  expect((await f.service.saleCampaigns(now)).map(c=>c.id)).toEqual([id]);
  expect((await f.service.list()).saleSelections.premium).toBe(id);
  f.records.set('websiteDiscountLinks/'+id,{...link,channel:'website',active:false});
  expect(await f.service.saleCampaigns(now)).toEqual([]);
  await expect(f.service.setWebsiteSale(id,true,actor,now)).rejects.toThrow('no longer');
  f.records.set('websiteDiscountLinks/'+id,{...link,channel:'website'});
  expect(await f.service.saleCampaigns(new Date(link.expiresAt!))).toEqual([]);
  await f.service.setWebsiteSale(id,false,actor,now);
  expect((await f.service.get(id)).active).toBe(true);
  expect(await f.service.saleCampaigns(now)).toEqual([]);
 });
 it('replaces only the selected product and ignores stale remove requests',async()=>{
  const f=fixture(),second='550e8400-e29b-41d4-a716-446655440002',third='550e8400-e29b-41d4-a716-446655440003';
  f.records.set('websiteDiscountLinks/'+id,{...link,channel:'website'});
  f.records.set('websiteDiscountLinks/'+second,{...link,channel:'website',id:second});
  f.records.set('websiteDiscountLinks/'+third,{...link,channel:'website',id:third,offer:'single'});
  await f.service.setWebsiteSale(id,true,actor,now);
  await f.service.setWebsiteSale(third,true,actor,now);
  await f.service.setWebsiteSale(second,true,actor,now);
  await f.service.setWebsiteSale(id,false,actor,now);
  expect((await f.service.saleCampaigns(now)).map(c=>c.id).sort()).toEqual([second,third].sort());
 });
 it('keeps newsletter campaigns out of public sales and rejects unpublished checkout',async()=>{
  const f=fixture();f.records.set('websiteDiscountLinks/'+id,link);
  await expect(f.service.setWebsiteSale(id,true,actor,now)).rejects.toThrow('Only website sales');
  expect(await f.service.saleCampaigns(now)).toEqual([]);
  await expect(f.service.assertPublished(link)).resolves.toBeUndefined();
  const sale={...link,channel:'website' as const};
  await expect(f.service.assertPublished(sale)).rejects.toThrow('no longer published');
  f.records.set('websiteDiscountLinks/'+id,sale);await f.service.setWebsiteSale(id,true,actor,now);
  await expect(f.service.assertPublished(sale)).resolves.toBeUndefined();
  f.records.set('websiteDiscountSessions/cs_public',{campaignId:id,closeAfter:link.expiresAt});
  await f.service.setWebsiteSale(id,false,actor,now);
  expect(f.stripe.checkout.sessions.expire).toHaveBeenCalledWith('cs_public');
  await expect(f.service.registerSession(sale,{id:'cs_race',status:'open',expires_at:now.getTime()/1000+3600} as Stripe.Checkout.Session,now)).rejects.toThrow('no longer published');
 });
 it('rejects new iOS campaigns and makes existing iOS campaign links unavailable',()=>{
  expect(discountLinkSchema.safeParse({...input,delivery:undefined,offer:'mobile_permanent',mobilePlatform:'ios'}).success).toBe(false);
  expect(()=>assertDiscountAvailable({...link,offer:'mobile_permanent',mobilePlatform:'ios'},now)).toThrow(/no longer available/);
 });
 it('applies a named percentage to every currency without changing normal fulfillment metadata',()=>{
  for(const currency of Object.keys(prices)){
   const request=websiteSessionSchema.parse({offer:'premium',delivery:'steam',locale:'fr',currency,requestId:id,campaignId:id});
   const params=websiteSessionParams(request,'price_premium','https://wonderlang.app');
   params.metadata={...params.metadata,wl_request_id:id};
   applyDiscountToSession(params,link,'https://wonderlang.app',now);
   expect(params.discounts).toEqual([{coupon:'coupon_campaign'}]);
   expect(params.allow_promotion_codes).toBeUndefined();
   expect(params.line_items).toEqual([{price:'price_premium',quantity:1}]);
   expect(params.metadata).toMatchObject({wl_checkout_flow:'website-session-v1',wl_ads_owner:'entitlement-v2',wl_request_id:id,wl_website_offer:'premium',wl_desktop_delivery:'steam',wl_discount_link:id});
   expect(params.currency).toBe(currency.toLowerCase());
   expect((params.custom_text?.submit as {message:string}).message).toContain('Autumn newsletter');
   expect(params.success_url).toContain('/shop/complete/');
  }
 });
 it('rejects disabled, expired and tampered campaign selections',()=>{
  const r=websiteSessionSchema.parse({offer:'premium',delivery:'direct',locale:'en',currency:'USD',requestId:id});
  expect(()=>assertDiscountAvailable(link,now,r)).toThrow('does not match');
  expect(()=>assertDiscountAvailable({...link,active:false},now)).toThrow('no longer');
  expect(()=>assertDiscountAvailable({...link,expiresAt:now.toISOString()},now)).toThrow('no longer');
  expect(()=>assertDiscountAvailable({...link,ready:false},now)).toThrow('no longer');
  expect(websiteSessionSchema.safeParse({...r,coupon:'unauthorized'}).success).toBe(false);
 });
 it('creates an idempotent product-limited coupon and keeps the campaign name',async()=>{
  const f=fixture();await f.service.create(input,actor,now);await f.service.create(input,actor,now);
  expect(f.stripe.coupons.create).toHaveBeenCalledOnce();
  expect(f.stripe.coupons.create.mock.calls[0]![0]).toMatchObject({name:input.name,percent_off:25,duration:'once',applies_to:{products:['prod_premium']}});
  await expect(f.service.create({...input,percentOff:50},actor,now)).rejects.toThrow('different settings');
 });
 it('deactivation closes open sessions but honors already completed payments',async()=>{
  const f=fixture();f.records.set('websiteDiscountLinks/'+id,link);
  f.records.set('websiteDiscountSessions/cs_open',{campaignId:id,closeAfter:link.expiresAt});
  f.records.set('websiteDiscountSessions/cs_paid',{campaignId:id,closeAfter:link.expiresAt});
  f.stripe.checkout.sessions.retrieve.mockImplementation(async(id:string)=>({id,status:id==='cs_paid'?'complete':'open'}));
  await f.service.setActive(id,false,actor,now);
  expect((await f.service.get(id)).active).toBe(false);
  expect(f.stripe.checkout.sessions.expire).toHaveBeenCalledExactlyOnceWith('cs_open');
 });
 it('retains failed closures for the scheduled retry',async()=>{
  const f=fixture();f.records.set('websiteDiscountSessions/cs_retry',{campaignId:id,closeAfter:now.toISOString()});
  f.stripe.checkout.sessions.expire.mockRejectedValueOnce(Error('temporary Stripe error'));
  expect(await f.service.closeDueSessions(now)).toEqual({scanned:1,closed:0});
  expect(f.records.has('websiteDiscountSessions/cs_retry')).toBe(true);
  expect(await f.service.closeDueSessions(now)).toEqual({scanned:1,closed:1});
 });
 it('closes a checkout created concurrently with deactivation',async()=>{
  const f=fixture();f.records.set('websiteDiscountLinks/'+id,{...link,active:false});
  await expect(f.service.registerSession(link,{id:'cs_race',status:'open',expires_at:now.getTime()/1000+3600} as Stripe.Checkout.Session,now)).rejects.toThrow('no longer');
  expect(f.stripe.checkout.sessions.expire).toHaveBeenCalledWith('cs_race');
 });
 it('preserves the monthly trial and selected discount duration',async()=>{
  const f=fixture();await f.service.create({...input,delivery:undefined,offer:'mobile_monthly',mobilePlatform:'ios',duration:'repeating',durationMonths:3},actor,now);
  expect(f.stripe.coupons.create.mock.calls[0]![0]).toMatchObject({duration:'repeating',duration_in_months:3});
  const params=websiteSessionParams(websiteSessionSchema.parse({offer:'mobile_monthly',mobilePlatform:'ios',locale:'en',currency:'USD',requestId:id}),'price_monthly','https://wonderlang.app');
  applyDiscountToSession(params,{...link,offer:'mobile_monthly',duration:'forever'},'https://wonderlang.app',now);
  expect(params.subscription_data?.trial_period_days).toBe(3);
  expect(params.subscription_data?.metadata?.wl_checkout_flow).toBe('website-session-v1');
 });
 it('covers every shop language and rejects invalid names, durations and dates',async()=>{
  expect(Object.keys(text).sort()).toEqual(Object.keys(locales).sort());
  for(const values of Object.values(text)){expect(values).toHaveLength(4);expect(values[3]).toContain('{MONTHS}');expect(values.join()).not.toContain('\ufffd');}
  expect(discountLinkSchema.safeParse({...input,name:'a'.repeat(41)}).success).toBe(false);
  expect(discountLinkSchema.safeParse({...input,duration:'forever'}).success).toBe(false);
  await expect(fixture().service.create({...input,expiresAt:now.toISOString()},actor,now)).rejects.toThrow('future');
 });
});
