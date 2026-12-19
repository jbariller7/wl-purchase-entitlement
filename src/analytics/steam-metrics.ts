import type {Firestore,Transaction} from 'firebase-admin/firestore';
import {hash} from '../ads/steam-reconciliation.js';
import {eligible} from './website-experiments.js';

type SteamHit = {visitorId:string;country:string;locale:string;source:{fbc?:string|undefined;fbp?:string|undefined};ipAddress?:string;userAgent?:string};

// Use the exposed assignment, never a variant supplied in the click payload.
export async function countSteamHit(db:Firestore,tx:Transaction,hit:SteamHit,repeat:boolean,now:number) {
 const current=(await tx.get(db.doc('websiteExperiments/current'))).data();
 if(!current?.id||current.deletedAt||current.endedAt)return false;
 const ref=db.doc('websiteExperimentEnrollments/'+hash(current.id+':'+hit.visitorId));
 const e=(await tx.get(ref)).data();
 if(!e||e.experimentId!==current.id||!e.events?.exposure||!eligible(e as Parameters<typeof eligible>[0],now))return false;
 const resultRef=db.doc('websiteExperimentResults/'+current.id);
 const data=(await tx.get(resultRef)).data()||{};
 const variants=data.variants||{},segments=data.segments||{};
 const ready=!repeat && /^[A-Z]{2}$/.test(hit.country) && !!(hit.source.fbc&&hit.source.fbp&&hit.ipAddress&&hit.userAgent);
 const locale=/^[a-z]{2}(-[A-Z]{2})?$/.test(hit.locale)?hit.locale:'unknown';
 const locales=e.steamLocales||{};
 const add=(counts:Record<string,number>,first:boolean)=>{
  counts.steam_clicks=(counts.steam_clicks||0)+1;
  if(first)counts.steam_click=(counts.steam_click||0)+1;
  if(ready)counts.steam_meta_clicks=(counts.steam_meta_clicks||0)+1;
 };
 add(variants[e.variant]??={},!e.events.steam_click);
 add(segments['steamLocale:'+locale+':'+e.variant]??={},!locales[locale]);
 tx.update(ref,{events:{...e.events,steam_click:true},steamLocales:{...locales,[locale]:true}});
 tx.set(resultRef,{variants,segments,updatedAt:now});
 return true;
}

