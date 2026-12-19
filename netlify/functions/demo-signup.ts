import {withLambda,type LambdaHandler} from '@netlify/aws-lambda-compat';
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {EntitlementStore} from '../../src/infrastructure/entitlement-store.js';
import {validEnrollment,experimentToken,recordExperiment} from '../../src/analytics/website-experiments.js';
import {firestore} from '../../src/infrastructure/firebase.js';
import {consumeRateLimit} from '../../src/http/rate-limit.js';
import {requestHeader} from '../../src/http/origin.js';
import {json,errorResponse,parseJsonBody} from '../../src/http/response.js';
import {HttpError} from '../../src/http/auth.js';

export const config={rateLimit:{windowSize:60,windowLimit:12,aggregateBy:['domain','ip']}};
const campaign=z.string().trim().min(1).max(255).optional();
const signup=z.object({
 email:z.string().trim().email().max(254), consent:z.literal(true), experimentToken:experimentToken.optional(),
 measurement:z.object({
  fbp:z.string().max(255).optional(),fbc:z.string().max(4096).optional()
 }).strict().optional(),
 utm_source:campaign,utm_medium:campaign,utm_campaign:campaign
}).strict();
let cached:{id:string,expires:number}|undefined;
async function provider(path:string,body?:object){
 const token=process.env.MAILERLITE_API_TOKEN;
 if(!token)throw new HttpError(503,'Demo signup is not configured');
 const r=await fetch('https://connect.mailerlite.com/api/'+path,{
  method:body?'POST':'GET',signal:AbortSignal.timeout(9000),
  headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{})
 });
 if(!r.ok)throw new HttpError(r.status===422?422:503,'MailerLite request failed');
 return (await r.json()).data;
}
async function demoGroup(){
 if(cached && cached.expires>Date.now())return cached.id;
 const groups=z.array(z.object({id:z.string().regex(/^\d+$/),name:z.string()})).parse(await provider('groups?filter%5Bname%5D=Demo'));
 const matches=groups.filter(g=>g.name.trim().toLowerCase()==='demo request');
 if(matches.length!==1)throw new HttpError(503,'Demo group not found');
 const id=matches[0]!.id;
 cached={id,expires:Date.now()+600000};
 return id;
}
export const lambdaHandler:LambdaHandler=async event=>{
 try{
  if(event.httpMethod==='GET'){
   await demoGroup();
   return json(200,{ready:true,group:'Demo Request'});
  }
  if(event.httpMethod!=='POST')return json(405,{error:'Method not allowed'});
  const header=(name:string)=>requestHeader(event.headers,name);
  if(!['https://wonderlang.app','https://www.wonderlang.app','https://wl-purchase-entitlement.netlify.app'].includes(header('origin')??''))throw new HttpError(403,'Origin not allowed');
  if(!header('content-type')?.startsWith('application/json')||event.isBase64Encoded||(event.body?.length??0)>5000)throw new HttpError(400,'Invalid signup');
  const parsed=signup.safeParse(parseJsonBody(event.body));
  if(!parsed.success)throw new HttpError(400,'Invalid signup');
  const {email,consent,measurement,experimentToken:token,...campaignFields}=parsed.data;
  const ip=header('x-nf-client-connection-ip');
  if(!ip)throw new HttpError(503,'Request protection unavailable');
  const db=firestore(),now=new Date();
  for(const [subject,action,limit,windowSeconds] of [[ip,'demo-ip',15,3600],[email.toLowerCase(),'demo-email',4,86400]] as const)
   await consumeRateLimit({db,namespace:'api',subject,policy:{action,limit,windowSeconds},now});
  const group=await demoGroup();
  const result=await provider('subscribers',{email,groups:[group],fields:{...campaignFields,page_source:'demo'},resubscribe:false});
  if(!result?.id||!['active','unconfirmed'].includes(result.status))throw new HttpError(503,'Signup not confirmed');
  // Keep the experiment identifier out of MailerLite and the email out of analytics.
  if(token)await recordExperiment(db,token,'demo_signup').catch(()=>console.warn('Demo measurement unavailable'));
  if(measurement && header('origin')==='https://wonderlang.app' && header('sec-gpc')!=='1'){
   const eventId=randomUUID();
   try{
    const e=token?await validEnrollment(db,token).catch(()=>null):null;
    const ids=Object.fromEntries(Object.entries(measurement).filter(([,v])=>/^fb\.\d+\.\d+\.[\w.-]+$/.test(v||'')));
    if(process.env.AD_CONVERSIONS_ENABLED==='true')await new EntitlementStore(db).enqueue('meta_conversion','meta:'+eventId,{
     eventName:'CompleteRegistration',eventId,eventTime:Math.floor(Date.now()/1000),eventSourceUrl:'https://wonderlang.app/thank-you/',
     ...ids,...(e?{experimentId:e.experimentId,variant:e.variant}:{}),ipAddress:ip,userAgent:(header('user-agent')||'').slice(0,1024)
    },new Date());
   }catch{console.warn('Demo Meta queue unavailable')}
   return json(200,{success:true,eventId});
  }
  return json(200,{success:true});
 }catch(error){return errorResponse(error)}
};
export default withLambda(lambdaHandler);
