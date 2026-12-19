import '../steam-attribution.js';
import {copy as guideCopy} from './guides.js';
import {ui,slugs,labels} from './pages-content.js';
import {measurementCopy} from './measurement-copy.js';
import {additionalHomeLocales} from './home-translations/index.js';
const shortNotice={
 en:'Allow cookies for site testing and ad measurement? We may share signup and purchase data with ad platforms.',
 fr:'Acceptez-vous les cookies pour tester le site et mesurer les publicités ? Nous pouvons partager des données d’inscription et d’achat avec les plateformes publicitaires.',
 es:'¿Permites cookies para probar el sitio y medir los anuncios? Podemos compartir datos de registro y compra con plataformas publicitarias.',
 de:'Cookies für Website-Tests und Werbemessung zulassen? Wir können Anmelde- und Kaufdaten an Werbeplattformen weitergeben.',
 pt:'Permitir cookies para testar o site e medir o desempenho dos anúncios? Podemos compartilhar dados de cadastro e compra com plataformas de anúncios.',
 it:'Accetti i cookie per testare il sito e misurare l’efficacia degli annunci? Possiamo condividere dati di registrazione e acquisto con le piattaforme pubblicitarie.',
 nl:'Sta je cookies toe om de site te testen en advertenties te meten? We kunnen gegevens over aanmeldingen en aankopen delen met advertentieplatforms.',
 pl:'Czy zezwalasz na pliki cookie do testowania strony i pomiaru skuteczności reklam? Możemy udostępniać platformom reklamowym dane o rejestracji i zakupach.',
 ja:'サイトのテストと広告効果の測定に Cookie を使用してもよろしいですか？登録や購入に関するデータを広告配信サービスと共有する場合があります。',
 ko:'사이트 테스트와 광고 효과 측정을 위한 쿠키를 허용하시겠어요? 가입 및 구매 정보를 광고 플랫폼과 공유할 수 있습니다.',
 'zh-CN':'是否允许使用 Cookie 测试网站并衡量广告效果？我们可能会与广告平台分享注册和购买数据。',
 ru:'Разрешить файлы cookie для тестирования сайта и оценки рекламы? Мы можем передавать рекламным платформам данные о регистрации и покупках.',
 uk:'Дозволити файли cookie для тестування сайту й оцінки реклами? Ми можемо передавати рекламним платформам дані про реєстрацію та покупки.',
 ar:'هل تسمح باستخدام ملفات تعريف الارتباط لاختبار الموقع وقياس فعالية الإعلانات؟ قد نشارك بيانات التسجيل والشراء مع منصات الإعلانات.',
 id:'Izinkan cookie untuk menguji situs dan mengukur efektivitas iklan? Kami dapat membagikan data pendaftaran dan pembelian kepada platform iklan.'
};
const steamNotice={
 en:'Before you choose, we count clicks to Steam in a daily total without saving visitor or ad identifiers.',
 fr:'Avant votre choix, nous comptons les clics vers Steam dans un total quotidien sans enregistrer d’identifiants de visiteur ou de publicité.',
 es:'Antes de que elijas, sumamos los clics hacia Steam a un total diario sin guardar identificadores de visitantes ni de anuncios.',
 de:'Bis du dich entscheidest, zählen wir Klicks auf Steam-Links pro Tag, ohne Besucher- oder Werbe-IDs zu speichern.',
 pt:'Antes de você escolher, somamos os cliques nos links da Steam a um total diário sem salvar identificadores de visitantes ou de anúncios.',
 it:'Prima della tua scelta, contiamo i clic verso Steam in un totale giornaliero senza salvare identificativi dei visitatori o degli annunci.',
 nl:'Voordat je kiest, tellen we klikken op Steam-links per dag zonder bezoekers- of advertentie-ID’s op te slaan.',
 pl:'Zanim dokonasz wyboru, zliczamy kliknięcia w linki do Steam w statystykach dziennych bez zapisywania identyfikatorów odwiedzających ani reklam.',
 ja:'選択するまでは、訪問者や広告の識別子を保存せず、Steam へのリンクのクリック数を日ごとに集計します。',
 ko:'선택하기 전에는 방문자 또는 광고 식별자를 저장하지 않고 Steam 링크 클릭 수만 일별로 집계합니다.',
 'zh-CN':'在您做出选择之前，我们只按天统计 Steam 链接的点击次数，不保存访客或广告标识符。',
 ru:'До вашего выбора мы подсчитываем переходы в Steam за день, не сохраняя идентификаторы посетителей или рекламы.',
 uk:'До вашого вибору ми підраховуємо переходи до Steam за день, не зберігаючи ідентифікаторів відвідувачів чи реклами.',
 ar:'قبل أن تختار، نحصي النقرات على روابط Steam يوميًا من دون حفظ معرّفات الزوّار أو الإعلانات.',
 id:'Sebelum Anda memilih, kami menghitung jumlah klik ke Steam per hari tanpa menyimpan ID pengunjung atau iklan.'
};
// A privacy signal is already a choice. Keep settings accessible in the footer.
if(navigator.globalPrivacyControl===true||new URLSearchParams(location.search).get('metaOptOut')==='1'){
 document.getElementById('consent')?.style.setProperty('display','none','important');
}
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
 const disclosure=steamNotice[pageLang]+' '+(home?.consentCopy??measurementCopy[pageLang]);
 const banner=document.getElementById('consent');
 if(banner){
  const message=banner.querySelector('[data-t="consentCopy"]');
  const dialog=document.getElementById('privacy-dialog');
  if(message&&dialog){
   const details=document.createElement('button');
   details.type='button';details.className='text-button';
   details.textContent=dialog.querySelector('h2').textContent;
   details.onclick=()=>dialog.showModal();
   message.replaceChildren(shortNotice[pageLang]+' ',details);
   dialog.querySelector('[data-t="privacyText"]').textContent=disclosure;
   if(banner.previousElementSibling!==document.querySelector('.site-header'))document.querySelector('.site-header')?.after(banner);
  }
 }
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
