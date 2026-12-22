import copy from './player-reviews.json';

const originals=[
 ['01','32803.e45','profiles/76561199668240954',3408810],
 ['02',"Panda's Mama",'profiles/76561198866882375',3599480],
 ['03','terence.mcsweeney','profiles/76561198273935603',3035140],
 ['04','rosiemaloney294','profiles/76561198789764422',3599480],
 ['05','Of The Watch','id/ofthewatch',3428790],
 ['07','Remeran','profiles/76561198058740297',3035140],
 ['12','engone345','profiles/76561198010883677',3506220],
 ['15','Filoén','profiles/76561198056007635',3599480]
];
let dispose;
export function showReviews(lang,enabled,assets){
 if(!enabled){dispose?.();return}
 if(document.getElementById('player-reviews'))return;
 const {ui,reviews}=copy[lang];
 const [title,read,prev,next,pause,play,source,close]=ui;
 const root=document.createElement('aside');
 root.id='player-reviews';
 root.setAttribute('aria-label',title);
 root.innerHTML=`<div class="review-heading"><img alt="" width="34" height="34"><strong></strong></div>
 <div class="review-body"><button type="button" class="review-thumb"><img alt=""></button>
 <div><q></q><div class="review-credit"><bdi></bdi> · Steam</div>
 <button type="button" class="review-read"></button></div></div>
 <div class="review-tools"><button type="button">‹</button><output dir="ltr"></output><button type="button">›</button><button type="button"></button></div>
 <dialog aria-labelledby="review-author"><form method="dialog"><h2 id="review-author" dir="auto"></h2><button value="close" autofocus>×</button></form>
 <article></article><a target="_blank" rel="noopener noreferrer"></a><img loading="lazy" alt=""></dialog>`;
 const get=s=>root.querySelector(s), modal=get('dialog');
 const [back,forward,toggle]=root.querySelectorAll('.review-tools button');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const label=(el,text)=>{el.title=text;el.setAttribute('aria-label',text)};
 get('.review-heading strong').textContent=title;
 if(!reduced.matches)get('.review-heading img').src=assets+'character-wave.gif';
 else get('.review-heading img').remove();
 label(back,prev);label(forward,next);label(get('form button'),close);
 label(get('.review-thumb'),read);
 get('.review-read').textContent=read;
 get('a').textContent=source+' ↗';
 let i=0,timer,paused=reduced.matches,visible=false,hover=false;
 function schedule(){
  clearTimeout(timer);
  toggle.textContent=paused?'▶':'Ⅱ';
  label(toggle,paused?play:pause);
  if(!paused&&visible&&!hover&&!document.hidden&&!modal.open)
   timer=setTimeout(()=>slide(i+1),11000);
 }
 function slide(index){
  i=(index+originals.length)%originals.length;
  const [id,author,path,app]=originals[i];
  const img='/beyondmockup/assets/player-reviews/review-'+id+'.webp';
  get('.review-thumb img').src=img;
  get('q').textContent=reviews[i].split('|')[0];
  get('bdi').textContent=get('h2').textContent=author;
  get('output').textContent=(i+1)+' / '+originals.length;
  get('a').href='https://steamcommunity.com/'+path+'/recommended/'+app+'/';
  get('article').textContent=reviews[i].replace('|','').replaceAll('~','\n\n');
  get('dialog img').src=img;
  get('dialog img').alt=author+' · Steam';
  schedule();
 }
 get('.review-read').onclick=get('.review-thumb').onclick=()=>{
  modal.showModal();modal.scrollTop=0;schedule();
 };
 modal.onclose=schedule;
 function step(n){paused=true;slide(i+n)}
 back.onclick=()=>step(-1);forward.onclick=()=>step(1);
 toggle.onclick=()=>{paused=!paused;hover=false;schedule()};
 root.onkeydown=e=>{
  if(modal.open||!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();step((e.key==='ArrowRight'?1:-1)*(lang==='ar'?-1:1));
 };
 root.onmouseenter=()=>{hover=true;schedule()};
 root.onmouseleave=()=>{hover=false;schedule()};
 root.onfocusin=e=>{if(e.target!==toggle){paused=true;schedule()}};
 document.addEventListener('visibilitychange',schedule);
 const obs=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule()});
 document.getElementById('hero-actions').after(root);
 obs.observe(root);slide(0);
 dispose=()=>{obs.disconnect();document.removeEventListener('visibilitychange',schedule);clearTimeout(timer);root.remove();dispose=null};
}
