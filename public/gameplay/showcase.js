import {labels} from './labels.js';

const [title,play,pause,expand,prev,next,...captions]=labels[document.documentElement.lang]||labels.en;
const navigation={
 en:['See more','Show less','Explore','Dialogue','Pick, type or speak','Mini-game','Review','Treasure'],
 fr:['Voir plus','Voir moins','Exploration','Dialogue','Choisir, écrire ou parler','Mini-jeu','Révision','Trésor'],
 es:['Ver más','Ver menos','Exploración','Diálogo','Elegir, escribir o hablar','Minijuego','Repaso','Tesoro'],
 de:['Mehr anzeigen','Weniger anzeigen','Erkunden','Dialog','Auswählen, tippen oder sprechen','Minispiel','Wiederholen','Schatz'],
 pt:['Ver mais','Ver menos','Exploração','Diálogo','Escolher, escrever ou falar','Minijogo','Revisão','Tesouro'],
 it:['Mostra altro','Mostra meno','Esplorazione','Dialogo','Scegli, scrivi o parla','Minigioco','Ripasso','Tesoro'],
 nl:['Meer tonen','Minder tonen','Verkennen','Gesprek','Kiezen, typen of spreken','Minigame','Herhalen','Schat'],
 pl:['Pokaż więcej','Pokaż mniej','Odkrywanie świata','Dialog','Wybierz, wpisz lub powiedz','Minigra','Powtórka','Skarb'],
 ja:['もっと見る','表示を減らす','探索','会話','選択・入力・発話','ミニゲーム','復習','宝物'],
 ko:['더 보기','접기','탐험','대화','선택·입력·말하기','미니 게임','복습','보물'],
 'zh-CN':['查看更多','收起','探索','对话','选择、打字或说话','小游戏','复习','宝藏'],
 ru:['Показать ещё','Свернуть','Исследование мира','Диалог','Выбери, напечатай или скажи','Мини-игра','Повторение','Сокровище'],
 uk:['Показати більше','Згорнути','Дослідження світу','Діалог','Вибери, надрукуй або скажи','Мінігра','Повторення','Скарб'],
 ar:['عرض المزيد','عرض أقل','الاستكشاف','الحوار','اختر أو اكتب أو تحدّث','لعبة مصغّرة','المراجعة','الكنز'],
 id:['Lihat selengkapnya','Tampilkan lebih sedikit','Jelajahi dunia','Dialog','Pilih, ketik, atau ucapkan','Gim mini','Ulasan kosakata','Harta karun']
};
const [more,less,...steps]=navigation[document.documentElement.lang]||navigation.en;
const close=document.getElementById('privacy-close').textContent;
const gallery=document.getElementById('gallery');
const files=['windmill','russian-dialogue','battle','japanese-reading','german-dialogue','korean-grammar','vocabulary','typing','handwriting'];
const path=(i,width)=>'/gameplay/'+files[i]+'-'+width+'.webp';
function node(tag,cls,text){
 const n=document.createElement(tag);
 n.className=cls;
 if(text)n.textContent=text;
 return n;
}
function control(icon,label,action){
 const button=node('button','media-control',icon);
 button.type='button';
 button.title=label;
 button.setAttribute('aria-label',label);
 button.onclick=action;
 return button;
}

const viewer=node('dialog','scene-viewer');
const picture=node('img','scene-large');
const caption=node('div','scene-caption');
caption.id='current-scene';
caption.setAttribute('aria-live','polite');
viewer.setAttribute('aria-labelledby',caption.id);
let index=0;
function show(i){
 index=(i+files.length)%files.length;
 picture.alt=captions[index];
 picture.src=path(index,1920);
 caption.textContent=(index+1)+' / '+files.length+' · '+captions[index];
}
const bar=node('div','scene-bar');
bar.append(control('‹',prev,()=>show(index-1)),caption,control('›',next,()=>show(index+1)),control('×',close,()=>viewer.close()));
viewer.dir='ltr';
caption.dir='auto';
viewer.append(picture,bar);
document.body.append(viewer);
viewer.onkeydown=e=>{
 if(e.key==='ArrowRight')show(index+1);
 if(e.key==='ArrowLeft')show(index-1);
};
viewer.onclick=e=>{if(e.target===viewer)viewer.close()};
let touch;
picture.ontouchstart=e=>{touch=e.touches.length===1?e.touches[0].clientX:null};
picture.ontouchend=e=>{
 if(touch==null||e.touches.length)return;
 const dx=e.changedTouches[0].clientX-touch;
 if(Math.abs(dx)>50)show(index+(dx<0?1:-1));
};
const cards=files.map((name,i)=>{
 const btn=node('button','scene-thumb');
 btn.type='button';
 btn.setAttribute('aria-haspopup','dialog');
 const image=node('img','');
 image.alt='';
 image.loading='lazy';
 image.decoding='async';
 image.src=path(i,720);
 btn.append(image,node('span','',captions[i]));
 btn.onclick=()=>{show(i);viewer.showModal()};
 return btn;
});
const moreButton=node('button','gallery-more',more);
moreButton.type='button';
moreButton.setAttribute('aria-controls',gallery.id);
function reveal(expanded){
 cards.slice(3).forEach(card=>card.hidden=!expanded);
 moreButton.textContent=expanded?less:more;
 moreButton.setAttribute('aria-expanded',String(expanded));
}
reveal(false);
gallery.after(moreButton);
moreButton.onclick=()=>{
 const expand=moreButton.getAttribute('aria-expanded')==='false';
 reveal(expand);
 if(expand)cards[3].focus();
 else moreButton.scrollIntoView({block:'center'});
};
// The experiment renders a second time after consent or assignment.
function refresh(){if(gallery.firstChild!==cards[0])gallery.replaceChildren(...cards)}
refresh();
new MutationObserver(refresh).observe(gallery,{childList:true});

const player=node('div','lesson-player');
const canvas=node('canvas','lesson-scene');
canvas.width=1920;
canvas.height=1080;
canvas.setAttribute('aria-label',title);
canvas.lang='en';
// Match the source artwork's six chapter cues in its own clock.
const starts=[0,3,9,16.5,21.5,30.5];
const cues=[1.5,5,10.8,20,25.4,35.5];
const controls=node('div','lesson-controls');
const chapters=node('div','lesson-chapters');
const heading=node('strong','',title);
const toggle=control(play,play,()=>setPlaying(!playing));
const full=control('⛶',expand,async()=>{
 if(document.fullscreenElement)return document.exitFullscreen();
 if(player.classList.contains('expanded'))return collapse();
 try{await player.requestFullscreen()}catch{
  player.classList.add('expanded');
  full.setAttribute('aria-label',close);
 }
});
function collapse(){
 player.classList.remove('expanded');
 full.setAttribute('aria-label',expand);
}
document.addEventListener('keydown',e=>{if(e.key==='Escape')collapse()});
const buttons=steps.map((label,i)=>{
 const btn=node('button','lesson-step',label);
 btn.type='button';
 btn.onclick=()=>{
  time=cues[i]/animation.rate;
  started=true;
  setPlaying(false);
  paint();
 };
 return btn;
});
chapters.append(...buttons);
controls.append(heading,toggle,full);
player.append(controls,canvas,chapters);
player.setAttribute('aria-busy','true');
toggle.disabled=true;
buttons.forEach(b=>b.disabled=true);
document.getElementById('features').after(player);
let time=0,playing=false,stamp=0,frame,visible=false,started=false,chapter=-1;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let animation;
function paint(){
 animation.render(time,playing);
 const step=starts.findLastIndex(start=>time*animation.rate>=start);
 if(step!==chapter){
  buttons[chapter]?.removeAttribute('aria-current');
  chapter=step;
  buttons[step].setAttribute('aria-current','step');
 }
}
function tick(now){
 if(stamp&&now-stamp<32){frame=requestAnimationFrame(tick);return}
 if(stamp)time=Math.min(animation.duration,time+(now-stamp)/1000);
 stamp=now;
 paint();
 if(time>=animation.duration)setPlaying(false);
 else frame=requestAnimationFrame(tick);
}
function setPlaying(value){
 playing=value;
 cancelAnimationFrame(frame);
 stamp=0;
 toggle.title=playing?pause:play;
 toggle.setAttribute('aria-label',toggle.title);
 toggle.textContent=toggle.title;
 if(!playing)return;
 started=true;
 if(time>=animation.duration)time=0;
 frame=requestAnimationFrame(tick);
}
canvas.onclick=()=>{if(animation)setPlaying(!playing)};
function sync(){
 if(!animation)return;
 if(!visible||document.hidden){setPlaying(false);return}
 if(!started&&!reduced.matches)setPlaying(true);
}
document.addEventListener('visibilitychange',sync);
const near=new IntersectionObserver(async ([entry])=>{
 if(!entry.isIntersecting)return;
 near.disconnect();
 try{
  const {learningLoop}=await import('./learning-loop.js');
  animation=await learningLoop(canvas);
  buttons.forEach(b=>b.disabled=false);
  paint();
  player.removeAttribute('aria-busy');
  toggle.disabled=false;
  new IntersectionObserver(([entry])=>{
   visible=entry.isIntersecting&&entry.intersectionRatio>=0.15;
   sync();
  },{threshold:0.15}).observe(player);
 }catch(error){player.hidden=true;console.error('Learning loop unavailable',error)}
},{rootMargin:'650px'});
near.observe(player);
