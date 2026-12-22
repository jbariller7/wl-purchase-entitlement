import {randomUUID} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import type {DecodedIdToken} from 'firebase-admin/auth';
import {z} from 'zod';
import {requireVerifiedEmail,HttpError} from '../../http/auth.js';
import {stableDocumentId} from '../../infrastructure/ids.js';
import type {EntitlementStore} from '../../infrastructure/entitlement-store.js';
import {isGrantEffective,projectEntitlements} from '../../domain/entitlement-projector.js';
import type {LedgerGrant} from '../../domain/model.js';
import {websiteOfferProducts} from '../../domain/website-offers.js';
import {websiteStripeClient} from './website-config.js';
import {confirmationTransport} from '../../email/transport.js';
import translations from '../../email/gift-text.json' with {type:'json'};

const schema=z.object({
 action:z.enum(['list','invite','cancel','accept']),
 grantId:z.string().regex(/^grant_[a-f0-9]{48}$/).optional(),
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
function ready(g:FirebaseFirestore.DocumentData|undefined,now:number){
 return g?.status==='pending'&&Date.parse(g.expiresAt)>now;
}
function manualOffer(g:LedgerGrant|undefined,uid:string){
 if(!g||g.uid!==uid||g.provider!=='admin'||!g.providerTransactionId?.startsWith('manual-')||
    g.providerSubscriptionId||g.state!=='active'||!isGrantEffective(g,Date.now()))return null;
 switch(g.product){
  case 'premium_lifetime_pass':return 'premium';
  case 'multiplatform_adventurer':return 'adventurer';
  case 'mobile_polyglot_permanent':return 'mobile_permanent';
  default:return null;
 }
}

async function manualTransfers(db:FirebaseFirestore.Firestore,uid:string){
 const grants=await db.collection('grants').where('uid','==',uid).get();
 const result=await Promise.all(grants.docs.map(async doc=>{
  const g=doc.data() as LedgerGrant,offer=manualOffer(g,uid);
  if(!offer)return null;
  const lock=(await db.collection('manualGiftTransfers').doc(doc.id).get()).data();
  if(lock?.status==='completed')return null;
  const pending=lock?.sender===uid&&ready(lock,Date.now());
  return {grantId:doc.id,offer,orderedAt:g.startsAt,endsAt:g.endsAt??null,
   gift:pending?{status:'pending',id:lock.id,recipient:lock.recipient,expiresAt:lock.expiresAt}:{status:'available'}};
 }));
 return result.filter(Boolean);
}

async function moveGrant(db:FirebaseFirestore.Firestore,tx:FirebaseFirestore.Transaction,
 grantRef:FirebaseFirestore.DocumentReference,link:FirebaseFirestore.DocumentReference,
 g:LedgerGrant,recipientUid:string,now:Date){
 const sender=g.uid,date=now.toISOString();
   const moved={...g,uid:recipientUid};delete moved.providerCustomerId;
   const snapshots=await Promise.all([sender,recipientUid].map(async uid=>{
    const target=db.collection('entitlements').doc(uid);
    const previous=await tx.get(target);
    const grants=(await tx.get(db.collection('grants').where('uid','==',uid))).docs.filter(d=>d.id!==grantRef.id).map(d=>d.data() as LedgerGrant);
    if(uid===recipientUid)grants.push(moved);
    return {target,value:projectEntitlements(uid,grants,now,(previous.data()?.revision??0)+1)};
   }));
   for(const s of snapshots)tx.set(s.target,s.value);

 tx.update(grantRef,{uid:recipientUid,providerCustomerId:FieldValue.delete(),updatedAt:date});
 tx.update(link,{uid:recipientUid,updatedAt:date});
}

async function manualAction(db:FirebaseFirestore.Firestore,user:DecodedIdToken,email:string,
 input:z.infer<typeof schema>,ref:FirebaseFirestore.DocumentReference,grantId:string){
 const {action,locale}=input;
 const grantRef=db.collection('grants').doc(grantId);
 const lockRef=db.collection('manualGiftTransfers').doc(grantId);
 const mail=await db.runTransaction(async tx=>{
  const now=new Date(),date=now.toISOString();
  const lock=(await tx.get(lockRef)).data();
  const gift=action==='invite'?undefined:(await tx.get(ref)).data();
  if(action!=='invite'&&(!gift||gift.grantId!==grantId||lock?.id!==ref.id||
    lock.sender!==gift.sender||lock.status!=='pending'||gift.status!=='pending'))return fail();
  if(action==='cancel'){
   if(gift?.sender!==user.uid)return fail();
   tx.update(ref,{status:'cancelled',closedAt:date});
   tx.set(lockRef,{status:'cancelled'});
   return null;
  }
  const sender=gift?.sender??user.uid;
  if(action==='invite'){
   if(lock?.status==='completed'||ready(lock,+now))return fail();
  }else if(!gift||gift.recipient!==email||sender===user.uid||!ready(gift,+now))return fail();
  const g=(await tx.get(grantRef)).data() as LedgerGrant|undefined;
  const offer=manualOffer(g,sender);
  if(!g||!offer||g.id!==grantId||gift&&gift.offer!==offer)return fail();
  const link=db.collection('providerTransactions').doc(stableDocumentId('admin',g.providerTransactionId));
  const l=(await tx.get(link)).data();
  if(!l||l.uid!==sender||l.grantId!==grantId||l.blockedState||l.retainedProduct)return fail();
  for(const uid of new Set([sender,user.uid])){
   if((await tx.get(db.collection('accountDeletionRequests').doc(uid))).data()?.state==='scheduled')return fail();
  }
  if(action==='invite'){
   const recipient=input.recipient!;
   const expiresAt=new Date(Math.min(+now+30*86400000,g.endsAt?Date.parse(g.endsAt):Infinity)).toISOString();
   const pending={sender,recipient,status:'pending',expiresAt};
   tx.create(ref,{...pending,grantId,from:email,locale,createdAt:date,offer,endsAt:g.endsAt??null});
   tx.set(lockRef,{...pending,id:ref.id});
   return {to:recipient,words:copy(locale)};
  }
  await moveGrant(db,tx,grantRef,link,g,user.uid,now);
  tx.update(ref,{status:'completed',acceptedBy:user.uid,closedAt:date});
  tx.set(lockRef,{id:ref.id,status:'completed',closedAt:date});
  return {to:gift!.from as string,words:copy(gift!.locale)};
 });
 if(!mail)return {ok:true};
 const {to,words}=mail;
 if(action==='invite')return {ok:true,notified:await notify(to,words[10]!,words[11]!)};
 const sent=await Promise.all([notify(to,words[12]!,words[13]!),notify(email,copy(locale)[12]!,copy(locale)[13]!)]);
 return {ok:true,notified:sent.every(Boolean)};
}

export async function giftAction(store:EntitlementStore,user:DecodedIdToken,body:unknown){
 const db=store.firestore(),email=requireVerifiedEmail(user),parsed=schema.safeParse(body);
 if(!parsed.success)return fail();
 const {action,id,sessionId,recipient,locale,confirmed}=parsed.data;
 const gifts=db.collection('purchaseGifts');
 if(action==='list'){
  const rows=await gifts.where('recipient','==',email).get();
  return {manual:await manualTransfers(db,user.uid),items:rows.docs.flatMap(d=>{
   const g=d.data();
   if(!ready(g,Date.now())||g.sender===user.uid)return [];
   return [{id:d.id,manual:!!g.grantId,endsAt:g.endsAt??null,offer:g.offer,language:g.language,delivery:g.delivery,expiresAt:g.expiresAt}];
  })};
 }
 if(action!=='cancel'&&(!user.auth_time||Date.now()/1000-user.auth_time>600))return {errorCode:'login'};
 const inviting=action==='invite';
 if(inviting&&(Boolean(sessionId)===Boolean(parsed.data.grantId)||!recipient||recipient===email||!confirmed))return fail();
 const ref=gifts.doc(inviting?randomUUID():id??fail());
 const initial=inviting?undefined:(await ref.get()).data();
 if(!inviting&&!initial)return fail();
 const manualId=inviting?parsed.data.grantId:initial?.grantId;
 if(manualId)return manualAction(db,user,email,parsed.data,ref,manualId);
 const sid=inviting?sessionId!:initial!.sessionId;
 const orderRef=db.collection('websiteOrders').doc(sid);
 if(action==='cancel'){
  await db.runTransaction(async tx=>{
   const g=(await tx.get(ref)).data(),o=(await tx.get(orderRef)).data();
   if(!g||o?.giftId!==ref.id||!['pending','review'].includes(g.status)||
     g.sender!==user.uid)return fail();
   tx.update(ref,{status:'cancelled',closedAt:new Date().toISOString()});
   tx.update(orderRef,{giftId:FieldValue.delete(),giftStatus:FieldValue.delete(),giftExpiry:FieldValue.delete(),giftRecipient:FieldValue.delete()});
  });
  return {ok:true};
 }
 if(action==='accept'&&(initial?.recipient!==email||initial.sender===user.uid||!ready(initial,Date.now())))return fail();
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
 const status=inviting?'pending':'completed';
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
    !ready(gift,Date.now()))return fail();
  }
  const legacy=db.collection('legacyOrders').doc(sid);
  let assignment='';
  if(desktop){
   const old=(await tx.get(legacy)).data(),keys=(await tx.get(db.collection('legacyFulfillments').doc(sid))).data()?.keys;
   if(!old||old.firebaseUid!==sender||(old.claimedByUid&&old.claimedByUid!==sender)||keys?.length!==1||!keys[0].key)return fail();
   assignment=stableDocumentId('gift-key',keys[0].key);
   if(action==='accept'&&initial?.assignment!==assignment)return fail();
  }
  if(action==='accept'){
   await moveGrant(db,tx,grantRef,link,g,user.uid,now);
   // The receipt page authenticates against the checkout request independently of the order.
   if(o.request.requestId)tx.update(db.collection('websiteCheckoutRequests').doc(o.request.requestId),{claimHash:FieldValue.delete()});
   if(desktop)tx.update(legacy,{firebaseUid:user.uid,claimedByUid:user.uid,giftTransferred:true});
   tx.update(orderRef,{claimedByUid:user.uid,entitlementEmail:email,transferredAt:date,giftRecipient:FieldValue.delete(),claimHash:FieldValue.delete(),giftStatus:status});
   tx.update(ref,{status,acceptedBy:user.uid,closedAt:date});
  }else{
   tx.create(ref,{assignment,sender,from:email,recipient:to,locale,sessionId:sid,status,createdAt:date,expiresAt:expiry,
    offer:o.request.offer,delivery:o.request.delivery??null,language:o.request.learningLanguage??null});
   tx.update(orderRef,{giftId:ref.id,giftStatus:status,giftExpiry:expiry,giftRecipient:to});
  }
 });
 const words=copy(initial?.locale??locale);
 if(status==='completed'){
  const sent=await Promise.all([notify(original.buyerEmail,words[12]!,words[13]!),notify(email,copy(locale)[12]!,copy(locale)[13]!)]);
  return {ok:true,notified:sent.every(Boolean)};
 }
 return {ok:true,notified:await notify(to,words[10]!,words[11]!)};
}
