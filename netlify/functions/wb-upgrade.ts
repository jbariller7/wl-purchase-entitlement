import {withLambda,type LambdaHandler} from '@netlify/aws-lambda-compat';
import type {Config} from '@netlify/functions';
import {firestore} from '../../src/infrastructure/firebase.js';
import {websiteStripeClient,websiteStripeConfiguration} from '../../src/providers/stripe/website-config.js';
import {checkout,offer,status,splitOffer} from '../../src/upgrades/service.js';
export const config:Config={rateLimit:{windowSize:60,windowLimit:30,aggregateBy:['domain','ip']}};
const headers={'cache-control':'private, no-store','content-type':'application/json','x-robots-tag':'noindex'};
const fail=(statusCode:number,error:string)=>({statusCode,headers,body:JSON.stringify({error})});
export const lambdaHandler:LambdaHandler=async event=>{
 if(event.httpMethod!=='POST'||!event.headers['content-type']?.startsWith('application/json')||!event.body||event.body.length>512)return fail(400,'Use your private email link.');
 try{
  const args=JSON.parse(event.body);
  const o=offer(String(args?.token));
  if(!o)return fail(403,'This link is invalid. Please open the full link in your email.');
  const {origin}=websiteStripeConfiguration();
  if(event.headers.origin!==origin||process.env.CONTEXT&&process.env.CONTEXT!=='production')return fail(403,'Open your invitation on wonderlang.app.');
  const db=firestore(),stripe=websiteStripeClient();
  const split=args.installments===2;
  if(split&&!splitOffer(o))return fail(403,'This payment plan is unavailable.');
  const response=args.choice===undefined?await status(db,stripe,o):await checkout(db,stripe,o,args.choice,origin,args.agreed===true,(await dollarRate())?.rate,split);
  return {statusCode:200,headers,body:JSON.stringify(args.choice===undefined && "options" in response ? {...(split?splitOffer(o):response),usd:await dollarRate()}:response)};
 }catch(e){
  console.warn('WB upgrade unavailable',e instanceof Error?e.name:'unknown');
  return fail(503,'We could not confirm your checkout. Please refresh before trying again or contact Jonathan.');
 }
};
export default withLambda(lambdaHandler);
let rate:{date:string,rate:number,until:number}|undefined;
async function dollarRate(){
 if(rate&&rate.until>Date.now())return rate;
 try{
  const result=await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',{signal:AbortSignal.timeout(1600)});
  const xml=await result.text();
  const date=/time=['"]([\d-]+)['"]/.exec(xml)?.[1];
  const usd=Number(/currency=['"]USD['"]\s+rate=['"]([\d.]+)/.exec(xml)?.[1]);
  if(date&&Math.abs(Date.parse(date)-Date.now())<7*86400000&&usd>0&&usd<5)
   return rate={date,rate:usd,until:Date.now()+3600000};
 }catch{ /* Always quote the binding EUR price even if the optional rate is unavailable. */ }
 return undefined;
}
