import type {Firestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {HttpError} from '../http/auth.js';

export const sources=['app_A','app_B','net','demo','unknown'] as const;
type Source=typeof sources[number];
export function paymentDiscount(meta:Record<string,string>|null|undefined,amount?:number|null){
 return {id:meta?.wl_discount_link??null,name:meta?.wl_discount_name??null,channel:meta?.wl_discount_channel??null,
  percent:Number(meta?.wl_discount_percent)||null,amount:amount??null};
}
type Discount={kind:'link'|'sale'|'other'|'none'|'unknown',name:string,percent:number|null,amount:number|null};
type Row={time:number,source:Source,product:string,amount:number|null,currency:string,reference:string,discount:Discount};
export async function stripeSales(db:Firestore,start:number,end:number){
 const rows:Row[]=[];
 const [orders,invoices,receipts]=await Promise.all([
  db.collection('websiteOrders').where('sourceEventCreated','>=',Math.ceil(start/1000)).where('sourceEventCreated','<',Math.ceil(end/1000))
   .select('sourceEventCreated','discount','request.campaignId','request.storefront','request.offer','request.learningLanguage','paymentStatus','paidAmount','paidCurrency').get(),
  db.collection('storefrontInvoices').where('time','>=',start).where('time','<',end).get(),
  db.collection('websiteExperimentReceipts').where('recordedAt','>=',start).where('recordedAt','<',end).get()
 ]);
 const prior=new Map(receipts.docs.filter(d=>d.data().amount>0).map(d=>[d.id,d.data().variant]));
 const campaigns=new Map<string,FirebaseFirestore.DocumentData>();
 const ids=[...new Set([...orders.docs,...invoices.docs].map(d=>{
  const o=d.data();
  return o.discount?.channel?null:o.discount?.id??o.request?.campaignId;
 }).filter((id):id is string=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)))];
 for(let i=0;i<ids.length;i+=100){
  const refs=ids.slice(i,i+100).map(id=>db.collection('websiteDiscountLinks').doc(id));
  for(const d of await db.getAll(...refs,{fieldMask:['name','channel','percentOff','percentOffByOffer','saleRevision']})){
   if(d.exists)campaigns.set(d.id,d.data()!);
  }
 }
 function describe(o:FirebaseFirestore.DocumentData):Discount{
  const snapshot=o.discount,amount=snapshot?.amount??null;
  const id=snapshot?.id??o.request?.campaignId,c=campaigns.get(id);
  const channel=snapshot?.channel??(c?(c.channel??'newsletter'):null);
  const revised=c?.saleRevision&&Date.parse(c.saleRevision)>o.sourceEventCreated*1000;
  const kind=amount===0?'none':channel==='website'?'sale':channel==='newsletter'?'link':id?'unknown':amount>0?'other':'unknown';
  const percent=snapshot?.percent??(revised?null:c?.percentOffByOffer?.[o.request?.offer]??c?.percentOff??null);
  return {kind,amount,name:kind==='none'?'':snapshot?.name??(revised?'':c?.name??''),percent:kind==='none'?null:percent};
 }
 function add(id:string,time:number,hint:unknown,product:string,amount:number|null,currency:string,discount:Discount){
  const variant=prior.get(createHash('sha256').update(id).digest('hex'));
  const source=sources.find(s=>s===hint)??(variant==='A'?'app_A':variant==='B'?'app_B':'unknown');
  rows.push({time,source,product,amount,currency,discount,reference:id.slice(-10)});
 }
 const old=orders.docs.filter(d=>d.data().paidAmount==null&&!d.data().request?.offer?.startsWith('mobile_'));
 const legacy=new Map<string,FirebaseFirestore.DocumentData>();
 for(let i=0;i<old.length;i+=100){
  const refs=old.slice(i,i+100).map(d=>db.collection('legacyOrders').doc(d.id));
  for(const d of await db.getAll(...refs,{fieldMask:['amountTotal','currency']}))if(d.exists)legacy.set(d.id,d.data()!);
 }
 for(const d of orders.docs){
  const o=d.data(),r=o.request,paid=o.paidAmount??legacy.get(d.id)?.amountTotal;
  if(!r||r.offer==='mobile_monthly'||o.paymentStatus==='no_payment_required'||paid===0)continue;
  add(d.id,o.sourceEventCreated*1000,r.storefront,[r.offer,r.learningLanguage].filter(Boolean).join(' · '),paid??null,o.paidCurrency??legacy.get(d.id)?.currency??'',describe(o));
 }
 for(const d of invoices.docs){const i=d.data();add(d.id,i.time,i.source,'mobile_monthly',i.amount,i.currency,describe(i))}
 rows.sort((a,b)=>b.time-a.time);
 return {rows,counts:Object.fromEntries(sources.map(key=>[key,rows.filter(r=>r.source===key).length]))};
}

export async function salesMonth(db:Firestore,input?:string){
 const month=input||new Date().toISOString().slice(0,7);
 if(!/^20\d\d-(0[1-9]|1[012])$/.test(month))throw new HttpError(400,'Invalid month');
 const start=new Date(month+'-01T00:00:00Z'),end=new Date(start);end.setUTCMonth(end.getUTCMonth()+1);
 return {month,...await stripeSales(db,+start,+end)};
}
