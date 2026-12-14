import {demoCopy} from './demo-copy.js';
import existing from './content.json' with {type:'json'};
import {additionalHomeLocales} from './home-translations/index.js';

const originalSiteLanguages = {
  en:'English', fr:'Français', es:'Español', de:'Deutsch', pt:'Português',
  it:'Italiano', nl:'Nederlands', pl:'Polski', ja:'日本語', ko:'한국어',
  'zh-CN':'简体中文', ru:'Русский', uk:'Українська', ar:'العربية', id:'Bahasa Indonesia'
};
const aliases = {jp:'ja', kr:'ko', zh:'zh-CN', ua:'uk'};

export const homeContent = {...existing, ...additionalHomeLocales};
for (const [locale, text] of Object.entries(homeContent)) {
 const [subscribe, newsletterCopy, demoIntro, demoSubmit, demoDownload, demoReady]=demoCopy[locale];
 Object.assign(text,{subscribe,newsletterCopy,demoIntro,demoSubmit,demoDownload,demoReady});
}
export const homeLanguages = Object.keys(originalSiteLanguages).filter(lang => Object.hasOwn(homeContent,lang));
export const homeLanguageLabel = lang => originalSiteLanguages[lang];
export const usesAlternateHome = lang => ['en','fr','es'].includes(lang);
export const pageDirection = lang => lang==='ar'?'rtl':'ltr';

export function homeLocale(input) {
  const raw = typeof input==='string' ? input.trim() : '';
  if (!raw) return undefined;
  const base = raw.split('-')[0].toLowerCase();
  return homeLanguages.find(lang => lang.toLowerCase()===raw.toLowerCase())
    ?? [aliases[base], base].find(lang => homeLanguages.includes(lang));
}

export function shopLocale(lang, browserLanguage) {
  if(lang!=='pt') return lang;
  return /^pt-br$/i.test(browserLanguage ?? '')?'pt-BR':'pt-PT';
}
