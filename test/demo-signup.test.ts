import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('../src/http/rate-limit.js',()=>({consumeRateLimit:vi.fn()}));
vi.mock('../src/infrastructure/firebase.js',()=>({firestore:()=>({})}));
const enqueue=vi.hoisted(()=>vi.fn());
vi.mock('../src/infrastructure/entitlement-store.js',()=>({EntitlementStore:class {enqueue=enqueue}}));
const measure=vi.hoisted(()=>vi.fn());
vi.mock('../src/analytics/website-experiments.js',async importOriginal=>({
 ...await importOriginal<typeof import('../src/analytics/website-experiments.js')>(),recordExperiment:measure
}));
const email='demo@example.invalid';
const send=vi.fn();
beforeEach(()=>{
 vi.resetModules();measure.mockReset().mockResolvedValue(undefined);
 vi.stubEnv('MAILERLITE_API_TOKEN','test');
 vi.stubGlobal('fetch',send.mockReset());
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
async function call(body:object={email,consent:true},origin='https://wonderlang.app'){
 const {lambdaHandler}=await import('../netlify/functions/demo-signup.js');
 return (lambdaHandler as any)({httpMethod:'POST',headers:{origin,'content-type':'application/json','x-nf-client-connection-ip':'192.0.2.1'},body:JSON.stringify(body)});
}
const lists=()=>Response.json({data:[{id:'17',name:'demo trier'},{id:'21',name:'Demo Request'}]});
it('selects only Demo Request and preserves existing subscriptions',async()=>{
 send.mockResolvedValueOnce(lists()).mockResolvedValueOnce(Response.json({data:{id:'3',status:'unconfirmed'}}));
 expect((await call({email,consent:true,utm_campaign:'abc'})).statusCode).toBe(200);
 expect(JSON.parse(send.mock.calls[1]![1].body)).toEqual({email,resubscribe:false,groups:['21'],fields:{page_source:'demo',utm_campaign:'abc'}});
});
it('rejects invalid requests before contacting MailerLite',async()=>{
 expect((await call({email,consent:false})).statusCode).toBe(400);
 expect((await call({email,consent:true,groups:['17']})).statusCode).toBe(400);
 expect((await call({},'https://example.com')).statusCode).toBe(403);
 expect(send).not.toHaveBeenCalled();
});
it('does not silently use a different list',async()=>{
 send.mockResolvedValueOnce(Response.json({data:[{id:'17',name:'demo trier'}]}));
 expect((await call()).statusCode).toBe(503);
 expect(send).toHaveBeenCalledTimes(1);
});
it('fails closed on provider errors',async()=>{
 send.mockResolvedValueOnce(lists()).mockResolvedValueOnce(new Response('',{status:422}));
 expect((await call()).statusCode).toBe(422);
});

it('measures accepted requests only and does not forward the enrollment token',async()=>{
 const token='a'.repeat(64),payload={email,consent:true,experimentToken:token};
 send.mockResolvedValueOnce(lists()).mockResolvedValueOnce(new Response('',{status:422}));
 expect((await call(payload)).statusCode).toBe(422);
 expect(measure).not.toHaveBeenCalled();
 send.mockResolvedValueOnce(Response.json({data:{id:'3',status:'active'}}));
 expect((await call(payload)).statusCode).toBe(200);
 expect(send.mock.calls[2]![1].body).not.toContain(token);
 expect(measure).toHaveBeenCalledWith({},token,'demo_signup');
});

it('queues matching registration only after acceptance, without email',async()=>{
 vi.stubEnv('AD_CONVERSIONS_ENABLED','true');
 const body={email,consent:true,measurement:{fbp:'fb.1.123.123'}};
 send.mockResolvedValueOnce(lists()).mockResolvedValueOnce(new Response('',{status:422}));
 expect((await call(body)).statusCode).toBe(422);
 expect(enqueue).not.toHaveBeenCalled();
 send.mockResolvedValueOnce(Response.json({data:{id:'3',status:'active'}}));
 const {eventId}=JSON.parse((await call(body)).body);
 expect(eventId).toHaveLength(36);
 expect(enqueue).toHaveBeenCalledWith('meta_conversion','meta:'+eventId,expect.objectContaining({eventName:'CompleteRegistration',eventId,fbp:'fb.1.123.123'}),expect.any(Date));
 expect(JSON.stringify(enqueue.mock.calls)).not.toContain(email);
});
