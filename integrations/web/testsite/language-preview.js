import {previewText} from './preview-text.js';

const polyglot = 3599480;
const editions = [
 ['french',3035140,'lJYA94_fGos'],
 ['spanish',3408810,'H1_Ic_ycDCY'],
 ['german',3428790,'yI2ZnkCIa3k'],
 ['italian',3460680,'mf3W90Vi_xs'],
 ['english',4205110],
 ['portuguese',3456730,'4aI9RViAzww'],
 ['korean',3531760,'jXmElRrZN4s'],
 ['japanese',3506220,'whhOJ5_vPXI'],
 ['mandarin',4028830,'n0Ky0mwtQHo'],
 ['arabic',4786520],
 ['russian',5185460],
 ['armenian',polyglot],
 ['swedish',polyglot]
];

function element(tag,className,text){
 const node=document.createElement(tag);
 node.className=className;
 if(text)node.textContent=text;
 return node;
}

function steamWidget(appId,placement,label){
 const widget=element('div','wl-steam');
 const frame=element('iframe','wl-steam-preview');
 frame.title='Steam';
 frame.dataset.wlTracked='1';
 frame.inert=true;
 frame.tabIndex=-1;
 frame.setAttribute('aria-hidden','true');
 frame.loading='lazy';
 frame.src='https://store.steampowered.com/widget/'+appId+'/';
 // Steam renders the live price. A single first-party link owns all interactions.
 const link=element('a','wl-steam-link',label+' ↗');
 link.href='https://store.steampowered.com/app/'+appId+'/';
 link.dataset.steamWidget=placement;
 link.target='_blank';
 link.rel='noopener noreferrer';
 widget.append(frame,link);
 return widget;
}

function trailer(appId,videoId,title){
 if(videoId){
  const frame=element('iframe','wl-trailer');
  frame.title=title;
  frame.src='https://www.youtube-nocookie.com/embed/'+videoId+'?rel=0';
  frame.allowFullscreen=true;
  frame.allow='encrypted-media; picture-in-picture; fullscreen';
  return frame;
 }
 const video=element('video','wl-trailer');
 video.src='/language-trailers/'+appId+'.mp4';
 video.controls=true;
 video.playsInline=true;
 video.preload='metadata';
 video.setAttribute('aria-label',title);
 return video;
}

export function installPreviews(lang,t,revised,updateShop){
 const [missing,steam,...descriptions]=previewText[lang];
 const languages=document.getElementById('languages');
 const fund=element('a','button outline wl-fund-link',missing);
 fund.href=revised?document.querySelector('.fundnav').href:'#funding';
 if(revised)fund.dataset.experimentLink='';
 languages.querySelector(revised?'.language-update':'.pending').after(fund);

 const pricingWidget=steamWidget(polyglot,'pricing-polyglot',steam+' · WonderLang Polyglot');
 const host=revised?element('div','wl-shop-host'):document.getElementById('shop-host');
 if(revised){
  const pricing=element('section','wrap wl-preview-pricing');
  pricing.id='pricing';
  const shop=element('a','header-shop',t.buy);
  shop.dataset.event='shop_click';
  pricing.append(element('h2','',t.shopTitle),shop,host,pricingWidget);
  languages.after(pricing);
  updateShop();
 }else{
  document.getElementById('shop-fallback').after(pricingWidget);
 }

 const stores=element('div','wl-store-links');
 for(const [name,platform,url] of [
  ['Google Play','Android','https://play.google.com/store/apps/details?id=com.wonderlang.app'],
  ['itch.io','PC / Mac','https://wonderlang.itch.io/wonderlang-polyglot']
 ]){
  const link=element('a','wl-store-link');
  link.href=url;
  link.target='_blank';
  link.rel='noopener';
  link.dir='ltr';
  if(platform==='Android')link.dataset.event='android_click';
  const arrow=element('span','','↗');
  arrow.setAttribute('aria-hidden','true');
  link.append(element('strong','',name),element('small','',platform),arrow);
  stores.append(link);
 }
 pricingWidget.after(stores);

 const dialog=element('dialog','wl-preview');
 dialog.setAttribute('aria-labelledby','wl-preview-title');
 document.body.append(dialog);
 dialog.addEventListener('close',()=>dialog.replaceChildren());
 dialog.addEventListener('click',event=>{
  if(event.target!==dialog)return;
  const box=dialog.getBoundingClientRect();
  if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dialog.close();
 });

 let selected;
 function showShop(key){
  selected=key;
  if(revised&&!host.firstChild){
   const frame=element('iframe','wl-preview-shop');
   const url=new URL(document.querySelector('#pricing [data-event="shop_click"]').href);
   url.searchParams.set('embedded','1');
   url.searchParams.set('parentOrigin',location.origin);
   frame.title=t.shopLoading;
   frame.src=url.href;
   host.append(frame);
   window.addEventListener('message',event=>{
    if(event.source!==frame.contentWindow||event.origin!==location.origin||event.data?.type!=='wonderlang-shop-height')return;
    const height=Number(event.data.height);
    if(height>=200&&height<=12000)frame.height=String(Math.ceil(height));
   });
  }
  sendSelection();
 }
 function sendSelection(){
  if(selected)host.querySelector('iframe')?.contentWindow?.postMessage({type:'wonderlang-shop-context',learningLanguage:selected},location.origin);
 }
 host.addEventListener('load',()=>{sendSelection();selected=null},true);

 function open(index){
  const [key,appId,videoId]=editions[index];
  const heading=element('h2','',t.languageNames[index]);
  heading.id='wl-preview-title';
  const close=element('button','wl-preview-close','×');
  close.setAttribute('aria-label',t.close);
  close.onclick=()=>dialog.close();
  const destination=element('div','wl-destination');
  dialog.replaceChildren(close,heading,element('p','',descriptions[index]),element('small','',t.languageNotes[index]),trailer(appId,videoId,t.trailer+' · '+heading.textContent),destination);
  dialog.showModal();
  dialog.scrollTop=0;
  const showSteam=()=>destination.replaceChildren(steamWidget(appId,'language-'+key,steam+' · '+(appId===polyglot?'WonderLang Polyglot':heading.textContent)));
  if(appId===polyglot){showSteam();return;}
  destination.textContent='…';
  fetch('/.netlify/functions/language-preview',{cache:'no-store',signal:AbortSignal.timeout(5000)})
   .then(response=>response.json()).then(data=>{
    if(!destination.isConnected)return;
    if(data.destination!=='shop'){showSteam();return;}
    const link=element('a','button primary header-shop',t.buy+' · '+heading.textContent);
    link.href='#pricing';
    link.dataset.event='shop_click';
    link.onclick=()=>{dialog.close();showShop(key)};
    destination.replaceChildren(link);
   }).catch(()=>{if(destination.isConnected)showSteam()});
 }
 if(revised){
  const select=document.getElementById('language');
  const view=element('button','altbtn',t.trailer);
  view.onclick=()=>open(select.selectedIndex);
  select.after(view);
  select.addEventListener('change',()=>open(select.selectedIndex));
 }else{
  document.getElementById('language-grid').addEventListener('click',event=>{
   const card=event.target.closest('.language-card');
   if(card)open([...card.parentNode.children].indexOf(card));
  });
 }
}
