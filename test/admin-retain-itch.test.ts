import {it,expect,vi} from 'vitest';
import {AdminOperationsService} from '../src/admin/operations-service.js';
import {ownedWebsitePayment} from '../src/providers/stripe/website-admin-payments.js';
vi.mock('../src/providers/stripe/website-admin-payments.js',()=>({ownedWebsitePayment:vi.fn()}));
const input={actor:{uid:'admin',email:'admin@example.org'},uid:'buyer',paymentId:'pi_example',reason:'Partial refund requested',now:new Date()};
function setup(amount:number,delivery='direct'){
 vi.mocked(ownedWebsitePayment).mockResolvedValue({status:'succeeded',livemode:true,currency:'inr',latest_charge:{amount:100,amount_refunded:amount}} as any);
 const grant={uid:'buyer',provider:'stripe',providerTransactionId:'pi_example',product:'premium_lifetime_pass',state:'active',startsAt:'2025-01-01',metadata:{stripeCheckoutSessionId:'cs_live_example'}};
 const tx={get:async(path:string)=>path==='grants'?{docs:[{id:'old',ref:'original',data:()=>grant}]}:
 {data:()=>path.startsWith('websiteOrders/')?{claimedByUid:'buyer',request:{offer:'premium',delivery}}:{grantId:'old',uid:'buyer'}},
 update:vi.fn(),create:vi.fn(),set:vi.fn()};
 const db={doc:(p:string)=>p,collection:(p:string)=>({where:()=>p,doc:()=>({id:'audit'})}),runTransaction:(fn:any)=>fn(tx)};
 return {tx,service:new AdminOperationsService(db as any,{} as any)};
}
it('retains the original checkout for desktop only and audits the revocation',async()=>{
 const {service,tx}=setup(60);
 const result=await service.retainItchPolyglot(input);
 expect(result.effective).toMatchObject({accessKind:'desktop',pcMacAccess:true,premiumLifetime:false,mobilePlatforms:[],futureContent:false,cloudSave:false});
 expect(tx.update).toHaveBeenCalledWith('original',expect.objectContaining({state:'revoked'}));
 expect(tx.create).toHaveBeenCalledWith(expect.stringMatching(/^grants\//),expect.objectContaining({product:'desktop_polyglot',metadata:expect.objectContaining({stripeCheckoutSessionId:'cs_live_example'})}));
 expect(tx.create).toHaveBeenCalledWith({id:'audit'},expect.objectContaining({action:'grant.retain_itch_polyglot'}));
});
it.each([[0,'direct'],[100,'direct'],[60,'steam']] as const)('rejects refund %s with delivery %s',async(amount,delivery)=>{
 const {service,tx}=setup(amount,delivery);
 await expect(service.retainItchPolyglot(input)).rejects.toThrow();
 expect(tx.update).not.toHaveBeenCalled();
});
