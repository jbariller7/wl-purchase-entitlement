// Drawing routines and original artwork from the supplied learning-loop.html.
export async function learningLoop(canvas){
  const PLAYBACK_RATE=.7,DURATION=37/PLAYBACK_RATE,W=1600,H=900;
  const ctx=canvas.getContext('2d');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const art={};
  const C={ink:'#fff1d2',cream:'#fff1d2',paper:'#3c314c',gold:'#f3ce7e',lavender:'#d3a7e7',soft:'#dacbdd',mint:'#9bdfba',muted:'#b8a8c1'};
  const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n)),lerp=(a,b,u)=>a+(b-a)*u;
  const ease=u=>{u=clamp(u);return u*u*u*(u*(u*6-15)+10)};
  const enter=(time,start,d=.7)=>ease((time-start)/d),out=(time,start,d=.6)=>1-enter(time,start,d);
  const between=(time,a,b)=>ease((time-a)/(b-a));
  const pop=u=>{u=clamp(u);const c=1.70158;return 1+(c+1)*Math.pow(u-1,3)+c*Math.pow(u-1,2)};
  const visible=(time,a,b)=>enter(time,a,.6)*out(time,b-.5,.5);

  // Each French value and English meaning is authored for this exact sample scene.
  const WORDS=[
    {fr:'fontaine',en:'fountain',learned:5.2,review:21.55,icon:'fountain',color:'#577f96'},
    {fr:'caché',en:'hidden',learned:10.5,review:23.95,icon:'hidden',color:'#8c6e9f'},
    {fr:'clé',en:'key',learned:16.35,review:26.35,icon:'key',color:'#927244'}
  ];
  const QUESTION_STARTS=[20,22.4,24.8];
  const CAPTIONS=[
    {start:0,title:'Explore. Talk. Learn.',sub:'A village full of people, stories, and discoveries.'},
    {start:3,title:'Learn through dialogue.',sub:'Look up words. Listen again. Understand the sentence.'},
    {start:9,title:'Build your own reply.',sub:'Pick words. Type it. Or say it aloud.'},
    {start:16.5,title:'Play with new words.',sub:'Mini-games turn new vocabulary into practice.'},
    {start:21.5,title:'Review in combat.',sub:'Spaced repetition brings words back when they’re due.'},
    {start:26.5,title:'Remember it. Power your attacks.',sub:'Recall the words you learned earlier.'},
    {start:30.5,title:'Understand the clue. Find the treasure.',sub:'Your knowledge reveals a hidden reward.'}
  ];

  function round(x,y,w,h,r=16){ctx.beginPath();ctx.roundRect(x,y,w,h,r)}
  function line(x1,y1,x2,y2,color,width=2){ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()}
  function font(size,family='body'){return `${family==='display'?'bold ':''}${size}px Calibri, Arial, sans-serif`}
  function text(str,x,y,size=24,color=C.cream,align='left',family='body'){ctx.font=font(size,family);ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(str,x,y)}
  function spaced(str,x,y,size,spacing,color){ctx.font=font(size);ctx.fillStyle=color;ctx.textAlign='left';ctx.textBaseline='middle';for(const ch of str){ctx.fillText(ch,x,y);x+=ctx.measureText(ch).width+spacing}}
  function cover(im,x,y,w,h,panX=0.5,panY=0.5){const s=Math.max(w/im.width,h/im.height),sw=w/s,sh=h/s;ctx.drawImage(im,(im.width-sw)*panX,(im.height-sh)*panY,sw,sh,x,y,w,h)}
  function contain(im,x,y,w,h){const s=Math.min(w/im.width,h/im.height);ctx.drawImage(im,x+(w-im.width*s)/2,y+(h-im.height*s)/2,im.width*s,im.height*s)}
  function star(x,y,r=8,alpha=1,rotation=0){ctx.save();ctx.translate(x,y);ctx.rotate(rotation);ctx.globalAlpha*=alpha;ctx.fillStyle=C.gold;ctx.beginPath();for(let i=0;i<8;i++){const a=i*Math.PI/4,rr=i%2?r*.24:r;const xx=Math.cos(a)*rr,yy=Math.sin(a)*rr;i?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy)}ctx.closePath();ctx.fill();ctx.restore()}
  function speechIcon(x,y,scale=1,color=C.gold){ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.strokeStyle=color;ctx.lineWidth=2.5;round(-16,-12,32,24,8);ctx.stroke();ctx.beginPath();ctx.moveTo(-7,12);ctx.lineTo(-10,18);ctx.lineTo(1,12);ctx.stroke();for(let i=0;i<3;i++){ctx.beginPath();ctx.arc(-7+i*7,0,1.5,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()}ctx.restore()}
  function searchIcon(x,y,scale=1,color=C.gold){ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.strokeStyle=color;ctx.lineWidth=3;ctx.beginPath();ctx.arc(-3,-3,10,0,Math.PI*2);ctx.stroke();line(4,4,14,14,color,3);ctx.restore()}
  function compass(x,y,r,rotation=0,alpha=1){ctx.save();ctx.globalAlpha*=alpha;ctx.translate(x,y);ctx.rotate(rotation);ctx.strokeStyle=C.gold;ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(0,0,r*.75,0,Math.PI*2);ctx.stroke();for(let i=0;i<4;i++){ctx.rotate(Math.PI/2);line(0,-r-5,0,-r+6,C.gold,2)}star(0,0,r*.65,1,Math.PI/4);ctx.restore()}
  function leaf(x,y,s,rotation,alpha){ctx.save();ctx.translate(x,y);ctx.rotate(rotation);ctx.scale(s,s);ctx.globalAlpha*=alpha;ctx.fillStyle='#779779';ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-25,-22,-18,-62,0,-86);ctx.bezierCurveTo(21,-57,24,-25,0,0);ctx.fill();line(0,-6,0,-66,'#a9c6a1',1);ctx.restore()}
  function curve(points,color,alpha,width=2,progress=1,dash=false){
    ctx.save();ctx.globalAlpha*=alpha;ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';if(dash)ctx.setLineDash([3,11]);ctx.beginPath();
    const n=100;for(let i=0;i<=Math.floor(n*progress);i++){const p=cubic(points,i/n);i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y)}ctx.stroke();ctx.restore();
  }
  function cubic(p,u){const v=1-u;return {x:v*v*v*p[0]+3*v*v*u*p[2]+3*v*u*u*p[4]+u*u*u*p[6],y:v*v*v*p[1]+3*v*v*u*p[3]+3*v*u*u*p[5]+u*u*u*p[7]}}
  function portraitCircle(image,x,y,r,glow=0){ctx.save();ctx.translate(x,y);ctx.shadowColor='#b681dc';ctx.shadowBlur=glow;ctx.fillStyle='#66507b';ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;ctx.save();ctx.beginPath();ctx.arc(0,0,r-3,0,Math.PI*2);ctx.clip();contain(image,-r,-r*.92,r*2,r*2.1);ctx.restore();ctx.strokeStyle=C.gold;ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.stroke();ctx.restore()}


  function fitText(str,x,y,size,maxWidth,color=C.ink,align='left',family='body'){
    ctx.font=font(size,family);const measured=ctx.measureText(str).width;
    text(str,x,y,measured>maxWidth?size*maxWidth/measured:size,color,align,family);
  }
  function check(x,y,s=1,color=C.mint){ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(-9,0);ctx.lineTo(-2,7);ctx.lineTo(12,-9);ctx.strokeStyle=color;ctx.lineWidth=4;ctx.stroke();ctx.restore()}
  function clockIcon(x,y,s=1,color=C.gold){ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(0,0,16,0,Math.PI*2);ctx.stroke();line(0,-9,0,0,color,2.5);line(0,0,8,4,color,2.5);ctx.restore()}
  function soundIcon(x,y,s=1,color=C.gold){ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(-15,-6);ctx.lineTo(-7,-6);ctx.lineTo(2,-14);ctx.lineTo(2,14);ctx.lineTo(-7,6);ctx.lineTo(-15,6);ctx.closePath();ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=2.5;for(let i=0;i<2;i++){ctx.beginPath();ctx.arc(3,0,8+i*7,-.85,.85);ctx.stroke()}ctx.restore()}
  function bookIcon(x,y,s=1,color=C.gold){ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.strokeStyle=color;ctx.lineWidth=2.5;round(-18,-13,36,27,4);ctx.stroke();line(0,-13,0,14,color,2);for(const side of [-1,1])for(let i=0;i<3;i++)line(side*5,-6+i*6,side*13,-6+i*6,color,1.5);ctx.restore()}
  function wordIcon(type,x,y,s=1,color=C.gold){
    ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=color;ctx.lineWidth=3;
    if(type==='fountain'){ctx.beginPath();ctx.ellipse(0,12,19,6,0,0,Math.PI*2);ctx.stroke();line(0,-15,0,7,color,3);ctx.beginPath();ctx.moveTo(-14,-2);ctx.quadraticCurveTo(-11,-22,0,-15);ctx.quadraticCurveTo(11,-22,14,-2);ctx.stroke();line(-14,-2,-14,2,color,2);line(14,-2,14,2,color,2)}
    else if(type==='key'){ctx.beginPath();ctx.arc(-9,-5,9,0,Math.PI*2);ctx.stroke();line(-2,2,16,19,color,4);line(9,13,16,6,color,4);line(15,18,21,12,color,4)}
    else{ctx.beginPath();ctx.moveTo(-19,0);ctx.quadraticCurveTo(0,-20,19,0);ctx.quadraticCurveTo(0,20,-19,0);ctx.stroke();ctx.beginPath();ctx.arc(0,0,5,0,Math.PI*2);ctx.stroke();line(-18,18,18,-18,color,3)}
    ctx.restore();
  }
  function pointer(x,y,time){ctx.save();ctx.translate(x,y+Math.sin(time*4)*3);ctx.rotate(-.16);ctx.fillStyle=C.gold;ctx.strokeStyle='#755a35';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(5,34);ctx.lineTo(14,25);ctx.lineTo(22,38);ctx.lineTo(29,34);ctx.lineTo(20,20);ctx.lineTo(33,17);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore()}
  function panel(x,y,w,h,alpha=1){
    ctx.save();ctx.globalAlpha*=alpha;ctx.shadowColor='#0b071fb3';ctx.shadowBlur=32;ctx.shadowOffsetY=14;const g=ctx.createLinearGradient(x,y,x,y+h);g.addColorStop(0,'#463653f5');g.addColorStop(1,'#28263ff5');ctx.fillStyle=g;round(x,y,w,h,24);ctx.fill();ctx.shadowBlur=0;ctx.shadowOffsetY=0;ctx.strokeStyle='#c5a6da99';ctx.lineWidth=2;round(x,y,w,h,24);ctx.stroke();ctx.strokeStyle='#ead7ff16';ctx.lineWidth=1;round(x+7,y+7,w-14,h-14,18);ctx.stroke();ctx.restore();
  }
  function photoCard(id,r,label,time,alpha=1){
    ctx.save();ctx.globalAlpha*=alpha;panel(r.x,r.y,r.w,r.h);const ph=r.h-72;
    ctx.save();round(r.x+12,r.y+12,r.w-24,ph,14);ctx.clip();cover(art[id],r.x+12,r.y+12,r.w-24,ph,r.panX??.48,r.panY??.5);if(art[id+'Overlay'])cover(art[id+'Overlay'],r.x+12,r.y+12,r.w-24,ph,r.panX??.48,r.panY??.5);ctx.restore();
    fitText(label,r.x+r.w/2,r.y+r.h-29,40,r.w-40,C.ink,'center','display');star(r.x+12,r.y+12,9,1,.3);star(r.x+r.w-12,r.y+12,9,1,-.3);ctx.restore();
  }
  function sourcePoint(im,r,sx,sy){const w=r.w-24,h=r.h-72,s=Math.max(w/im.width,h/im.height),sw=w/s,sh=h/s;return {x:r.x+12+(sx-(im.width-sw)*(r.panX??.48))*s,y:r.y+12+(sy-(im.height-sh)*(r.panY??.5))*s}}
  function atmosphere(time){
    const g=ctx.createLinearGradient(0,0,W,H);g.addColorStop(0,'#293540');g.addColorStop(.5,'#213b39');g.addColorStop(1,'#102c31');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    ctx.save();ctx.globalAlpha=.04;cover(art.forest,0,0,W,H,.5,.5);ctx.restore();
    for(const [x,y,r,color] of [[200,330,540,'#8867a0'],[1280,360,580,'#658f69'],[850,810,390,'#31615e']]){const glow=ctx.createRadialGradient(x,y,0,x,y,r);glow.addColorStop(0,color+'44');glow.addColorStop(1,color+'00');ctx.fillStyle=glow;ctx.fillRect(x-r,y-r,r*2,r*2)}
    for(let i=0;i<52;i++){ctx.globalAlpha=.09+.22*(.5+.5*Math.sin(time*.8+i));ctx.fillStyle=i%3?C.gold:C.mint;ctx.beginPath();ctx.arc((i*137.97+Math.sin(time*.24+i)*19+W)%W,(i*91.47-time*(3+i%4)+H*4)%H,1.3+i%3*.7,0,Math.PI*2);ctx.fill()}ctx.globalAlpha=1;
    for(let i=0;i<8;i++){leaf(10+i*21,904-(i%3)*35,1.3+i*.08,-.6+i*.11+Math.sin(time*.35+i)*.025,.23);leaf(1590-i*20,905-(i%3)*35,1.3+i*.08,.6-i*.11+Math.sin(time*.3+i)*.025,.21)}
    const v=ctx.createRadialGradient(800,380,200,800,410,900);v.addColorStop(0,'#091c2300');v.addColorStop(1,'#071c2477');ctx.fillStyle=v;ctx.fillRect(0,0,W,H);
  }
  function villageRect(time){
    return {x:-12,y:-12,w:1624,h:812,panX:.48,panY:.5};
  }
  function villages(time){
    const alpha=time<27?enter(time,0,.8)*out(time,13.1,.8):enter(time,27,.7);
    ctx.save();ctx.globalAlpha=alpha;cover(art.village,0,0,W,740,.48,.5);cover(art.villageOverlay,0,0,W,740,.48,.5);ctx.restore();
    const shade=ctx.createLinearGradient(0,0,0,H);shade.addColorStop(0,'#18152955');shade.addColorStop(.6,'#21132f55');shade.addColorStop(.8,'#1b1930df');shade.addColorStop(1,'#191b30');ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);
  }
  function character(image,x,y,time,r=54,hat=false,walking=false){
    const bob=Math.sin(time*(walking?12:2))* (walking?4:2);ctx.save();ctx.translate(x,y+bob);ctx.rotate(walking?Math.sin(time*6)*.035:Math.sin(time*1.5)*.01);
    ctx.save();ctx.globalAlpha*=.35;ctx.fillStyle='#06171c';ctx.beginPath();ctx.ellipse(0,r+7,r*.8,10,0,0,Math.PI*2);ctx.fill();ctx.restore();portraitCircle(image,0,0,r,6);
    if(hat){ctx.save();ctx.translate(r+7,-r+4+Math.sin(time*2.4)*3);ctx.rotate(Math.sin(time*1.8)*.13);contain(art.ben,-36,-36,72,72);ctx.restore()}
    ctx.restore();
  }
  function bank(time){
    const alpha=enter(time,13.2,.6);if(alpha<=0)return;const shift=between(time,27,28)*180;
    ctx.save();ctx.globalAlpha=alpha;text('Words you’ve learned',285,164+shift,30,C.cream,'center','display');
    WORDS.forEach((w,i)=>{if(time<w.learned)return;const y=205+i*110+shift;panel(80,y,410,89);ctx.fillStyle=w.color;round(97,y+16,57,57,16);ctx.fill();wordIcon(w.icon,125,y+44,1,C.cream);text(w.fr,177,y+31,34,C.ink);text(w.en,178,y+64,23,'#c4b5c8');if(time>=w.review)check(454,y+46,1.2,'#9bdfba');else clockIcon(454,y+46,.8,'#967e59')});
    ctx.restore();
  }
  function dialogue(time){
    const alpha=visible(time,4,13);if(alpha<=0)return;
    ctx.save();ctx.globalAlpha=alpha;panel(570,105,940,551);text('An NPC has a story to tell…',613,150,27,'#c4b2ca');
    text('Le coffre est caché',619,223,47,C.ink);text('derrière la fontaine.',619,284,47,C.ink);
    const step=time<7.4?0:time<10.1?1:2,toolX=[650,932,1217];
    for(let i=0;i<3;i++){const active=i===step;ctx.fillStyle=active?['#78618e','#547e78','#8c744c'][i]:'#393747';round(toolX[i]-31,552,250,65,17);ctx.fill();if(i===0)searchIcon(toolX[i],584,.9,active?C.cream:'#75676e');if(i===1)soundIcon(toolX[i],584,.9,active?C.cream:'#75676e');if(i===2)bookIcon(toolX[i],584,.9,active?C.cream:'#75676e');text(['Look up','Listen again','Explain'][i],toolX[i]+38,586,27,active?C.cream:C.ink)}
    if(step===0){
      const a=enter(time,4.8,.5);ctx.save();ctx.globalAlpha*=a;ctx.fillStyle='#f0d18d66';round(865,258,220,47,10);ctx.fill();panel(725,361,500,123);wordIcon('fountain',769,421,1.25,'#adcee1');text('fontaine',817,400,32,C.ink,'left','display');text('fountain',818,447,31,'#adcee1');pointer(1048,299,time);ctx.restore();
    }else if(step===1){
      panel(665,362,650,131);soundIcon(712,425,1.2,'#9bd8c6');text('Listen to the line again',753,394,28,C.ink);
      for(let i=0;i<36;i++){const x=755+i*14,h=9+(14+10*Math.sin(time*8-i*.7))*Math.sin((i+1)*Math.PI/37);ctx.fillStyle=i/36<((time-7.4)/2.5)%1?'#97d9c4':'#b4b6a0';round(x,445-h/2,5,h,3);ctx.fill()}
      pointer(1042,596,time);
    }else{
      panel(665,353,727,155);text('est caché',700,398,34,C.ink);text('→',938,397,34,'#ead199');text('is hidden',990,398,34,'#d1b1e8','left','display');text('être + past participle',701,453,27,'#c9b7d0');pointer(1360,596,time);
    }
    character(art.friend,410,625,time,52);speechIcon(470,551,1.2,C.gold);ctx.restore();
  }
  function micIcon(x,y,s=1,color=C.cream){ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.fillStyle=color;round(-8,-21,16,30,8);ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=3;ctx.beginPath();ctx.arc(0,0,14,0,Math.PI);ctx.stroke();line(0,14,0,23,color,3);line(-9,23,9,23,color,3);ctx.restore()}
  function sentenceInput(time){
    const a=visible(time,9,16.5);if(a<=0)return;ctx.save();ctx.globalAlpha=a;
    panel(70,140,335,214);text('Le coffre est caché',95,196,29,C.cream);text('derrière la fontaine.',95,244,29,C.cream);soundIcon(355,303,1,C.gold);character(art.friend,227,435,time,55);character(art.hero,275,599,time,59,true);
    panel(468,87,1040,588);text('Your reply',518,135,34,C.cream,'left','display');text('“I’m looking for the chest.”',520,201,35,C.soft);
    const mode=time<11.5?0:time<14?1:2,labels=['Pick','Type','Speak'];
    for(let i=0;i<3;i++){const x=604+i*274;ctx.fillStyle=i===mode?'#745b8e':'#343143';round(x,244,232,63,13);ctx.fill();ctx.strokeStyle=i===mode?'#e8c987':'#7e6a9277';ctx.lineWidth=i===mode?2:1;ctx.stroke();text(labels[i],x+116,277,31,C.cream,'center')}
    const phrase='Je cherche le coffre.',complete=mode===0?time>=11.0:mode===1?time>=13.3:time>=16.0;
    ctx.fillStyle='#191827';round(522,338,932,82,15);ctx.fill();ctx.strokeStyle=complete?C.mint:'#9b86b0';ctx.lineWidth=2;ctx.stroke();
    if(mode===0){
      const tokens=[{word:'Je',sx:777,tx:555,w:134},{word:'cherche',sx:1153,tx:711,w:200},{word:'le',sx:588,tx:933,w:134},{word:'coffre.',sx:949,tx:1089,w:200}];
      for(const c of tokens){ctx.strokeStyle='#77668c';ctx.lineWidth=1;round(c.tx,350,c.w,56,11);ctx.stroke()}
      tokens.forEach((c,i)=>{const u=enter(time,9.25+i*.42,.32);ctx.save();ctx.globalAlpha*=1-u*.85;ctx.fillStyle='#494052';round(c.sx,486,c.w,60,12);ctx.fill();text(c.word,c.sx+c.w/2,518,31,C.cream,'center');ctx.restore();if(u>0){const x=lerp(c.sx,c.tx,u),y=lerp(486,350,u)-Math.sin(u*Math.PI)*40;ctx.fillStyle='#6c5484';ctx.shadowColor='#17102466';ctx.shadowBlur=9;round(x,y,c.w,56,11);ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle='#d6b6ed';ctx.stroke();text(c.word,x+c.w/2,y+29,31,C.cream,'center')}});
      const selected=clamp(Math.floor((time-9.25)/.42),0,3),c=tokens[selected];if(!complete)pointer(c.sx+c.w*.7,531,time);text('Choose words in order.',552,612,27,C.soft);
    }else if(mode===1){
      const count=Math.floor(clamp((time-11.65)/1.5)*phrase.length),typed=phrase.slice(0,count);text(typed,550,380,37,C.cream);ctx.font=font(37);if(time%1<.55)line(552+ctx.measureText(typed).width,356,552+ctx.measureText(typed).width,402,C.gold,2);
      for(const [row,letters] of ['AZERTYUIOP','QSDFGHJKLM','WXCVBN'].entries())for(let i=0;i<letters.length;i++){const x=579+(row===2?140:0)+i*70,y=446+row*48,pressed=typed.slice(-1).toUpperCase()===letters[i];ctx.fillStyle=pressed?'#806292':'#40374d';round(x,y,59,42,8);ctx.fill();text(letters[i],x+29,y+23,22,C.cream,'center')}
      ctx.fillStyle='#4b3d58';round(758,589,365,38,8);ctx.fill();text('space',940,609,19,C.soft,'center');
    }else{
      const pieces=['Je','cherche','le','coffre.'],count=Math.floor(clamp((time-14.3)/1.6)*4);text(pieces.slice(0,count).join(' '),550,380,37,C.cream);
      ctx.fillStyle=complete?'#477765':'#74588e';ctx.beginPath();ctx.arc(669,520,49,0,Math.PI*2);ctx.fill();micIcon(669,520,1.25);
      text(complete?'Recognized!':'Speak now',766,465,29,C.cream,'left','display');for(let i=0;i<27;i++){const h=complete?7:12+Math.sin(time*11-i*.6)*10;ctx.fillStyle=complete?C.mint:C.lavender;round(768+i*20,521-h/2,7,h,4);ctx.fill()}
      text(complete?'Your sentence is ready.':'Listening…',766,574,26,C.soft);
    }
    ctx.fillStyle=complete?'#426d57':'#51425f';round(1274,595,178,54,12);ctx.fill();if(complete){check(1302,623,1,C.mint);text('Correct',1330,624,25,C.cream)}else text('Check',1363,624,25,C.soft,'center');ctx.restore();
  }
  function miniGame(time){
    const alpha=visible(time,13,18);if(alpha<=0)return;ctx.save();ctx.globalAlpha=alpha;panel(570,105,940,551);text('Find the matching pairs',1035,157,37,C.ink,'center','display');
    const cards=[{word:'fontaine',icon:'fountain',x:668,y:225,flip:13.6,pair:0},{word:'fountain',icon:'fountain',x:1097,y:225,flip:14.2,pair:0},{word:'clé',icon:'key',x:668,y:437,flip:15.4,pair:1},{word:'key',icon:'key',x:1097,y:437,flip:16.0,pair:1}];
    cards.forEach((c,i)=>{
      const f=between(time,c.flip,c.flip+.45),back=f<.5,scale=Math.max(.04,Math.abs(Math.cos(Math.PI*f))),matched=enter(time,c.pair===0?14.8:16.5,.4);
      ctx.save();ctx.translate(c.x+151,c.y+85+Math.sin(time*1.4+i)*2);ctx.scale(scale,1);ctx.shadowColor='#53453733';ctx.shadowBlur=14;ctx.shadowOffsetY=6;ctx.fillStyle=back?'#55746e':matched>0?'#335c4c':'#4a3d55';round(-151,-85,302,170,17);ctx.fill();ctx.shadowBlur=0;ctx.shadowOffsetY=0;ctx.strokeStyle=matched>0?'#699875':'#b99c6a';ctx.lineWidth=3;ctx.stroke();
      if(back){compass(0,0,36,.15);text('?',0,4,50,C.gold,'center','display')}else{wordIcon(c.icon,0,-30,1.7,c.pair===0?'#b5d6e4':'#f3ce7e');text(c.word,0,34,38,C.ink,'center');if(matched>0)check(121,-57,.9,'#9bdfba')}
      ctx.restore();
    });
    const selected=time<14.5?0:time<15.5?1:time<16.3?2:3;pointer(cards[selected].x+251,cards[selected].y+107,time);ctx.restore();
  }
  function combat(time){
    const alpha=visible(time,18,27);if(alpha<=0)return;ctx.save();ctx.globalAlpha=alpha;panel(550,90,955,600);
    ctx.save();round(562,102,931,576,17);ctx.clip();cover(art.forest,562,102,931,576,.5,.45);cover(art.forestOverlay,562,102,931,576,.5,.45);ctx.fillStyle='#102f35a9';ctx.fillRect(562,102,931,576);ctx.restore();
    clockIcon(619,146,1,C.gold);text('Due for review',653,147,33,C.cream,'left','display');
    if(time<20){panel(751,211,541,145);clockIcon(801,282,1.5,'#877145');text('Later…',857,255,38,C.ink,'left','display');text('Your words return when due.',857,309,25,'#cebed0')}
    const q=time<22.4?0:time<24.8?1:2,w=WORDS[q],answered=time>=w.review;
    if(time>=20){panel(734,192,594,143);text('Choose the word for',1031,226,24,'#c1aec8','center');text(w.en,1031,282,49,C.ink,'center','display');
      WORDS.forEach((choice,i)=>{const x=725+i*213,correct=answered&&i===q;ctx.fillStyle=correct?'#426951':'#43364e';round(x,351,197,66,16);ctx.fill();ctx.strokeStyle=correct?'#75b48a':'#b69d70';ctx.lineWidth=2;ctx.stroke();fitText(choice.fr,x+99,386,31,174,C.ink,'center');if(correct)check(x+168,363,.7,'#32654c')});
      if(!answered)pointer(812+q*213,396,time);
    }
    let recoil=0;for(const word of WORDS)recoil+=Math.sin(clamp((time-word.review)/.5)*Math.PI)* (time>=word.review&&time<word.review+.5?13:0);
    const fade=out(time,26.45,.5);ctx.save();ctx.globalAlpha*=fade;ctx.translate(1258+recoil,506);ctx.scale(1+Math.sin(time*3)*.025,1-Math.sin(time*3)*.025);contain(art.enemy,-121,-99,242,256);ctx.restore();
    const health=1-WORDS.filter(word=>time>=word.review).length/3;ctx.fillStyle='#102b2fcc';round(1150,634,223,14,7);ctx.fill();if(health>0){ctx.fillStyle=C.mint;round(1153,637,217*health,8,4);ctx.fill()}
    for(const word of WORDS){const u=(time-word.review)/.62;if(u<0||u>1)continue;const x=lerp(874,1220,ease(u));star(x,505,23,1,time*2);for(let j=0;j<6;j++)star(x-j*12,505+Math.sin(time*10-j)*8,6,1-j*.13,time*.8);if(u>.7){for(let j=0;j<10;j++){const a=j*Math.PI/5,r=(u-.7)*220;star(1250+Math.cos(a)*r,493+Math.sin(a)*r,6,1-(u-.7)/.3,time)}}}
    ctx.restore();
  }
  function clueSentence(time){
    const a=enter(time,27,.6);if(a<=0)return;ctx.save();ctx.globalAlpha=a;panel(80,97,410,229);speechIcon(122,139,1.1,'#ccb0df');text('The same clue. Now understood.',160,139,22,'#ccb0df');fitText('Le coffre est caché',105,201,31,357);fitText('derrière la fontaine.',105,246,31,357);text('A chest hidden behind the fountain.',105,295,21,'#cebdd5');ctx.restore();
  }
  function coin(x,y,size=14,angle=0,alpha=1){ctx.save();ctx.globalAlpha*=alpha;ctx.translate(x,y);ctx.rotate(angle);const g=ctx.createLinearGradient(-size,-size,size,size);g.addColorStop(0,'#fff1a3');g.addColorStop(.45,'#f6ca55');g.addColorStop(1,'#c18629');ctx.fillStyle=g;ctx.strokeStyle='#946024';ctx.lineWidth=2.5;ctx.beginPath();ctx.ellipse(0,0,size,size*.83,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.strokeStyle='#fff0a6';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(0,0,size*.7,size*.57,0,0,Math.PI*2);ctx.stroke();line(0,-size*.38,0,size*.38,'#a8712e',2);ctx.restore()}
  function treasureChest(x,y,time,progress,opening){
    if(progress<=0)return;ctx.save();ctx.translate(x,y);ctx.scale(pop(progress)*1.25,pop(progress)*1.25);ctx.globalAlpha*=progress;ctx.shadowColor='#07171a88';ctx.shadowBlur=23;ctx.shadowOffsetY=13;
    // The lid lifts backwards; the dark interior and coins stay visible above the front.
    ctx.save();ctx.translate(0,-25-opening*61);ctx.rotate(-opening*.09);ctx.scale(1,1-opening*.32);const wood=ctx.createLinearGradient(0,-70,0,30);wood.addColorStop(0,'#deab62');wood.addColorStop(1,'#916039');ctx.fillStyle=wood;ctx.strokeStyle='#493127';ctx.lineWidth=5;round(-108,-70,216,88,[48,48,7,7]);ctx.fill();ctx.stroke();ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    for(const xx of [-65,-30,10,47,80])line(xx,-62,xx,11,'#845a37',2);
    ctx.fillStyle='#e7bb59';for(const xx of [-78,61]){round(xx,-67,17,81,5);ctx.fill();ctx.strokeStyle='#9c742b';ctx.lineWidth=2;ctx.stroke()}
    line(-93,-55,93,-55,'#f6d18b',2);ctx.restore();ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    ctx.fillStyle='#241d30';ctx.strokeStyle='#dfb960';ctx.lineWidth=5;ctx.beginPath();ctx.ellipse(0,-15,105,30,0,0,Math.PI*2);ctx.fill();ctx.stroke();
    if(opening>0){for(let i=0;i<13;i++)coin(-77+(i%6)*30,-19-Math.floor(i/6)*12,15,(i%3-1)*.16,opening)}
    const front=ctx.createLinearGradient(0,0,0,87);front.addColorStop(0,'#c88b49');front.addColorStop(1,'#835030');ctx.fillStyle=front;ctx.strokeStyle='#4c3025';ctx.lineWidth=5;round(-108,-1,216,89,[3,3,16,16]);ctx.fill();ctx.stroke();
    for(const yy of [24,49,72])line(-96,yy,96,yy,'#785034',2);for(const xx of [-80,62]){ctx.fillStyle='#e3b955';round(xx,-2,18,87,4);ctx.fill();ctx.strokeStyle='#9c722c';ctx.lineWidth=2;ctx.stroke();for(const yy of [11,68]){ctx.fillStyle='#8d652c';ctx.beginPath();ctx.arc(xx+9,yy,2.5,0,Math.PI*2);ctx.fill()}}
    ctx.fillStyle='#f1ce74';ctx.strokeStyle='#926326';ctx.lineWidth=3;round(-18,-4,36,42,7);ctx.fill();ctx.stroke();ctx.fillStyle='#66462b';ctx.beginPath();ctx.arc(0,11,5,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.moveTo(0,13);ctx.lineTo(-5,24);ctx.lineTo(5,24);ctx.closePath();ctx.fill();ctx.restore();
  }
  function secret(time){
    if(time<27)return;const p=sourcePoint(art.village,villageRect(time),810,602),a=1,chest={x:p.x+220,y:p.y-55};
    const found=enter(time,28.3,.7);ctx.save();ctx.globalAlpha=a*found;ctx.strokeStyle=C.gold;ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(p.x,p.y,76+Math.sin(time*3)*3,48,0,0,Math.PI*2);ctx.stroke();curve([489,440,546,440,574,411,p.x-56,p.y],C.mint,.85,3,enter(time,28.6,.8));ctx.restore();
    ctx.save();ctx.globalAlpha=a;treasureChest(chest.x,chest.y,time,enter(time,30,.8),enter(time,31,.9));
    for(let i=0;i<7;i++){const u=(time-31.35-i*.10)/1.3;if(u<0||u>1)continue;coin(chest.x+(i-3)*23+u*60,chest.y-50-Math.sin(u*Math.PI)*155,17,u*4+i*.2,Math.min(1,(1-u)*4))}
    if(time>31.6){const reward=enter(time,31.6,.6);ctx.save();ctx.globalAlpha*=reward;panel(chest.x+157,chest.y-42,293,90);coin(chest.x+196,chest.y+1,19);text('Gold found!',chest.x+229,chest.y+3,33,C.gold,'left','display');ctx.restore();for(let i=0;i<6;i++)star(chest.x-140+i*55,chest.y-106+Math.sin(time*3+i)*12,6,.65,time*.3)}
    ctx.restore();
  }
  function hero(time){
    let p={x:500,y:522},r=54,a=1,walking=false;
    if(time<4){p=cubic([500,522,610,580,822,457,1028,460],between(time,.5,3.6));walking=time>.5&&time<3.6}
    else if(time<13){const u=between(time,4,4.8);p={x:lerp(1028,249,u),y:lerp(460,635,u)}}
    else if(time<18){p={x:249,y:632}}
    else if(time<27){const u=between(time,18,18.7);p={x:lerp(249,793,u),y:lerp(632,520,u)};r=lerp(54,62,u)}
    else{const f=sourcePoint(art.village,villageRect(time),810,602);if(time<32){const u=between(time,27,28.2);p={x:lerp(793,f.x-82,u),y:lerp(520,f.y+100,u)}}else{const u=between(time,32,33.5);p={x:lerp(f.x-82,f.x+70,u),y:lerp(f.y+100,f.y+85,u)};walking=time<33.5}}
    ctx.save();ctx.globalAlpha=a;character(art.hero,p.x,p.y,time,r,true,walking);if(walking)for(let i=0;i<3;i++)star(p.x-44-i*16,p.y+27+Math.sin(time*8+i)*5,5-i,.55-i*.12,time*.7);ctx.restore();
  }
  function caption(time){let current=0;for(let i=1;i<CAPTIONS.length;i++)if(time>=CAPTIONS[i].start)current=i;const c=CAPTIONS[current],next=CAPTIONS[current+1],a=(current===0?1:enter(time,c.start,.5))*(next?out(time,next.start-.3,.3):1);ctx.save();ctx.globalAlpha=a;fitText(c.title,800,769+(1-a)*12,53,1380,C.cream,'center','display');fitText(c.sub,800,822+(1-a)*12,25,1350,C.soft,'center');ctx.restore();text('Illustration of the learning loop · sample dialogue',80,867,14,C.muted)}
  function render(time,playing){time*=PLAYBACK_RATE;ctx.setTransform(1.2,0,0,1.2,0,0);ctx.clearRect(0,0,W,H);const story=time<3?time*4/3:time<9?4+(time-3)*1.5:time<16.5?12.2:time-3.5;atmosphere(reduced&&!playing?0:time);villages(story);if(time>=9&&time<16.5)sentenceInput(time);else{dialogue(story);miniGame(story);combat(story);bank(story);clueSentence(story);secret(story);hero(story)}caption(time)}

  await Promise.all(["village","villageOverlay","forest","forestOverlay","hero","ben","friend","enemy"].map(async key=>{
    const image=new Image();
    image.src=new URL(key+'.png',import.meta.url);
    await image.decode();
    art[key]=image;
  }));
  return {render,duration:DURATION,rate:PLAYBACK_RATE};
}
