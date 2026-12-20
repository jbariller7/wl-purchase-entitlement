import type {Firestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {HttpError} from '../http/auth.js';

export const sources=['app_A','app_B','net','demo','unknown'] as const;
type Source=typeof sources[number];
type Row={time:number,source:Source,product:string,amount:number|null,currency:string,reference:string};
export async function stripeSales(db:Firestore,start:number,end:number){
 const rows:Row[]=[];
 const [orders,invoices,receipts]=await Promise.all([
  db.collection('websiteOrders').where('sourceEventCreated','>=',Math.ceil(start/1000)).where('sourceEventCreated','<',Math.ceil(end/1000))
   .select('sourceEventCreated','request.storefront','request.offer','request.learningLanguage','paymentStatus','paidAmount','paidCurrency').get(),
  db.collection('storefrontInvoices').where('time','>=',start).where('time','<',end).get(),
  db.collection('websiteExperimentReceipts').where('recordedAt','>=',start).where('recordedAt','<',end).get()
 ]);
 const prior=new Map(receipts.docs.filter(d=>d.data().amount>0).map(d=>[d.id,d.data().variant]));
 function add(id:string,time:number,hint:unknown,product:string,amount:number|null,currency:string){
  const variant=prior.get(createHash('sha256').update(id).digest('hex'));
  const source=sources.find(s=>s===hint)??(variant==='A'?'app_A':variant==='B'?'app_B':'unknown');
  rows.push({time,source,product,amount,currency,reference:id.slice(-10)});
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
  add(d.id,o.sourceEventCreated*1000,r.storefront,[r.offer,r.learningLanguage].filter(Boolean).join(' · '),paid??null,o.paidCurrency??legacy.get(d.id)?.currency??'');
 }
 for(const d of invoices.docs){const i=d.data();add(d.id,i.time,i.source,'mobile_monthly',i.amount,i.currency)}
 rows.sort((a,b)=>b.time-a.time);
 return {rows,counts:Object.fromEntries(sources.map(key=>[key,rows.filter(r=>r.source===key).length]))};
}

export async function salesMonth(db:Firestore,input?:string){
 const month=input||new Date().toISOString().slice(0,7);
 if(!/^20\d\d-(0[1-9]|1[012])$/.test(month))throw new HttpError(400,'Invalid month');
 const start=new Date(month+'-01T00:00:00Z'),end=new Date(start);end.setUTCMonth(end.getUTCMonth()+1);
 return {month,...await stripeSales(db,+start,+end)};
}
