import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, cp, readdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { variants } from '../integrations/web/testsite/variants.js';
const path = p => fileURLToPath(new URL('../' + p, import.meta.url));
export async function buildHomepage() {
  const inputs = ['package-lock.json', 'scripts/build-homepage.mjs', 'integrations/web/testsite/site.js', 'integrations/web/testsite/variants.js', 'integrations/web/testsite/content.json', 'integrations/web/testsite/funding.json', 'integrations/web/shop/attribution.js', 'public/testsite/index.html', 'public/testsite/site.css'];
  inputs.push('integrations/web/testsite/demo-copy.js','integrations/web/testsite/home-locales.js','integrations/web/testsite/language-preview.js','integrations/web/testsite/preview-text.js');
  inputs.push('integrations/web/testsite/player-reviews.js','integrations/web/testsite/player-reviews.json','integrations/web/testsite/ios-release.json');
  const translations = 'integrations/web/testsite/home-translations/';
  inputs.push(...(await readdir(path(translations))).sort().map(name => translations + name));
  const assets = (await readdir(path('public/testsite/assets'))).sort();
  const alternate = 'integrations/web/testsite/alternate/';
  const alternateFiles = (await readdir(path(alternate))).sort();
  inputs.push(...alternateFiles.map(name => alternate + name), 'integrations/web/testsite/alternate-ui.js', 'integrations/web/testsite/measurement-copy.js', 'integrations/web/steam-attribution.js', 'integrations/web/steam-click-budget.js');
  inputs.push(...assets.map(name => 'public/testsite/assets/' + name));
  const hash = createHash('sha256');
  for (const name of inputs) {
    const bytes=await readFile(path(name));
    // Windows checkout CRLF and Netlify Linux LF must produce the same page ID.
    hash.update(name).update(name.startsWith('public/testsite/assets/') || /\.(woff2|png)$/.test(name) ? bytes : bytes.toString('utf8').replaceAll('\r\n','\n'));
  }
  const id = 'page-' + hash.digest('hex').slice(0, 20);
  const base = '/testsite/versions/' + id + '/';
  const manifestPath = path('src/analytics/website-designs.json');
  let manifest; try {manifest=JSON.parse(await readFile(manifestPath,'utf8'));}catch{manifest={fallback:id,current:id,designs:[]};}
  await build({entryPoints:[path('integrations/web/testsite/site.js')],bundle:true,minify:true,format:'iife',target:['es2020'],define:{HOMEPAGE_DESIGN:JSON.stringify(id),HOMEPAGE_FALLBACK:JSON.stringify(manifest.fallback)},outfile:path('public/testsite/site.js')});
  const snapshot = path('public' + base);
  let exists = false; try { await access(snapshot); exists = true; } catch {}
  if (!exists) {
    await mkdir(snapshot, {recursive:true});
    await cp(path('public/testsite/assets'), snapshot + 'assets', {recursive:true});
    await cp(path(alternate), snapshot + 'b', {recursive:true});
    await build({entryPoints:[path('integrations/web/testsite/alternate-ui.js')],bundle:true,minify:true,format:'iife',target:['es2020'],outfile:snapshot+'b/ui.js'});
    for (const file of ['index.html','site.css','site.js']) {
      let data = await readFile(path('public/testsite/' + file), 'utf8');
      if (file === 'index.html') data = data.replaceAll('/testsite/assets/', base+'assets/').replace('/testsite/site.css',base+'site.css').replace('/testsite/site.js',base+'site.js');
      await writeFile(snapshot + file, data);
    }
  }
  if (!manifest.designs.some(d=>d.id===id)) manifest.designs.push({id,variants:Object.fromEntries(Object.entries(variants).map(([key,value])=>[key,value.label]))});
  manifest.current=id;
  await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
  return id;
}
