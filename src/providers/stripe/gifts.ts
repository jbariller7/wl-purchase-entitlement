import {randomUUID} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import type {DecodedIdToken} from 'firebase-admin/auth';
import {z} from 'zod';
import {requireVerifiedEmail,requireAdmin,HttpError} from '../../http/auth.js';
import {stableDocumentId} from '../../infrastructure/ids.js';
import type {EntitlementStore} from '../../infrastructure/entitlement-store.js';
import {isGrantEffective,projectEntitlements} from '../../domain/entitlement-projector.js';
import type {LedgerGrant} from '../../domain/model.js';
import {websiteOfferProducts} from '../../domain/website-offers.js';
import {websiteStripeClient} from './website-config.js';
import {confirmationTransport} from '../../email/transport.js';
import translations from '../../email/gift-text.json' with {type:'json'};

const schema=z.object({
 action:z.enum(['list','review','invite','cancel','approve','reject','accept']),
 id:z.string().uuid().optional(),sessionId:z.string().regex(/^cs_live_[\w]+$/).max(200).optional(),
 recipient:z.string().trim().toLowerCase().email().max(254).optional(),
 locale:z.string().max(12).default('en'),confirmed:z.literal(true).optional()
}).strict();
const fail=():never=>{throw new HttpError(409,'Gift unavailable')};
const copy=(locale:string)=>Object.hasOwn(translations,locale)?translations[locale as keyof typeof translations]:translations.en;
async function notify(to:string,subject:string,message:string){
 try{
  if(process.env.ORDER_EMAILS_ENABLED!=='true')return false;
  const result=await confirmationTransport().sendMail({from:{name:'WonderLang',address:'orders@wonderlang.app'},replyTo:'support@wonderlang.app',to,subject,
   text:subject+'\n\n'+message+'\n\nhttps://wonderlang.app/account/\n\nsupport@wonderlang.app'});
  return result.accepted.length>0;
 }catch{return false}
}
export function ready(g:FirebaseFirestore.DocumentData|undefined,status:string,now:number){
 return g?.status===status&&Date.parse(g!.expiresAt)>now;
}
export async function giftAction(store:EntitlementStore,user:DecodedIdToken,body:unknown){
 const db=store.firestore(),email=requireVerifiedEmail(user),parsed=schema.safeParse(body);
 if(!parsed.success)return fail();
 const {action,id,sessionId,recipient,locale,confirmed}=parsed.data;
 const gifts=db.collection('purchaseGifts');
 const admin=['review','approve','reject'].includes(action);
 if(admin)requireAdmin(user);
 if(action==='list'||action==='review'){
  const rows=await gifts.where(admin?'status':'recipient','==',admin?'review':email).get();
  return {items:rows.docs.flatMap(d=>{
   const g=d.data();
   if(!ready(g,admin?'review':'pending',Date.now())||(!admin&&g.sender===user.uid))return [];
   return [{id:d.id,offer:g.offer,language:g.language,delivery:g.delivery,expiresAt:g.expiresAt,
    ...(admin?{from:g.from,recipient:g.recipient,sessionId:g.sessionId}:{})}];
  })};
 }
 if(action!=='cancel'&&(!user.auth_time||Date.now()/1000-user.auth_time>600))return {errorCode:'login'};
 const inviting=action==='invite';
 if(inviting&&(!sessionId||!recipient||recipient===email||!confirmed))return fail();
 const ref=gifts.doc(inviting?randomUUID():id??fail());
 const initial=inviting?undefined:(await ref.get()).data();
 if(!inviting&&!initial)return fail();
 const sid=inviting?sessionId!:initial!.sessionId;
 const orderRef=db.collection('websiteOrders').doc(sid);
 if(action==='cancel'||action==='reject'){
  await db.runTransaction(async tx=>{
   const g=(await tx.get(ref)).data(),o=(await tx.get(orderRef)).data();
   if(!g||o?.giftId!==ref.id||!['pending','review'].includes(g.status)||
     (admin?g.status!=='review':g.sender!==user.uid))return fail();
   tx.update(ref,{status:admin?'rejected':'cancelled',closedAt:new Date().toISOString()});
   tx.update(orderRef,{giftId:FieldValue.delete(),giftStatus:FieldValue.delete(),giftExpiry:FieldValue.delete(),giftRecipient:FieldValue.delete()});
  });
  return {ok:true};
 }
 if(action==='accept'&&(initial?.recipient!==email||initial.sender===user.uid||!ready(initial,'pending',Date.now())))return fail();
 if(action==='approve'&&(!confirmed||!ready(initial,'review',Date.now())))return fail();
 const original=(await orderRef.get()).data();
 if(!original||!Object.hasOwn(websiteOfferProducts,original.request.offer)||original.transferredAt||original.claimedByUid!==(inviting?user.uid:initial!.sender)||
   (inviting&&original.buyerEmail!==email)||original.request.offer==='mobile_monthly')return fail();
 const stripe=websiteStripeClient();
 const session=await stripe.checkout.sessions.retrieve(sid,{expand:['payment_intent.latest_charge']});
 const pi=session.payment_intent,charge=typeof pi==='object'&&pi?.latest_charge;
 if(!session.livemode||session.metadata?.wl_checkout_flow!=='website-session-v1'||session.mode!=='payment'||session.payment_status!=='paid'||!pi||typeof pi==='string'||
    !charge||typeof charge!=='object'||!charge.paid||charge.disputed||charge.refunded||charge.amount_refunded!==0)return fail();
 const product=websiteOfferProducts[original.request.offer as keyof typeof websiteOfferProducts];
 const grantRef=db.collection('grants').doc(store.grantId({provider:'stripe',providerTransactionId:pi.id,product}));
 const link=db.collection('providerTransactions').doc(stableDocumentId('stripe',pi.id));
 const desktop=original.request.offer!=='mobile_permanent';
 const status=inviting&&desktop?'review':action==='accept'?'completed':'pending';
 const sender=original.claimedByUid;
 const to=inviting?recipient!:initial!.recipient;
 const now=new Date(),date=now.toISOString(),expiry=inviting?new Date(+now+30*86400000).toISOString():initial!.expiresAt;
 await db.runTransaction(async tx=>{
  for(const uid of new Set([sender,...(action==='accept'?[user.uid]:[])])){
   const deletion=await tx.get(db.collection('accountDeletionRequests').doc(uid));
   if(deletion.data()?.state==='scheduled')return fail();
  }
  const o=(await tx.get(orderRef)).data(),g=(await tx.get(grantRef)).data() as LedgerGrant|undefined;
  const l=(await tx.get(link)).data();
  if(!o||o.transferredAt||o.claimedByUid!==sender||o.buyerEmail!==original.buyerEmail||
    !g||g.uid!==sender||g.state!=='active'||!isGrantEffective(g,Date.now())||g.providerSubscriptionId||
    g.metadata?.stripeCheckoutSessionId!==sid||g.metadata?.websiteCheckout!==true||g.product!==product||
    !l||l.uid!==sender||l.grantId!==grantRef.id||l.blockedState||l.retainedProduct)return fail();
  if(inviting){
   if(o.giftId&&Date.parse(o.giftExpiry)>Date.now())return fail();
  }else{
   const gift=(await tx.get(ref)).data();
   if(!gift||gift.sender!==sender||gift.recipient!==to||o.giftId!==ref.id||
    !ready(gift,action==='approve'?'review':'pending',Date.now())||
    (desktop&&action==='accept'&&!gift.approvedBy))return fail();
  }
  const legacy=db.collection('legacyOrders').doc(sid);
  let assignment='';
  if(desktop&&action!=='invite'){
   const old=(await tx.get(legacy)).data(),keys=(await tx.get(db.collection('legacyFulfillments').doc(sid))).data()?.keys;
   if(!old||old.firebaseUid!==sender||(old.claimedByUid&&old.claimedByUid!==sender)||keys?.length!==1||!keys[0].key)return fail();
   assignment=stableDocumentId('gift-key',keys[0].key);
   if(action==='accept'&&initial?.assignment!==assignment)return fail();
  }
  if(action==='accept'){
   const moved={...g,uid:user.uid};delete moved.providerCustomerId;
   const snapshots=await Promise.all([sender,user.uid].map(async uid=>{
    const target=db.collection('entitlements').doc(uid);
    const previous=await tx.get(target);
    const grants=(await tx.get(db.collection('grants').where('uid','==',uid))).docs.filter(d=>d.id!==grantRef.id).map(d=>d.data() as LedgerGrant);
    if(uid===user.uid)grants.push(moved);
    return {target,value:projectEntitlements(uid,grants,now,(previous.data()?.revision??0)+1)};
   }));
   for(const s of snapshots)tx.set(s.target,s.value);
   // The receipt page authenticates against the checkout request independently of the order.
   if(o.request.requestId)tx.update(db.collection('websiteCheckoutRequests').doc(o.request.requestId),{claimHash:FieldValue.delete()});
   tx.update(grantRef,{uid:user.uid,providerCustomerId:FieldValue.delete(),updatedAt:date});
   tx.update(link,{uid:user.uid,updatedAt:date});
   if(desktop)tx.update(legacy,{firebaseUid:user.uid,claimedByUid:user.uid,giftTransferred:true});
   tx.update(orderRef,{claimedByUid:user.uid,entitlementEmail:email,transferredAt:date,giftRecipient:FieldValue.delete(),claimHash:FieldValue.delete(),giftStatus:status});
   tx.update(ref,{status,acceptedBy:user.uid,closedAt:date});
  }else{
   if(inviting)tx.create(ref,{sender,from:email,recipient:to,locale,sessionId:sid,status,createdAt:date,expiresAt:expiry,
    offer:o.request.offer,delivery:o.request.delivery??null,language:o.request.learningLanguage??null});
   else tx.update(ref,{status,assignment,approvedBy:user.uid,approvedAt:date});
   tx.update(orderRef,{giftId:ref.id,giftStatus:status,giftExpiry:expiry,giftRecipient:to});
  }
 });
 const words=copy(initial?.locale??locale);
 if(status==='review')return {ok:true,notified:await notify('support@wonderlang.app','WonderLang gift review','Verify the unused key or link before approval in Admin. '+sid)};
 if(status==='completed'){
  const sent=await Promise.all([notify(original.buyerEmail,words[12]!,words[13]!),notify(email,copy(locale)[12]!,copy(locale)[13]!)]);
  return {ok:true,notified:sent.every(Boolean)};
 }
 return {ok:true,notified:await notify(to,words[10]!,words[11]!)};
}
