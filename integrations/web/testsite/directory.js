import '../steam-attribution.js';
import {copy as guideCopy} from './guides.js';
import {ui,slugs,labels} from './pages-content.js';
import {measurementCopy} from './measurement-copy.js';
import {additionalHomeLocales} from './home-translations/index.js';
// Shared navigation is outside the frozen A/B page content. It is applied to
// every design, without changing assignments, experiment tokens or previews.
function renderDirectory(){
 const lang=document.documentElement.lang;
 const home=additionalHomeLocales[lang];
 const guideFooter=document.querySelector('.guide-footer');
 if(guideFooter&&guideCopy[lang]){
  const copy=guideCopy[lang];
  document.title='WonderLang — '+copy[9];
  const cards=document.querySelectorAll('.language-card strong');
  const label=document.querySelector('a[href="#languages"]');
  if(label)guideFooter.querySelector('h2').textContent=label.textContent;
  guideFooter.querySelectorAll(':scope > nav a').forEach((a,i)=>{
   a.href=a.pathname+(lang==='en'?'':'?lang='+lang);
   if(i<13&&cards[i])a.textContent=cards[i].textContent;
   if(i===13||i===14)a.textContent=copy[i-13];
  });
 }
 const pageLang=Object.hasOwn(ui,lang)?lang:'en';
 const explore=home?.directoryTitle??ui[pageLang].explore;
 const disclosure=home?.consentCopy??measurementCopy[pageLang];
 document.querySelectorAll('[data-t="consentCopy"],[data-t="privacyText"]').forEach(n=>{n.textContent=disclosure});
 for(const n of document.querySelectorAll('.page-directory,.page-footer-links'))n.remove();
 const nav=document.createElement('nav');nav.className='page-directory';nav.setAttribute('aria-label',explore);
 const footer=document.createElement('nav');footer.className='page-footer-links';footer.setAttribute('aria-label',explore);
 slugs.forEach((slug,i)=>{const a=document.createElement('a');a.textContent=home?.directoryLinks[i]??labels[pageLang][i];a.href='/testsite/'+slug+'/?lang='+pageLang;
  if(document.body.dataset.page===slug)a.setAttribute('aria-current','page');
  footer.append(a.cloneNode(true));if(i<5)nav.append(a);
 });
 document.querySelector('.site-header')?.after(nav);document.querySelector('footer')?.append(footer);
 if(document.body.dataset.publicSite==='true'){
  const slug=document.body.dataset.page||'',base='https://wonderlang.app/'+(slug?slug+'/':'');
  const url=base+(lang==='en'?'':'?lang='+lang);
  document.querySelector('link[rel="canonical"]')?.setAttribute('href',url);
  document.querySelector('meta[property="og:url"]')?.setAttribute('content',url);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content',document.title);
  document.querySelector('meta[property="og:description"]')?.setAttribute('content',document.querySelector('meta[name="description"]')?.content||'');
  if(new URLSearchParams(location.search).has('variant'))document.querySelector('meta[name="robots"]')?.setAttribute('content','noindex,nofollow');
 }
 if(location.hash==='#privacy-settings')document.getElementById('privacy-dialog')?.showModal();
}
new MutationObserver(renderDirectory).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
document.addEventListener('wonderlang-page-rendered',renderDirectory);renderDirectory();
// Carry real campaign context through supporting pages, including previews.
// Never forward identifiers to email, social or other third-party links.
document.addEventListener('click',event=>{
 const a=event.target.closest('a[href]');if(!a)return;
 // In-page navigation must not acquire a new query string and reload the page.
 if(a.getAttribute('href')?.startsWith('#'))return;
 const target=new URL(a.href,location.href),query=new URLSearchParams(location.search);
 const publicRoute=document.body.dataset.publicSite==='true'&&(target.pathname==='/'||/^\/(learn-[a-z-]+|about-wonderlang|editions)\/$/.test(target.pathname)||slugs.some(slug=>target.pathname==='/'+slug+'/')||target.pathname.startsWith('/versions/'));
 if(target.origin!==location.origin||(!publicRoute&&!/^\/(testsite|shop)\//.test(target.pathname)))return;
 for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','fbclid','fbc','fbp','gclid','ttclid','metaOptOut','variant'])if(query.has(key)&&!target.searchParams.has(key))target.searchParams.set(key,query.get(key));
 let rejected=false;try{rejected=localStorage.getItem('wl_measurement')==='no'}catch{}
 if(rejected||navigator.globalPrivacyControl===true){for(const key of ['fbclid','fbc','fbp','gclid','ttclid'])target.searchParams.delete(key);target.searchParams.set('metaOptOut','1')}
 a.href=target.href;
},true);
