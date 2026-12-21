import {randomUUID} from 'node:crypto';
import type Stripe from 'stripe';
import type {LedgerGrant} from '../domain/model.js';
import {isGrantEffective} from '../domain/entitlement-projector.js';
import {HttpError} from '../http/auth.js';
import {queueAccessDelivery} from '../admin/access-delivery.js';
import type {EntitlementStore} from '../infrastructure/entitlement-store.js';
import {sha256} from '../infrastructure/ids.js';

const flow='classic-upgrade-v1';
const collection='classicUpgradeOrders';
type Level='classic'|'multi'|'lifetime'|'unknown';
type Target='multi'|'lifetime';
const products={multi:'multiplatform_adventurer',lifetime:'premium_lifetime_pass'} as const;
export function eligibility(grants:LedgerGrant[],approved=false){
 const active=grants.filter(g=>isGrantEffective(g,Date.now()));
 const owns=(...names:string[])=>active.some(g=>names.includes(g.product));
 const level:Level=owns('premium_lifetime_pass','mobile_full_lifetime','desktop_lifetime')?'lifetime':
  owns('multiplatform_adventurer')?'multi':owns('desktop_language','desktop_polyglot')||approved?'classic':'unknown';
 return {level,prices:level==='classic'?{multi:1299,lifetime:3299}:level==='multi'?{lifetime:2000}:{},
  delivery:level==='classic'&&!owns('desktop_polyglot')?'direct' as const:'none' as const};
}
type Order={uid:string;email:string;currency:'eur'|'usd';target:Target;base:Level;delivery:'direct'|'none';cents:number;ref:string;created:number;session?:string;paid?:boolean};
export function params(a:Order,origin:string):Stripe.Checkout.SessionCreateParams {
 const metadata={wl_checkout_flow:flow,upgrade_ref:a.ref,from:a.base,target:products[a.target]};
 const page=origin+'/upgrade-classic/';
 return {mode:'payment',customer_email:a.email,client_reference_id:a.ref,metadata,
 payment_method_types:['card'],automatic_tax:{enabled:true},expires_at:a.created+3600,
 success_url:page+'?payment=return',cancel_url:page+'?payment=cancel',
 payment_intent_data:{metadata,description:'WonderLang Classic upgrade · '+a.ref},
 line_items:[{quantity:1,price_data:{currency:a.currency,unit_amount:a.cents,tax_behavior:'inclusive',
 product_data:{name:'WonderLang Classic upgrade — '+(a.target==='multi'?'Multiplatform':'Lifetime Pass'),
 tax_code:'txcd_10201001',description:'One-time upgrade for your existing WonderLang account. Includes cross-platform cloud saves.'}}}]};
}
export async function begin(store:EntitlementStore,stripe:Stripe,origin:string,uid:string,email:string,target:Target,currency:'eur'|'usd',offer:ReturnType<typeof eligibility>):Promise<string>{
 const cents=offer.prices[target];
 if(!cents)throw new HttpError(403,'This upgrade isn’t available on this account.');
 const db=store.firestore(),lock=db.collection('classicUpgradeLocks').doc(sha256(uid));
 const now=Math.floor(Date.now()/1000),ref='WL-CLASSIC-'+randomUUID();
 const a=await db.runTransaction(async tx=>{
  const prior=(await tx.get(lock)).data();
  if(prior){
   const prev=(await tx.get(db.collection(collection).doc(prior.ref))).data() as Order;
   if(!prev.paid && prev.created+120>now && !prev.session)throw new HttpError(409,'Checkout is starting. Try again shortly.');
   if(!prev.paid && prev.session)return prev;
  }
  const order:Order={uid,email,ref,created:now,target,currency,base:offer.level,cents,delivery:offer.delivery};
  tx.create(db.collection(collection).doc(ref),order);
  tx.set(lock,{ref});
  return order;
 });
 if(a.session){
  const current=await stripe.checkout.sessions.retrieve(a.session);
  if(current.status==='complete')throw new HttpError(409,'Payment received. Please refresh in a moment.');
  if(current.status==='open'){
   if(a.target===target&&a.currency===currency&&a.cents===cents&&a.email===email&&current.url)return current.url;
   await stripe.checkout.sessions.expire(a.session);
  }
  await db.collection(collection).doc(a.ref).update({session:null,created:0,expiredSession:a.session});
  return begin(store,stripe,origin,uid,email,target,currency,offer);
 }
 const fresh=eligibility(await store.grantsForUid(uid),true);
 if(fresh.level!==a.base||fresh.delivery!==a.delivery){await db.collection(collection).doc(a.ref).update({created:0});throw new HttpError(409,'Your access changed. Please refresh the page.');}
 const session=await stripe.checkout.sessions.create(params(a,origin),{idempotencyKey:ref});
 await db.collection(collection).doc(ref).update({session:session.id});
 if(!session.url)throw new Error('Stripe checkout unavailable');
 return session.url;
}
export async function classicEvent(store:EntitlementStore,event:Stripe.Event){
 if(event.type!=='checkout.session.completed'&&event.type!=='checkout.session.async_payment_succeeded')return false;
 const s=event.data.object;
 if(s.metadata?.wl_checkout_flow!==flow)return false;
 const ref=s.metadata.upgrade_ref;
 if(!ref||!/^WL-CLASSIC-[a-f0-9-]{36}$/.test(ref))throw new Error('Invalid upgrade reference');
 const doc=store.firestore().collection(collection).doc(ref);
 const a=(await doc.get()).data() as Order|undefined;
 if(!a||!s.livemode||s.id!==a.session||s.client_reference_id!==a.ref||s.mode!=='payment'||s.currency!==a.currency||
  s.amount_total!==a.cents||s.metadata.target!==products[a.target])throw new Error('Upgrade mismatch');
 if(a.paid||s.payment_status!=='paid')return true;
 const pi=typeof s.payment_intent==='string'?s.payment_intent:s.payment_intent?.id;
 if(!pi)throw new Error('Missing payment');
 const product=products[a.target];
 const written=await store.upsertGrant({id:'',provider:'stripe',providerTransactionId:pi,uid:a.uid,product,state:'active',
  startsAt:new Date(event.created*1000).toISOString(),metadata:{classicUpgrade:ref,stripeCheckoutSessionId:s.id}},
  {id:event.id,created:event.created});
 if(!written)return true;
 await queueAccessDelivery(store,{requestId:ref,uid:a.uid,email:a.email,product,delivery:a.delivery,sendEmail:true,locale:'en',actorUid:'stripe-classic-upgrade'});
 await doc.update({paid:true,payment:pi,paidAt:new Date().toISOString()});
 return true;
}
