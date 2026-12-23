import assert from 'node:assert/strict';
import fs from 'node:fs';
import {renderPage,pages} from '../scripts/build-site.mjs';
import {hub,cities} from '../client/public/site/india-network/cities.js';
import {project,WIDTH,HEIGHT} from '../client/public/site/india-network/geometry.js';
import {config} from '../client/public/site/india-network/config.js';
const html=renderPage(pages.find(p=>p.path==='/'));
assert.equal((html.match(/id="india-community"/g)||[]).length,1);
assert.match(html,/network-fallback/);assert.match(html,/network-connections/);assert.match(html,/india-network\/loader\.js/);assert.match(html,/Connections are illustrative/);
assert.doesNotMatch(html,/data-map-zoom|data-community-status/);
assert.equal(cities.length,18);assert.equal(new Set(cities.map(c=>c[0])).size,18);assert.equal(hub[0],'New Delhi');
for(const [,lon,lat] of [hub,...cities]){const [x,y]=project(lon,lat);assert(x>0&&x<WIDTH&&y>0&&y<HEIGHT);}
assert.equal(config.desktop,5);assert.deepEqual(config.draw,[2000,4000]);
const geo=JSON.parse(fs.readFileSync(new URL('../client/public/site/india-network/india.geojson',import.meta.url)));
assert.equal(geo.type,'FeatureCollection');assert(geo.features.length>1);
const src=fs.readFileSync(new URL('../client/public/site/india-network/renderer.js',import.meta.url),'utf8');assert.match(src,/quadraticCurveTo/);assert.doesNotMatch(src,/setLineDash|arrowhead|marker-end/);
console.log('PASS: active homepage, geographic assets, 18 source cities + hub, curve implementation, static fallback.');
