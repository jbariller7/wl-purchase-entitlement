import {mkdir, writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {homeContent, homeLanguages, homeLanguageLabel} from '../integrations/web/testsite/home-locales.js';

const copy = {
 en:['Which languages do you want to learn with WonderLang?', 'Several', 'Other'],
 fr:['Quelles langues voulez-vous apprendre avec WonderLang ?', 'Plusieurs langues', 'Autre langue'],
 es:['¿Qué idiomas quieres aprender con WonderLang?', 'Varios idiomas', 'Otro idioma'],
 de:['Welche Sprachen möchtest du mit WonderLang lernen?', 'Mehrere Sprachen', 'Andere Sprache'],
 pt:['Que idiomas quer aprender com o WonderLang?', 'Vários idiomas', 'Outro idioma'],
 it:['Quali lingue vuoi imparare con WonderLang?', 'Più lingue', 'Altra lingua'],
 nl:['Welke talen wil je leren met WonderLang?', 'Meerdere talen', 'Andere taal'],
 pl:['Jakich języków chcesz się uczyć z WonderLang?', 'Kilku języków', 'Innego języka'],
 ja:['WonderLangでどの言語を学びたいですか？', '複数の言語', 'その他の言語'],
 ko:['WonderLang으로 어떤 언어를 배우고 싶으세요?', '여러 언어', '기타 언어'],
 'zh-CN':['你想用 WonderLang 学习哪些语言？', '多种语言', '其他语言'],
 ru:['Какие языки вы хотите изучать с WonderLang?', 'Несколько языков', 'Другой язык'],
 uk:['Які мови ви хочете вивчати з WonderLang?', 'Кілька мов', 'Інша мова'],
 ar:['ما اللغات التي تريد تعلّمها مع WonderLang؟', 'عدة لغات', 'لغة أخرى'],
 id:['Bahasa apa saja yang ingin kamu pelajari dengan WonderLang?', 'Beberapa bahasa', 'Bahasa lain']
};
const poly = 3599480;
const choices = [
 ['french',3035140,'Français'], ['spanish',3408810,'Español'], ['german',3428790,'Deutsch'],
 ['italian',3460680,'Italiano'], ['english',4205110,'English'], ['portuguese',3456730,'Português'],
 ['korean',3531760,'한국어'], ['japanese',3506220,'日本語'], ['mandarin',4028830,'普通话'],
 ['arabic',4786520,'العربية الفصحى المعاصرة'], ['russian',5185460,'Русский'],
 ['armenian',poly,'Արևելահայերեն'], ['swedish',poly,'Svenska'],
 ['several',poly,'Polyglot'], ['other',null,'wonderlang.app']
];
const locales = {};
for(const lang of homeLanguages){
 const [title,several,other]=copy[lang];
 const {languageNames,pageLanguage}=homeContent[lang];
 if(languageNames.length+2!==choices.length) throw Error(lang);
 locales[lang]={title,pageLanguage,labels:[...languageNames,several,other]};
}
const out='public/go/steam';
for(const path of ['all','polyglot'])await mkdir(out+'/'+path,{recursive:true});
await build({entryPoints:['integrations/web/steam-go.js'],outfile:out+'/go.js',bundle:true,minify:true,
 define:{STEAM_LOCALES:JSON.stringify(locales)}});
const steam=id=>'https://store.steampowered.com/app/'+id+'/';
const head=`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">
<script defer src="/go/steam/go.js"></script>`;
await writeFile(out+'/polyglot/index.html',head+`<title>WonderLang Polyglot · Steam</title>
<meta http-equiv="refresh" content="5;url=${steam(poly)}">
<noscript><meta http-equiv="refresh" content="0;url=${steam(poly)}"></noscript>
</head><body><a id="auto" href="${steam(poly)}">WonderLang Polyglot → Steam</a></body></html>`);
await writeFile(out+'/all/index.html',head+`<title>${locales.en.title}</title>
<link rel="stylesheet" href="/go/steam/style.css?v=2"></head><body><main>
<header><img alt="WonderLang" src="/go/steam/wonderlang-hat.png" width="457" height="400">
<select aria-label="${locales.en.pageLanguage}" hidden>${homeLanguages.map(l=>`<option value="${l}">${homeLanguageLabel(l)}</option>`).join('')}</select></header>
<h1>${locales.en.title}</h1>
<nav>${choices.map(([key,id,native],i)=>`
<a data-key="${key}" href="${id?steam(id):'https://wonderlang.app/'}"><span><strong>${locales.en.labels[i]}</strong><bdi>${native}</bdi></span></a>`).join('')}
</nav></main></body></html>`);
