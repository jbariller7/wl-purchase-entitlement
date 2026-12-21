import {it,expect,vi} from 'vitest';
import {eligibility,classicEvent,params,begin} from '../src/upgrades/classic.js';
import {queueAccessDelivery} from '../src/admin/access-delivery.js';
vi.mock('../src/admin/access-delivery.js',()=>({queueAccessDelivery:vi.fn()}));
const grant=(product:string,state='active')=>({product,state,startsAt:'2020-01-01'}) as any;
const order={uid:'a',email:'test@example.com',ref:'WL-UPGRADE-11111111-2222-3333-4444-555555555555',target:'multi',currency:'usd',base:'classic',cents:1299,delivery:'none',created:123,session:'cs_1'} as const;
it('honours all three price points, including receipt-verified Steam owners',()=>{
 for(const g of [[],[grant('desktop_language')],[grant('desktop_polyglot')]])expect(eligibility(g,true).prices).toEqual({multi:1299,lifetime:3299});
 expect(eligibility([grant('multiplatform_adventurer')],true).prices).toEqual({lifetime:2000});
 expect(eligibility([grant('premium_lifetime_pass')],true).prices).toEqual({});
 expect(eligibility([grant('multiplatform_adventurer','refunded')],true).prices.multi).toBe(1299);
 expect(eligibility([grant('desktop_polyglot')],true).delivery).toBe('none');
 expect(eligibility([],false).prices).toEqual({});
});
it('prevents repurchasing an owned level',async()=>{
 await expect(begin({} as any,{} as any,'','a','test@example.com','multi','usd',eligibility([grant('multiplatform_adventurer')],true))).rejects.toThrow('available');
});
it('creates one-time tax-inclusive line items in either currency',()=>{
 for(const currency of ['eur','usd'] as const){
 const p=params({...order,currency},'https://wonderlang.app');
 expect(p.mode).toBe('payment');expect(p.line_items?.[0]?.price_data).toMatchObject({currency,unit_amount:1299,tax_behavior:'inclusive'});
 expect(p.client_reference_id).toBe(order.ref);
 }
});
it('binds paid events to the order, rejects mismatches and deduplicates fulfillment',async()=>{
 const row={...order,paid:false};const doc={get:async()=>({data:()=>row}),update:async(v:any)=>Object.assign(row,v)};
 const store:any={firestore:()=>({collection:()=>({doc:()=>doc})}),upsertGrant:vi.fn().mockResolvedValue(true)};
 const s={...params(order,'https://wonderlang.app'),id:'cs_1',livemode:true,payment_intent:'pi_1',amount_total:1299,currency:'usd',payment_status:'paid'};
 const event=(v:any)=>({type:'checkout.session.completed',data:{object:{...s,...v}},created:123,id:'evt'}) as any;
 expect(await classicEvent(store,event({metadata:{}}))).toBe(false);
 for(const wrong of [{amount_total:1},{id:'cs_2'},{currency:'eur'},{livemode:false}])await expect(classicEvent(store,event(wrong))).rejects.toThrow();
 await classicEvent(store,event({payment_status:'unpaid'}));expect(store.upsertGrant).not.toHaveBeenCalled();
 await classicEvent(store,event({}));await classicEvent(store,event({}));
 expect(store.upsertGrant).toHaveBeenCalledTimes(1);expect(store.upsertGrant.mock.calls[0][0]).toMatchObject({uid:'a',product:'multiplatform_adventurer',providerTransactionId:'pi_1'});
 expect(queueAccessDelivery).toHaveBeenCalledTimes(1);expect(row.paid).toBe(true);
 expect(queueAccessDelivery).toHaveBeenCalledWith(store,expect.objectContaining({delivery:'none',sendEmail:true}));
});
import {renderConfirmation} from '../src/email/template.js';
it('keeps the existing desktop edition and avoids promising a new key',()=>{
 for(const g of [[],[grant('desktop_language')],[grant('desktop_polyglot')],[grant('multiplatform_adventurer')]])expect(eligibility(g,true).delivery).toBe('none');
 for(const offer of ['adventurer','premium'] as const){
 const receipt=renderConfirmation({request:{offer,locale:'en',currency:'EUR',requestId:'WL-UPGRADE-example'},email:'test@example.com',reference:'WL-UPGRADE-example',amount:0,accountOnlyLifetimeGrant:true,accountUpgrade:true,omitAmount:true,currency:'eur',keys:[]});
 expect(receipt.text).toContain('Steam languages stay the same');
 expect(receipt.text+receipt.html+receipt.subject).not.toMatch(/polyglot|classic|all learning languages/i);
 }
});
