import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {renderPage,pages} from '../scripts/build-site.mjs';
const source=readFileSync('content/home-reference-SEO.html','utf8');
assert.match(source,/<form\s+action="\/virtual-office"\s+hidden=""\s+id="f-vo"/);
assert.match(source,/<button class="btn btn-primary">Compare plans<\/button>/);
const p=pages.find(p=>p.path==='/virtual-office');
const html=renderPage(p);
assert.ok(html.includes('vo-centre-gallery'));
assert.ok(html.includes('vo-gallery-tab-gurugram')&&html.includes('vo-gallery-tab-ghitorni'));
assert.equal((html.match(/class="vo-gallery-photo /g)||[]).length,6);
for(const img of ['cc-open-desks.webp','cc-meeting-room-a.webp','cc-cabin.webp','gh-workspace.webp','gh-boardroom.webp','gh-huddle-room.webp']){
 assert.ok(existsSync('client/public/site/'+img),img+' missing');
 assert.ok(html.includes('/site/'+img),img+' missing from page');
}
assert.ok(html.includes('data-section="Choose your plan"'),'original plan section absent');
assert.ok(html.includes('data-section="Questions about virtual offices"'),'original FAQ absent');
assert.ok(html.includes('vo-document-preview'),'existing document widget missing');
assert.ok(html.indexOf('vo-centre-gallery')<html.indexOf('data-section="Choose your plan"'));
assert.match(html, /\/virtual-office\/checkout/);
console.log('PASS: Homepage Compare plans information-first route; original Virtual Office sections and CTAs; both centres, six existing photos, gallery assets.');
