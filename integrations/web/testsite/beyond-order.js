import text from '../../../catalog/beyond-preorders.json';
import {stripeMinorAmount} from '../../../src/domain/regional-pricing.ts';

const box=document.getElementById('Beyond');
if(box)install(box);
function install(box){
 const api='/.netlify/functions/beyond-preorder';
 const call=async body=>{
  const r=await fetch(api,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  if(!r.ok)throw Error('Beyond checkout');
  return r.json();
 };
 const image=box.querySelector('img'),copy=box.querySelector('[data-t="beyondCopy"]');
 if(!image||!copy)return;
 const media=document.createElement('figure');
 image.replaceWith(media);
 const video=document.createElement('video');
 video.controls=true;video.preload='none';video.playsInline=true;
 video.poster='/beyond-capsule.png';video.src='/beyondmockup/media/WonderLang-Beyond-trailer-v10.mp4';
 const watch=document.createElement('a');
 watch.href=video.src;watch.target='_blank';watch.rel='noopener';
 media.append(video,watch);
 const panel=document.createElement('div');panel.className='bp-panel';
 box.after(panel);
 const intro=document.createElement('p'),open=document.createElement('button');
 open.className='button primary';open.type='button';open.setAttribute('aria-controls','bp-form');
 copy.after(intro,open);
 const ks=box.querySelector('[data-t="beyondAction"]');
 ks?.classList.remove('primary');ks?.classList.add('outline');
 panel.innerHTML='<p role="status" hidden></p><div id="bp-form" hidden><div class="bp-head"><h3>WonderLang Beyond</h3><label><span></span> <select dir="ltr"></select></label></div><p class="bp-terms"></p><div class="bp-editions"></div><p role="alert"></p></div>';
 const [status,form]=panel.children,grid=form.querySelector('.bp-editions'),money=form.querySelector('select');
 let locale,prices,busy=false,message,request;
 const url=new URL(location.href),session=url.searchParams.get('beyond_order');
 const show=()=>{open.setAttribute('aria-expanded',String(!form.hidden));panel.hidden=form.hidden&&status.hidden};
 function feedback(index){
  message=index;status.hidden=false;status.textContent=text[locale][index];show();
 }
 function render(){
  const lang=document.documentElement.lang;
  locale=Object.hasOwn(text,lang)?lang:'en';
  const t=text[locale];
  watch.textContent=video.title=t[10];intro.textContent=t[6];open.textContent=t[0];
  if(message)status.textContent=t[message];
  form.querySelector('span').textContent=t[11];
  const terms=form.querySelector('.bp-terms'),email='orders@wonderlang.app',link=document.createElement('a');
  link.href='mailto:'+email;link.textContent=email;
  const [before,after]=t[7].split(email);terms.replaceChildren(before,link,after);
  if(!prices)return;
  const currency=money.value;
  const previous=[...grid.querySelectorAll('select')].map(n=>n.value);
  grid.replaceChildren();
  for(const [i,edition] of ['single','multi'].entries()){
   const card=document.createElement('article');
   card.innerHTML='<h4></h4><strong></strong><label><span></span><select></select></label><button type="button" class="button primary"></button>';
   const select=card.querySelector('select'),button=card.querySelector('button');
   card.querySelector('h4').textContent=t[1+i];
   card.querySelector('span').textContent=t[3+i];
   const price=prices[edition][currency];
   card.querySelector('strong').textContent=new Intl.NumberFormat(locale,{style:'currency',currency,currencyDisplay:'code'}).format(price);
   select.add(new Option('PC/Mac · Steam','steam'));
   select.add(new Option('PC/Mac · '+t[5]+' (DRM-free / itch.io)','itch'));
   if(!i){select.add(new Option('iOS','ios'));select.add(new Option('Android','android'))}
   if(previous[i])select.value=previous[i];
   button.textContent=t[0];button.disabled=busy;
   button.onclick=async()=>{
    if(busy)return;
    busy=true;form.querySelector('[role=alert]').textContent='';
    form.querySelectorAll('button,select').forEach(el=>el.disabled=true);
    try{
     const selection={edition,platform:select.value,currency,locale,amount:stripeMinorAmount(currency,price)};
     const key=JSON.stringify(selection);
     if(request?.key!==key)request={key,id:crypto.randomUUID()};
     const result=await call({...selection,requestId:request.id});
     if(new URL(result.url).origin!=='https://checkout.stripe.com')throw Error();
     location.assign(result.url);
    }catch{
     busy=false;form.querySelectorAll('button,select').forEach(el=>el.disabled=false);
     form.querySelector('[role=alert]').textContent=text[locale][9];
    }
   };
   grid.append(card);
  }
 }
 open.onclick=async()=>{
  if(!form.hidden){form.hidden=true;show();return}
  open.disabled=true;
  try{
   if(!prices){
    const data=await call();
    const codes=Object.keys(data.single);
    codes.sort().forEach(c=>money.add(new Option(c,c)));
    const region=await fetch('/shop/location.json').then(r=>r.json()).catch(()=>({}));
    money.value=[url.searchParams.get('currency'),region.currency,'USD'].find(c=>codes.includes(c));
    prices=data;
   }
   render();form.hidden=false;show();form.scrollIntoView({block:'nearest'});
  }catch{feedback(9)}finally{open.disabled=false}
 };
 money.onchange=render;
 new MutationObserver(()=>{if(locale!==document.documentElement.lang)render()}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 window.addEventListener('pageshow',e=>{if(e.persisted){busy=false;money.disabled=false;request=null;render()}});
 render();show();
 if(session){
  url.searchParams.delete('beyond_order');history.replaceState(null,'',url);
  call({sessionId:session}).then(r=>feedback(r.paid?8:9)).catch(()=>feedback(9)).finally(()=>panel.scrollIntoView({block:'center'}));
 }
}
