'use strict';
const el=id=>document.getElementById(id);
// A raw quoted-printable invitation can leave a soft break before the final three characters.
// Only repair that specific copy artifact. The server still checks the entire token hash.
const rawToken=location.hash.slice(1)||sessionStorage.getItem('wb-offer')||'';
const token=rawToken.replace(/^([\w-]{45})(?:=|%3D)(?:%0D)?(?:%0A)?([\w-]{3})$/i,'$1$2');
const split=new URLSearchParams(location.search).get('installments')==='2';
if(location.hash)history.replaceState(null,'',split?'/upgrade/?installments=2':'/upgrade/');
if(token)sessionStorage.setItem('wb-offer',token);
const dialog=document.querySelector('dialog'),check=document.querySelector('input');
const content=el('content'),pay=el('pay');
const returning=new URLSearchParams(location.search).get('return');
const benefits=[
'',
'Play WonderLang Beyond on PC/Mac, Android and iOS with cloud saves. Choose Steam or itch.io on desktop.',
'Get both games on all platforms. Start with the original WonderLang now and continue with WonderLang Beyond at release.',
'Get both games, future WonderLang games and expansions on all supported platforms, plus an invitation to one Beyond PC/Mac beta period.',
'Get the Lifetime Language Pass and beta invitation, plus your name in the Beyond credits and Hall of Fame.',
'Get Honorary Citizen benefits, vote in development polls, name a character subject to approval, and give a friend a PC/Mac Lifetime Pass.',
'Get Council Member benefits and work with Jonathan to create a custom character for WonderLang Beyond.',
'Get the custom character and all Council Member benefits, then help design a side quest for your character.',
'Sponsor a language in either game. Includes acknowledgment, the Lifetime Pass, beta and a gift pass. This separate path excludes Hall of Fame, polls, character naming, custom characters and quests.',
'Get all Game Master benefits and sponsor a language in either game with special acknowledgment.'
];
const add=(parent,tag,text,cls='')=>{
 const n=document.createElement(tag);n.textContent=text;n.className=cls;parent.append(n);return n;
};
async function request(choice){
 const r=await fetch('/.netlify/functions/wb-upgrade',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,installments:split?2:1,choice,agreed:check.checked}),cache:'no-store'});
 const result=await r.json();
 if(result.error)throw Error(result.error);
 if(!r.ok)throw Error('Please contact Jonathan.');
 return result;
}
function done(o){
 if(dialog.open)dialog.close();
 el('lead').textContent='Thank you for supporting WonderLang Beyond!';
 content.replaceChildren();
 add(content,'p','Payment received for '+o.ref+'. '+(o.target||'Your upgrade')+' will be processed manually. We’ll contact you if we need anything else.','result');
}
function price(o,eur){
 const cents=Math.round(eur*(o.usd?.rate??1.0704)*100+1e-8);
 return '€'+eur+' (≈ US$'+(cents/100).toFixed(2)+')';
}
function choose(o,item){
 el('title').textContent=item.name;
 el('summary').textContent=o.ref+' · Reward total '+price(o,item.price)+' · Already pledged '+price(o,o.base)+' · Due today '+price(o,item.extra);
 el('details').textContent=benefits[item.index];
 el('scope').hidden=!item.discuss;check.checked=false;
 el('error').textContent='';pay.textContent='Continue to Stripe · '+price(o,item.extra);
 if(split){
  el('summary').textContent=o.ref+' · '+price(o,item.price)+' less your pledge of '+price(o,o.base)+' = '+price(o,item.extra)+'.';
  el('details').textContent='Pay '+price(o,25)+' today. By paying, you authorize WonderLang to save your card and charge the remaining '+price(o,25)+' automatically one month later. No interest or renewal. We’ll process your upgrade after both payments clear.';
  pay.textContent='Continue to Stripe · '+price(o,25)+' today';
 }
 pay.onclick=async()=>{
  if(item.discuss&&!check.checked){el('error').textContent='Please confirm the creative terms first.';return}
  pay.disabled=el('back').disabled=true;
  try{
   const r=await request(item.index);
   if(r.paid)return done(o);
   if(new URL(r.url).origin!=='https://checkout.stripe.com')throw Error('Please contact Jonathan.');
   location.assign(r.url);
  }catch(e){el('error').textContent=e.message;pay.disabled=el('back').disabled=false}
 };
 dialog.showModal();
}
dialog.oncancel=e=>{if(pay.disabled)e.preventDefault()};
el('back').onclick=()=>dialog.close();
window.onpageshow=e=>{if(e.persisted)location.reload()};
async function start(){
 if(!token)return;
 el('lead').textContent='Checking your pledge…';
 const o=await request();
 if(o.paid)return done(o);
 if(o.partial){
  el('lead').textContent=o.ref+' · First installment received';
  add(content,'p','Thank you! Your final €25 payment is scheduled for '+new Date(o.due*1000).toLocaleDateString('en-GB',{dateStyle:'long'})+'. We’ll process your Lifetime Language Pass after it clears.','result');return;
 }
 if(split&&o.installments!==2)throw Error('Payment plan unavailable.');
 if(returning==='success'){
  el('lead').textContent='Confirming your payment · '+o.ref;
  add(content,'p','Please don’t pay again. Refresh shortly to check your payment, or contact Jonathan with your reference.','result');return;
 }
 el('lead').textContent=o.ref+' · '+o.wave+' · '+o.current+' · '+price(o,o.base);
 if(returning==='cancel')add(content,'p','Checkout canceled. You can choose again below.');
 if(split){
  add(content,'h2','Lifetime Language Pass in two payments');
  add(content,'p','Your upgrade costs '+price(o,50)+'. Pay '+price(o,25)+' today and '+price(o,25)+' automatically one month later. No renewal.','result');
 }else{
 add(content,'h2','Choose your new reward');
 add(content,'p','Your original campaign pricing applies. Each button shows only the extra amount due. Any add-ons stay separate. If you skip this, your pledge stays as it is.');
 add(content,'p','Prefer to pay in installments? For higher-priced rewards, we can arrange a payment plan. Just reply to your invitation email or Kickstarter message before paying.','result');
 }
 const grid=add(content,'div','','grid');
 for(const item of o.options){
  const card=add(grid,'article','');
 add(card,'strong','Total '+price(o,item.price)+' · Credit '+price(o,o.base));
  add(card,'h3',item.name);add(card,'p',benefits[item.index]);
 add(card,'button',split?'Review two payments of '+price(o,25):'Upgrade for '+price(o,item.extra)).onclick=()=>choose(o,item);
 }
 add(content,'p','WonderLang Beyond is planned for summer 2027. For custom content or a sponsored language, contact Jonathan before paying to discuss your idea. All creative work must fit the game’s family-friendly world.','note');
}
start().catch(e=>{el('lead').textContent=e.message+' Contact us below if you need help.'});
