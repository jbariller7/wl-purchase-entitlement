import {withLambda,type LambdaHandler} from '@netlify/aws-lambda-compat';
import {firestore} from '../../src/infrastructure/firebase.js';
import {json,errorResponse} from '../../src/http/response.js';

export const lambdaHandler:LambdaHandler=async event=>{
  if(event.httpMethod!=='GET')return json(405,{error:'Method not allowed'});
  try{
    const snapshot=await firestore().doc('configuration/languagePreview').get();
    const response=json(200,{destination:snapshot.get('destination')==='shop'?'shop':'steam'});
    return {...response,headers:{...response.headers,'cache-control':'no-store','netlify-cdn-cache-control':'no-store'}};
  }catch(error){return errorResponse(error);}
};
export default withLambda(lambdaHandler);
