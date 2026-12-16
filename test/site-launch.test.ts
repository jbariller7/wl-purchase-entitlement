import {describe,it,expect,beforeAll} from 'vitest';
import {readFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
// @ts-expect-error Build script intentionally uses native JavaScript.
import {buildSiteLaunch,launchBlockers} from '../scripts/build-site-launch.mjs';
// @ts-expect-error Authored multilingual page content.
import {pages,slugs} from '../integrations/web/testsite/pages-content.js';
import iosRelease from '../integrations/web/testsite/ios-release.json' with {type:'json'};
import source from '../integrations/web/testsite/privacy-policy.json' with {type:'json'};
import {homeLanguages} from '../integrations/web/testsite/home-locales.js';

describe('public website launch preparation',()=>{
 const out=resolve('dist/site-launch');
 beforeAll(async()=>{await buildSiteLaunch({outDir:out,preview:true})},60000);
 it('does not activate the root while publication notes remain',async()=>{
  const status=source.status;
  try {
   source.status='draft';
   expect(launchBlockers().length).toBeGreaterThan(0);
   await expect(buildSiteLaunch({outDir:resolve('dist/blocked-launch'),preview:false})).rejects.toThrow('Launch not activated');
  } finally {source.status=status}
  expect(launchBlockers()).toEqual([]);
  await expect(access('public/index.html')).rejects.toThrow();
 });
 it('preserves the full English source and every translated paragraph',()=>{
  expect(pages['privacy-policy'].en).toEqual(source.en);
  for(const lang of ['fr','es']){
   expect(pages['privacy-policy'][lang].sections.map((s:string[])=>s.length)).toEqual(source.en.sections.map(s=>s.length));
   expect(pages['privacy-policy'][lang].draftNotice).toBeUndefined();
   expect(pages['privacy-policy'][lang].effectiveDate).toContain('2026');
   expect(JSON.stringify(pages['privacy-policy'][lang])).not.toMatch(/Before publication|Avant publication|Antes de publicar/);
  }
 });
 it('serves localized supporting pages without requiring JavaScript for the policy text',async()=>{
  for(const lang of ['en','fr','es']){
   const html=await readFile(out+(lang==='en'?'':'/__localized/'+lang)+'/privacy-policy/index.html','utf8');
   expect(html).toContain(`<html lang="${lang}">`);
   expect(html).toContain(pages['privacy-policy'][lang].title);
   expect(html).toContain('data-public-site="true"');
   expect(html).toContain('rel="canonical"');
   expect(html).not.toContain('/testsite/');
  }
 });
 it('keeps account, shop, API and admin outside the marketing redirects',async()=>{
  const redirects=await readFile(out+'/_redirects','utf8');
  expect(redirects).toContain('/ lang=fr /__localized/fr/index.html 200!');
  expect(redirects).toContain('/ lang=es /__localized/es/index.html 200!');
  expect(redirects).not.toMatch(/^\/(account|admin|api|admin-api|shop|webhooks)/m);
  expect(redirects).not.toContain('/*');
  for(const route of ['account','admin','shop'])await expect(access(out+'/'+route+'/index.html')).resolves.toBeUndefined();
 });
 it('enables production launch and retains an explicit login route',async()=>{
  const config=await readFile('netlify.toml','utf8');
  expect(config).toMatch(/\[context.production.environment\][\s\S]*?WEBSITE_LAUNCH = "true"/);
  expect(config).toMatch(/from = "\/login\/"\s+to = "\/account\/"\s+status = 302/);
  const html=await readFile(out+'/index.html','utf8');
  expect(html).toContain('href="/account/" data-t="account"');
 });
 it('indexes only marketing routes in the future sitemap and blocks indexing of the local launch preview',async()=>{
  const sitemap=await readFile(out+'/sitemap.xml','utf8');
  expect((sitemap.match(/<url>/g)||[]).length).toBe(slugs.length*3+homeLanguages.length);
  expect(sitemap).not.toMatch(/testsite|versions|account|admin|__localized/);
  expect(await readFile(out+'/robots.txt','utf8')).toContain('Disallow: /');
  expect(await readFile(out+'/_headers','utf8')).toContain('X-Robots-Tag: noindex, nofollow');
 });
 it('pre-renders a useful homepage and advertises the locales with a homepage translation',async()=>{
  const html=await readFile(out+'/index.html','utf8');
  expect(html).not.toContain('<h1 id="hero-title"></h1>');
  for(const lang of homeLanguages)expect(html).toContain(`hreflang="${lang}"`);
  expect(html).toContain('https://wonderlang.app/assets/snow.webp');
  expect(html).toMatch(/<iframe id="hero-trailer"[^>]+src="https:\/\/www\.youtube-nocookie\.com\/embed\/gv__DYTz0PE\?[^"]+"[^>]*allowfullscreen/);
  expect(html.match(/data-event="paypal_click"/g)).toHaveLength(2);
  expect(html).toContain('/gameplay/showcase.js');
  expect(html).toContain('/gameplay/showcase.css');
  expect(html).not.toContain('youtube.com/watch?v=gv__DYTz0PE');
 });
 it('produces indexable canonical pages in the approved launch mode',async()=>{
  const status=source.status,sections=source.en.sections;
  try{
   // In-memory fixture only; the real policy file and its approval never change.
   source.status='approved';source.en.sections=sections.map(s=>s.filter(p=>!p.startsWith('[Before publication:')));
   const target=resolve('dist/site-launch-approved-test');
   await buildSiteLaunch({outDir:target,preview:false});
   expect(await readFile(target+'/index.html','utf8')).toContain('content="index,follow"');
   for(const page of ['','__localized/fr/','features/','versions/page-9c72f4a43288f55f8c29/','thank-you/']){
    expect((await readFile(target+'/'+page+'index.html','utf8')).split('/marketing-pixel.js')).toHaveLength(2);
   }
   for(const page of ['admin','account','setup','shop']){
    expect(await readFile(target+'/'+page+'/index.html','utf8')).not.toContain('/marketing-pixel.js');
   }
   const headers=await readFile(target+'/_headers','utf8');
   expect(headers).toMatch(/script-src [^;]*connect\.facebook\.net/);
   expect(headers).toMatch(/connect-src [^;]*www\.facebook\.com/);
   for(const page of ['','versions/page-9c72f4a43288f55f8c29/']){
    const js=await readFile(target+'/'+page+'site.js','utf8');
    expect(js).toContain('https://apps.apple.com/us/app/wonderlang/id6780447024');
    expect(js).not.toContain('iOS beta');
    for(const translations of Object.values(iosRelease))for(const phrase of translations)expect(js).toContain(phrase);
   }
   for(const lang of homeLanguages){
    const path=lang==='en'?'':'__localized/'+lang+'/';
    const html=await readFile(target+'/'+path+'index.html','utf8');
    expect(html).toContain('href="https://apps.apple.com/us/app/wonderlang/id6780447024" data-t="ios"');
    expect(html).toContain('Android · iOS');
   }
   expect(await readFile(target+'/robots.txt','utf8')).toContain('Sitemap: https://wonderlang.app/sitemap.xml');
   expect(await readFile(target+'/_headers','utf8')).not.toContain('X-Robots-Tag: noindex');
  }finally{source.status=status;source.en.sections=sections}
 },60000);
});
