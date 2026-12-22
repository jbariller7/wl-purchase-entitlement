import {it,expect} from 'vitest';
import {paymentDiscount,stripeSales} from '../src/analytics/stripe-sales.js';

it('separates discount links, sales, other discounts and undiscounted renewals without altering sources',async()=>{
 const id='12345678-1234-1234-1234-123456789012';
 const meta={wl_discount_link:id,wl_discount_name:'Gift',wl_discount_percent:'25',wl_discount_channel:'newsletter'};
 const order={sourceEventCreated:123,paidAmount:1200,paidCurrency:'usd',request:{storefront:'app_B',offer:'premium'}};
 const tables:Record<string,unknown[]>={
  websiteOrders:[{...order,request:{...order.request,campaignId:id}}, {...order,discount:paymentDiscount(meta,400)},
   {...order,discount:paymentDiscount(null,200)},order,{...order,discount:paymentDiscount({...meta,wl_discount_channel:'website'},400)}],
  storefrontInvoices:[{time:100,amount:1500,currency:'usd',discount:paymentDiscount(meta,0)}],
  websiteExperimentReceipts:[]
 };
 const db={collection(name:string){return {doc:()=>id,where(){return this},select(){return this},
  get:async()=>({docs:tables[name]!.map((o,i)=>({id:String(i),data:()=>o}))})}},
  getAll:async()=>[{id,exists:true,data:()=>({name:'Early',percentOff:30})}]};
 const {rows,counts}=await stripeSales(db as any,0,200000);
 expect(counts.app_B).toBe(5);
 expect(rows.map(r=>r.discount.kind)).toEqual(['link','link','other','unknown','sale','none']);
 expect(rows[0]?.discount).toMatchObject({name:'Early',percent:30});
 expect(rows[1]?.discount).toMatchObject({name:'Gift',percent:25});
 expect(rows[5]?.discount.name).toBe('');
});
