import type {Firestore} from 'firebase-admin/firestore';
import type Stripe from 'stripe';
import defaults from '../../catalog/website-prices.json' with {type:'json'};
import adventurerText from '../../catalog/website-adventurer-locales.json' with {type:'json'};
import {websitePriceId,websiteStripeClient} from '../providers/stripe/website-config.js';
import {adventurerRegionalPrices,stripeMinorAmount,stripeMajorAmount} from '../domain/regional-pricing.js';
import {HttpError} from '../http/auth.js';
import {ADVENTURER_NAME} from '../domain/website-offers.js';
import {sha256} from '../infrastructure/ids.js';
import {recordAdminAudit,type AdminActor} from '../admin/audit.js';

export const desktopKinds=['single','polyglot','premium'] as const;
export type DesktopKind=typeof desktopKinds[number];
export function assertDesktopKind(kind:string): asserts kind is DesktopKind {
 if(!desktopKinds.includes(kind as DesktopKind))throw new HttpError(400,'Mobile prices remain managed in Google Play and App Store Connect. Choose a desktop website product.');
}
export type WebsitePriceTable=Record<string,string[]>;
export interface WebsitePriceChange {unitAmount?:number;currency?:string;percentChange?:number;}
export function stripePriceAmounts(regional:Record<string,string>) {
 return {
  currency:'usd',unit_amount:stripeMinorAmount('USD',regional.USD!),tax_behavior:'inclusive' as const,
  currency_options:Object.fromEntries(Object.entries(regional).filter(([code])=>code!=='USD')
   .map(([code,amount])=>[code.toLowerCase(),{unit_amount:stripeMinorAmount(code,amount),tax_behavior:'inclusive' as const}])),
 };
}
export function proposedWebsitePrices(prices:WebsitePriceTable,kind:DesktopKind,change:WebsitePriceChange){
 assertDesktopKind(kind);
 const regional=Object.fromEntries(Object.entries(prices).map(([code,values])=>[code,values[desktopKinds.indexOf(kind)]!]));
 if(change.percentChange!==undefined){
  const p=change.percentChange;
  if(change.unitAmount!==undefined||change.currency!==undefined||!Number.isFinite(p)||p===0||p<=-100||p>1000||Math.abs(p*100-Math.round(p*100))>0.000001)throw new HttpError(400,'Enter a nonzero percentage above -100 and up to 1000, with at most two decimal places.');
  for(const [currency,amount] of Object.entries(regional)){
   const increment=currency==='KWD'?10:1;
   const value=Math.round(stripeMinorAmount(currency,amount)*(10000+Math.round(p*100))/10000/increment)*increment;
   if(value<1||value>100_000_000)throw new HttpError(400,`The resulting ${currency} price is out of range.`);
   regional[currency]=stripeMajorAmount(currency,value);
  }
 }else{
  const currency=change.currency?.toUpperCase()??'',value=change.unitAmount;
  if(!Object.hasOwn(prices,currency)||!Number.isSafeInteger(value)||value!<1||value!>100_000_000)throw new HttpError(400,'Invalid website price or currency.');
  if(currency==='KWD'&&value!%10!==0)throw new HttpError(400,'Enter KWD prices in increments of 0.01.');
  regional[currency]=stripeMajorAmount(currency,value!);
 }
 return regional;
}
export class WebsiteCatalogService {
 constructor(private db:Firestore,private client?:Stripe){}
 private ref(){return this.db.collection('configuration').doc('websiteCatalog');}
 async get(){
  const snap=await this.ref().get(),stored=snap.data();
  const prices=structuredClone(defaults) as WebsitePriceTable;
  const priceIds=Object.fromEntries(desktopKinds.map(k=>[k,websitePriceId(k)])) as Record<DesktopKind,string>;
  for(const kind of desktopKinds){
   const saved=stored?.offers?.[kind];if(!saved)continue;
   if(!/^price_/.test(saved.stripePriceId))throw new Error('Invalid website price configuration.');
   priceIds[kind]=saved.stripePriceId;
   for(const currency of Object.keys(prices)){
    const amount=saved.regionalPrices?.[currency];
    if(typeof amount!=='string'||!/^\d+(\.\d{1,3})?$/.test(amount)||stripeMinorAmount(currency,amount)<1)throw new Error('Invalid website regional price configuration.');
    prices[currency]![desktopKinds.indexOf(kind)]=amount;
   }
  }
  const adventurer = stored?.offers?.adventurer;
  const adventurerPriceId = typeof adventurer?.stripePriceId === 'string' && /^price_/.test(adventurer.stripePriceId) ? adventurer.stripePriceId as string : null;
  const adventurerPrices = adventurerRegionalPrices(Object.fromEntries(Object.entries(prices).map(([code, values])=>[code,values[1]!])));
  return {revision:Number(stored?.revision??0),prices,priceIds,adventurerPrices,adventurerPriceId,
   adventurerAvailable: Boolean(adventurerPriceId && process.env.WEBSITE_ADVENTURER_ENABLED === 'true')};
 }
 async status(){
  const c=await this.get();
  const offers=Object.fromEntries(desktopKinds.map((k,i)=>[k,{stripePriceId:c.priceIds[k],unitAmount:stripeMinorAmount('USD',c.prices.USD![i]!),currency:'USD',recurring:false}])) as Record<DesktopKind,{stripePriceId:string;unitAmount:number;currency:string;recurring:boolean}>;
  return {revision:c.revision,regionalPrices:Object.fromEntries(desktopKinds.map((k,i)=>[k,Object.fromEntries(Object.entries(c.prices).map(([code,amounts])=>[code,amounts[i]!]))])) as Record<DesktopKind,Record<string,string>>,...offers,
   adventurer: {regionalPrices:c.adventurerPrices, stripePriceId:c.adventurerPriceId, available:c.adventurerAvailable}};
 }
 async provisionAdventurer(actor:AdminActor, now:Date) {
  const current = await this.get();
  if(current.adventurerPriceId)return this.status();
  const client = this.client ?? websiteStripeClient();
  const productId = 'prod_wonderlang_adventurer';
  const product = await client.products.retrieve(productId).catch(error=>{
   if(error.code!=='resource_missing')throw error;
   return client.products.create({id:productId,
    name:ADVENTURER_NAME,tax_code:'txcd_10201001',
    description:adventurerText.en,
    metadata:{wl_website_offer:'adventurer'},
   },{idempotencyKey:'wonderlang-website-adventurer-product-v1'});
  });
  if(!product.livemode||!product.active||product.metadata.wl_website_offer!=='adventurer')throw new Error('Expected the active live Polyglot (Multiplatform) product.');
  const lookup = `wonderlang-adventurer-${sha256(JSON.stringify(current.adventurerPrices))}`;
  const matches = await client.prices.list({product:product.id,lookup_keys:[lookup],active:true,expand:['data.currency_options'],limit:2});
  const price = matches.data[0] ?? await client.prices.create({
   product:product.id,...stripePriceAmounts(current.adventurerPrices),
   lookup_key:lookup,metadata:{wl_website_offer:'adventurer'},expand:['currency_options'],
  },{idempotencyKey:lookup});
  const valid = Object.entries(current.adventurerPrices).every(([currency,amount])=>{
   const option=price.currency_options?.[currency.toLowerCase()];
   return option?.tax_behavior==='inclusive' && option.unit_amount===stripeMinorAmount(currency,amount);
  });
  if(!price.livemode||!price.active||price.type!=='one_time'||!valid)throw new Error('Expected the active live Polyglot (Multiplatform) price in every website currency.');
  await this.db.runTransaction(async tx=>{
   const fresh=await tx.get(this.ref()),data=fresh.data();
   if(data?.offers?.adventurer?.stripePriceId)return;
   if(Number(data?.revision??0)!==current.revision)throw new HttpError(409,'Prices changed during setup. Retry Polyglot (Multiplatform) setup.');
   tx.set(this.ref(),{revision:current.revision+1,offers:{...(data?.offers??{}),adventurer:{stripePriceId:price.id}},
    updatedAt:now.toISOString(),updatedBy:actor.uid});
   await recordAdminAudit({db:this.db,actor,action:'catalog.adventurer.provision',targetType:'stripe-price',targetId:price.id,
    summary:'Created the Polyglot (Multiplatform) website price',now,transaction:tx});
  });
  return this.status();
 }
 async changePrice(input:WebsitePriceChange&{kind:DesktopKind;expectedRevision:number;actorUid:string;now:Date}){
  assertDesktopKind(input.kind);
  const current=await this.get();
  const regional=proposedWebsitePrices(current.prices,input.kind,input);
  if(current.revision!==input.expectedRevision)throw new HttpError(409,'Prices changed since preview. Refresh and preview again.');
  const client=this.client??websiteStripeClient();
  const old=await client.prices.retrieve(current.priceIds[input.kind]);
  if(!old.active||!old.livemode||old.type!=='one_time')throw new Error('Expected an active live one-time website price.');
  const created=await client.prices.create({product:typeof old.product==='string'?old.product:old.product.id,...stripePriceAmounts(regional),
   metadata:{wl_website_offer:input.kind,wl_catalog_revision:String(current.revision+1),wl_changed_by:input.actorUid}},
   {idempotencyKey:`website-price:${input.expectedRevision}:${input.kind}:${input.currency??'all'}:${input.percentChange??input.unitAmount}`});
  let adventurerPriceId = current.adventurerPriceId;
  if(input.kind==='polyglot' && adventurerPriceId){
   const next = adventurerRegionalPrices(regional);
   if(JSON.stringify(next)!==JSON.stringify(current.adventurerPrices)){
    const previous = await client.prices.retrieve(adventurerPriceId);
    if(!previous.livemode||!previous.active||previous.type!=='one_time')throw new Error('Expected an active Polyglot (Multiplatform) price.');
    const replacement = await client.prices.create({
     product:typeof previous.product==='string'?previous.product:previous.product.id,...stripePriceAmounts(next),metadata:{wl_website_offer:'adventurer'},
    },{idempotencyKey:`wonderlang-website-adventurer-price-edit:${input.expectedRevision}:${sha256(JSON.stringify(next))}`});
    adventurerPriceId=replacement.id;
   }
  }
  // Keep old prices for open checkouts and historical payments. Concurrent losers
  // may share Stripe's idempotency key, so never deactivate the created price here.
  await this.db.runTransaction(async tx=>{
   const fresh=await tx.get(this.ref());
   if(Number(fresh.data()?.revision??0)!==input.expectedRevision)throw new HttpError(409,'Another price change won. Refresh before trying again.');
   tx.set(this.ref(),{revision:current.revision+1,offers:{...(fresh.data()?.offers??{}),[input.kind]:{stripePriceId:created.id,regionalPrices:regional},
    ...(adventurerPriceId?{adventurer:{stripePriceId:adventurerPriceId}}:{})},updatedAt:input.now.toISOString(),updatedBy:input.actorUid});
  });
  return this.status();
 }
}
