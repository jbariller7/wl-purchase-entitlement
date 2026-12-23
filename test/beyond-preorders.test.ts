import {it,expect,vi} from 'vitest';
import {saveBeyond,beyondEvent,startBeyond,selection} from '../src/beyond-preorders.js';
import text from '../catalog/beyond-preorders.json' with {type:'json'};

const flow='beyond-preorder-v1';
function setup(){
 const docs=new Map();
 const db:any={collection:(c:string)=>({doc:(id:string)=>({key:c+'/'+id,get:async()=>({data:()=>undefined})})}),
  runTransaction:(work:any)=>work({get:async(r:any)=>({data:()=>docs.get(r.key)}),set:(r:any,data:any)=>docs.set(r.key,{...docs.get(r.key),...data})})};
 const stripe:any={products:{retrieve:async()=>({active:true,metadata:{wl_checkout_flow:flow}})},
  prices:{list:async()=>({data:[]}),create:async(p:any)=>({...p,id:'price_test',livemode:true,type:'one_time'})},
  checkout:{sessions:{create:vi.fn(async()=>({url:'https://checkout.stripe.com/test'}))}}};
 return {db,docs,stripe};
}
const s:any={id:'cs_live_test',payment_intent:'pi_test',mode:'payment',livemode:true,payment_status:'paid',customer_details:{email:'Buyer@example.org'},
 currency:'eur',amount_total:3990,metadata:{wl_checkout_flow:flow,platform:'itch',edition:'multi',locale:'en',amount:'3990',currency:'EUR'}};
it('keeps only paid orders once with both mobile platforms and no Classic writes',async()=>{
 const {db,docs}=setup();
 expect(await saveBeyond(db,{...s,payment_status:'unpaid'})).toBe(false);
 expect(await saveBeyond(db,{...s,livemode:false})).toBe(false);
 expect(docs.size).toBe(0);
 await saveBeyond(db,s);await saveBeyond(db,s);
 expect(docs.size).toBe(1);
 expect(docs.get('beyondPreorders/pi_test')).toMatchObject({email:'buyer@example.org',platform:'itch',mobile:['ios','android'],status:'awaiting_release'});
});
it.each(['refunded','partial_refund_review','disputed'])('protects against out-of-order %s events',async status=>{
 const {db,docs,stripe}=setup();
 const charge={metadata:s.metadata,payment_intent:s.payment_intent,refunded:status==='refunded'};
 const dispute=status==='disputed';
 const event:any={livemode:true,type:dispute?'charge.dispute.created':'charge.refunded',data:{object:dispute?{charge}:charge}};
 await beyondEvent(db,stripe,event);
 await saveBeyond(db,s);
 expect(docs.get('beyondPreorders/pi_test')).toMatchObject({status,email:'buyer@example.org'});
 await beyondEvent(db,stripe,event);
 expect(docs.get('beyondPreorders/pi_test').status).toBe(status);
});
it('validates platform, amount, order origin and terms',async()=>{
 const {db,stripe}=setup();
 for(const edition of ['single','multi'])for(const platform of ['steam','itch','ios','android']){
  const input={edition,platform,amount:edition==='multi'?3990:3099,currency:'EUR',locale:'en',requestId:crypto.randomUUID()};
  if(edition==='multi'&&['android','ios'].includes(platform)){
   expect(selection.safeParse(input).success).toBe(false);continue;
  }
  await startBeyond(db,stripe,'https://wonderlang.app',input);
  expect(stripe.checkout.sessions.create.mock.lastCall[0].metadata).toMatchObject({platform,edition,wl_checkout_flow:flow});
  await expect(startBeyond(db,stripe,'https://wonderlang.app',{...input,amount:1})).rejects.toThrow('Price changed');
 }
 expect(stripe.checkout.sessions.create).toHaveBeenCalledTimes(6);
 expect(Object.keys(text)).toHaveLength(15);
 for(const t of Object.values(text)){expect(t).toHaveLength(12);expect(t[7]).toContain('orders@wonderlang.app')}
});
