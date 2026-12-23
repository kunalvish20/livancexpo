import assert from 'node:assert/strict';
import {readCatalogue,invalidateCatalogue} from '../server/catalogue-cache.js';
let resolveFirst;
let queries=0;
const db={from(){return {select(){return {eq(){return {maybeSingle(){
 queries++;
 if(queries===1)return new Promise(resolve=>{resolveFirst=resolve});
 return Promise.resolve({data:{payload:{version:2}},error:null});
}}}}}}}};
invalidateCatalogue();
const first=readCatalogue(db);
invalidateCatalogue();
const second=await readCatalogue(db);
assert.equal(second.version,2);
resolveFirst({data:{payload:{version:1}},error:null});
await first;
assert.equal((await readCatalogue(db)).version,2,'Late stale fetch must not overwrite an invalidated cache');
assert.equal(queries,2);
console.log('PASS: concurrent stale catalogue request does not replace newer cached pricing');
