import {createHash,randomUUID} from 'node:crypto';
import type Stripe from 'stripe';
import type {Firestore} from 'firebase-admin/firestore';
import catalog from './catalog.json' with {type:'json'};
const flow='wb-kickstarter-upgrade-v1';
const collection='beyondKickstarterUpgrades';
const waves=['VIP','Early bird','Early Bird 2','Early Bird 3','Black Friday','Regular'] as const;
export function offer(token:string){
 if(!/^[\w-]{48}$/.test(token)||!catalog.allowed.includes(createHash('sha256').update(token).digest('hex')))return null;
 const data=Buffer.from(token,'base64url'), id=data.readUInt16BE(),from=data[2]!,wave=waves[data[3]!]!;
 const prices=catalog.prices[wave],base=prices[from]!;
 const ref='WB-UP-'+String(id).padStart(4,'0');
 return {ref,id,from,wave:wave==='Early bird'?'Early Bird 1':wave,current:catalog.names[from]!,base,
 options:catalog.names.map((name,index)=>({index,name,price:prices[index]!,extra:prices[index]!-base,
 discuss:index>=6})).slice(from+1)};
}
type Offer=NonNullable<ReturnType<typeof offer>>;
type Session=Stripe.Checkout.Session;
export async function paid(db:Firestore,s:Session){
 const m=s.metadata;
 if(m?.wl_checkout_flow!==flow||!s.livemode||s.payment_status!=='paid'||s.status!=='complete'||!s.payment_intent)return false;
 const ref=db.collection(collection).doc(m.upgrade_ref!);
 await db.runTransaction(async tx=>{
  const a=(await tx.get(ref)).data();
  if(!a||a.attempt!==m.attempt||a.target!==m.to_reward||a.cents!==s.amount_total||s.currency!=='eur'||a.ref!==s.client_reference_id||a.session&&a.session!==s.id)throw Error('Upgrade mismatch');
  if(a.paid)return;
  tx.update(ref,{paid:true,session:s.id,payment:typeof s.payment_intent==='string'?s.payment_intent:s.payment_intent!.id,
   paidAt:new Date(),fulfillment:'awaiting_manual_review'});
 });
 return true;
}
export async function upgradeEvent(db:Firestore,e:Stripe.Event){
 if(!e.type.startsWith('checkout.session.'))return false;
 const s=e.data.object as Session;
 if(s.metadata?.wl_checkout_flow!==flow)return false;
 if(s.payment_status==='paid')await paid(db,s);
 return true;
}
export async function checkout(db:Firestore,stripe:Stripe,o:Offer,choice:number,origin:string,agreed=false,usdRate=1.0704){
 const item=o.options.find(x=>x.index===choice);
 if(!item||(item.discuss&&!agreed)||item.extra<=0)return {error:'Please select an available upgrade.'};
 const doc=db.collection(collection).doc(o.ref);
 const last=(await doc.get()).data();
 if(last?.paid)return {paid:true};
 if(last?.session){
  const session=await stripe.checkout.sessions.retrieve(last.session);
  if(await paid(db,session))return {paid:true};
  if(session.status==='complete')return {error:'Payment is being confirmed. Please do not pay again.'};
  if(session.status==='open'){
   if(last.target===item.name)return {url:session.url};
   const closed=await stripe.checkout.sessions.expire(session.id);
   if(closed.status!=='expired')throw Error('Previous checkout still active');
  }
 }
 // Reserve one attempt per backer. Retries reuse identical parameters and Stripe idempotency key.
 const a=await db.runTransaction(async tx=>{
  const current=(await tx.get(doc)).data();
  if(current?.paid||current?.attempt!==last?.attempt||current?.session!==last?.session)return null;
  const now=Math.floor(Date.now()/1000);
  if(current&&!current.session&&now<current.expires){
   return current.target===item.name?current:null;
  }
  const attempt={usdRate,ref:o.ref,attempt:randomUUID(),target:item.name,cents:item.extra*100,expires:now+3600,from:o.current,wave:o.wave,paid:false};
  tx.set(doc,attempt);
  return attempt;
 });
 if(!a)return {error:'Another checkout is in progress. Please refresh or contact Jonathan.'};
 const metadata={wl_checkout_flow:flow,upgrade_ref:o.ref,backer_number:String(o.id),from_reward:o.current,to_reward:item.name,
  price_wave:o.wave,base_eur:String(o.base),target_eur:String(item.price),upgrade_eur:String(item.extra),creative_terms:item.discuss?'accepted':'na',attempt:a.attempt};
 const price=(eur:number)=>'€'+eur+' (≈ US$'+(Math.round(eur*(a.usdRate??1.0704)*100+1e-8)/100).toFixed(2)+')';
 const title=o.ref+' | WonderLang Beyond upgrade | '+o.current+' to '+item.name;
 const session=await stripe.checkout.sessions.create({mode:'payment',client_reference_id:o.ref,metadata,
  adaptive_pricing:{enabled:false},automatic_tax:{enabled:true},allow_promotion_codes:false,payment_method_types:['card'],
  payment_intent_data:{metadata,description:title},
  line_items:[{quantity:1,price_data:{currency:'eur',unit_amount:a.cents,tax_behavior:'inclusive',product_data:{name:title,
   description:'Kickstarter backer #'+o.id+' · '+o.wave+' · Total '+price(item.price)+' less '+price(o.base)+' already pledged. Upgrade due '+price(item.extra)+'.'}}}],
  success_url:origin+'/upgrade/?return=success',cancel_url:origin+'/upgrade/?return=cancel',expires_at:a.expires},
  {idempotencyKey:'wb-upgrade-'+a.attempt});
 if(session.status!=='open'||!session.url)throw Error('Unavailable checkout');
 await db.runTransaction(async tx=>{
  const v=(await tx.get(doc)).data();
  if(v?.attempt!==a.attempt||v?.paid)throw Error('Checkout changed');
  tx.update(doc,{session:session.id});
 });
 return {url:session.url};
}
export async function status(db:Firestore,stripe:Stripe,o:Offer){
 const a=(await db.collection(collection).doc(o.ref).get()).data();
 if(a?.paid||a?.session&&await paid(db,await stripe.checkout.sessions.retrieve(a.session)))return {paid:true,target:a.target,ref:o.ref};
 return o;
}
