import {withLambda,type LambdaHandler} from '@netlify/aws-lambda-compat';
import {catalog,startBeyond,saveBeyond} from '../../src/beyond-preorders.js';
import {websiteStripeClient,websiteStripeConfiguration} from '../../src/providers/stripe/website-config.js';
import {firestore} from '../../src/infrastructure/firebase.js';
import {consumeRateLimit} from '../../src/http/rate-limit.js';
import {json,errorResponse,parseJsonBody} from '../../src/http/response.js';

export const lambdaHandler:LambdaHandler=async event=>{
 try{
  const db=firestore();
  if(event.httpMethod==='GET')return json(200,await catalog(db));
  const {origin}=websiteStripeConfiguration();
  if(event.httpMethod!=='POST'||event.headers.origin!==origin)return json(403,{});
  await consumeRateLimit({db,namespace:'api',subject:event.headers['x-nf-client-connection-ip']??'unknown',policy:{action:'beyond-preorder',limit:20,windowSeconds:600},now:new Date()});
  const body=parseJsonBody(event.body) as {sessionId?:string};
  const stripe=websiteStripeClient();
  if(typeof body?.sessionId==='string'&&/^cs_live_[a-zA-Z0-9]{10,180}$/.test(body.sessionId)){
   return json(200,{paid:await saveBeyond(db,await stripe.checkout.sessions.retrieve(body.sessionId))});
  }
  return json(201,await startBeyond(db,stripe,origin,body));
 }catch(e){return errorResponse(e)}
};
export default withLambda(lambdaHandler);
