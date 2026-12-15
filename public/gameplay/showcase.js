import {labels} from './labels.js';

const [title,play,pause,expand,prev,next,...captions]=labels[document.documentElement.lang]||labels.en;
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
const controls=node('div','lesson-controls');
controls.dir='ltr';
const seek=node('input','lesson-seek');
seek.type='range';
seek.min=0;
seek.step=0.01;
seek.value=0;
seek.setAttribute('aria-label',title);
const timer=node('span','lesson-time','0:00 / 0:53');
const toggle=control('▶',play,()=>setPlaying(!playing));
const full=control('⛶',expand,async()=>{
 if(document.fullscreenElement)return document.exitFullscreen();
 try{await player.requestFullscreen()}catch{
  player.classList.toggle('expanded');
  full.setAttribute('aria-label',player.classList.contains('expanded')?close:expand);
 }
});
document.addEventListener('keydown',e=>{if(e.key==='Escape')player.classList.remove('expanded')});
controls.append(toggle,seek,timer,full);
player.append(canvas,controls);
// Reserve the player height while the artwork is loading.
player.setAttribute('aria-busy','true');
toggle.disabled=seek.disabled=true;
document.getElementById('features').after(player);
let time=0,playing=false,stamp=0,frame,visible=false,started=false;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let movie;
function paint(){
 movie.render(time,playing);
 seek.value=time;
 timer.textContent='0:'+String(time===movie.duration?53:Math.floor(time)).padStart(2,'0')+' / 0:53';
}
function tick(now){
 if(stamp&&now-stamp<32){frame=requestAnimationFrame(tick);return}
 if(stamp)time=Math.min(movie.duration,time+(now-stamp)/1000);
 stamp=now;
 paint();
 if(time>=movie.duration)setPlaying(false);
 else frame=requestAnimationFrame(tick);
}
function setPlaying(value){
 playing=value;
 cancelAnimationFrame(frame);
 stamp=0;
 toggle.title=playing?pause:play;
 toggle.setAttribute('aria-label',toggle.title);
 toggle.textContent=playing?'Ⅱ':'▶';
 if(!playing)return;
 started=true;
 if(time>=movie.duration)time=0;
 frame=requestAnimationFrame(tick);
}
canvas.onclick=()=>{if(movie)setPlaying(!playing)};
seek.oninput=()=>{setPlaying(false);started=true;time=Number(seek.value);paint()};
function sync(){
 if(!movie)return;
 if(!visible||document.hidden){setPlaying(false);return}
 if(!started&&!reduced.matches)setPlaying(true);
}
document.addEventListener('visibilitychange',sync);
const near=new IntersectionObserver(async ([entry])=>{
 if(!entry.isIntersecting)return;
 near.disconnect();
 try{
  const {learningLoop}=await import('./learning-loop.js');
  movie=await learningLoop(canvas);
  seek.max=movie.duration;
  paint();
  player.removeAttribute('aria-busy');
  toggle.disabled=seek.disabled=false;
  new IntersectionObserver(([entry])=>{
   visible=entry.isIntersecting&&entry.intersectionRatio>=0.15;
   sync();
  },{threshold:0.15}).observe(player);
 }catch(error){player.hidden=true;console.error('Learning loop unavailable',error)}
},{rootMargin:'650px'});
near.observe(player);
