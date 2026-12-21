import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({create:vi.fn(),set:vi.fn(),get:vi.fn(),rate:vi.fn(),country:'FR'}));
vi.mock('@netlify/functions',()=>({getContext:()=>({ip:'192.0.2.20',geo:{country:{code:mocks.country}}})}));
vi.mock('../src/http/rate-limit.js',()=>({consumeRateLimit:mocks.rate}));
vi.mock('../src/infrastructure/firebase.js',()=>({firestore:()=>({doc:(path:string)=>({path,set:mocks.set}),runTransaction:async(fn:any)=>fn({get:mocks.get,create:mocks.create,set:mocks.set})})}));
import {lambdaHandler} from '../netlify/functions/steam-click.js';
const click={id:'1bd0b0ab-3a13-4369-b47a-424e1c47eaaa',visitorId:'1bd0b0ab-3a13-4369-b47a-424e1c47eaab',appId:'3599480',widget:'hero',page:'/',locale:'en',consent:true,utm:{utm_source:'meta',utm_medium:'paid',utm_campaign:'c',utm_content:'a',utm_term:'hero'},source:{}};
const call=(body:any=click,origin='https://wonderlang.app')=>(lambdaHandler as any)({httpMethod:'POST',headers:{origin,'user-agent':'Test Browser','x-country':'US','x-nf-client-connection-ip':'198.51.100.1'},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();mocks.country='FR';mocks.get.mockResolvedValue({exists:false,data:()=>undefined});});
describe('Steam click collection',()=>{
 it('counts anonymous departures by valid placement only',async()=>{
  for(const widget of ['go-auto-polyglot','go-language-spanish']){
   expect((await call({action:'total',widget})).statusCode).toBe(200);
   expect(mocks.set).toHaveBeenLastCalledWith({goAnonymous:{[widget]:expect.anything()}},{merge:true});
  }
  expect((await call({action:'total',widget:'go-language-other'})).statusCode).toBe(400);
  expect((await call({action:'total',widget:'go-auto-polyglot',visitorId:click.visitorId})).statusCode).toBe(400);
  expect(mocks.create).not.toHaveBeenCalled();
 });
 it('retains route and attribution without an A/B enrollment and isolates repeats',async()=>{
  for(const [page,widget,appId] of [['/go/steam/all/','go-language-spanish','3408810'],['/go/steam/polyglot','go-auto-polyglot','3599480']]){
   const body={...click,page,widget,appId,source:{ad_id:'12345678901234567',fbc:'fb.1.123.click'}};
   expect((await call(body)).statusCode).toBe(200);
   expect(mocks.create.mock.calls.at(-1)?.[1]).toMatchObject({...body,country:'FR'});
   expect((await call({...body,repeat:true})).statusCode).toBe(200);
   expect(mocks.set).toHaveBeenLastCalledWith(expect.objectContaining({path:expect.stringMatching(/^steamDailyTotals/)}),{goRepeats:{[widget!]:expect.anything()}},{merge:true});
   expect((await call({...body,appId:'99999'})).statusCode).toBe(400);
  }
 });

 it('only increments a counter for an unassigned click',async()=>{
  expect((await call({action:'total'})).statusCode).toBe(200);
  expect(mocks.set).toHaveBeenCalledWith({unassigned:expect.anything()},{merge:true});
  expect(mocks.rate).not.toHaveBeenCalled();expect(mocks.create).not.toHaveBeenCalled();
  expect((await call({action:'total',visitorId:click.visitorId})).statusCode).toBe(400);
 });
 it('uses trusted Netlify country and IP instead of request headers',async()=>{expect((await call()).statusCode).toBe(200);expect(mocks.create.mock.calls[0]?.[1]).toMatchObject({country:'FR',ipAddress:'192.0.2.20',consent:true});});
 it('does not invent a country when geolocation is unavailable',async()=>{mocks.country='';await call();expect(mocks.create.mock.calls[0]?.[1].country).toBe('unknown');});
 it('is idempotent for a repeated click ID',async()=>{mocks.get.mockResolvedValue({exists:true});await call();expect(mocks.create).not.toHaveBeenCalled();});
 it('rejects other origins and invalid consent',async()=>{expect((await call(click,'https://example.com')).statusCode).toBe(403);expect((await call({...click,consent:false})).statusCode).toBe(400);expect(mocks.create).not.toHaveBeenCalled();});
 it('records consent withdrawal without retaining the visitor ID in the document path',async()=>{expect((await call({action:'withdraw',visitorId:click.visitorId})).statusCode).toBe(200);expect(mocks.set).toHaveBeenCalled();expect(mocks.create).not.toHaveBeenCalled();});
});
