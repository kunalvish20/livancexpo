import assert from 'node:assert/strict';
import fs from 'node:fs';
import {devPage,renderPage,pages,routesConfig} from '../scripts/build-site.mjs';
const p=pages.find(p=>p.path==='/virtual-office');
assert.ok(p,'Public Virtual Office page exists');
const dev=devPage('/virtual-office').html;
const prod=renderPage(p);
for(const [name,html] of [['dev',dev],['prod',prod]]){
  assert.ok(html.includes('<h1>Virtual office in Delhi and Gurgaon</h1>'),`${name}: SEO H1`);
  assert.ok(html.includes('id="vo-document-preview"'),`${name}: section must be visible`);
  assert.equal(html.split('id="vo-document-preview"').length-1,1,`${name}: exactly one preview section`);
  assert.ok(html.includes('Preview your documents.'),`${name}: exact screenshot heading`);
  assert.ok(html.includes('Your company or proposed name'),`${name}: company field`);
  assert.ok(html.includes('data-vo-doc-kind="lla"'),`${name}: agreement`);
  for(const kind of ['noc','owner_noc','utility','tax'])assert.ok(html.includes(`data-vo-doc-kind="${kind}"`),`${name}: ${kind}`);
  assert.ok(html.includes('data-vo-price-gst="12000"'),`${name}: dynamic prices`);
  assert.ok(html.includes('data-vo-gurugram-address='),`${name}: centre addresses`);
  assert.ok(html.includes('virtual-office-doc-preview.css'),`${name}: CSS`);
  assert.ok(html.includes('virtual-office-doc-preview.js'),`${name}: interactive JS`);
  const at=x=>{const i=html.indexOf(x);assert.ok(i>0,`${name}: ${x}`);return i;};
  const order=['class="site-hero','id="vo-centre-gallery"','id="vo-plans"','id="vo-document-preview"','data-section="Choose your plan"'].map(at);
  assert.deepEqual(order,[...order].sort((a,b)=>a-b),`${name}: plans third, documents fourth`);
  for(const plan of ['company','gst','address'])at(`href="/virtual-office/checkout?plan=${plan}"`);
  assert.ok(html.indexOf('id="vo-document-preview"')<html.indexOf('data-section="Questions about virtual offices"'),`${name}: before FAQ`);
}
const cards=devPage('/').html.match(/<section class="plans">[\s\S]*?<\/section>/)[0];
assert.equal(cards.split('href="/virtual-office"').length-1,3,'homepage plan buttons open the Virtual Office page');assert.ok(!cards.includes('/checkout'));
const drafts=JSON.parse(fs.readFileSync('client/public/site/virtual-office-docs.json','utf8'));
assert.equal(drafts.length,22,'all 22 source document drafts copied');
for(const centre of ['gurugram','ghitorni'])for(const kind of ['lla','noc','owner_noc','utility','tax']){
 assert.ok(drafts.some(d=>d.centre===centre&&d.plan==='gst'&&d.kind===kind),`${centre} GST ${kind}`);
}
const js=fs.readFileSync('client/public/site/virtual-office-doc-preview.js','utf8');
assert.ok(js.includes('company.addEventListener(\'input\',draw)'), 'company name redraw');
assert.ok(js.includes('plan.addEventListener(\'change\''), 'plan changes');
assert.ok(js.includes('centre.addEventListener(\'change\''), 'centre changes');
assert.ok(js.includes("fetch('/site/virtual-office-docs.json'"),'actual source draft JSON loading');
assert.ok(routesConfig().rewrites.some(r=>r.source==='/virtual-office'&&r.destination==='/site-pages/virtual-office.html'),'live Vercel route targets generated page');
console.log('PASS: /virtual-office document section rendered in local + production HTML; 5 interactive tabs, 22 exact reference drafts, company/plan/centre controls, SEO and live rewrite intact.');
