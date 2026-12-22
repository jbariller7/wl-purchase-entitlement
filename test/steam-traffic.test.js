import {it,expect} from 'vitest';
import {steamTraffic,adId,trafficPanel} from '../integrations/web/admin-console/steam-traffic.js';
const day='2026-12-19';
const data={clicks:[
 {widget:'go-language-spanish',appId:'3408810',country:'BR',day,source:{ad_id:'1234567890123456789'}},
 {widget:'go-auto-polyglot',country:'unknown',day},
 {widget:'go-language-several',country:'DE',day:'2026-12-18'},
 {widget:'hero',country:'JP',day}
],totals:[{day,anonymous:{'go-auto-polyglot':4,'go-language-spanish':2},repeats:{'go-language-spanish':1}}]};
it('filters route and Pacific day without merging anonymous and detailed traffic',()=>{
 const all=steamTraffic(data,'all',day);
 expect(all.clicks).toHaveLength(1);
 expect(adId({utm:{utm_content:'120252471018320511.pricing-polyglot'}})).toBe('120252471018320511');
 expect(adId({utm:{utm_campaign:'120252471018320511'}})).toBe('—');
 expect(adId(all.clicks[0])).toBe('1234567890123456789');
 expect(all.rows.find(r=>r.choice==='Spanish')).toMatchObject({total:4,anonymous:2,repeats:1,detailed:1,withCountry:1,appId:'3408810'});
 expect(steamTraffic(data,'polyglot',day).rows).toMatchObject([{total:5,withCountry:0,edition:'Polyglot'}]);
 expect(steamTraffic(data,'site').clicks).toHaveLength(1);
 expect(steamTraffic(data,'all').rows.find(r=>r.choice==='Several').edition).toBe('Polyglot');
 expect(trafficPanel(data)).toContain('/go/steam/all');
});
