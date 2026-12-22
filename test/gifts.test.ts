import {describe,it,expect,vi} from 'vitest';
import {stableDocumentId} from '../src/infrastructure/ids.js';
import {giftAction} from '../src/providers/stripe/gifts.js';
import words from '../src/email/gift-text.json' with {type:'json'};
const payment=vi.hoisted(()=>vi.fn());
vi.mock('../src/providers/stripe/website-config.js',()=>({websiteStripeClient:()=>({checkout:{sessions:{retrieve:payment}}})}));
const sendMail=vi.hoisted(()=>vi.fn(async()=>({accepted:['test']})));
vi.mock('../src/email/transport.js',()=>({confirmationTransport:()=>({sendMail})}));
function scenario(desktop=false,delivery='steam'){
 const sid='cs_live_1234',pi='pi_example',link='providerTransactions/'+stableDocumentId('stripe',pi);
 const docs=new Map<string,any>(),order='websiteOrders/'+sid;
 docs.set(order,{request:{requestId:'q',offer:desktop?'premium':'mobile_permanent',...(desktop?{delivery}:{})},buyerEmail:'a@example.org',claimedByUid:'a'});
 docs.set(link,{uid:'a',grantId:'g'});
 docs.set('grants/g',{id:'g',uid:'a',provider:'stripe',providerTransactionId:pi,state:'active',startsAt:'2026-01-01',product:desktop?'premium_lifetime_pass':'mobile_polyglot_permanent',metadata:{websiteCheckout:true,stripeCheckoutSessionId:sid,mobilePlatform:'android'}});
 docs.set('legacyOrders/'+sid,{firebaseUid:'a'});
 docs.set('legacyFulfillments/'+sid,{keys:[{key:'test'}]});
 const charge={paid:true,amount_refunded:0};
 payment.mockResolvedValue({livemode:true,metadata:{wl_checkout_flow:'website-session-v1'},mode:'payment',payment_status:'paid',payment_intent:{id:pi,latest_charge:charge}});
 const collection=(c:string)=>({
  doc:(id:string)=>({id,path:c+'/'+id,get:async()=>({data:()=>docs.get(c+'/'+id)})}),
  where:(k:string,_:string,v:string)=>({get:async()=>({docs:[...docs].filter(([p,d])=>p.startsWith(c+'/')&&d[k]===v).map(([p,d])=>({id:p.split('/')[1],data:()=>d}))})})
 });
 const update=(r:any,data:any)=>docs.set(r.path,{...docs.get(r.path),...data});
 const store:any={grantId:()=> 'g',firestore:()=>({collection,runTransaction:(fn:any)=>fn({get:(ref:any)=>ref.get(),set:update,create:update,update})})};
 const call=(uid:string,action:string,extra={},user={})=>giftAction(store,{uid,email:uid+'@example.org',email_verified:true,admin:uid==='staff',auth_time:Date.now()/1000,...user} as any,{action,...extra}) as Promise<any>;
 const invite=()=>call('a','invite',{sessionId:sid,recipient:'b@example.org',confirmed:true});
 const id=()=>({id:docs.get(order).giftId});
 return {call,invite,id,docs,charge,link,order};
}
describe('one-time website gifts',()=>{
 it('moves only on verified acceptance and preserves payment ownership and refund routing',async()=>{
  const {call,invite,id,docs,link,order}=scenario();
  await invite();
  expect(docs.get(link).uid).toBe('a');
  expect((await call('b','list')).items).toHaveLength(1);
  await expect(call('c','accept',id())).rejects.toThrow();
  await expect(call('b','accept',id(),{email_verified:false})).rejects.toThrow();
  expect((await call('b','accept',id(),{auth_time:1})).errorCode).toBe('login');
  await call('b','accept',id());
  expect(docs.get('websiteCheckoutRequests/q')).toHaveProperty('claimHash');
  expect(docs.get(link).uid).toBe('b');
  expect(docs.get(order)).toMatchObject({buyerEmail:'a@example.org',entitlementEmail:'b@example.org',claimedByUid:'b'});
  expect(docs.get('entitlements/a').sourceGrantIds).toEqual([]);
  expect(docs.get('entitlements/b').sourceGrantIds).toEqual(['g']);
  await expect(invite()).rejects.toThrow();
  await expect(call('b','accept',id())).rejects.toThrow();
 });
 it.each(['steam','direct'])('invites the recipient immediately and preserves the %s assignment',async delivery=>{
  const {call,invite,id,docs,order}=scenario(true,delivery);
  vi.stubEnv('ORDER_EMAILS_ENABLED','true');sendMail.mockClear();
  try{await invite()}finally{vi.unstubAllEnvs()}
  expect(sendMail).toHaveBeenCalledTimes(1);
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({to:'b@example.org'}));
  expect(docs.get(order).giftStatus).toBe('pending');
  expect((await call('b','list')).items).toEqual([expect.objectContaining({delivery})]);
  await call('b','accept',id());
  expect(docs.get('legacyOrders/cs_live_1234').firebaseUid).toBe('b');
  expect(docs.get('legacyFulfillments/cs_live_1234').keys).toEqual([{key:'test'}]);
 });
 it('blocks swapped keys, pending deletion and blocked payment links',async()=>{
  const {call,invite,id,docs,link}=scenario(true);
  await invite();
  docs.get('legacyFulfillments/cs_live_1234').keys[0].key='other';
  await expect(call('b','accept',id())).rejects.toThrow();
  docs.get('legacyFulfillments/cs_live_1234').keys[0].key='test';
  docs.set('accountDeletionRequests/a',{state:'scheduled'});
  await expect(call('b','accept',id())).rejects.toThrow();
  docs.delete('accountDeletionRequests/a');
  docs.get(link).blockedState='refunded';
  await expect(call('b','accept',id())).rejects.toThrow();
 });
 it('blocks cancelled, expired, partially refunded and duplicate transfers',async()=>{
  const {call,invite,id,docs,charge}=scenario();await invite();
  await expect(invite()).rejects.toThrow();
  const first=id();
  await call('a','cancel',first);
  await expect(call('b','accept',first)).rejects.toThrow();
  await invite();charge.amount_refunded=1;
  await expect(call('b','accept',id())).rejects.toThrow();
  charge.amount_refunded=0;
  docs.get('purchaseGifts/'+id().id).expiresAt='2000-01-01';
  await expect(call('b','accept',id())).rejects.toThrow();
 });
 it('has a Steam and itch.io disclosure for each account language',()=>{
  expect(Object.keys(words)).toHaveLength(20);
  for(const row of Object.values(words)){expect(row).toHaveLength(24);for(const i of [1,7])expect(row[i]).toMatch(/Steam.*itch\.io/)}
 });
});

describe('manual access gifts',()=>{
 function setup(){
  const {docs,call}=scenario();
  docs.clear();
  const ids=['1','2'].map(n=>{
   const id=stableDocumentId('grant',n);
   docs.set('grants/'+id,{id,uid:'a',provider:'admin',providerTransactionId:'manual-'+n,product:'premium_lifetime_pass',startsAt:'2026-01-01',state:'active',metadata:{reason:'private',primaryMobilePlatform:'android'}});
   docs.set('providerTransactions/'+stableDocumentId('admin','manual-'+n),{uid:'a',grantId:id});
   return id;
  });
  const invite=(uid='a')=>call(uid,'invite',{grantId:ids[0],recipient:'b@example.org',confirmed:true});
  const gift=()=>({id:docs.get('manualGiftTransfers/'+ids[0]).id});
  return {docs,call,ids,invite,gift};
 }
 it('transfers exactly one grant once and keeps the original provider link for revocation',async()=>{
  const {docs,call,ids,invite,gift}=setup();
  payment.mockClear();
  const available=(await call('a','list')).manual;
  expect(available).toHaveLength(2);
  expect(JSON.stringify(available)).not.toContain('private');
  await expect(invite('c')).rejects.toThrow();
  await invite();
  await expect(invite()).rejects.toThrow();
  expect((await call('a','list')).manual[0].gift.status).toBe('pending');
  expect((await call('b','list')).items[0].manual).toBe(true);
  await expect(call('c','accept',gift())).rejects.toThrow();
  await expect(call('b','accept',gift(),{email_verified:false})).rejects.toThrow();
  await call('b','accept',gift());
  expect(docs.get('entitlements/a').sourceGrantIds).toEqual([ids[1]]);
  expect(docs.get('entitlements/b').sourceGrantIds).toEqual([ids[0]]);
  expect(docs.get('providerTransactions/'+stableDocumentId('admin','manual-1')).uid).toBe('b');
  expect((await call('b','list')).manual).toHaveLength(0);
  await expect(call('b','invite',{grantId:ids[0],recipient:'c@example.org',confirmed:true})).rejects.toThrow();
  await expect(call('b','accept',gift())).rejects.toThrow();
  expect(payment).not.toHaveBeenCalled();
 });
 it('rejects cancelled, revoked and non-manual grants',async()=>{
  const {docs,call,ids,invite,gift}=setup();
  await invite();const first=gift();
  await expect(call('c','cancel',first)).rejects.toThrow();
  await call('a','cancel',first);
  await invite();
  await expect(call('b','accept',first)).rejects.toThrow();
  const g=docs.get('grants/'+ids[0]);
  g.state='revoked';
  await expect(call('b','accept',gift())).rejects.toThrow();
  g.state='active';g.provider='apple';
  await expect(call('b','accept',gift())).rejects.toThrow();
  expect((await call('a','list')).manual).toHaveLength(1);
 });
});
