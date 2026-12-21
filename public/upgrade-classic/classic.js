(()=>{
 const el=id=>document.getElementById(id), widget=document.querySelector('wonderlang-account');
 const buttons=[...document.querySelectorAll('#cards button')], select=el('currency');
 const code=location.hash.slice(1),key='wl-classic-invitation',returning=new URLSearchParams(location.search).get('payment')==='return';
 let invite='',user=null,access=null,busy=false,run=0;
 try{if(/^[\w-]{24}$/.test(code))sessionStorage.setItem(key,code);invite=sessionStorage.getItem(key)||''}catch{invite=code}
 const notice=(msg,error=false)=>{el('notice').hidden=!msg;el('notice').textContent=msg;el('notice').className=error?'error':''};
 const money=cents=>(select.value==='eur'?'€':'$')+(cents/100).toFixed(2);
 function draw(){
  const multi=access?.level==='multi',life=access?.level==='lifetime';
  el('multiPrice').textContent=money(1299);el('lifetimePrice').textContent=money(multi?2000:3299);
  el('difference').textContent=money(2000);el('step').hidden=multi||life;
  el('proof').hidden=!!invite;
  el('owner').textContent=user?'WonderLang account · '+user.email:'For existing Steam and WonderLang website owners';
  select.disabled=busy;
  for(const b of buttons){
   const t=b.dataset.target,owned=life||(t==='multi'&&multi);
   b.hidden=!invite;
   b.disabled=owned||busy||!!user&&!access||returning;
   b.textContent=owned?'Already included':!user?'Sign in to upgrade':'Upgrade for '+money(access?.prices[t]??(t==='multi'?1299:3299));
  }
 }
 async function request(u,options={}){
  const res=await fetch('/.netlify/functions/classic-upgrade',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await u.getIdToken()},body:JSON.stringify({invite,...options})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'Please try again.');
  return data;
 }
 async function refresh(u){
  const id=++run;user=u;access=null;draw();
  if(!invite)return; if(!u){notice('');return}
  if(!u.emailVerified){notice('Please verify your email in My account, then reload this page.',true);return}
  if(!el('login').hidden)el('bar').scrollIntoView();el('login').hidden=true;notice('Checking your account…');
  try{
   const result=await request(u);
   if(id!==run)return;
   access=result;
   if(returning){
    const target=sessionStorage.getItem('wl-classic-target');
    if(result.level==='lifetime'||(target==='multi'&&result.level==='multi')){
     notice('Your '+(result.level==='lifetime'?'Lifetime Pass':'Multiplatform upgrade')+' is active. Sign in with this account on each device. Check your email for confirmation.');
    }else{
     notice('Checking your payment. Please don’t pay again. If your confirmation hasn’t arrived after a few minutes, contact us.');
     if(run<8)setTimeout(()=>{if(id===run)refresh(u)},4500);
    }
   }else notice(result.level==='lifetime'?'Your Lifetime Pass is already active.':result.level==='multi'?'You already have Multiplatform. Only the difference is due for Lifetime.':'Your upgrade will be applied to '+u.email+'.');
  }catch(e){if(id===run)notice(e.message+' If you need help, contact us below.',true)}
  draw();
 }
 select.onchange=draw;
 for(const b of buttons)b.onclick=async()=>{
  if(!user){el('login').hidden=false;el('login').scrollIntoView({block:'start'});return}
  if(!access||busy||widget.auth.currentUser?.uid!==user.uid)return;
  busy=true;draw();notice('Opening Stripe Checkout…');
  try{
   const target=b.dataset.target;
   try{sessionStorage.setItem('wl-classic-target',target)}catch{}
   const {url}=await request(user,{target,currency:select.value});
   if(new URL(url).origin!=='https://checkout.stripe.com')throw Error('Checkout is unavailable.');
   location.assign(url);
  }catch(e){busy=false;draw();notice(e.message,true);el('notice').scrollIntoView({block:'center'})}
 };
 draw();
 if(!invite)return;
 let ticks=0;
 const watch=setInterval(()=>{
  if(widget.auth){
   clearInterval(watch);widget.auth.onAuthStateChanged(u=>refresh(u));
  }else if(++ticks>150){clearInterval(watch);notice('Sign-in couldn’t load. Please reload or contact us.',true)}
 },150);
 window.addEventListener('pageshow',e=>{if(e.persisted){busy=false;refresh(widget.auth?.currentUser)}});
})();
