import strings from '../../../src/email/gift-text.json';

export async function showGifts(root,user){
 const panel=root.querySelector('[data-gifts]');
 const request=(body,list=false)=>root.request('/api/v1/website/gifts'+(list?'/list':''),{method:'POST',body});
 const node=(parent,tag,text='')=>{
  const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
 };
 const live=()=>root.user===user&&root.auth.currentUser?.uid===user.uid;
 const t=strings.en;
 let items=[],manual=[],error=false;
 if(root.account.emailVerified)try{({items,manual=[]}=await request({},true))}catch{error=true}
 if(!live())return;
 panel.replaceChildren();
 const purchases=root.websitePurchases.filter(p=>p.gift).concat(manual);
 panel.hidden=false;
 node(panel,'h3',t[20]);
 if(location.hash==='#transfer')panel.scrollIntoView?.({block:'start'});
 if(!root.account.emailVerified){
  node(panel,'p','Verify your email to claim purchases. Open the verification email, then refresh your account here.');
  return;
 }
 if(error||root.purchaseLoadFailed)node(panel,'p',t[22]);
 else if(!items.length&&!purchases.length){
  node(panel,'p',t[21]);
  node(panel,'a','support@wonderlang.app').href='mailto:support@wonderlang.app';
 }
 const button=(parent,index)=>{
  const b=node(parent,'button',t[index]);b.type='button';b.className='wl-secondary';return b;
 };
 const date=v=>new Date(v).toLocaleString(root.lang);
 function product(parent,p){
  const language=p.learningLanguage||p.language;
  const code={english:'en',spanish:'es',french:'fr',italian:'it',portuguese:'pt',german:'de',mandarin:'zh',korean:'ko',russian:'ru',arabic:'ar',japanese:'ja'}[language];
  node(parent,'strong',({single:t[17],premium:t[18],adventurer:'Polyglot (PC/Mac + Android + iOS)',polyglot:'Polyglot (PC/Mac)',mobile_permanent:t[16]})[p.offer]);
  if(p.grantId||p.manual)node(parent,'p',t[23]);
  const details=[code&&new Intl.DisplayNames([root.lang],{type:'language'}).of(code),p.delivery==='steam'?'Steam':p.delivery?'itch.io':null,p.orderedAt&&date(p.orderedAt)].filter(Boolean);
  if(details.length)node(parent,'p',details.join(' · '));
  if(p.endsAt)expiry(parent,{expiresAt:p.endsAt});
 }
 async function send(b,payload){
  if(!live()||b.disabled)return;
  b.disabled=true;
  const result=node(b.parentElement,'p');result.setAttribute('role','status');
  try{
   const r=await request({...payload,locale:root.lang});
   if(!live())return;
   if(r.errorCode==='login'){result.textContent=t[9];return}
   if(!r.ok)throw Error();
   await root.renderUser(user);
   if(live()&&(r.notified===false||payload.action==='accept')){
    root.status(strings[root.lang][r.notified===false?15:12]);
   }
  }catch{result.textContent=t[14]}
  finally{b.disabled=false}
 }
 function expiry(parent,g){
  const p=node(parent,'p');node(p,'span',t[19]);node(p,'bdi',' · '+date(g.expiresAt));
 }
 for(const item of items){
  const card=node(panel,'article');node(card,'h4',t[10]);product(card,item);expiry(card,item);
  if(!item.manual&&item.offer!=='mobile_permanent')node(card,'strong',t[7]);
  node(card,'p',t[13]);
  const b=button(card,8);b.onclick=()=>send(b,{action:'accept',id:item.id});
 }
 for(const p of purchases){
  const card=node(panel,'article');product(card,p);
  if(p.gift.id){
   node(card,'bdi',p.gift.recipient).setAttribute('data-user-content','');
   node(card,'p',t[5]);expiry(card,p.gift);
   const b=button(card,6);b.onclick=()=>send(b,{action:'cancel',id:p.gift.id});
   continue;
  }
  const toggle=button(card,0);
  toggle.className='';
  const form=node(card,'form');
  form.hidden=location.hash!=='#transfer'||purchases.length!==1;
  toggle.setAttribute('aria-expanded',String(!form.hidden));
  toggle.onclick=()=>{
   form.hidden=!form.hidden;
   toggle.setAttribute('aria-expanded',String(!form.hidden));
   if(!form.hidden)form.querySelector('input').focus();
  };
  form.className='wl-gift-form';
  if(!p.grantId&&p.offer!=='mobile_permanent')node(form,'strong',t[1]);
  const inputs=[2,3].map(i=>{
   const label=node(form,'label');node(label,'span',t[i]);
   const input=node(label,'input');input.type='email';input.dir='ltr';input.required=true;input.maxLength=254;input.autocomplete='off';return input;
  });
  const label=node(form,'label'),check=node(label,'input');check.type='checkbox';check.required=true;
  check.style.cssText='width:1.2em;min-height:0;height:1.2em;vertical-align:middle;margin-inline-end:.5em';
  node(label,'span',t[13]);
  const until=node(form,'p');node(until,'span',t[19]);node(until,'bdi',' · '+date(Date.now()+30*86400000));
  const b=button(form,4);b.type='submit';
  const warning=node(form,'p');warning.setAttribute('role','alert');
  form.onsubmit=e=>{
   e.preventDefault();
   const [recipient,again]=inputs.map(i=>i.value.trim().toLowerCase());
   if(recipient!==again||recipient===user.email?.toLowerCase()){warning.textContent=t[14];return}
   warning.textContent='';
   send(b,{action:'invite',...(p.grantId?{grantId:p.grantId}:{sessionId:p.sessionId}),recipient,confirmed:check.checked});
  };
 }
}
