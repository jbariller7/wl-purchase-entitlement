import type Stripe from 'stripe';
import type {Firestore} from 'firebase-admin/firestore';
import {z} from 'zod';
import {stripePriceAmounts,WebsiteCatalogService} from './catalog/website-service.js';
import {sha256} from './infrastructure/ids.js';
import {HttpError} from './http/auth.js';
import {stripeMinorAmount} from './domain/regional-pricing.js';
import text from '../catalog/beyond-preorders.json' with {type:'json'};

const flow='beyond-preorder-v1';
const names={single:'WonderLang Beyond Single Platform',multi:'WonderLang Beyond Multiplatform Adventure'};
const platforms={steam:'PC/Mac Steam',itch:'PC/Mac itch.io (DRM-free)',ios:'iOS',android:'Android'};
export const selection=z.object({
 edition:z.enum(['single','multi']),platform:z.enum(['steam','itch','ios','android'])
}).refine(v=>v.edition==='single'||['steam','itch'].includes(v.platform));
const inputSchema=selection.and(z.object({currency:z.string().regex(/^[A-Z]{3}$/),amount:z.number().int().positive(),
 locale:z.enum(Object.keys(text) as [keyof typeof text,...(keyof typeof text)[]]),requestId:z.string().uuid()}));

export async function catalog(db:Firestore){
 const c=await new WebsiteCatalogService(db).get();
 return {single:Object.fromEntries(Object.entries(c.prices).map(([k,a])=>[k,a[1]!])),multi:c.adventurerPrices};
}

async function provision(stripe:Stripe,edition:keyof typeof names,prices:Record<string,string>){
 const id='prod_wl_beyond_preorder_'+edition;
 const key=id+'_'+sha256(JSON.stringify(prices));
 const existing=await stripe.prices.list({lookup_keys:[key],active:true,limit:1});
 let price=existing.data[0];
 if(!price){
  const product=await stripe.products.retrieve(id).catch(e=>{
   if(e.code!=='resource_missing')throw e;
   return stripe.products.create({id,name:names[edition],tax_code:'txcd_10201001',
    description:'Pre-order • Summer 2027 (target June). Delivery within 48 hours of release. Cancel anytime via orders@wonderlang.app.',
    metadata:{wl_checkout_flow:flow,edition}},{idempotencyKey:id});
  });
  if(!product.active||product.metadata.wl_checkout_flow!==flow)throw Error('Inactive Beyond product');
  price=await stripe.prices.create({product:id,...stripePriceAmounts(prices),lookup_key:key},{idempotencyKey:key});
 }
 if(!price.livemode||price.product!==id||price.type!=='one_time')throw Error('Unexpected Beyond price');
 return price.id;
}
export async function startBeyond(db:Firestore,stripe:Stripe,origin:string,body:unknown){
 const input=inputSchema.safeParse(body);
 if(!input.success)throw new HttpError(400,'Invalid preorder');
 const {edition,platform,currency,locale,amount,requestId}=input.data;
 const prices=(await catalog(db))[edition];
 if(!prices[currency]||stripeMinorAmount(currency,prices[currency]!)!==amount)throw new HttpError(409,'Price changed');
 const price=await provision(stripe,edition,prices);
 const metadata={wl_checkout_flow:flow,edition,platform,locale,amount:String(amount),currency};
 const url=origin+'/?lang='+locale;
 const result=await stripe.checkout.sessions.create({mode:'payment',metadata,payment_intent_data:{metadata},
  currency:currency.toLowerCase(),line_items:[{price,quantity:1}],automatic_tax:{enabled:true},
  custom_text:{submit:{message:platforms[platform]+(edition==='multi'?' + iOS + Android':'')+'\n'+text[locale][7]}},
  success_url:url+'&beyond_order={CHECKOUT_SESSION_ID}#beyond',cancel_url:url+'#beyond'
 },{idempotencyKey:flow+'-'+requestId});
 return {url:result.url};
}

export async function saveBeyond(db:Firestore,s:Stripe.Checkout.Session){
 const m=s.metadata;
 if(!s.livemode||m?.wl_checkout_flow!==flow||s.mode!=='payment'||s.payment_status!=='paid')return false;
 const pi=typeof s.payment_intent==='string'?s.payment_intent:s.payment_intent?.id;
 const email=s.customer_details?.email?.trim().toLowerCase();
 const {edition,platform}=selection.parse(m);
 if(!pi||!email||!s.amount_total||s.amount_total!==Number(m.amount)||s.currency?.toUpperCase()!==m.currency)throw Error('Incomplete Beyond payment');
 const ref=db.collection('beyondPreorders').doc(pi);
 await db.runTransaction(async tx=>{
  const prior=(await tx.get(ref)).data();
  if(prior?.sessionId)return;
  tx.set(ref,{sessionId:s.id,email,edition,platform,mobile:edition==='multi'?['ios','android']:platform==='ios'||platform==='android'?[platform]:[],
    locale:m.locale,amount:s.amount_total,currency:s.currency,paidAt:new Date().toISOString(),
    status:prior?.status??'awaiting_release'},{merge:true});
 });
 return true;
}

export async function beyondEvent(db:Firestore,stripe:Stripe,event:Stripe.Event){
 if(!event.livemode)return false;
 if(event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded'){
  const session=event.data.object;
  if(session.metadata?.wl_checkout_flow!==flow)return false;
  await saveBeyond(db,session);return true;
 }
 if(event.type!=='charge.refunded'&&event.type!=='charge.dispute.created')return false;
 const charge=event.type==='charge.refunded'?event.data.object:event.data.object.charge;
 const c=typeof charge==='string'?await stripe.charges.retrieve(charge):charge;
 const pi=typeof c.payment_intent==='string'?c.payment_intent:c.payment_intent?.id;
 if(!pi||c.metadata?.wl_checkout_flow!==flow)return false;
 const status=event.type==='charge.dispute.created'?'disputed':c.refunded?'refunded':'partial_refund_review';
 const ref=db.collection('beyondPreorders').doc(pi);
 await db.runTransaction(async tx=>{
  if((await tx.get(ref)).data()?.status!=='refunded')tx.set(ref,{status,updatedAt:new Date().toISOString()},{merge:true});
 });
 return true;
}
