import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import copy from '../integrations/web/testsite/content.json';
import funding from '../integrations/web/testsite/funding.json';
import {websiteLearningLanguages} from '../src/domain/website-offers.js';
import designs from '../src/analytics/website-designs.json';

describe('published language and funding information',()=>{
 it('keeps the published snapshot available for visitors without a page preference',()=>{
  const bundle=readFileSync('public/testsite/versions/'+designs.fallback+'/site.js','utf8');
  expect(bundle).toContain(designs.fallback);
 });
 it.each(['en','fr','es'])('keeps both %s layouts aligned with the shop',lang=>{
  const t=copy[lang];
  const options=readFileSync('integrations/web/testsite/alternate/'+lang+'.html','utf8')
   .match(/<select id="language">([\s\S]*?)<\/select>/)[1];
  expect(t.languageNames).toHaveLength(websiteLearningLanguages.length+2);
  expect(t.languageNotes).toHaveLength(t.languageNames.length);
  expect(options.match(/<option>/g)).toHaveLength(websiteLearningLanguages.length);
  expect(options.match(/data-all-languages="true"/g)).toHaveLength(2);
  expect(t.fundNames).toHaveLength(funding.pools.length);
  const page=readFileSync('integrations/web/testsite/alternate/fund-'+lang+'.html','utf8');
  const actual=[...page.matchAll(/<progress [^>]*value="(\d+)"/g)].map(m=>Number(m[1]));
  const open=funding.pools.filter(p=>p.status===0).map(p=>p.amount);
  expect(actual.sort((a,b)=>a-b)).toEqual(open.sort((a,b)=>a-b));
  expect(funding.pools.every(p=>p.status===0?p.amount<funding.goal:p.amount===funding.goal)).toBe(true);
 });
});
