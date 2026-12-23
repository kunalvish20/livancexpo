import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pages,renderPage} from '../scripts/build-site.mjs';
const home=renderPage(pages.find(p=>p.path==='/'));
assert.equal((home.match(/data-journey-panel=/g)||[]).length,2);
assert.equal((home.match(/data-journey-step=/g)||[]).length,6);
assert.match(home,/Your documents usually arrive within 15 minutes/);
assert.match(home,/most teams move in within 7 to 10 days/);
assert.match(home,/data-india-network/);
for(const page of pages){const html=renderPage(page);assert.match(html,/\/site\/livance-refined\.css/);assert.match(html,/\/site\/workscape-motion\.js/);}
const css=fs.readFileSync(new URL('../client/public/site/livance-refined.css',import.meta.url),'utf8');assert.match(css,/details\[open\] summary:after/);assert.match(css,/min-height:100svh/);assert.match(css,/background-repeat:no-repeat,repeat,no-repeat/);
const form=home.match(/<form class="card enquiry-form"[\s\S]*?<\/form>/)?.[0];assert.ok(form);for(const name of ['name','phone','email','need','centre','seats','timeline','budget','website'])assert.match(form,new RegExp(`name="${name}"`));
console.log('PASS: both service journeys, six steps, all public route assets, FAQ styling, enquiry field contracts and India network.');
