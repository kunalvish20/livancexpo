import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../server/digio.js',import.meta.url),'utf8');
const m=readFileSync(new URL('../server/digio-status.js',import.meta.url),'utf8').match(/function normalizeProvider\(response\)\{[\s\S]*?\n\}/);
assert.ok(m,'provider normalization must exist');
const normalize=runInNewContext(`${m[0]};normalizeProvider`);
for (const [response,expect] of [
 [{status:'approved'},'verified'],
 [{request_details:{status:'approved'}},'verified'],
 [{status:'success',request_details:{status:'approved'}},'verified'],
 [{status:'approval_pending'},'review'],
 [{status:'requested'},'pending'],
 [{status:'rejected'},'rejected'],
 [{status:'completed'},'review'],
 [{status:'completed',verification_status:'approved'},'verified']
]) assert.equal(normalize(response),expect,JSON.stringify(response));
assert.match(source,/\/response'\s*,\s*\{method:'POST'\}/,'Digio response must use POST');
assert.match(source,/throttle\(req,'start'\)/);
assert.match(source,/throttle\(req,'status'\)/);
assert.ok(!source.includes('if(e.status!==502)throw e'),'must not silently hide failed provider status');
console.log('PASS: Digio provider status, POST details method, separate throttles, explicit error reporting');
