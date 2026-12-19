import {afterEach,expect,it,vi} from 'vitest';
vi.mock('../integrations/web/shop/purchase-tracking.js',()=>({loadMetaPixel:async()=>{}}));
afterEach(()=>{vi.unstubAllGlobals();vi.resetModules()});
async function visit(path,choice,age=0){
 const queue=vi.fn(),win={fbq:queue,addEventListener:vi.fn()};win.top=win;
 const receipt=JSON.stringify({id:'c2b93a30-0736-4b79-bc34-75e2f2268e17',at:Date.now()-age});
 const store=new Map([['wl-demo-receipt',receipt]]);
 vi.stubGlobal('localStorage',{getItem:()=>choice});
 vi.stubGlobal('sessionStorage',{getItem:k=>store.get(k),removeItem:k=>store.delete(k)});
 vi.stubGlobal('window',win);vi.stubGlobal('document',{addEventListener:vi.fn(),getElementById:()=>null});
 vi.stubGlobal('location',{hostname:'wonderlang.app',pathname:path,search:''});
 vi.stubGlobal('navigator',{globalPrivacyControl:false});
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({hideBanner:false})));
 await import('../integrations/web/testsite/marketing-pixel.js');
 return {events:queue.mock.calls.filter(call=>call[0]==='trackSingle'),store};
}
it('consumes a fresh demo receipt on the thank-you page once without any email',async()=>{
 const {events,store}=await visit('/thank-you/','yes');
 expect(events.map(e=>e[2])).toEqual(['PageView','CompleteRegistration']);
 expect(events[1][3]).toEqual({content_name:'WonderLang demo'});
 expect(events[1][4].eventID).toBe('c2b93a30-0736-4b79-bc34-75e2f2268e17');
 expect(store.size).toBe(0);
});
it('discards stale signup receipts',async()=>expect((await visit('/thank-you/','yes',150000)).events.map(e=>e[2])).toEqual(['PageView']));
it('does not track a declined visit',async()=>expect((await visit('/thank-you/','no')).events).toEqual([]));
it('does not track a visit with no choice',async()=>expect((await visit('/',null)).events).toEqual([]));
