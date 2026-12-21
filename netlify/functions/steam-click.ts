import {withLambda,type LambdaHandler} from '@netlify/aws-lambda-compat';
import {getContext} from '@netlify/functions';
import {FieldValue} from 'firebase-admin/firestore';
import {steamDay} from '../../src/analytics/steam-day.js';
import {z} from 'zod';
import {firestore} from '../../src/infrastructure/firebase.js';
import {consumeRateLimit} from '../../src/http/rate-limit.js';
import {json,errorResponse,parseJsonBody} from '../../src/http/response.js';
import {HttpError} from '../../src/http/auth.js';
import {hash} from '../../src/ads/steam-reconciliation.js';
import {countSteamHit} from '../../src/analytics/steam-metrics.js';
import destinations from '../../src/analytics/steam-go.json' with {type:'json'};
const goTargets:Record<string,string>=destinations;
const goTotal=z.object({action:z.literal('total'),widget:z.string().refine(w=>Object.hasOwn(goTargets,w))}).strict();
const small=z.string().max(200),fb=z.string().regex(/^fb\.\d+\.\d+\.[\w.-]+$/).max(4096).optional();
const schema=z.object({id:z.string().uuid(),visitorId:z.string().uuid(),appId:z.string().regex(/^\d{3,12}$/),widget:small,page:z.string().startsWith('/').max(200),locale:z.string().max(10),consent:z.literal(true),utm:z.object({utm_source:small,utm_medium:small,utm_campaign:small,utm_content:small,utm_term:small}).strict(),source:z.object({utm_source:small.optional(),utm_medium:small.optional(),utm_campaign:small.optional(),utm_content:small.optional(),utm_term:small.optional(),campaign_id:small.optional(),adset_id:small.optional(),ad_id:small.optional(),fbp:fb,fbc:fb}).strict()}).strict();
export const lambdaHandler:LambdaHandler=async event=>{try{
 if(event.httpMethod!=='POST')return json(405,{error:'Method not allowed'});
 if(event.headers.origin!=='https://wonderlang.app')throw new HttpError(403,'Invalid origin');
 if(event.isBase64Encoded||(event.body?.length||0)>12000)throw new HttpError(400,'Invalid body');
 // This path is independent of attribution and never stores an event or an IP rate-limit key.
 const ua=event.headers['user-agent']||'';
 const raw=parseJsonBody(event.body);
 const withdrawal=z.object({action:z.literal('withdraw'),visitorId:z.string().uuid()}).strict().safeParse(raw);
 if(withdrawal.success){await firestore().doc('steamWithdrawals/'+hash(withdrawal.data.visitorId)).set({withdrawnAt:new Date().toISOString()});return json(200,{ok:true});}
 if(event.headers['sec-gpc']==='1'||/bot|crawler|spider|headless|preview|lighthouse|facebookexternalhit|meta-external/i.test(ua)||/prefetch/i.test(event.headers['sec-purpose']||event.headers.purpose||''))return json(200,{ignored:true});
 const total=goTotal.safeParse(raw);
 if(total.success){
  await firestore().doc('steamDailyTotals/'+steamDay(Date.now())).set({goAnonymous:{[total.data.widget]:FieldValue.increment(1)}},{merge:true});
  return json(200,{ok:true});
 }
 if(event.body==='{"action":"total"}'){

  await firestore().doc('steamDailyTotals/'+steamDay(Date.now())).set({unassigned:FieldValue.increment(1)},{merge:true});
  return json(200,{ok:true});
 }
 const context=getContext(),ip=context.ip||'',country=context.geo?.country?.code||'';
 const now=new Date(),db=firestore();
 await consumeRateLimit({db,namespace:'api',subject:ip||'unknown',policy:{action:'steam-click',limit:30,windowSeconds:60},now});
 const parsed=schema.extend({repeat:z.literal(true).optional()}).safeParse(raw);if(!parsed.success)throw new HttpError(400,'Invalid click');
 
 const {repeat=false,...click}=parsed.data;
 if(Object.hasOwn(goTargets,click.widget)||click.page.startsWith('/go/steam/')){
  const path=click.widget==='go-auto-polyglot'?'/go/steam/polyglot':'/go/steam/all';
  if(click.page.replace(/\/$/,'')!==path||goTargets[click.widget]!==click.appId)throw new HttpError(400,'Invalid Steam destination');
 }
 const ref=db.doc((repeat?'steamRepeatReceipts/':'steamClicks/')+click.id);
 const hit={...click,country:/^[A-Z]{2}$/.test(country)?country:'unknown',createdAt:now.toISOString(),expiresAt:new Date(now.getTime()+30*86400000),ipAddress:ip,userAgent:ua.slice(0,1024)};
 await db.runTransaction(async tx=>{
  if((await tx.get(ref)).exists)return;
  if((await tx.get(db.doc('steamWithdrawals/'+hash(click.visitorId)))).exists)return;
  const go=Object.hasOwn(goTargets,click.widget);
  const counted=go||await countSteamHit(db,tx,hit,repeat,now.getTime());
  if(go&&repeat)tx.set(db.doc('steamDailyTotals/'+steamDay(now.getTime())),{goRepeats:{[click.widget]:FieldValue.increment(1)}},{merge:true});
  if(!repeat)tx.create(ref,hit);
  else if(counted)tx.create(ref,{expiresAt:hit.expiresAt});
 });
 return json(200,{ok:true});
 }catch(e){return errorResponse(e)}};
export default withLambda(lambdaHandler);
