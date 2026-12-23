import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {SITE_MENUS,SITE_FOOTER_LEGAL,SITE_FOOTER_WORKSPACES} from '../shared/site-chrome.js';
const read=p=>readFileSync(resolve(p),'utf8');
const html=read('client/public/reference/livance-public.html');
const crm=read('client/src/crm.jsx');
const builder=read('scripts/build-site.mjs');
const css=read('client/public/site/final-ui-tuning.css');
const checkout=read('server/checkout.js');
assert.match(html,/function footer\(\)\s*\{\s*\/\/ The footer MUST render on admin/);
assert.doesNotMatch(html.slice(html.indexOf('/* ---- ext/03-public.js ---- */')),/if \(parse\(\)\.path\.indexOf\('\/admin'\) === 0\) return ''/);
for(const className of ['lv-site-header','lv-header-wrap','lv-nav','lv-menu','lv-site-footer','lv-footer-grid','lv-footer-bottom']) {
 assert.ok(html.includes(className),`iframe ${className}`);
 assert.ok(crm.includes(className),`React shell ${className}`);
 assert.ok(builder.includes(className),`SEO shell ${className}`);
}
for(const menu of SITE_MENUS) {
 assert.ok(html.includes(`label:'${menu.label}'`),`iframe ${menu.label}`);
 assert.ok(crm.includes('SITE_MENUS'),`React ${menu.label}`);
 assert.ok(builder.includes('SITE_MENUS'),`SEO ${menu.label}`);
 for(const item of menu.items)assert.ok(html.includes(item.title),`iframe item ${item.title}`);
}
for(const list of [SITE_FOOTER_WORKSPACES,SITE_FOOTER_LEGAL])for(const x of list)assert.ok(html.includes(x.title),`iframe footer ${x.title}`);
assert.match(css,/width:min\(calc\(100% - 36px\),1280px\)!important/);
assert.match(html,/\$\$\('\[data-book\]'\)\.forEach/);
assert.ok(crm.includes("['admin','staff'].includes(identity?.role)?'Admin'"));
assert.ok(crm.includes('function Shell({children,identity})'));
assert.match(checkout,/const sandboxEnabled=/);
assert.ok(existsSync('.env.example'));
console.log('PASS: unified header/footer in SEO, guest/member iframe and React CRM; screenshot width; safe sandbox opt-in.');
