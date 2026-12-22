import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {describe,expect,it} from 'vitest';
import locales from '../catalog/website-checkout-locales.json';
import prices from '../catalog/website-prices.json';
import ui from '../catalog/website-shop-ui.json';
import mobile from '../catalog/website-mobile-locales.json';
import discountText from '../catalog/website-discount-locales.json';
import adventurerText from '../catalog/website-adventurer-locales.json';
import {ADVENTURER_NAME,websiteLearningLanguages} from '../src/domain/website-offers.js';
import countdownUnits from '../catalog/website-sale-countdown-units.json';
import {metaAttribution,addAttribution} from '../integrations/web/shop/attribution.js';
import {remainingSaleTime} from '../integrations/web/shop/sale-countdown.js';
import {REGIONAL_PRICES,adventurerRegionalPrices,stripeMinorAmount,currencyFractionDigits} from '../src/domain/regional-pricing.js';

async function shop(extra='', adventurer, campaign){
 const nodes=new Map(),requests=[];
 class Element {
  children=[];attributes={};value='';hidden=false;style={};dataset={};classList={add(){},toggle(){}};
  set id(value){nodes.set(value,this)}
  prepend(...children){this.children.unshift(...children)}
  querySelectorAll(){return []}
  get childElementCount(){return this.children.length}
  append(...children){this.children.push(...children)}
  replaceChildren(){this.children=[]}
  add(option){this.children.push(option);if(!this.value)this.value=option.value}
  setAttribute(key,value){this.attributes[key]=value}
  removeAttribute(key){delete this.attributes[key]}
  closest(){return this}
  before(node){nodes.set(node.id,node)}
 }
 for(const key of ['language','currency','heading','language-label','currency-label','offers','status'])nodes.set(key,new Element());
 const context=vm.createContext({locales,prices,ui,mobile,discountText,adventurerText,ADVENTURER_NAME,websiteLearningLanguages,countdownUnits,metaAttribution,addAttribution,browserMetaAttribution:()=>({}),marketingAllowed:()=>true,ensureShopMetaContext:async()=>({}),remainingSaleTime,REGIONAL_PRICES,stripeMinorAmount,currencyFractionDigits,URL,URLSearchParams,Intl,AbortController,AbortSignal,setTimeout,clearTimeout,setInterval(){},
  location:{search:'?lang=fr&currency=EUR'+extra},navigator:{language:'fr-FR'},
  document:{addEventListener(){},querySelectorAll:()=>[],documentElement:{classList:{toggle(){}}},createElement:()=>new Element(),createTextNode:text=>({textContent:text}),getElementById:id=>nodes.get(id),querySelector:()=>new Element()},
  Option:class{constructor(text,value){this.text=text;this.value=value}},
  window:{addEventListener(){}},parent:{},ResizeObserver:class{observe(){}},
  fetch:url=>{requests.push(url);return url.includes('website-prices')?Promise.resolve({ok:true,json:async()=>({prices:structuredClone(prices),adventurer})}):campaign?Promise.resolve({ok:true,json:async()=>campaign}):Promise.reject(new Error('Unavailable'))}
 });
 const source=readFileSync(new URL('../integrations/web/shop/shop.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'');
 const refreshSource=readFileSync(new URL('../integrations/web/shop/sales-refresh.js',import.meta.url),'utf8').replace('export function','function');
 vm.runInContext(refreshSource+'\n'+source,context);
 await new Promise(setImmediate);return {nodes,requests};
}
describe('shop Buy navigation',()=>{
 it.each([['storefront=app_A','app_A'],['storefront=app_B','app_B'],['parentOrigin=https://www.wonderlang.net','net'],['gameEmbed=1','demo'],['storefront=demo','demo'],['storefront=invalid','unknown']])('carries %s through opted-out Buy links',async (query,key)=>{
  const {nodes}=await shop('&metaOptOut=1&'+query);
  const buy=nodes.get('offers').children[0].children.find(node=>node.className==='buy');
  expect(new URL(buy.href,'https://wonderlang.app').searchParams.get('storefront')).toBe(key);
 });
 it('offers Arabic and Russian as single languages and sends their stable checkout values',async()=>{
  const {nodes}=await shop();
  const card=nodes.get('offers').children[0];
  const select=card.children[3].children[1];
  const button=card.children.find(node=>node.className==='buy');
  for(const [value,text] of [['arabic','Arabe'],['russian','Russe']]){
   expect(select.children).toContainEqual({value,text});
   select.value=value;
   select.onchange();
   expect(new URL(button.href,'https://wonderlang.app').searchParams.get('learningLanguage')).toBe(value);
  }
 });
 it('hides paused Multiplatform on every tab even when regional prices are present',async()=>{
  const regional=adventurerRegionalPrices(Object.fromEntries(Object.entries(prices).map(([code,amounts])=>[code,amounts[1]])));
  const {nodes}=await shop('',{available:false,prices:regional});
  for(const [index,count] of [3,3,1].entries()){
   nodes.get('platform-tabs').children[index].onclick();
   const cards=nodes.get('offers').children;
   expect(cards).toHaveLength(count);
   expect(cards.map(card=>card.children[0].textContent)).not.toContain(ADVENTURER_NAME);
  }
 });
 it('shows the unavailable message for a paused Multiplatform discount link',async()=>{
  const {nodes}=await shop('&campaign=example',null,{offer:'adventurer',name:'Test sale'});
  expect(nodes.get('offers').children).toHaveLength(0);
  expect(nodes.get('status').textContent).toBe(discountText.fr[0]);
 });
 it('keeps the other offers in a shared campaign when Multiplatform is paused',async()=>{
  const sale={name:'Test sale',id:'example',percentOff:10};
  const variants=['adventurer','polyglot'].map(offer=>({...sale,offer}));
  const {nodes}=await shop('&campaign=example',null,{...variants[0],variants});
  const cards=nodes.get('offers').children;
  expect(cards).toHaveLength(1);
  const buy=cards[0].children.find(node=>node.className==='buy');
  expect(buy.href).toMatch(/offer=polyglot.*campaign=example/);
 });
 it('opens only Multiplatform on its private link with public sales paused',async()=>{
  const regional=adventurerRegionalPrices(Object.fromEntries(Object.entries(prices).map(([code,amounts])=>[code,amounts[1]])));
  const {nodes}=await shop('&campaign=example',null,{offer:'adventurer',id:'example',name:'Private',percentOff:25,adventurerPrices:regional});
  const cards=nodes.get('offers').children;
  expect(cards).toHaveLength(1);
  expect(cards[0].children[1].textContent).toContain('29,92');
  expect(cards[0].children.find(node=>node.className==='buy').href).toMatch(/offer=adventurer.*campaign=example/);
 });
 it('shows the fourth edition when explicitly available',async()=>{
  const regional=adventurerRegionalPrices(Object.fromEntries(Object.entries(prices).map(([code,amounts])=>[code,amounts[1]])));
  const {nodes}=await shop('',{available:true,prices:regional});
  const cards=nodes.get('offers').children;
  expect(cards).toHaveLength(4);
  expect(cards[2].children[0].textContent).toBe('WonderLang — Polyglot (Multiplatform)');
  expect(cards[2].children[1].textContent).toContain('39,90');
  const buy=cards[2].children.find(node=>node.className==='buy');
  expect(buy.href).toContain('offer=adventurer');
 });
 it('lets buyers open checkout even if the optional public sales endpoint fails',async()=>{
  const {nodes,requests}=await shop();
  const buttons=nodes.get('offers').children.map(card=>card.children.find(x=>x.className==='buy'));
  expect(buttons).toHaveLength(3);
  for(const button of buttons){
   expect(button.href).toMatch(/^\/shop\/checkout\/\?/);
   expect(button.attributes['aria-disabled']).toBeUndefined();
   expect(new URL(button.href,'https://example.com').searchParams.get('currency')).toBe('EUR');
  }
  expect(nodes.get('status').textContent).toBe('');
  expect(requests).toEqual(['/.netlify/functions/website-discount?placement=website&id=public-sales-v2','/.netlify/functions/website-prices']);
 });
 it('preserves mobile platform and product selection in the checkout request',async()=>{
  const {nodes}=await shop();nodes.get('platform-tabs').children[1].onclick();
  const cards=nodes.get('offers').children;
  for(const [index,offer] of ['mobile_monthly','mobile_permanent','premium'].entries()){
   const button=cards[index].children.find(x=>x.className==='buy');
   const query=new URL(button.href,'https://example.com').searchParams;
   expect(query.get('offer')).toBe(offer);
   expect(query.get('mobilePlatform')).toBe(offer==='premium'?null:'android');
  }
 });
 it('carries an enrollment token through all offer links without inventing one',async()=>{
  for(const token of ['a'.repeat(64),'not-valid']){
   const {nodes}=await shop('&experimentToken='+token);
   for(const card of nodes.get('offers').children){const button=card.children.find(x=>x.className==='buy');expect(new URL(button.href,'https://example.com').searchParams.get('experimentToken')).toBe(token.length===64?token:null)}
  }
 });
});
