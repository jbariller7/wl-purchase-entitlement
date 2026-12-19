import {currencyFractionDigits} from '../../../src/domain/regional-pricing.ts';
import designCatalog from '../../../src/analytics/website-designs.json';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const percent=n=>(100*n).toFixed(2)+'%';
import {websiteLearningLanguages} from '../../../src/domain/website-offers.ts';
const products={
 single:'One Language (PC/Mac)',polyglot:'Polyglot (PC/Mac)',premium:'Premium Lifetime',
 mobile_monthly:'Mobile monthly',mobile_permanent:'Mobile permanent',adventurer:'Polyglot (Multiplatform)'
};
function checkoutTable(v,items){
 const rows=Object.entries(items).map(([key,label])=>{
  const cells=['A','B'].map(variant=>{
   const counts=v[variant]?.checkoutProducts?.[key];
   return '<td>'+(counts?.sessions||0)+'</td><td>'+(counts?.browsers||0)+'</td>';
  });
  return '<tr><td>'+esc(label)+'</td>'+cells.join('')+'</tr>';
 });
 return '<div class="table-wrap"><table><thead><tr><th>Product</th><th>A sessions</th><th>A browsers</th><th>B sessions</th><th>B browsers</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
const languages=Object.fromEntries(websiteLearningLanguages.map(key=>['single_'+key,key[0].toUpperCase()+key.slice(1)]));
const steamLocales=['en','fr','es','de','pt','it','nl','pl','ja','ko','zh-CN','ru','uk','ar','id'];
function steamTable(variants,segments={}){
 const cells=r=>[r?.steam_clicks,r?.steam_click,r?.steam_meta_clicks].map(n=>'<td>'+Number(n||0)+'</td>').join('');
 const rows=['A','B'].map(k=>'<tr><th>'+k+'</th>'+cells(variants[k])+'</tr>').join('');
 const locales=steamLocales.map(l=>'<tr><th>'+l+'</th>'+cells(segments['steamLocale:'+l+':A'])+cells(segments['steamLocale:'+l+':B'])+'</tr>').join('');
 return `<h4>Steam outbound clicks</h4>
 <div class="table-wrap"><table><thead><tr><th>Variant</th><th>Total clicks</th><th>Unique browsers</th><th>Meta-ready clicks</th></tr></thead><tbody>${rows}</tbody></table></div>
 <p class="panel-copy">Only consenting browsers exposed to the test count. Totals include repeat clicks from December 19, 2026. Earlier records exclude identical repeats within 30 minutes. Meta-ready clicks exclude those repeats and require a country, Facebook click and browser IDs, IP address and user agent. These are potential matches. Each purchase needs separate review.</p>
 <details><summary>Steam by website language</summary><p>A browser can appear under multiple languages but counts once in its variant.</p><div class="table-wrap"><table><thead><tr><th>Language</th><th>A clicks</th><th>A browsers</th><th>A Meta-ready</th><th>B clicks</th><th>B browsers</th><th>B Meta-ready</th></tr></thead><tbody>${locales}</tbody></table></div></details>`;
}
let displayedData;
let demoCurrent=null,demoDefault={design:designCatalog.fallback,variant:'A'};const demoHistory=[];
const previewUrl=(design,variant)=>'/testsite/versions/'+encodeURIComponent(design)+'/?variant='+variant;
export function demoExperiments(path,options={}){const b=options.body;if(b){
 if(b.action==='start'){demoCurrent={id:crypto.randomUUID(),name:b.name,design:designCatalog.current,active:true,startedAt:Date.now()};demoHistory.push(demoCurrent)}
 else if(b.action==='promote'){demoDefault={design:b.design,variant:b.variant};if(demoCurrent){demoCurrent.active=false;demoCurrent.endedAt=Date.now();}}
 else if(b.action==='delete'){const index=demoHistory.findIndex(x=>x.id===b.id);if(index>=0)demoHistory.splice(index,1);if(demoCurrent?.id===b.id)demoCurrent=null;}
 else if(demoCurrent)demoCurrent.active=b.action==='resume';
 }const id=new URL(path,location.origin).searchParams.get('id');return {current:demoCurrent,selected:demoHistory.find(x=>x.id===id)||demoCurrent,history:demoHistory,variants:{A:{},B:{}},segments:{},defaultPage:demoDefault,prepared:designCatalog.designs.find(d=>d.id===designCatalog.current),designs:designCatalog.designs}}
export function renderExperiments(data){
 displayedData=data;
 const c=data.current,s=data.selected,v=data.variants||{},total=(v.A?.exposure||0)+(v.B?.exposure||0);
 const prepared=data.prepared,defaultPage=data.defaultPage;
 const labels=data.designs?.find(d=>d.id===s?.design)?.variants||prepared?.variants||{};
 const defaultLabel=data.designs?.find(d=>d.id===defaultPage.design)?.variants?.[defaultPage.variant]||'';
 const versionControls=(design,prefix)=>`<p><a target="_blank" rel="noopener" href="${previewUrl(design,'A')}">${prefix} A</a> · <a target="_blank" rel="noopener" href="${previewUrl(design,'B')}">${prefix} B</a></p><div class="actions"><button class="button secondary" data-promote-design="${esc(design)}" data-promote-variant="A">Make A the default</button><button class="button secondary" data-promote-design="${esc(design)}" data-promote-variant="B">Make B the default</button></div>`;
 const imbalance=total>=100&&Math.abs((v.A?.exposure||0)-total/2)>3*Math.sqrt(total/4);
 const rows=['A','B'].map(key=>{const r=v[key]||{},n=r.exposure||0,p=r.purchases||0;return `<tr><td><strong>${key}</strong><br>${esc(labels[key]||key)}</td><td>${n}</td><td>${r.demo_signup||0}<br>${n?percent((r.demo_signup||0)/n):'—'}</td><td>${r.demo_click||0} / ${r.shop_click||0}</td><td>${r.steam_click||0} / ${r.android_click||0}</td><td>${r.paypal_clicks||0} / ${r.paypal_click||0}</td><td>${r.checkout_sessions||0} / ${r.checkout||0}</td><td>${r.trial||0}</td><td>${p}<br>${n?percent(p/n):'—'}<br><small>95% interval: ${n?(r.interval||[0,1]).map(percent).join(' – '):'—'}</small></td><td>${r.transactions||0}<br>${Object.entries(r.revenue||{}).map(([currency,amount])=>esc(new Intl.NumberFormat(undefined,{style:'currency',currency}).format(amount/10**currencyFractionDigits(currency)))).join('<br>')||'—'}</td></tr>`}).join('');
 return `<div class="experiment-page"><section class="page-intro"><p class="section-kicker">HOMEPAGE EXPERIMENTS</p><h2>Website A/B testing</h2><p>Codex prepares both page versions. Preview them here before launching a 50/50 experiment. Only consenting browsers enter the experiment; everyone else sees your chosen default.</p></section>
 <section class="panel"><h3>Homepage privacy banner</h3>
 <p>Currently ${data.hideBanner?'hidden':'enabled'} across all languages. Hiding the request preserves existing choices. Visitors without a choice stay opted out of advertising. Privacy settings remain available in the footer.</p>
 <button class="button" type="button" id="banner-toggle">${data.hideBanner?'Show privacy banner':'Hide privacy banner'}</button>
 <h4>Live tracking on your devices</h4>
 <p>Open this link once in each browser and allow tracking. Both versions use real events in every language. Your visits count in production reports.</p>
 <div class="actions"><a href="https://wonderlang.app/tracking-test/" id="device-test" target="_blank" rel="noopener noreferrer">wonderlang.app/tracking-test/</a>
 <button class="button" type="button" id="copy-device-test">Copy link</button></div>
 <h4>Private previews</h4>
 <p>Simulate acceptance in a private preview. Demo submissions and Pixel events stay in the preview.</p>
 <div class="actions">${['A','B'].map(k=>'<a target="_blank" rel="noopener" href="/?variant='+k+'&simulate=accepted">Test '+k+'</a>').join('')}</div>
 <h4>Homepage loads · Pacific time</h4><p>Anonymous daily counts across all sources and languages. Includes refreshes. Excludes previews, detected bots and opt-outs. A dash means no data.</p>
 <p>${(data.landingViews||[]).map(r=>esc(r.day)+' · '+(r.views==null?'—':Number(r.views))).join(' &nbsp; | &nbsp; ')}</p></section>
 <section class="panel"><h3>Default website</h3><p>Version <strong>${esc(defaultPage.variant)}</strong> · ${esc(defaultLabel)}</p><a target="_blank" rel="noopener" href="${previewUrl(defaultPage.design,defaultPage.variant)}">Preview the default</a><p class="panel-copy">Making a version the default ends the current experiment. It applies to the normal test-site link on the next page load, including returning visitors. Existing purchase attribution windows remain open.</p></section>
 <section class="panel"><h3>Prepared versions — ready to preview</h3><p>A: ${esc(prepared.variants.A)}<br>B: ${esc(prepared.variants.B)}</p>${versionControls(prepared.id,'Preview')}<p class="panel-copy">Preview visits do not enter the results. Preparing new versions does not change your saved default or the pages in an existing experiment. The shop always uses current products, prices and sales.</p></section>
 <section class="panel"><h3>${c?esc(c.name):'No experiment started'}</h3><p>${c?(c.endedAt?'Ended: visitors now see the default. Existing purchase attribution windows remain open.':c.active?'Accepting new visitors':'Paused: no new enrollments. Existing 14-day purchase windows remain open.'):'The test site is ready. Preview both versions before starting.'}</p><p><a target="_blank" rel="noopener" href="/testsite/">Normal test-site link</a></p>
 ${c&&!c.endedAt?`<button class="button secondary" data-experiment-action="${c.active?'pause':'resume'}">${c.active?'Pause':'Resume'} experiment</button>`:''}
 <form id="experiment-start" class="stack-form"><label>New experiment name<input name="name" required minlength="3" maxlength="100" placeholder="Demo button vs inline signup"></label><button class="button primary" ${c?.active?'disabled':''}>Start a new experiment</button><p class="panel-copy">Starts the prepared pair shown above with a separate set of results. Preview both first. Pause the current experiment before starting another.</p></form></section>
 <section class="panel"><header><h3>Results: ${esc(s?.name||'Not started')}</h3><select id="experiment-history" aria-label="Experiment results">${(data.history||[]).map(h=>`<option value="${esc(h.id)}" ${h.id===s?.id?'selected':''}>${esc(h.name)}</option>`).join('')}</select><button class="button secondary" id="experiment-export">Export CSV</button></header>
 <p class="panel-copy">${s?'Started '+esc(new Date(s.startedAt).toLocaleString()):''}${data.updatedAt?' · Last event '+esc(new Date(data.updatedAt).toLocaleString()):''}</p>
 ${s?`${versionControls(s.design,'Preview tested version')}<p><button class="button secondary" id="experiment-delete" ${s.active?'disabled':''}>Delete this test and its results</button></p><p class="panel-copy">${s.active?'Pause this test before deleting it.':'Deletion removes this test from history and stops its measurement.'} Page designs, your default website and all purchases are kept.</p>`:''}
 <p>${imbalance?'⚠ Allocation imbalance detected. Investigate collection or traffic before comparing conversions.':'No automatic winner is selected.'} Results remain provisional while visitors’ 14-day windows are open. At roughly two direct sales per day, a meaningful purchase comparison may take months, especially with consent and bot exclusions.</p>
 <div class="table-wrap"><table><thead><tr><th>Variant</th><th>Unique exposed browsers</th><th>Demo requests / rate</th><th>Demo / shop clicks</th><th>Steam / Android browsers</th><th>PayPal clicks / browsers</th><th>Stripe sessions / browsers</th><th>Monthly starts (not sales)</th><th>Paying browsers</th><th>Paid transactions / gross revenue</th></tr></thead><tbody>${rows}</tbody></table></div>
 ${steamTable(v,data.segments)}
 ${s?.id===c?.id&&!s?.endedAt?'<h4>Steam clicks before a privacy choice</h4><p>Sitewide daily totals in Steam Pacific time, starting late on December 18, 2026. These clicks have no browser, variant or ad identifier and cannot be matched to sales. They are separate from the A/B totals.</p><p>'+((data.dailySteam||[]).map(r=>esc(r.day)+' · '+Number(r.clicks)).join(' &nbsp; | &nbsp; ')||'No clicks recorded yet.')+'</p>':''}
 <h4>Stripe checkout sessions by product</h4>
 ${checkoutTable(v,products)}
 <details><summary>One Language by language</summary>${checkoutTable(v,languages)}</details>
 <p class="panel-copy">PayPal clicks include both funding buttons. Stripe sessions count when checkout is ready. Reopening the same session counts once. A browser can appear under multiple products. Neither action confirms payment. PayPal clicks, session totals and product details are available from 15 December 2026. The Stripe browser total includes earlier checkouts.</p>
 <p class="panel-copy">Demo requests count exposed browsers whose form MailerLite accepted, including existing subscribers and pending confirmations. The rate uses unique exposed browsers. Purchase = a verified positive live Stripe payment within 14 days of enrollment. Browser reloads and webhook retries are deduplicated. Revenue includes tax, before refunds and fees; currencies are kept separate. Unpaid trials and free orders are not purchases. Steam and Google Play outbound clicks are not confirmed sales. Returning browsers retain their variant. A different browser/device may count separately.</p>
 <details><summary>Segments and data limitations</summary><p>Counts are unique per browser and action. Known bot user agents are excluded; unknown bots can remain. People declining measurement, ad blockers and storage clearing create gaps. Never compare this denominator with all site visits. Country may be unavailable. Small segments are exploratory, not evidence of a winner.</p><div class="table-wrap"><table><thead><tr><th>Dimension · value · variant</th><th>Exposures</th><th>Demo requests</th><th>Shop clicks</th><th>Paying browsers</th></tr></thead><tbody>${Object.entries(data.segments||{}).filter(([k])=>!k.startsWith("steamLocale:")).sort(([a],[b])=>a.localeCompare(b)).map(([key,r])=>`<tr><td>${esc(key)}</td><td>${r.exposure||0}</td><td>${r.demo_signup||0}</td><td>${r.shop_click||0}</td><td>${r.purchase||0}</td></tr>`).join('')}</tbody></table></div></details></section></div>`;
}
export function bindExperiments({api,toast,reload}){
 const run=async body=>{try{await api('/admin-api/v1/experiments',{method:'POST',body});reload()}catch(e){toast(e.message,'danger')}};
 document.querySelector('#copy-device-test')?.addEventListener('click',async e=>{
   const button=e.currentTarget;
   try{await navigator.clipboard.writeText(document.querySelector('#device-test').href);button.textContent='Copied'}
   catch{button.textContent='Copy the link manually'}
 });
 document.querySelector('#banner-toggle')?.addEventListener('click',()=>run({action:'banner',hidden:!displayedData.hideBanner}));
 document.querySelector('#experiment-start')?.addEventListener('submit',e=>{e.preventDefault();run({action:'start',name:new FormData(e.target).get('name'),design:displayedData.prepared.id})});
 document.querySelectorAll('[data-experiment-action]').forEach(b=>b.onclick=()=>run({action:b.dataset.experimentAction}));
 document.querySelectorAll('[data-promote-design]').forEach(b=>b.onclick=()=>{if(confirm('Make this version '+b.dataset.promoteVariant+' the default website? This ends the current experiment.'))run({action:'promote',design:b.dataset.promoteDesign,variant:b.dataset.promoteVariant})});
 document.querySelector('#experiment-delete')?.addEventListener('click',()=>{const s=displayedData.selected;if(s&&!s.active&&confirm('Delete “'+s.name+'” and its results? This cannot be undone. Page designs, the default website and purchase records are kept.'))run({action:'delete',id:s.id})});
 document.querySelector('#experiment-history')?.addEventListener('change',async e=>{try{const data=await api('/admin-api/v1/experiments?id='+encodeURIComponent(e.target.value));document.querySelector('.experiment-page').outerHTML=renderExperiments(data);bindExperiments({api,toast,reload})}catch(error){toast(error.message,'danger')}});
 document.querySelector('#experiment-export')?.addEventListener('click',()=>{const rows=[['variant','metric','count_or_minor_amount','currency']];for(const key of ['A','B']){const v=displayedData.variants?.[key]||{};for(const metric of ['exposure','demo_signup','demo_click','shop_click','steam_clicks','steam_click','steam_meta_clicks','android_click','paypal_clicks','paypal_click','checkout_sessions','checkout','trial','purchases','transactions'])rows.push([key,metric,v[metric]||0,'']);for(const product of Object.keys({...products,...languages})){
 const counts=v.checkoutProducts?.[product];
 rows.push([key,'checkout_sessions_'+product,counts?.sessions||0,''],[key,'checkout_browsers_'+product,counts?.browsers||0,'']);
}
for(const lang of steamLocales){const seg=displayedData.segments?.['steamLocale:'+lang+':'+key];for(const m of ['steam_clicks','steam_click','steam_meta_clicks'])rows.push([key,m+'_'+lang,seg?.[m]||0,''])}
for(const [currency,amount]of Object.entries(v.revenue||{}))rows.push([key,'gross_revenue_minor_units',amount,currency])}const url=URL.createObjectURL(new Blob([rows.map(r=>r.join(',')).join('\r\n')],{type:'text/csv'})),a=document.createElement('a');a.href=url;a.download='wonderlang-experiment-results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
}
