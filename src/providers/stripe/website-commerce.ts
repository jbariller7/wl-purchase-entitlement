import {paymentDiscount} from '../../analytics/stripe-sales.js';
import {stripeMajorValue} from '../../domain/regional-pricing.js';
import { isGrantEffective } from "../../domain/entitlement-projector.js";
import {WebsiteCatalogService, type DesktopKind} from '../../catalog/website-service.js';
import {websiteOfferProducts} from '../../domain/website-offers.js';
import { createHash } from "node:crypto";
import { validEnrollment,recordExperiment,recordCheckout } from '../../analytics/website-experiments.js';
import type Stripe from "stripe";
import type { DecodedIdToken } from "firebase-admin/auth";
import { websiteStripeClient as stripeClient, websiteStripeConfiguration, websitePriceId } from './website-config.js';
import { HttpError, requireVerifiedEmail } from "../../http/auth.js";
import type { EntitlementStore } from "../../infrastructure/entitlement-store.js";
import type { LedgerGrant, LegacyOrder } from "../../domain/model.js";
import { SHEET_TAB_BY_PRODUCT, routePremiumDesktopAccess, singleLanguageProductCode } from "../../legacy/catalog.js";
import {websiteDelivery} from '../../legacy/website-delivery.js';
import { websiteSessionSchema, websiteSessionParams, websiteAttribution, assertWebsitePrice, type WebsiteSessionRequest } from "./website-session.js";
import { DiscountLinks, assertDiscountAvailable, applyDiscountToSession, discountForOffer } from "./discount-links.js";
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const id=(v:string|{id:string}|null|undefined)=>typeof v==='string'?v:v?.id;
interface Quote {request:WebsiteSessionRequest;priceId:string;claimHash:string;conversionTokenHash?:string;sessionId?:string;createdAt:string;experimentToken?:string|null;saleRevision?:string;}
interface WebsiteOrder extends Quote {giftRecipient?:string;giftId?:string;giftStatus?:string;giftExpiry?:string;transferredAt?:string;entitlementEmail?:string;sessionId:string;buyerEmail:string;sourceEventId:string;sourceEventCreated:number;claimedByUid?:string;}
// Shared by browser purchase discovery and the account refresh used by native apps.
// Keep delivery/key lookups out of sign-in: only reconcile verified purchases here.
export async function claimMatchingWebsitePurchases(store:EntitlementStore,user:DecodedIdToken){
  const email=requireVerifiedEmail(user);
  const matching=await store.firestore().collection('websiteOrders').where('buyerEmail','==',email).limit(100).get();
  const existingGrants=await store.grantsForUid(user.uid);
  for(const doc of matching.docs){
    const owner=doc.data().claimedByUid;
    if(owner && owner!==user.uid)continue;
    // A claim reserves its owner before writing the grant. Retry an interrupted
    // claim for that same owner instead of leaving a paid customer without access.
    if(owner && existingGrants.some(g=>g.metadata?.stripeCheckoutSessionId===doc.id))continue;
    try{await claimWebsiteOrder(store,user,doc.id)}catch(error){
      // A refunded/disputed order is not eligible. Infrastructure errors must
      // remain visible for retry, rather than silently losing an entitlement.
      if(!(error instanceof HttpError && [403,409].includes(error.status)))throw error;
    }
  }
}
export async function discoverWebsitePurchases(store:EntitlementStore,user:DecodedIdToken){
  await claimMatchingWebsitePurchases(store,user);
  return ownedWebsitePurchases(store.firestore(), user.uid, await store.grantsForUid(user.uid));
}

// Both profiles read the same registered orders and existing key assignments.
export async function ownedWebsitePurchases(db: FirebaseFirestore.Firestore, uid: string, grants: LedgerGrant[], now = new Date()) {
  const orders = await db.collection("websiteOrders").where("claimedByUid", "==", uid).get();
  const purchases = orders.docs.map(doc => ({id: doc.id, order: doc.data() as WebsiteOrder}));
  const known = new Set(purchases.map(purchase => purchase.id));
  const legacy = grants.filter(grant => grant.uid === uid && ["steam", "itch"].includes(grant.provider)
    && grant.metadata?.stripeCheckoutSessionId === grant.providerTransactionId && !known.has(grant.providerTransactionId));
  const historical = await Promise.all(legacy.map(async grant => {
    const id = grant.providerTransactionId;
    const order = (await db.collection("legacyOrders").doc(id).get()).data();
    if (!order || (order.claimedByUid ?? order.firebaseUid) !== uid) return null;
    const single = grant.product === "desktop_language";
    return {
      id, buyerEmail: order.buyerEmail as string, offer: single ? "single" : "polyglot",
      learningLanguage: single ? String(order.productCode).toLowerCase() : null,
      delivery: order.playMode === "STEAM" ? "steam" : "direct", mobilePlatform: null,
      sheetTab: SHEET_TAB_BY_PRODUCT[order.productCode], grant
    };
  }));
  const entries = purchases.map(({id, order}) => ({
    id, giftOrder:order, buyerEmail: order.buyerEmail, offer: order.request.offer, learningLanguage: order.request.learningLanguage ?? null,
    delivery: order.request.delivery ?? null, mobilePlatform: order.request.mobilePlatform ?? null,
    sheetTab: order.request.delivery ? websiteDesktopRoute(order.request)?.sheetTab : undefined,
    grant: grants.find(item => item.uid === uid && item.metadata?.stripeCheckoutSessionId === id)
  }));
  return Promise.all([...entries, ...historical.filter(row => row !== null)].map(async entry => {
    const { id, learningLanguage, delivery, grant } = entry;
    const offer = grant?.product==='desktop_polyglot' && grant.metadata?.previousGrantId ? 'polyglot' : entry.offer;
    let keys: string[] = [];
    let deliveryStatus = "inactive";
    if (grant && isGrantEffective(grant, now.getTime()) && entry.sheetTab) {
      try {
        keys = (await websiteDelivery(db, id, entry.buyerEmail, entry.sheetTab)).map(key => key.key);
        deliveryStatus = keys.length ? "assigned" : "pending";
      } catch {
        deliveryStatus = "unavailable";
      }
    }
    const o='giftOrder' in entry ? entry.giftOrder : undefined;
    const eligible=o && !o.transferredAt && grant?.provider==='stripe' && grant.state==='active' && !grant.providerSubscriptionId &&
      grant.product===websiteOfferProducts[o.request.offer] && o.request.offer!=='mobile_monthly' && isGrantEffective(grant,+now);
    const pending=eligible && o.giftId && Date.parse(o.giftExpiry??'')>+now;
    return {
      ...(eligible?{gift:pending?{id:o.giftId,status:o.giftStatus,expiresAt:o.giftExpiry,recipient:o.giftRecipient}:{status:'available'},orderedAt:o.createdAt}:{}),
      sessionId: id, offer, learningLanguage, delivery, keys, deliveryStatus, state: grant?.state ?? "pending",
      mobilePlatform: offer === "premium" || offer === "adventurer" ? "all" : grant?.metadata?.primaryMobilePlatform ?? entry.mobilePlatform ?? "later",
      mobileSelectionPending: false, subscriptionId: grant?.providerSubscriptionId ?? null
    };
  }));
}
export async function websiteSubscriptionPortal(store:EntitlementStore,user:DecodedIdToken,subscriptionId:string){
  requireVerifiedEmail(user);
  if(await store.uidForProviderSubscription('stripe',subscriptionId)!==user.uid)throw new HttpError(404,'Subscription not found.');
  const subscription=await stripeClient().subscriptions.retrieve(subscriptionId);
  const customer=id(subscription.customer);if(!customer)throw new HttpError(404,'Billing customer not found.');
  // Guest checkouts use a separate Stripe Customer per purchase. Never open a
  // portal based on an email match: prove ownership of every subscription on
  // the customer, since the portal can expose more than the selected one.
  const subscriptions=await stripeClient().subscriptions.list({customer,status:'all',limit:100});
  if(subscriptions.has_more)throw new HttpError(409,'Contact support to manage this billing account.');
  for(const entry of subscriptions.data)if(await store.uidForProviderSubscription('stripe',entry.id)!==user.uid)throw new HttpError(403,'Billing account ownership could not be verified.');
  const stripe=stripeClient();
  const configurations=await stripe.billingPortal.configurations.list({active:true,limit:100});
  let configuration=configurations.data.find(c=>c.metadata?.wl_purpose==='website-subscription-cancellation-v1');
  if(!configuration)configuration=await stripe.billingPortal.configurations.create({
    business_profile:{headline:'WonderLang'},
    features:{subscription_cancel:{enabled:true,mode:'at_period_end'},payment_method_update:{enabled:true},invoice_history:{enabled:true}},
    metadata:{wl_purpose:'website-subscription-cancellation-v1'}
  },{idempotencyKey:'wl-website-subscription-cancellation-config-v1'});
  return (await stripe.billingPortal.sessions.create({customer,configuration:configuration.id,return_url:websiteStripeConfiguration().origin+'/account/'})).url;
}
export async function selectWebsiteMobilePlatform(store:EntitlementStore,user:DecodedIdToken,sessionId:string,platform:'android'|'ios'){
 requireVerifiedEmail(user);
 if(!/^cs_[A-Za-z0-9_]+$/.test(sessionId)||!['android','ios'].includes(platform))throw new HttpError(400,'Invalid mobile selection.');
 const db=store.firestore(),orderRef=db.collection('websiteOrders').doc(sessionId);
 const selected=await db.runTransaction(async tx=>{
  const order=await tx.get(orderRef);
  if(!order.exists||order.data()?.claimedByUid!==user.uid)throw new HttpError(404,'Purchase not found.');
  if(order.data()?.request.offer!=='premium')throw new HttpError(403,'Premium Lifetime is required.');
  const grants=await tx.get(db.collection('grants').where('uid','==',user.uid));
  const grant=grants.docs.find(g=>g.data().metadata?.stripeCheckoutSessionId===sessionId&&g.data().product==='premium_lifetime_pass');
  if(!grant||!['active','grace'].includes(grant.data().state))throw new HttpError(409,'This Premium purchase is not active.');
  const metadata=grant.data().metadata??{};
  if(metadata.primaryMobilePlatform===platform&&!metadata.mobileSelectionPending)return platform;
  if(metadata.mobileSelectionPending!==true)throw new HttpError(409,'The first mobile platform has already been selected. Contact support to change it.');
  const now=new Date().toISOString();
  tx.update(grant.ref,{metadata:{...metadata,primaryMobilePlatform:platform,mobileSelectionPending:false},updatedAt:now});
  tx.update(orderRef,{selectedMobilePlatform:platform,mobilePlatformSelectedAt:now});
  tx.set(db.collection('websiteMobileSelections').doc(sessionId),{uid:user.uid,sessionId,platform,selectedAt:now});
  return platform;
 });
 await store.recomputeEntitlements(user.uid,new Date());
 return {mobilePlatform:selected};
}
export async function startWebsiteCheckout(store:EntitlementStore,request:WebsiteSessionRequest,claimSecret:string,context:{ipAddress?:string;userAgent?:string;siteMeasurement?:boolean}={}){
  // Apply only to new checkouts; historical paid iOS orders remain claimable.
  if(request.offer.startsWith('mobile_') && request.mobilePlatform==='ios')throw new HttpError(410,'This mobile platform is not available for purchase yet.');
  if(!/^[A-Za-z0-9_-]{43}$/.test(claimSecret))throw new HttpError(400,'Invalid purchase recovery secret.');
  const liveCatalog=request.offer.startsWith('mobile_')?null:await new WebsiteCatalogService(store.firestore()).get();
  const privateOnly=request.offer==='adventurer' && !liveCatalog?.adventurerAvailable;
  if(privateOnly && (!request.campaignId||!liveCatalog?.adventurerPriceId))throw new HttpError(410,'WonderLang — Polyglot (Multiplatform) is not available for purchase.');
  const priceId=request.offer==='adventurer'?liveCatalog!.adventurerPriceId:
    request.offer==='mobile_monthly'||request.offer==='mobile_permanent'?websitePriceId(request.offer):liveCatalog!.priceIds[request.offer as DesktopKind];
  if(!priceId)throw new HttpError(503,'This website offer is not configured.');
  const stripe=stripeClient(),origin=websiteStripeConfiguration().origin;
  const campaigns=request.campaignId?new DiscountLinks(store.firestore(),stripe,origin):null;
  const campaign=campaigns?discountForOffer(await campaigns.get(request.campaignId!),request.offer):null;
  if(privateOnly && (!campaign||campaign.channel==='website'))throw new HttpError(410,'This offer is not available.');
  if(campaign) {assertDiscountAvailable(campaign,new Date(),request);await campaigns!.assertPublished(campaign);}
  const price=await stripe.prices.retrieve(priceId,{expand:['currency_options']});
  assertWebsitePrice(price,request,true,liveCatalog?.prices,liveCatalog?.adventurerPrices);
  const enrollment=request.experimentToken?await validEnrollment(store.firestore(),request.experimentToken):null;
  const track=context.siteMeasurement && request.attribution?.metaOptOut!=='1';
  const experiment=track&&enrollment?{experimentId:enrollment.experimentId,variant:enrollment.variant}:{};
  const checkoutContext={...context,...websiteAttribution(request),...experiment,eventSourceUrl:origin+'/shop/'};
  async function checkoutResponse(session:Stripe.Checkout.Session){
    const base={url:session.url!,sessionId:session.id};
    if(!track||!session.livemode||process.env.AD_CONVERSIONS_ENABLED!=='true')return base;
    try{
      const eventId='checkout_'+digest(session.id);
      const currency=session.currency?.toUpperCase();
      const price=currency&&session.amount_total!=null?{value:stripeMajorValue(currency.toLowerCase(),session.amount_total),currency}:{};
      const {ipAddress,userAgent,fbp,fbc}=checkoutContext as Record<string,unknown>;
      await store.enqueue('meta_conversion','meta:'+eventId,{
        eventName:'InitiateCheckout',eventId,eventTime:Math.floor(Date.now()/1000),eventSourceUrl:origin+'/shop/checkout/',
        ...(ipAddress?{ipAddress}:{}),...(userAgent?{userAgent}:{}),...(fbp?{fbp}:{}),...(fbc?{fbc}:{}),
        ...experiment,...price,product:request.offer
      },new Date()).catch(()=>console.warn('Meta checkout queue unavailable'));
      return {...base,meta:{eventId,...price,product:request.offer,...experiment}};
    }catch{console.warn('Meta checkout measurement unavailable');return base}
  }
  const conversionToken=digest('wonderlang-conversion-v1:'+claimSecret);
  const quote:Quote={request,priceId,claimHash:digest(claimSecret),conversionTokenHash:digest(conversionToken),createdAt:new Date().toISOString(),...(request.experimentToken?{experimentToken:enrollment?.events?.exposure?request.experimentToken:null}:{})};
  if(campaign?.saleRevision)quote.saleRevision=campaign.saleRevision;
  const ref=store.firestore().collection('websiteCheckoutRequests').doc(request.requestId);
  const attempt=await store.firestore().runTransaction(async tx=>{const previous=await tx.get(ref);if(previous.exists){const p=previous.data() as Quote;if(p.claimHash!==quote.claimHash||JSON.stringify(p.request)!==JSON.stringify(request)||p.priceId!==priceId)throw new HttpError(409,'Checkout request cannot be reused with different options.');return p;}tx.create(ref,{...quote,...experiment});return quote;});
  const previousSession=attempt.sessionId;
  if(previousSession){
    await store.saveCheckoutContext(previousSession,checkoutContext,new Date());
    const previous=await stripe.checkout.sessions.retrieve(previousSession);
    if(previous.status==='complete')return {completed:true,sessionId:previous.id};
    if(previous.status==='open'&&previous.url){
      await recordCheckout(store.firestore(),previous.metadata?.wl_experiment_token,{sessionId:previous.id,offer:attempt.request.offer,learningLanguage:attempt.request.learningLanguage}).catch(()=>console.warn('Experiment checkout measurement unavailable'));
      if(campaign && campaigns) await campaigns.registerSession(campaign,previous,new Date());
      return checkoutResponse(previous);
    }
    throw new HttpError(409,'This checkout has expired. Please select your offer again.');
  }
  const parameters=websiteSessionParams(request,priceId,origin);
  // Keep pre-migration retries byte-for-byte stable. New returns no longer
  // depend on sessionStorage surviving Stripe/wallet/browser handoffs.
  if(attempt.conversionTokenHash)parameters.success_url+=`#conversion_token=${conversionToken}`;
  parameters.metadata={...parameters.metadata,wl_request_id:request.requestId};
  // Freeze attribution with the original attempt so retrying Stripe's same
  // idempotency key cannot change its parameters after expiry or withdrawal.
  if(attempt.experimentToken){
    parameters.metadata.wl_experiment_token=attempt.experimentToken;
    if(parameters.subscription_data)parameters.subscription_data.metadata={...parameters.subscription_data.metadata,wl_experiment_token:attempt.experimentToken};
  }
  if(process.env.ORDER_EMAILS_ENABLED==='true' && Number.isFinite(Date.parse(process.env.ORDER_EMAILS_START_AT??''))){
    parameters.metadata.wl_email_owner='workspace-v1';
    if(parameters.subscription_data)parameters.subscription_data.metadata={...parameters.subscription_data.metadata,wl_email_owner:'workspace-v1'};
  }
  if(parameters.subscription_data)parameters.subscription_data.metadata={...parameters.subscription_data.metadata,wl_request_id:request.requestId};
  if(campaign) {
    if(Date.now()-Date.parse(attempt.createdAt)>1800000) throw new HttpError(409,'This checkout attempt has expired. Please select your offer again.');
    if(attempt.saleRevision!==campaign.saleRevision)throw new HttpError(409,'This sale has changed. Please select your offer again.');
    applyDiscountToSession(parameters,campaign,origin,new Date(attempt.createdAt));
  }
  if(request.storefront&&parameters.cancel_url){
    const cancel=new URL(parameters.cancel_url);
    cancel.searchParams.set('storefront',request.storefront);
    parameters.cancel_url=cancel.href;
  }
  if(attempt.experimentToken&&parameters.cancel_url){const cancel=new URL(parameters.cancel_url);cancel.searchParams.set('experimentToken',attempt.experimentToken);parameters.cancel_url=cancel.href;}
  const session=await stripe.checkout.sessions.create(parameters,{idempotencyKey:`website-session-v1:${request.requestId}`});
  if(!session.url)throw new Error('Stripe checkout URL is missing.');
  await store.saveCheckoutContext(session.id,checkoutContext,new Date());
  await ref.set({sessionId:session.id},{merge:true});
  await recordCheckout(store.firestore(),parameters.metadata.wl_experiment_token as string|undefined,{sessionId:session.id,offer:attempt.request.offer,learningLanguage:attempt.request.learningLanguage}).catch(()=>console.warn('Experiment checkout measurement unavailable'));
  if(campaign && campaigns) await campaigns.registerSession(campaign,session,new Date());
  return checkoutResponse(session);
}
export function websiteDesktopRoute(r:WebsiteSessionRequest){
  if(r.offer.startsWith('mobile_'))return undefined;
  if(!r.delivery)throw new Error('Missing desktop delivery.');
  if(r.offer!=='single'||r.delivery==='direct')return routePremiumDesktopAccess(r.delivery);
  const productCode=singleLanguageProductCode(r.learningLanguage??'');if(!productCode)throw new Error('Unknown learning language.');
  return {productCode,playMode:'STEAM' as const,sheetTab:SHEET_TAB_BY_PRODUCT[productCode]!,quantity:1};
}
export async function recordWebsitePayment(store:EntitlementStore,session:Stripe.Checkout.Session,event:Stripe.Event){
  if(!session.livemode)throw new Error('Website checkout payment must be live.');
  if(session.payment_status!=='paid'&&session.payment_status!=='no_payment_required')return undefined;
  const requestId=session.metadata?.wl_request_id;
  if(!requestId||!/^[-a-f0-9]{36}$/i.test(requestId))throw new Error('Website payment has no registered request.');
  const quoteSnap=await store.firestore().collection('websiteCheckoutRequests').doc(requestId).get();
  if(!quoteSnap.exists)throw new Error('Website payment request was not created by this backend.');
  const quote=quoteSnap.data() as Quote;
  websiteSessionSchema.parse(quote.request);
  if(quote.sessionId&&quote.sessionId!==session.id)throw new Error('Website checkout session does not match its request.');
  const items=await stripeClient().checkout.sessions.listLineItems(session.id,{limit:2});
  if(items.data.length!==1||items.data[0]?.price?.id!==quote.priceId||items.data[0]?.quantity!==1)throw new Error('Website payment items do not match its registered price.');
  const buyerEmail=session.customer_details?.email?.trim().toLowerCase();
  if(!buyerEmail)throw new Error('Website purchase email is missing.');
  const ref=store.firestore().collection('websiteOrders').doc(session.id);
  await store.firestore().runTransaction(async tx=>{const previous=await tx.get(ref);if(!previous.exists)tx.create(ref,{...quote,sessionId:session.id,buyerEmail,sourceEventId:event.id,sourceEventCreated:event.created,paidAmount:session.amount_total??0,paidCurrency:session.currency??"",paymentStatus:session.payment_status,discount:paymentDiscount(session.metadata,session.total_details?.amount_discount)});});
  const route=websiteDesktopRoute(quote.request);
  if(route){const transactionId=id(session.payment_intent);const order:LegacyOrder={id:session.id,stripeCheckoutSessionId:session.id,...(transactionId?{stripePaymentIntentId:transactionId}:{}),buyerEmail,productCode:route.productCode,playMode:route.playMode,quantity:1,amountTotal:session.amount_total??0,currency:session.currency?.toUpperCase()??'USD',paidAt:new Date(event.created*1000).toISOString()};await store.saveLegacyOrder(order);}
  const token=session.metadata?.wl_experiment_token;
  if(token){
    if(quote.request.offer==='mobile_monthly')await recordExperiment(store.firestore(),token,'trial',undefined,event.created*1000);
    else if(session.payment_status==='paid')await recordExperiment(store.firestore(),token,'purchase',{id:session.id,amount:session.amount_total??0,currency:session.currency??''},event.created*1000);
  }
  return quote.request;
}
export async function claimWebsiteOrder(store:EntitlementStore,user:DecodedIdToken,sessionId:string,claimSecret?:string){
  const email=requireVerifiedEmail(user);
  if(!/^cs_(test_|live_)?[A-Za-z0-9_]+$/.test(sessionId))throw new HttpError(400,'Invalid checkout reference.');
  const ref=store.firestore().collection('websiteOrders').doc(sessionId);
  let snap=await ref.get();
  if(!snap.exists){
    // The buyer may return before Stripe delivers its webhook. Verify directly
    // with Stripe, then use the same idempotent registered-order path.
    const paid=await stripeClient().checkout.sessions.retrieve(sessionId);
    if(paid.metadata?.wl_checkout_flow!=='website-session-v1')throw new HttpError(404,'Website purchase not found.');
    await recordWebsitePayment(store,paid,{id:`verified-return:${sessionId}`,created:paid.created} as Stripe.Event);
    snap=await ref.get();
    if(!snap.exists)throw new HttpError(409,'Payment confirmation is pending. Please try again shortly.');
  }
  const order=snap.data() as WebsiteOrder;
  if(order.transferredAt)throw new HttpError(409,"This purchase has already been transferred.");
  if(order.buyerEmail!==email&&(!claimSecret||digest(claimSecret)!==order.claimHash))throw new HttpError(403,'Sign in with your purchase email or use your private purchase activation link.');
  const session=await stripeClient().checkout.sessions.retrieve(sessionId,{expand:['payment_intent.latest_charge','subscription']});
  if(session.payment_status!=='paid'&&session.payment_status!=='no_payment_required')throw new HttpError(403,'This checkout has not been paid.');
  const pi=typeof session.payment_intent==='object'?session.payment_intent:null;
  const charge=pi&&typeof pi.latest_charge==='object'?pi.latest_charge:null;
  if(charge&&(charge.refunded||charge.disputed))throw new HttpError(403,'This payment is refunded or disputed.');
  const request=order.request,subscription=typeof session.subscription==='object'?session.subscription:null;
  const transactionId=request.offer==='mobile_monthly'?subscription?.id:id(session.payment_intent)??session.id;
  if(!transactionId)throw new Error('Purchase transaction is missing.');
  // Reserve the order once. A failed later write can retry only for this same UID.
  await store.firestore().runTransaction(async tx=>{const current=await tx.get(ref);const claimed=current.data()?.claimedByUid;if(current.data()?.transferredAt||(claimed&&claimed!==user.uid))throw new HttpError(409,'This purchase is already attached to another account.');tx.update(ref,{claimedByUid:user.uid,claimedAt:new Date().toISOString()});});
  const product=websiteOfferProducts[request.offer];
  const periodEnd=subscription?Math.max(...subscription.items.data.map(x=>x.current_period_end)):undefined;
  const state:LedgerGrant['state']=subscription&&!['active','trialing'].includes(subscription.status)?'expired':'active';
  const route=websiteDesktopRoute(request);
  // Ordinary mobile purchases retain their platform; Premium includes both.
  const metadata:NonNullable<LedgerGrant['metadata']>={websiteCheckout:true,stripeCheckoutSessionId:session.id,...(route?{productCode:route.productCode}:{}),...(request.learningLanguage?{learningLanguage:request.learningLanguage}:{})};
  if(subscription)Object.assign(metadata,{stripeStatus:subscription.status,cancelAtPeriodEnd:subscription.cancel_at_period_end,...(subscription.trial_end?{trialEndsAt:new Date(subscription.trial_end*1000).toISOString()}: {})});
  if(request.offer==='premium'||request.offer==='adventurer')metadata.mobileSelectionPending=false;
  else if(request.mobilePlatform&&request.mobilePlatform!=='later')metadata.mobilePlatform=request.mobilePlatform;
  await store.upsertGrant({id:'',uid:user.uid,provider:'stripe',providerTransactionId:transactionId,...(id(session.customer)?{providerCustomerId:id(session.customer)!}:{}),...(subscription?{providerSubscriptionId:subscription.id}:{}),product,state,startsAt:new Date(order.sourceEventCreated*1000).toISOString(),...(periodEnd?{currentPeriodEndsAt:new Date(periodEnd*1000).toISOString(),endsAt:new Date(periodEnd*1000).toISOString()}:{}),metadata}, {id:order.sourceEventId,created:order.sourceEventCreated});
  if(route)await store.firestore().collection('legacyOrders').doc(sessionId).set({firebaseUid:user.uid},{merge:true});
  return {claimed:true,offer:request.offer};
}
