import {withLambda,type LambdaHandler} from '@netlify/aws-lambda-compat';
import {sha256} from '../../src/infrastructure/ids.js';
import {z} from 'zod';
import {requireUser,requireVerifiedEmail,HttpError} from '../../src/http/auth.js';
import {errorResponse,json} from '../../src/http/response.js';
import {firestore} from '../../src/infrastructure/firebase.js';
import {EntitlementStore} from '../../src/infrastructure/entitlement-store.js';
import {websiteStripeClient,websiteStripeConfiguration} from '../../src/providers/stripe/website-config.js';
import {claimMatchingWebsitePurchases} from '../../src/providers/stripe/website-commerce.js';
import {eligibility,begin} from '../../src/upgrades/classic.js';
import {consumeRateLimit} from '../../src/http/rate-limit.js';
const request=z.object({invite:z.string().length(24),target:z.enum(['multi','lifetime']).optional(),currency:z.enum(['eur','usd']).optional()}).strict();
export const lambdaHandler:LambdaHandler=async e=>{
 try{
  if(e.httpMethod!=='POST')return json(405,{error:'Use POST.'});
  const {origin}=websiteStripeConfiguration();
  if(e.headers.origin!==origin||process.env.CONTEXT&&process.env.CONTEXT!=='production')throw new HttpError(403,'Open the page on wonderlang.app.');
  if(!e.body||e.body.length>300||!e.headers['content-type']?.startsWith('application/json'))return json(400,{error:'Invalid request.'});
  const parsed=request.safeParse(JSON.parse(e.body));
  if(!parsed.success)return json(400,{error:'Invalid selection.'});
  if(sha256(parsed.data.invite)!=='ff0f7370f7a949c562a2e2fee8fbd995bbc3d7423d9b65edd688422c0f19a61f')throw new HttpError(403,'Please reopen the complete upgrade link in your email.');
  const user=await requireUser(e.headers.authorization),email=requireVerifiedEmail(user);
  const db=firestore(),store=new EntitlementStore(db);
  await consumeRateLimit({db,namespace:'api',subject:user.uid,policy:{action:'classic-upgrade',limit:30,windowSeconds:600},now:new Date()});
  await claimMatchingWebsitePurchases(store,user);

  const offer=eligibility(await store.grantsForUid(user.uid),true);
  const {target,currency}=parsed.data;
  if(!target)return json(200,offer);
  if(!currency)return json(400,{error:'Select a currency.'});
  return json(200,{url:await begin(store,websiteStripeClient(),origin,user.uid,email,target,currency,offer)});
 }catch(error){return errorResponse(error)}
};
export default withLambda(lambdaHandler);
