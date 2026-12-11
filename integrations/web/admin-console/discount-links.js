import prices from '../../../catalog/website-prices.json';
import {ADVENTURER_NAME} from '../../../src/domain/website-offers.ts';
import {REGIONAL_PRICES,adventurerRegionalPrices,stripeMinorAmount,currencyFractionDigits} from '../../../src/domain/regional-pricing.ts';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let currentData;
const linkOffers=link=>link.offers||[link.offer];
const offerPercent=(link,offer)=>link.percentOffByOffer?.[offer]??link.percentOff;
const options=(values)=>Object.entries(values).map(([v,n])=>`<option value="${esc(v)}">${esc(n)}</option>`).join('');
function localDateTime(iso){
 if(!iso)return '';
 const date=new Date(iso);
 return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
const languageNames={en:'English',fr:'Français',de:'Deutsch',es:'Español','es-MX':'Español (Latinoamérica)','pt-BR':'Português (Brasil)','pt-PT':'Português (Portugal)',it:'Italiano',nl:'Nederlands',sv:'Svenska',pl:'Polski',uk:'Українська',ru:'Русский',id:'Bahasa Indonesia',ko:'한국어',ja:'日本語','zh-CN':'简体中文','zh-TW':'繁體中文',ar:'العربية',hy:'Հայերեն'};
const demoLinks=[];const saleSelections={};
export function demoDiscountLinks(path,options={}){
 const data={links:demoLinks,saleSelections,offers:{single:'Single language · PC/Mac',polyglot:'Polyglot · PC/Mac',premium:'Premium Lifetime Pass',adventurer:ADVENTURER_NAME,mobile_monthly:'Mobile Monthly',mobile_permanent:'Mobile Permanent'},locales:Object.keys(languageNames),currencies:Object.keys(prices),adventurerPrices:adventurerRegionalPrices(Object.fromEntries(Object.entries(prices).map(([code,amounts])=>[code,amounts[1]])))};
 if((options.method||'GET')==='GET')return data;
 if(path.endsWith('/edit-website-sale')){
  const {sale,expectedUpdatedAt}=options.body;
  const index=demoLinks.findIndex(link=>link.id===sale.id);
  const saved=demoLinks[index];
  if(!saved||saved.updatedAt!==expectedUpdatedAt)throw Error('This sale changed while you were editing it. Refresh Website sales and try again.');
  if(sale.expiresAt&&Date.parse(sale.expiresAt)<=Date.now())throw Error('Expiry must be in the future.');
  for(const offer of linkOffers(saved))if(!linkOffers(sale).includes(offer)&&saleSelections[offer]===sale.id)delete saleSelections[offer];
  const {active,url}=saved;
  const updatedAt=new Date(Math.max(Date.now(),Date.parse(expectedUpdatedAt)+1)).toISOString();
  demoLinks[index]={...sale,active,ready:true,url,updatedAt};
  return demoLinks[index];
 }
 if(path.endsWith('/website-sale')){const link=demoLinks.find(l=>path.includes(l.id));for(const offer of linkOffers(link)){if(options.body.enabled)saleSelections[offer]=link.id;else if(saleSelections[offer]===link.id)delete saleSelections[offer];}return {id:link.id,enabled:options.body.enabled};}
 if(path.endsWith('/active')){const link=demoLinks.find(l=>path.includes(l.id));link.active=options.body.active;return link;}
 const link={...options.body,active:true,ready:true,updatedAt:new Date().toISOString(),url:location.origin+'/shop/?campaign='+options.body.id};demoLinks.unshift(link);return link;
}
export function renderDiscountLinks(data,salesMode=false){
 data={...data,salesMode,links:data.links.filter(link=>(link.channel||'newsletter')===(salesMode?'website':'newsletter'))};
 currentData=data;
 const disabledOffer=offer=>offer==='adventurer' && data.adventurerConfigured===false;
 const expiryField='<label>End date and time (your local time, optional)<input name="expiresAt" type="datetime-local"></label>';
 const rows=data.links.map(link=>{
  const expired=link.expiresAt&&Date.parse(link.expiresAt)<=Date.now();
  const products=linkOffers(link),liveProducts=products.filter(offer=>data.saleSelections?.[offer]===link.id),selected=liveProducts.length>0,allSelected=liveProducts.length===products.length;
  const status=!link.ready?'Setup incomplete':expired?'Expired':link.active?'Active':'Inactive';
  return `<tr data-discount-status="${esc(status.toLowerCase())}"><td><strong>${esc(link.name)}</strong><br>${products.map(offer=>esc(data.offers[offer])).join('<br>')}<br><small>${esc(link.locale)} · ${esc(link.currency)}</small></td><td>${salesMode?products.map(offer=>`${esc(data.offers[offer])}: <strong>${offerPercent(link,offer)}%</strong>`).join('<br>'):`${link.percentOff}%`}<br><small>${products.includes('mobile_monthly')?'Monthly: '+(link.duration==='once'?'first payment':link.duration==='forever'?'every payment':`${link.durationMonths} months`)+(products.length>1?'; other products: one purchase':''):'One purchase'}</small></td><td>${esc(status)}${selected?`<br><strong>${link.active&&!expired?'Live on website + demo':'Selected (not live)'}</strong>${!allSelected?`<br><small>Published for: ${liveProducts.map(offer=>esc(data.offers[offer])).join(', ')}</small>`:''}`:''}</td><td>${link.expiresAt?esc(new Date(link.expiresAt).toLocaleString()):'No expiry'}</td><td>${salesMode?`<a href="${esc(link.url)}" target="_blank" rel="noopener">Preview sale</a>`:`<input aria-label="Link for ${esc(link.name)}" readonly value="${esc(link.url)}"><button class="text-button" data-copy-discount="${link.id}">Copy link</button> <a href="${esc(link.url)}" target="_blank" rel="noopener">Preview</a>`}</td><td>${salesMode?`<button type="button" class="text-button" data-edit-sale="${esc(link.id)}" aria-label="Edit sale ${esc(link.name)}">Edit sale</button>`:''} ${!link.ready?`<button class="text-button" data-provision-discount="${link.id}">Retry setup</button>`:!expired?`<button class="text-button" data-toggle-discount="${link.id}" data-active="${!link.active}">${link.active?'Deactivate':'Activate'}</button>`:''} ${salesMode&&!allSelected&&!expired&&link.ready&&link.active?`<button class="text-button" data-sale-discount="${link.id}" data-enabled="true">Publish ${products.length>1?'all products':'sale'}</button>`:''} ${salesMode&&selected?`<button class="text-button" data-sale-discount="${link.id}" data-enabled="false">Unpublish sale</button>`:''} <button class="text-button" data-duplicate-discount="${link.id}">Duplicate</button></td></tr>`;
 }).join('');
 return `<section class="page-intro"><p class="section-kicker">${salesMode?'WEBSITE AND DEMO':'NEWSLETTER CAMPAIGNS'}</p><h2>${salesMode?'Website sales':'Discount links'}</h2><p>${salesMode?'Choose one or more products for a sale, then publish it. Set a different discount percentage for each product. The name and expiry are shared. Publishing replaces any previous sale only for those products. The website shop and demo update automatically. Inactive or expired sales show normal prices. Newsletter links are separate.':'Create reusable newsletter links to the normal Stripe checkout. These discounts do not appear in the public shop.'}</p><p>Delivery, account access and sales reporting follow the existing website purchase flow.</p></section>
 <section class="panel"><header><div><h3 id="discount-form-title" tabindex="-1">${salesMode?'Create a website sale':'Create a discount link'}</h3><p class="panel-copy" id="discount-create-note">The campaign name appears on Stripe checkout and its discount. Percentages apply to every supported currency. Existing product prices stay unchanged.</p><p class="panel-copy" id="sale-edit-note" hidden>Saving keeps the sale published for its current products. Removed products are unpublished. Publish newly added products from the list.</p></div></header>
 <form id="discount-link-form" class="stack-form">
 <label>Campaign name (shown to buyers)<input name="name" required maxlength="40" placeholder="${salesMode?'Autumn sale':'Autumn newsletter'}"></label>
 ${salesMode?expiryField:''}
 ${salesMode?'<details id="sale-edit-options" hidden><summary>Products and checkout settings</summary></details><div id="sale-form-options">':''}
 ${salesMode?`<fieldset class="sale-product-picker"><legend>Products (select one or more)</legend>${Object.entries(data.offers).map(([offer,name],i)=>`<div class="sale-product-discount"><label><input type="checkbox" name="offers" value="${esc(offer)}" ${i===0?'checked':''} ${disabledOffer(offer)?'disabled':''}> ${esc(name)}${disabledOffer(offer)?' (Stripe setup required)':''}</label><label>Discount (%)<input name="percentOff_${esc(offer)}" type="number" min="1" max="100" step="1" value="20" required aria-label="Discount percentage for ${esc(name)}" ${i===0?'':'disabled'}></label></div>`).join('')}<button class="text-button" type="button" id="sale-select-all">Select all products</button></fieldset>`:`<label>Product<select name="offer">${options(Object.fromEntries(Object.entries(data.offers).filter(([offer])=>!disabledOffer(offer))))}</select></label>`}
 ${salesMode?'':'<label>Discount (%)<input name="percentOff" type="number" min="1" max="100" step="1" value="20" required></label>'}
 ${data.adventurerAvailable===false?'<p class="panel-copy">Discounts for Polyglot (Multiplatform) apply once its checkout opens.</p>':''}
 <label>Default checkout language<select name="locale">${options(Object.fromEntries(data.locales.map(l=>[l,languageNames[l]||l])))}</select></label>
 <label>Default currency (buyers can change it)<select name="currency">${options(Object.fromEntries(data.currencies.map(c=>[c,c])))}</select></label>
 <label data-discount-desktop>Delivery<select name="delivery"><option value="">Buyer chooses</option><option value="steam">Steam key</option><option value="direct">Direct download</option></select></label>
 <label data-discount-single>Learning language<select name="learningLanguage"><option value="">Buyer chooses</option>${options({french:'French',spanish:'Spanish',german:'German',italian:'Italian',portuguese:'Portuguese',korean:'Korean',japanese:'Japanese',mandarin:'Mandarin',english:'English',arabic:'Arabic',russian:'Russian'})}</select></label>
 <label data-discount-mobile>Mobile platform<select name="mobilePlatform"><option value="android">Android</option></select></label>
 <label data-discount-monthly>Mobile Monthly discount duration<select name="duration"><option value="once">First payment</option><option value="repeating">A number of months</option><option value="forever">Every payment</option></select></label>
 <label data-discount-months>Number of months<input name="durationMonths" type="number" min="1" max="36" step="1" value="3"></label>
 ${salesMode?'':expiryField}
 <p class="panel-copy">Expiry and deactivation stop new checkouts. Unpaid Stripe sessions are closed automatically; deadline cleanup runs every minute. Already completed purchases and subscription discounts are honored. Monthly offers keep their existing three-day trial. The duration setting applies only to Mobile Monthly; all other products receive a one-time discount.</p>
 <details><summary>Preview all currency prices</summary><div id="discount-price-preview" class="table-wrap"></div></details>
 ${salesMode?'</div>':''}
 <button class="button primary" type="submit">${salesMode?'Create sale':'Create discount link'}</button>
 ${salesMode?'<button class="button secondary" type="button" id="sale-edit-cancel" hidden>Cancel edit</button>':''}
 <p id="discount-create-result" role="status"></p>
 </form></section>
 <section class="panel spaced"><header><h3>${salesMode?'Your website sales':'Your links'}</h3><label>Filter<select id="discount-filter"><option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="expired">Expired</option></select></label></header>
 <div class="table-wrap"><table id="discount-links-table"><thead><tr><th>Name / product</th><th>Discount</th><th>Status</th><th>Expires</th><th>${salesMode?'Preview':'Newsletter link'}</th><th>Actions</th></tr></thead><tbody>${rows||'<tr><td colspan="6">No discount links yet.</td></tr>'}</tbody></table></div><p class="panel-copy">${salesMode?'Latest 250 sales. Edit a sale to change its settings, or duplicate it to start a new sale.':'Latest 250 links. Use Duplicate to create a new campaign with different terms or dates.'}</p></section>`;
}
export function bindDiscountLinks({api,toast,reload}){
 const form=document.getElementById('discount-link-form');if(!form)return;
 const {salesMode,links}=currentData;
 const submit=form.querySelector('[type=submit]');
 const cancel=form.querySelector('#sale-edit-cancel');
 const title=document.getElementById('discount-form-title');
 const createNote=document.getElementById('discount-create-note');
 const editNote=document.getElementById('sale-edit-note');
 const editOptions=form.querySelector('#sale-edit-options');
 const saleOptions=form.querySelector('#sale-form-options');
 const status=document.getElementById('discount-create-result');
 let requestId=crypto.randomUUID();
 let submitting=false;
 let editing=null;
 let editButton=null;
 form.elements.currency.value='USD';form.elements.locale.value='en';
 const selectedOffers=()=>salesMode?[...form.querySelectorAll('[name=offers]:checked')].map(input=>input.value):[form.elements.offer.value];
 const selectedPercent=offer=>Number(form.elements[salesMode?'percentOff_'+offer:'percentOff'].value);
 function update(){
  const offers=selectedOffers(),monthly=offers.includes('mobile_monthly'),mobile=offers.some(offer=>offer.startsWith('mobile_')),desktop=offers.some(offer=>!offer.startsWith('mobile_'));
  form.querySelector('[name=offers]')?.setCustomValidity(offers.length?'':'Select at least one product.');
  for(const [selector,visible]of [['[data-discount-desktop]',desktop],['[data-discount-single]',offers.includes('single')],['[data-discount-mobile]',mobile],['[data-discount-monthly]',monthly],['[data-discount-months]',monthly&&form.elements.duration.value==='repeating']]){const node=form.querySelector(selector);node.hidden=!visible;node.style.display=visible?"":"none";node.querySelectorAll('input,select').forEach(input=>input.disabled=!visible);}
  if(currentData.salesMode)form.querySelectorAll('[name=offers]').forEach(input=>{form.elements['percentOff_'+input.value].disabled=!input.checked;});
  const format=(minor,c)=>new Intl.NumberFormat(undefined,{style:'currency',currency:c}).format(minor/10**currencyFractionDigits(c));
  document.getElementById('discount-price-preview').innerHTML=`<table><thead><tr><th>Product</th><th>Currency</th><th>Normal</th><th>Discounted</th></tr></thead><tbody>${offers.flatMap(offer=>currentData.currencies.map(c=>{const percent=selectedPercent(offer);const amount=offer==='adventurer'?currentData.adventurerPrices[c]:offer==='mobile_monthly'?REGIONAL_PRICES.monthly[c]:(offer==='mobile_permanent'?prices:currentData.prices||prices)[c][offer==='single'?0:offer==='premium'?2:1];const minor=stripeMinorAmount(c,amount);return `<tr><td>${esc(currentData.offers[offer])}</td><td>${c}</td><td>${format(minor,c)}</td><td>${format(Math.max(0,minor-Math.round(minor*percent/100)),c)}</td></tr>`;})).join('')}</tbody></table><p>Indicative totals; Stripe determines final rounding. Very large non-zero discounts are subject to Stripe’s minimum charge amounts. Subscription duration is shown above.</p>`;
 }
 form.querySelector('#sale-select-all')?.addEventListener('click',()=>{form.querySelectorAll('[name=offers]:enabled').forEach(input=>input.checked=true);requestId=crypto.randomUUID();update()});
 form.addEventListener('input',update);form.addEventListener('change',()=>{requestId=crypto.randomUUID();update()});update();
 function showForm(link=null,button=null){
  form.reset();
  form.elements.currency.value='USD';
  form.elements.locale.value='en';
  requestId=crypto.randomUUID();
  editing=button?link:null;
  editButton=button;
  title.textContent=editing?`Edit website sale · ${editing.name}`:salesMode?'Create a website sale':'Create a discount link';
  submit.textContent=editing?'Save changes':salesMode?'Create sale':'Create discount link';
  createNote.hidden=!!editing;
  editNote.hidden=!editing;
  if(cancel)cancel.hidden=!editing;
  if(editOptions){
   if(editing)editOptions.append(saleOptions);
   else editOptions.after(saleOptions);
   editOptions.hidden=!editing;
   editOptions.open=false;
  }
  status.textContent='';
  if(link){
   for(const key of ['name','percentOff','locale','currency','delivery','learningLanguage','mobilePlatform','duration','durationMonths']){
    if(link[key]!=null&&form.elements[key])form.elements[key].value=link[key];
   }
   if(salesMode){
    const offers=linkOffers(link);
    form.querySelectorAll('[name=offers]').forEach(input=>{
     input.checked=offers.includes(input.value);
     form.elements['percentOff_'+input.value].value=offerPercent(link,input.value);
    });
   }else form.elements.offer.value=link.offer;
   if(editing)form.elements.expiresAt.value=localDateTime(editing.expiresAt);
  }
  update();
  if(link)title.focus();
 }
 if(cancel)cancel.onclick=()=>{
  const button=editButton;
  showForm();
  button?.focus();
 };
 document.querySelectorAll('[data-edit-sale]').forEach(button=>button.onclick=()=>{
  if(!submitting)showForm(links.find(link=>link.id===button.dataset.editSale),button);
 });
 form.addEventListener('invalid',event=>{
  if(editOptions?.contains(event.target))editOptions.open=true;
 },true);
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(submitting)return;
  update();
  if(!form.reportValidity())return;
  submitting=true;
  submit.disabled=true;
  if(cancel)cancel.disabled=true;
  status.textContent=editing?'Saving changes…':'';
  try{
   const f=new FormData(form);
   const offers=selectedOffers();
   const offer=editing&&offers.includes(editing.offer)?editing.offer:offers[0];
   const expiry=String(f.get('expiresAt')||'');
   const expiresAt=editing&&expiry===localDateTime(editing.expiresAt)?editing.expiresAt??null:expiry?new Date(expiry).toISOString():null;
   const body={
    channel:salesMode?'website':'newsletter',id:editing?.id??requestId,name:String(f.get('name')).trim(),offer,
    ...(salesMode?{offers,percentOffByOffer:Object.fromEntries(offers.map(product=>[product,selectedPercent(product)]))}:{}),
    percentOff:selectedPercent(offer),locale:f.get('locale'),currency:f.get('currency'),duration:f.get('duration')||'once',expiresAt,
   };
   for(const key of ['delivery','learningLanguage','mobilePlatform'])if(f.get(key))body[key]=f.get(key);
   if(body.duration==='repeating')body.durationMonths=Number(f.get('durationMonths'));
   const path='/admin-api/v1/discount-links';
   const result=editing
    ?await api(`${path}/${editing.id}/edit-website-sale`,{method:'POST',body:{expectedUpdatedAt:editing.updatedAt,sale:body}})
    :await api(path,{method:'POST',body});
   await reload();
   if(editing){
    document.querySelector(`[data-edit-sale="${CSS.escape(result.id)}"]`)?.focus();
    toast(`Saved “${result.name}”.`);
   }else toast(salesMode?`Created “${result.name}”. Publish it below to show it on the website and demo.`:`Created “${result.name}”. Copy its newsletter link below.`);
  }catch(error){
   if(editing)status.textContent=error.message;
   toast(error.message,true);
  }finally{
   submitting=false;
   submit.disabled=false;
   if(cancel)cancel.disabled=false;
  }
 });
 document.querySelectorAll('[data-copy-discount]').forEach(button=>button.onclick=async()=>{const link=currentData.links.find(l=>l.id===button.dataset.copyDiscount);try{await navigator.clipboard.writeText(link.url);toast('Link copied.')}catch{toast('Select and copy the link from its field.',true)}});
 document.querySelectorAll('[data-toggle-discount]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api(`/admin-api/v1/discount-links/${button.dataset.toggleDiscount}/active`,{method:'POST',body:{active:button.dataset.active==='true'}});await reload();toast('Link status updated.')}catch(error){toast(error.message,true);button.disabled=false}});
 document.querySelectorAll('[data-sale-discount]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api(`/admin-api/v1/discount-links/${button.dataset.saleDiscount}/website-sale`,{method:'POST',body:{enabled:button.dataset.enabled==='true'}});await reload();toast('Website sale updated.');}catch(error){toast(error.message,true);button.disabled=false}});
 document.querySelectorAll('[data-provision-discount]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api(`/admin-api/v1/discount-links/${button.dataset.provisionDiscount}/provision`,{method:'POST',body:{}});await reload();toast('Link setup completed.')}catch(error){toast(error.message,true);button.disabled=false}});
 document.querySelectorAll('[data-duplicate-discount]').forEach(button=>button.onclick=()=>{
  if(submitting)return;
  showForm(links.find(link=>link.id===button.dataset.duplicateDiscount));
  form.elements.name.focus();
 });
 document.getElementById('discount-filter').onchange=event=>{const value=event.target.value;document.querySelectorAll('#discount-links-table tbody tr').forEach(row=>{row.hidden=value!=='all'&&row.dataset.discountStatus!==value;});};
}
