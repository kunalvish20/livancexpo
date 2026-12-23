import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {legalContentReady,legalDocumentReady} from '../server/legal-content-ready.js';
import settings from '../content/settings.json' with {type:'json'};
const real=new URL('../content/legal/',import.meta.url);
assert.equal(legalContentReady(settings,real),true,'Release policies must be present and placeholder-free');
const folder=mkdtempSync(join(tmpdir(),'lv-legal-test-'));
try{
 const url=pathToFileURL(folder+'/');
 const accepted='<h1>Example for test only</h1>'+('<p>Fully reviewed dummy test content.</p>'.repeat(20));
 for(const file of ['privacy-policy','terms','refund-policy'])writeFileSync(join(folder,file+'.html'),accepted);
 assert.equal(legalContentReady(settings,url),true,'All confirmed test documents accepted');
 writeFileSync(join(folder,'terms.html'),accepted+'[CONFIRM NEEDED: refund terms]');
 assert.equal(legalDocumentReady('terms',settings,url),false,'Placeholders block approval');
 assert.equal(legalContentReady(settings,url),false);
 assert.equal(legalContentReady({...settings,privacyApproved:false},url),false,'False flag blocks approval');
}finally{rmSync(folder,{recursive:true,force:true});}
console.log('PASS: all policies must be approved and placeholder-free before live checkout. Local fixture, not legal review.');
