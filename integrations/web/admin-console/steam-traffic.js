import targets from '../../../src/analytics/steam-go.json' with {type:'json'};
const auto='go-auto-polyglot';
const route=w=>w===auto?'polyglot':Object.hasOwn(targets,w)?'all':'site';
const title=w=>w===auto?'Automatic redirect':w.replace(/^go-language-/,'').replace(/^./,x=>x.toUpperCase());
const edition=id=>id==='3599480'?'Polyglot':title(Object.keys(targets).find(k=>targets[k]===id)||id);
export const adId=c=>c.source?.ad_id||/^(\d{12,22})(?:[._-][\w.-]+)?$/.exec(c.utm?.utm_content||'')?.[1]||'—';

export function steamTraffic(data,page='',day=''){
 const match=w=>!page||route(w)===page;
 const clicks=data.clicks.filter(c=>match(c.widget)&&(!day||c.day===day));
 const rows=Object.entries(targets).filter(([w])=>match(w)).map(([widget,id])=>{
  const count=key=>(data.totals||[]).reduce((n,t)=>n+(!day||day===t.day?Number(t[key]?.[widget]||0):0),0);
  const records=clicks.filter(c=>c.widget===widget);
  const repeats=count('repeats'),anonymous=count('anonymous');
  return {page:'/go/steam/'+route(widget),choice:title(widget),edition:edition(id),appId:id,
   total:records.length+repeats+anonymous,anonymous,repeats,detailed:records.length,
   withCountry:records.filter(c=>/^[A-Z]{2}$/.test(c.country)).length};
 });
 return {rows,clicks};
}

export function trafficPanel(data){
 const days=[...new Set([...data.clicks,...(data.totals||[])].map(c=>c.day).filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)))].sort().reverse();
 return `<section class="panel"><h3>Steam traffic</h3>
 <label>Source<select id="steam-route"><option value="">All sources</option><option value="polyglot">/go/steam/polyglot · Automatic</option><option value="all">/go/steam/all · Language chooser</option><option value="site">Other website links</option></select></label>
 <label>Steam date (Pacific)<select id="steam-day"><option value="">Last 30 days</option>${days.map(d=>'<option>'+d+'</option>').join('')}</select></label>
 <button class="button secondary" id="steam-reload">Refresh clicks</button>
 <button class="button secondary" id="steam-export">Export filtered results (JSON)</button>
 <p>Redirects and language selections count departures, not purchases. Anonymous counts and repeats are separate from individual records. Their breakdown starts with this update. Earlier anonymous traffic cannot be assigned to a route.</p>
 ${data.totalsUnavailable?'<p role="alert">Anonymous and repeat counts are temporarily unavailable. Showing detailed clicks only.</p>':''}
 ${data.clickLimit?'<p role="alert">Partial results. Only the latest 2,000 detailed records were loaded.</p>':''}
 <div id="steam-traffic"></div></section>`;
}
export function bindTraffic(data,{table,row,esc,reload}){
 const el=id=>document.getElementById(id);
 const filtered=()=>steamTraffic(data,el('steam-route').value,el('steam-day').value);
 const render=()=>{
  const {rows,clicks}=filtered();
  const totals=['total','anonymous','repeats','detailed','withCountry'].map(key=>rows.reduce((sum,r)=>sum+r[key],0));
  const summary=rows.length?'<h4>Steam redirect pages</h4>'+table(['Page','Selection','Steam edition','App ID','Departures','Anonymous','Repeats','Detailed','Known country'],
   [row(['Combined','','','',...totals]),...rows.filter(r=>r.total||r.choice==='Automatic redirect').map(r=>row(Object.values(r).map(esc)))]):'';
  el('steam-traffic').innerHTML=summary+'<h4>Recorded Steam clicks ('+clicks.length+')</h4><p>Only consented records with a known country can match sales. The four-hour cutoff is a timing guide for manual review. The report tool also considers longer UTM windows.</p>'+
   table(['Time (UTC)','Country','Edition / ID','Page / selection','Facebook ad ID','Meta identifiers','Interface','4h cutoff (UTC)','Campaign / ad set','UTM campaign / content'],
   clicks.map(c=>row([c.createdAt,c.country,edition(c.appId)+' / '+c.appId,c.page+' · '+title(c.widget),adId(c),
    [c.hasFbc?'Click ID':'',c.hasFbp?'Browser ID':''].filter(Boolean).join(' + ')||'—',c.locale,
    new Date(Date.parse(c.createdAt)+14400000).toISOString(),[c.source?.campaign_id,c.source?.adset_id].map(x=>x||'—').join(' / '),
    c.utm.utm_campaign+' / '+c.utm.utm_content].map(esc))));
 };
 el('steam-route').onchange=el('steam-day').onchange=render;
 el('steam-reload').onclick=reload;
 el('steam-export').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(filtered(),null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='steam-traffic.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 render();
}
