import {createHash,randomUUID} from 'node:crypto';
import type Stripe from 'stripe';
import type {Firestore} from 'firebase-admin/firestore';
import catalog from './catalog.json' with {type:'json'};
const flow='wb-kickstarter-upgrade-v1';
const collection='beyondKickstarterUpgrades';
const waves=['VIP','Early bird','Early Bird 2','Early Bird 3','Black Friday','Regular'] as const;
export function offer(token:string){
 if(!/^[\w-]{48}$/.test(token)||!catalog.allowed.includes(createHash('sha256').update(token).digest('hex')))return null;
 const data=Buffer.from(token,'base64url'), id=data.readUInt16BE(),from=data[2]===255?-1:data[2]!,wave=waves[data[3]!]!;
 const prices=catalog.prices[wave],base=from===-1?3:id===620?87:id===619?32:prices[from]!;
 const ref='WB-UP-'+String(id).padStart(4,'0');
 return {ref,id,from,wave:wave==='Early bird'?'Early Bird 1':wave,current:from===-1?'Support the Adventure':catalog.names[from]!,base,
 options:catalog.names.map((name,index)=>({index,name,price:prices[index]!,extra:prices[index]!-base,
 discuss:index>=6})).slice(from+1)};
}
type Offer=NonNullable<ReturnType<typeof offer>>;
type Session=Stripe.Checkout.Session;
export function splitOffer(o:Offer){
 const target=o.options.find(x=>x.index===3);
 return o.ref==='WB-UP-0451'&&o.base===29&&target?.extra===50 ? {...o,installments:2,options:[target]}:null;
}
const idOf=(x:string|{id:string}|null|undefined)=>typeof x==='string'?x:x?.id;
const splitFlow='wb-upgrade-final-installment';
async function scheduleBalance(db:Firestore,stripe:Stripe,s:Session){
 const m=s.metadata!, doc=db.collection(collection).doc(m.upgrade_ref!);
 const a=(await doc.get()).data();
 const customer=idOf(s.customer),payment=idOf(s.payment_intent);
 if(!customer||!payment||m.upgrade_ref!=='WB-UP-0451'||a?.installments!==2||a.attempt!==m.attempt||
    a.cents!==5000||s.amount_total!==2500||s.currency!=='eur'||a.target!==m.to_reward||
    s.client_reference_id!==a.ref||a.session&&a.session!==s.id)throw Error('Split mismatch');
 if(a.paid||a.scheduled)return;
 const pi=await stripe.paymentIntents.retrieve(payment);
 const card=idOf(pi.payment_method);
 if(!card||pi.customer!==customer||pi.status!=='succeeded'||pi.amount_received!==2500||pi.currency!=='eur'||pi.setup_future_usage!=='off_session')throw Error('Card unavailable');
 const date=new Date(pi.created*1000),day=date.getUTCDate();
 date.setUTCMonth(date.getUTCMonth()+1,1);
 date.setUTCDate(Math.min(day,new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()));
 const due=date.getTime()/1000;
 const metadata={...m,wl_checkout_flow:splitFlow,installment:'2/2',first_payment:payment};
 const description=a.ref+' | Lifetime Language Pass upgrade | 2/2';
 const key='wb-balance-'+a.attempt;
 // Persist the draft ID before enabling collection. Unrecorded drafts cannot charge.
 const inv=a.invoice?await stripe.invoices.retrieve(a.invoice):await stripe.invoices.create({
  customer,default_payment_method:card,collection_method:'charge_automatically',auto_advance:false,
  automatic_tax:{enabled:true},pending_invoice_items_behavior:'exclude',currency:'eur',metadata,description
 },{idempotencyKey:key});
 if(!inv.id||inv.customer!==customer||inv.metadata?.attempt!==a.attempt)throw Error('Invoice mismatch');
 const invoice=inv.id;
 await db.runTransaction(async tx=>{
  const v=(await tx.get(doc)).data();
  if(v?.attempt!==a.attempt||v?.invoice&&v.invoice!==invoice)throw Error('Plan changed');
  if(!v?.invoice)tx.update(doc,{session:s.id,invoice,firstPayment:payment,due,fulfillment:'awaiting_balance'});
 });
 if(inv.status==='draft'&&!inv.lines.data.length){
  await stripe.invoiceItems.create({customer,invoice,amount:2500,currency:'eur',tax_behavior:'inclusive',description,metadata},{idempotencyKey:key+'-line'});
 }
 const ready=await stripe.invoices.retrieve(invoice);
 if(ready.total!==2500||ready.amount_due!==2500||ready.currency!=='eur'||ready.lines.data.length!==1)throw Error('Balance mismatch');
 if(ready.status==='draft'&&!ready.auto_advance){
  if(due<=Date.now()/1000)throw Error('Review overdue payment');
  await stripe.invoices.update(invoice,{auto_advance:true,automatically_finalizes_at:due},{idempotencyKey:key+'-schedule'});
 }
 await doc.update({scheduled:true});
}
export async function paid(db:Firestore,s:Session,stripe?:Stripe){
 const m=s.metadata;
 if(m?.wl_checkout_flow!==flow||!s.livemode||s.payment_status!=='paid'||s.status!=='complete'||!s.payment_intent)return false;
 if(m.installments==='2'){
  if(!stripe)throw Error('Missing Stripe');
  await scheduleBalance(db,stripe,s);
  return false;
 }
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
export async function upgradeEvent(db:Firestore,e:Stripe.Event,stripe?:Stripe){
 if(e.type==='invoice.paid'||e.type==='invoice.payment_succeeded'){
  const i=e.data.object,m=i.metadata;
  if(m?.wl_checkout_flow!==splitFlow)return false;
  const doc=db.collection(collection).doc(m.upgrade_ref!);
  await db.runTransaction(async tx=>{
   const a=(await tx.get(doc)).data();
   if(!i.livemode||!i.id||a?.invoice!==i.id||a?.attempt!==m.attempt||a?.firstPayment!==m.first_payment||
      i.status!=='paid'||i.currency!=='eur'||i.amount_paid!==2500||i.total!==2500)throw Error('Balance mismatch');
   if(!a?.paid)tx.update(doc,{paid:true,paidAt:new Date(),payment:i.id,fulfillment:'awaiting_manual_review'});
  });
  return true;
 }
 if(!e.type.startsWith('checkout.session.'))return false;
 const s=e.data.object as Session;
 if(s.metadata?.wl_checkout_flow!==flow)return false;
 if(s.payment_status==='paid')await paid(db,s,stripe);
 return true;
}
export async function checkout(db:Firestore,stripe:Stripe,o:Offer,choice:number,origin:string,agreed=false,usdRate=1.0704,split=false){
 if(split&&splitOffer(o)?.options[0]?.index!==choice)return {error:'Invalid payment plan.'};
 const item=o.options.find(x=>x.index===choice);
 if(!item||(item.discuss&&!agreed)||item.extra<=0)return {error:'Please select an available upgrade.'};
 const doc=db.collection(collection).doc(o.ref);
 const last=(await doc.get()).data();
 if(last?.paid)return {paid:true};
 if(last?.session){
  const session=await stripe.checkout.sessions.retrieve(last.session);
  if(await paid(db,session,stripe))return {paid:true};
  if(session.status==='complete')return {error:'Payment is being confirmed. Please do not pay again.'};
  if(session.status==='open'){
   if(last.target===item.name&&(last.installments===2)===split)return {url:session.url};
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
   return current.target===item.name&&(current.installments===2)===split?current:null;
  }
  const attempt={installments:split?2:1,usdRate,ref:o.ref,attempt:randomUUID(),target:item.name,cents:item.extra*100,expires:now+3600,from:o.current,wave:o.wave,paid:false};
  tx.set(doc,attempt);
  return attempt;
 });
 if(!a)return {error:'Another checkout is in progress. Please refresh or contact Jonathan.'};
 const metadata={...(split?{installments:"2",installment:"1/2"}:{}),wl_checkout_flow:flow,upgrade_ref:o.ref,backer_number:String(o.id),from_reward:o.current,to_reward:item.name,
  price_wave:o.wave,base_eur:String(o.base),target_eur:String(item.price),upgrade_eur:String(item.extra),creative_terms:item.discuss?'accepted':'na',attempt:a.attempt};
 const price=(eur:number)=>'€'+eur+' (≈ US$'+(Math.round(eur*(a.usdRate??1.0704)*100+1e-8)/100).toFixed(2)+')';
 const title=o.ref+' | WonderLang Beyond upgrade | '+o.current+' to '+item.name;
 const session=await stripe.checkout.sessions.create({mode:'payment',client_reference_id:o.ref,metadata,
  adaptive_pricing:{enabled:false},automatic_tax:{enabled:true},allow_promotion_codes:false,payment_method_types:['card'],
  ...(split?{customer_creation:'always' as const,billing_address_collection:'required' as const,
    custom_text:{submit:{message:'By paying, you authorize WonderLang to save your card for one final €25 charge in one month. Total €50. No renewal.'}}}:{}),
  payment_intent_data:{metadata,description:title+(split?' | 1/2':''),...(split?{setup_future_usage:'off_session' as const}:{})},
  line_items:[{quantity:1,price_data:{currency:'eur',unit_amount:split?2500:a.cents,tax_behavior:'inclusive',product_data:{name:title,
   description:split?'Payment 1 of 2. €25 today and €25 in one month. Your Lifetime Language Pass upgrade takes effect after both payments.':'Kickstarter backer #'+o.id+' · '+o.wave+' · Total '+price(item.price)+' less '+price(o.base)+' already pledged. Upgrade due '+price(item.extra)+'.'}}}],
  success_url:origin+'/upgrade/?return=success',cancel_url:origin+'/upgrade/?return=cancel'+(split?'&installments=2':''),expires_at:a.expires},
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
 if(a?.paid||a?.session&&await paid(db,await stripe.checkout.sessions.retrieve(a.session),stripe))return {paid:true,target:a.target,ref:o.ref};
 if(a?.installments===2&&a.session){
  const v=(await db.collection(collection).doc(o.ref).get()).data();
  if(v?.firstPayment)return {partial:true,ref:o.ref,due:v.due};
 }
 return o;
}
