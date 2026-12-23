import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildSite,pages} from '../scripts/build-site.mjs';
import {SITE_MENUS,SITE_FOOTER_LEGAL} from '../shared/site-chrome.js';
const base=fileURLToPath(new URL('../',import.meta.url));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'livance-chrome-'));
try{
  buildSite(tmp);
  assert.equal(pages.length,24,'24 page SEO inventory must remain');
  let referenceFooter=null,referenceHeader=null;
  for(const p of [...pages,{path:'/404'}]){
    const name=p.path==='/404'?'../404':p.path==='/'?'home':p.path.slice(1).replaceAll('/','--');
    const file=path.join(tmp,'site-pages',name+'.html');
    const html=fs.readFileSync(file,'utf8');
    const headers=[...html.matchAll(/<header class="site-header lv-site-header">[\s\S]*?<\/header>/g)];
    const footers=[...html.matchAll(/<footer class="site-footer lv-site-footer">[\s\S]*?<\/footer>/g)];
    assert.equal(headers.length,1,`${p.path} has exactly one shared header`);
    assert.equal(footers.length,1,`${p.path} has exactly one shared footer`);
    const normalizedHeader=headers[0][0].replace(/ aria-current="page"/g,'');
    if(referenceHeader!==null)assert.equal(normalizedHeader,referenceHeader,`${p.path} header consistent`);
    else referenceHeader=normalizedHeader;
    if(referenceFooter!==null)assert.equal(footers[0][0],referenceFooter,`${p.path} footer consistent`);
    else referenceFooter=footers[0][0];
    assert.ok(html.includes('/site/unified-chrome.css'),`${p.path} shared stylesheet`);
    assert.ok(html.includes('href="/book"'),`${p.path} book now URL`);
    assert.ok(html.includes('href="/user-login"'),`${p.path} login URL`);
    assert.ok(html.includes('id="mnav" hidden'),`${p.path} mobile navigation`);
    assert.ok(html.includes('aria-controls="mnav"'),`${p.path} mobile toggle accessibility`);
    for(const legal of SITE_FOOTER_LEGAL)assert.ok(footers[0][0].includes(`href="${legal.href}"`),`${p.path} legal footer URL ${legal.href}`);
    assert.ok(!html.includes('demo12345'),`${p.path} no demo credentials`);
    for(const menu of SITE_MENUS)assert.ok(headers[0][0].includes(`href="${menu.href}"`),`${p.path} shared menu ${menu.label}`);
  }
  const crm=fs.readFileSync(path.join(base,'client/src/crm.jsx'),'utf8');
  assert.match(crm,/function ChromeHeader\(/,'Admin/member route shared header');
  assert.match(crm,/function ChromeFooter\(/,'Admin/member route shared footer');
  assert.match(crm,/SITE_MENUS/,'Navigation source shared with public pages');
  assert.match(crm,/supabase\.auth\.signOut/,'Existing sign out action retained');
  const portal=fs.readFileSync(path.join(base,'portal.html'),'utf8');
  assert.ok(portal.includes('/site/unified-chrome.css'),'React account CSS included');
  const iframe=fs.readFileSync(path.join(base,'client/public/reference/livance-public.html'),'utf8');
  assert.ok(iframe.includes('site-footer lv-site-footer'),'Guest booking footer consistent');
  assert.ok(iframe.includes('site-header lv-site-header'),'Guest booking header consistent');
  assert.ok(iframe.includes('.demo-bar{display:none!important}'),'Mock login credentials hidden');
  console.log('PASS: 24 public routes + 404, shared React account layout, real links, desktop/mobile chrome, no demo credential bar.');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
