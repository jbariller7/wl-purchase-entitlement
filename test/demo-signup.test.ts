import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('../src/http/rate-limit.js',()=>({consumeRateLimit:vi.fn()}));
vi.mock('../src/infrastructure/firebase.js',()=>({firestore:()=>({})}));
const email='demo@example.invalid';
const send=vi.fn();
beforeEach(()=>{
 vi.resetModules();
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
