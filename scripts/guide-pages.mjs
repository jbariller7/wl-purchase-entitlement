import {homeContent,homeLanguages,homeLanguageLabel,pageDirection,shopLocale} from '../integrations/web/testsite/home-locales.js';
import {escape as e} from '../integrations/web/testsite/page-render.js';
import {labels as directoryLabels,slugs} from '../integrations/web/testsite/pages-content.js';
import {previewText} from '../integrations/web/testsite/preview-text.js';
import {copy,lessons,notes,headlines} from '../integrations/web/testsite/guides.js';
import ios from '../integrations/web/testsite/ios-release.json' with {type:'json'};
import catalog from '../catalog/website-checkout-locales.json' with {type:'json'};
import mobile from '../catalog/website-mobile-locales.json' with {type:'json'};
import shopUI from '../catalog/website-shop-ui.json' with {type:'json'};
import {labels} from '../public/gameplay/labels.js';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const origin='https://wonderlang.app';
const apple='https://apps.apple.com/us/app/wonderlang/id6780447024';
const google='https://play.google.com/store/apps/details?id=com.wonderlang.app';
const images=['windmill','russian-dialogue','battle','japanese-reading','german-dialogue','korean-grammar','vocabulary','typing','handwriting'];
const shot=i=>'/gameplay/'+images[i-6]+'-720.webp';
const learn=lessons.map(row=>'learn-'+row[0]);
export const guides=['about-wonderlang','editions',...learn];
export const shopLanguages=Object.keys(catalog);
const link=(slug,l)=>'/'+(slug?slug+'/':'')+(l==='en'?'':'?lang='+l);
const url=(slug,l)=>origin+link(slug,l);
const a=(href,text)=>'<a href="'+e(href)+'">'+e(text)+'</a>';
const h=(s)=>'<h2>'+e(s)+'</h2>';
const p=s=>'<p>'+e(s)+'</p>';
const cards=items=>items.map(([name,desc])=>'<article><h3>'+e(name)+'</h3>'+p(desc)+'</article>').join('');
const faqHTML=items=>items.map(([q,answer])=>'<details><summary>'+e(q)+'</summary>'+p(answer)+'</details>').join('');
const products=l=>{
 const c=catalog[l],m=mobile[l];
 return [[c.single,c.singleDescription],[c.polyglot,c.polyglotDescription],[c.premium,c.premiumDescription],['Android · '+m[0],m[2]+' '+m[7]],['Android · '+m[1],m[3]]];
};
const gamePlatforms=['Windows','macOS','Steam Deck','Android','iOS'];
const platformText=gamePlatforms.join(' · ');
const langNav=l=>'<nav class="guide-links">'+lessons.map((_,i)=>a(link(learn[i],l),homeContent[l].languageNames[i])).join('')+'</nav>';
const faq=l=>homeContent[l].faq.map(([q,v],i)=>[q,i===5?ios[l][2]:v]);
const benefits=l=>homeContent[l].benefits.map(([name,v],i)=>[name,i===2?ios[l][1]:v]);
const support=l=>'<nav class="guide-links">'+slugs.map((s,i)=>a(link(s,directoryLabels[l]?l:'en'),(homeContent[l].directoryLinks||directoryLabels[l])[i])).join('')+'</nav>';
const stores=l=>'<nav class="guide-links">'+a(google,'Google Play · Android')+a(apple,'App Store · iOS')+a('https://wonderlang.itch.io/wonderlang-polyglot','itch.io · PC/Mac')+'</nav>';
const figure=(l,i)=>'<figure><img loading="lazy" width="720" height="405" src="'+shot(i)+'" alt="'+e(labels[l][i])+'"><figcaption>'+e(labels[l][i])+'</figcaption></figure>';
const trailer=row=>row?.[3]?'https://www.youtube-nocookie.com/embed/'+row[3]+'?rel=0':row?'/language-trailers/'+row[2]+'.mp4':'https://www.youtube-nocookie.com/embed/gv__DYTz0PE?rel=0';
const video=(row,label)=>row&&!row[3]?'<video controls playsinline preload="metadata" aria-label="'+e(label)+'" src="'+trailer(row)+'"></video>':'<iframe loading="lazy" title="'+e(label)+'" allowfullscreen src="'+trailer(row)+'"></iframe>';

export function schema(slug,l,title,description,questions=[],items=[],row){
 const here=url(slug,l),id=origin+'/#game',name='WonderLang',org=origin+'/#publisher';
 const graph=[
  {'@type':'Organization','@id':org,name,url:origin+'/',logo:origin+'/wonderlang-logo.png',sameAs:[apple,google,'https://store.steampowered.com/app/3599480/','https://wonderlang.itch.io/wonderlang-polyglot']},
  {'@type':'WebSite','@id':origin+'/#website',name,url:origin+'/',inLanguage:homeLanguages,publisher:{'@id':org}},
  {'@type':'WebPage','@id':here+'#page',url:here,name:title,description,inLanguage:l,isPartOf:{'@id':origin+'/#website'},about:{'@id':id}},
  {'@type':['VideoGame','SoftwareApplication'],'@id':id,name,url:origin+'/',applicationCategory:'GameApplication',gamePlatform:gamePlatforms,operatingSystem:['Windows','macOS','Android','iOS'],image:origin+shot(row?.[4]||6),publisher:{'@id':org},inLanguage:homeLanguages,downloadUrl:[apple,google]}
 ];
 if(slug)graph.push({'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name,item:url('',homeLanguages.includes(l)?l:'en')},{'@type':'ListItem',position:2,name:title,item:here}]});
 if(questions.length)graph.push({'@type':'FAQPage',inLanguage:l,mainEntity:questions.map(([name,text])=>({'@type':'Question',name,acceptedAnswer:{'@type':'Answer',text}}))});
 if(!slug||row)graph.push({'@type':'VideoObject',name:(row&&row[2]===3599480?'WonderLang Polyglot':title)+' · '+homeContent[l].trailer,description,thumbnailUrl:origin+shot(row?.[4]||6),...(row&&!row[3]?{contentUrl:origin+trailer(row)}:{embedUrl:trailer(row)})});
 for(const [name,description] of items)graph.push({'@type':'Product',name,description,brand:{'@id':org},url:url('shop',shopLocale(l)),image:origin+'/wonderlang-logo.png'});
 return '<script type="application/ld+json">'+JSON.stringify({'@context':'https://schema.org','@graph':graph}).replaceAll('<','\\u003c')+'</script>';
}
export function homeExtras(html,l){
 const t=homeContent[l],c=copy[l];
 const sections={
  stats:[0,2,4].map(i=>'<div><strong>'+e(t.stats[i])+'</strong><span>'+e(t.stats[i+1])+'</span></div>').join(''),
  features:cards(t.features),benefits:cards(benefits(l)),'faq-list':faqHTML(faq(l)),
  gallery:[6,7,8].map(i=>figure(l,i)).join(''),
  'language-grid':learn.map((s,i)=>'<a class="language-card" href="'+link(s,l)+'"><span><strong>'+e(t.languageNames[i])+'</strong><small>'+e(t.languageNotes[i])+'</small></span></a>').join('')
 };
 for(const [id,value] of Object.entries(sections))html=html.replace('id="'+id+'"></div>',()=> 'id="'+id+'">'+value+'</div>');
 const nav='<section class="section guide-footer"><h2>'+e(t.nav[1])+'</h2>'+langNav(l)+'<nav class="guide-links">'+a(link('about-wonderlang',l),c[0])+a(link('editions',l),c[1])+'</nav><noscript>'+support(l)+stores(l)+'</noscript></section>';
 return html.replace('<footer>',()=>nav+'<footer>').replace('</head>',()=>'<link rel="stylesheet" href="/guides.css">'+schema('',l,'WonderLang — '+c[9],t.intro,faq(l))+'</head>');
}
export function shopDocument(template,l){
 const c=shopUI[l],items=products(l),title=c[0],desc=items[2][1];
 const alternatives=shopLanguages.map(k=>'<link rel="alternate" hreflang="'+k+'" href="'+url('shop',k)+'">').join('');
 return template.replace('<html lang="en">','<html lang="'+l+'" dir="'+pageDirection(l)+'">')
 .replace('<title>WonderLang shop</title>',()=>'<title>'+e(title)+'</title><meta name="description" content="'+e(desc)+'"><link rel="canonical" href="'+url('shop',l)+'">'+alternatives+'<link rel="alternate" hreflang="x-default" href="'+url('shop','en')+'">')
 .replace('<h1 id="heading"></h1>',()=>'<h1 id="heading">'+e(title)+'</h1>')
 .replace('<div id="offers" class="offers"></div>',()=>'<div id="offers" class="offers">'+cards(items)+'</div><script type="application/ld+json" id="catalog-data">'+JSON.stringify({'@context':'https://schema.org','@graph':items.map(([name,description])=>({'@type':'Product',name,description}))}).replaceAll('<','\\u003c')+'</script>');
}

function sample(l,i){
 const c=copy[l],[,code,,, ,ask,reply,key,table,pattern]=lessons[i];
 const term=text=>'<bdi lang="'+code+'">'+e(text)+'</bdi>';
 return '<section class="exercise">'+h(c[2])+'<p class="speech">'+term(ask)+'</p><p class="speech">'+term(reply)+'</p>'+h(c[3])+
 '<details><summary>'+e(c[4])+'</summary>'+p(c[5]) +p(c[6])+
 '<p>'+term(key)+' · '+e(c[7])+'<br>'+term(table)+' · '+e(c[8])+'</p><p class="pattern">'+term(pattern)+'</p>'+p(notes[l][i])+'</details></section>';
}
function lessonText(l,i){
 const t=homeContent[l],c=copy[l],[,,,,,ask,reply,key,table,pattern]=lessons[i];
 return ['## '+t.languageNames[i],t.languageNotes[i],previewText[l][i+2],c[2],ask,reply,c[3],key+' · '+c[7],table+' · '+c[8],c[5],c[6],pattern,notes[l][i],url(learn[i],l)].join('\n\n');
}
function overview(l){
 const t=homeContent[l],c=copy[l];
 return [h(c[9]),p(t.intro),p(t.stats.join(' · ')),p(t.creatorQuote),p(t.creatorRole),h(t.nav[1]),p(t.languageCopy),langNav(l),p(t.baseLanguages),p(t.pending),h(labels[l][0]),cards(t.features),p(t.gifCopy[0]),p(t.gifCopy[1]),h(t.shopTitle),p(platformText),cards(benefits(l)),h(t.beyondTitle),p(t.beyondCopy)].join('');
}
export function guidePage(slug,l){
 const i=learn.indexOf(slug),row=lessons[i],t=homeContent[l],c=copy[l],name=t.languageNames[i],isAbout=slug===guides[0];
 const title=row?headlines[l][i]+' · '+c[9]:isAbout?c[0]:c[1];
 const description=row?previewText[l][i+2]+' '+t.languageNotes[i]+' · '+platformText:isAbout?t.intro:t.shopCopy;
 const questions=faq(l).filter((_,j)=>isAbout||(row?[0,1,5,6]:[3,4,5,6]).includes(j));
 const items=isAbout?[]:products(shopLocale(l)).filter((_,j)=>!row||j===1||j===2||j===0&&i<11);
 const main=row?
 '<div class="guide-split"><div><p class="eyebrow">'+e(t.languageNotes[i])+'</p>'+h(previewText[l][i+2]) +p(t.faq[1][1])+'</div>'+video(row,t.trailer+' · '+(row[2]===3599480?'Polyglot':name))+'</div>'+
 '<div class="guide-split">'+sample(l,i)+figure(l,row[4])+'</div>'+h(labels[l][0])+p(t.adventureCopy)+'<div class="guide-grid">'+cards(t.features)+'</div>'+p(t.baseLanguages):
 isAbout?overview(l):h(t.shopTitle)+p(t.shopCopy)+p(t.languageCopy)+p(t.pending);
 const shop='<section>'+(slug==='editions'?'':h(c[1]))+p(platformText)+'<div class="guide-grid">'+cards(items)+'</div>'+
 '<div class="guide-links"><a class="button primary" href="'+link('',l)+'#pricing">'+e(t.buy)+'</a>'+
 (row?'<a data-store="'+row[2]+'" data-steam-widget="language-'+(row[0]==='chinese'?'mandarin':row[0]==='eastern-armenian'?'armenian':row[0])+'" href="https://store.steampowered.com/app/'+row[2]+'/">'+e(previewText[l][1])+' · '+e(row[2]===3599480?'Polyglot':name)+'</a>':'')+'</div>'+stores(l)+'</section>';
 const demo='<section id="demo" class="guide-demo">'+h(t.demoTitle)+p(t.demoIntro)+'<form id="demo-form" action="/.netlify/functions/demo-signup" method="post" hidden><label>'+e(t.email)+'<input type="email" name="email" dir="ltr" autocomplete="email" maxlength="254" required></label><button class="button primary">'+e(t.demoSubmit)+'</button><p hidden role="alert">'+e(t.signupError)+'</p>'+p(t.newsletterNote)+'</form><noscript>'+a(link('',l)+'#demo',t.play)+'</noscript></section>';
 const header='<header><a href="'+link('',l)+'"><img width="145" height="68" src="/assets/logo.webp" alt="WonderLang"></a><details><summary>'+e(t.pageLanguage)+' · '+homeLanguageLabel(l)+'</summary><nav class="guide-links">'+homeLanguages.map(k=>'<a lang="'+k+'" href="'+link(slug,k)+'">'+homeLanguageLabel(k)+'</a>').join('')+'</nav></details></header>';
 const links='<nav class="guide-links">'+a(link('',l),'WonderLang')+a(link('about-wonderlang',l),c[0])+a(link('editions',l),c[1])+a('#demo',t.play)+'</nav>';
 const html='<!doctype html><html lang="'+l+'" dir="'+pageDirection(l)+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+e(isAbout?title:title+' — WonderLang')+'</title><meta name="description" content="'+e(description)+'"><link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/guides.css"><script defer src="/guide.js"></script>'+
 schema(slug,l,title,description,questions,items,row)+'</head><body class="guide">'+header+'<main>'+links+'<h1>'+e(row?headlines[l][i]:title)+'</h1>'+main+shop+demo+h(t.faqTitle)+faqHTML(questions)+(isAbout?'':h(t.nav[1])+langNav(l))+support(l)+'<p>'+a(link('',l)+'#privacy-settings',t.privacy)+'</p><p>'+a('/reference/'+l+'.md','Markdown')+'</p></main></body></html>';
 return {title,description,html};
}
export async function publishReference(dir){
 await mkdir(join(dir,'reference'),{recursive:true});
 for(const l of homeLanguages){
  const t=homeContent[l],c=copy[l];
  const index=['# WonderLang · '+c[9],'> '+t.intro,'## '+c[0],url('about-wonderlang',l),url('editions',l),platformText,google,apple,'## '+t.nav[1],...learn.map((s,i)=>'- ['+t.languageNames[i]+']('+url(s,l)+')'),'## Markdown',...homeLanguages.map(k=>'- ['+homeLanguageLabel(k)+']('+origin+'/reference/'+k+'.md)')].join('\n\n')+'\n';
  const full=['# WonderLang · '+c[9],url('about-wonderlang',l),t.intro,t.stats.join(' · '),t.creatorQuote,t.creatorRole,platformText,t.languageCopy,t.baseLanguages,t.pending,'## '+labels[l][0],...t.features.flat(),...t.gifCopy,'## '+c[1],...products(shopLocale(l)).flat(),url('shop',shopLocale(l)),google,apple,'## '+t.beyondTitle,t.beyondCopy,'## '+t.faqTitle,...faq(l).flat(),...learn.map((_,i)=>lessonText(l,i))].join('\n\n')+'\n';
  await writeFile(join(dir,'reference',l+'.md'),full);
  await writeFile(join(dir,l==='en'?'llms.txt':'llms-'+l+'.txt'),index);
  await writeFile(join(dir,l==='en'?'llms-full.txt':'llms-full-'+l+'.txt'),full);
 }
}
