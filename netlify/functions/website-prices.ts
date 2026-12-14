import {withLambda,type LambdaHandler} from '@netlify/aws-lambda-compat';
import {firestore} from '../../src/infrastructure/firebase.js';
import {WebsiteCatalogService} from '../../src/catalog/website-service.js';
import {json,errorResponse} from '../../src/http/response.js';
export const lambdaHandler:LambdaHandler=async event=>{
 try{
  if(event.httpMethod!=='GET')return json(405,{error:'Method not allowed'});
  const {revision,prices,adventurerPrices,adventurerAvailable}=await new WebsiteCatalogService(firestore()).get();
  // Older shop bundles render a preview card whenever they receive prices.
  const adventurer=adventurerAvailable?{prices:adventurerPrices,available:true}:null;
  return {...json(200,{revision,prices,adventurer}),headers:{...json(200,{}).headers,'cache-control':'no-store','netlify-cdn-cache-control':'no-store'}};
 }catch(error){return errorResponse(error);}
};
export default withLambda(lambdaHandler);
