import '../steam-attribution.js';

const query=new URLSearchParams(location.search);
const form=document.getElementById('demo-form');
if(form){
 form.hidden=false;
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button'),error=form.querySelector('[role=alert]');
  if(button.disabled)return;
  button.disabled=true;
  error.hidden=true;
  try{
   const payload={email:new FormData(form).get('email'),consent:true};
   for(const name of ['utm_source','utm_medium','utm_campaign']){
    const value=query.get(name);
    if(value)payload[name]=value.slice(0,100);
   }
   const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(24000)});
   if(!response.ok||(await response.json()).success!==true)throw Error();
   const target=new URL('/thank-you/',location.origin);
   target.searchParams.set('lang',document.documentElement.lang);
   if(query.has('variant')||query.get('metaOptOut')==='1')target.searchParams.set('metaOptOut','1');
   location.assign(target);
  }catch{error.hidden=false}
  finally{button.disabled=false}
 });
}

const store=document.querySelector('[data-store]');
if(store&&store.dataset.store!=='3599480'){
 fetch('/.netlify/functions/language-preview',{cache:'no-store',signal:AbortSignal.timeout(5000)})
 .then(response=>response.json()).then(data=>{
  if(data.destination==='shop')store.remove();
 }).catch(()=>{});
}
document.addEventListener('click',event=>{
 const anchor=event.target.closest('a[href]');
 if(!anchor||anchor.origin!==location.origin||anchor.getAttribute('href').startsWith('#'))return;
 const target=new URL(anchor.href);
 for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','metaOptOut','variant']){
  if(query.has(key))target.searchParams.set(key,query.get(key));
 }
 try{
  if(localStorage.getItem('wl_measurement')==='yes'&&navigator.globalPrivacyControl!==true&&query.get('metaOptOut')!=='1'&&!query.has('variant')){
   for(const k of ['fbclid','fbc','fbp','gclid','ttclid'])if(query.has(k))target.searchParams.set(k,query.get(k));
  }
 }catch{}
 anchor.href=target.href;
},true);
