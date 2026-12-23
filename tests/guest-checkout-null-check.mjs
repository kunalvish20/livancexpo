import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../client/public/reference/livance-public.html',import.meta.url),'utf8');
const start=source.indexOf('  /* checkout: credits purchase, and paying for a room with credits */');
const stop=source.indexOf('  // Credits purchases are priced',start);
assert.ok(start>=0&&stop>start,'Locate the live route override that previously crashed');
let redirected=null;
const routes={'/checkout':()=>({html:'<main>Guest billing and payment</main>',init:()=>{}})};
const ctx={routes,me:()=>null,deskOf:()=>{throw Error('deskOf must not run for anonymous paid checkout');},go:path=>{redirected=path},toast:()=>{}};
vm.runInNewContext(source.slice(start,stop),ctx,{timeout:2000});
const output=routes['/checkout']({product:'meeting_room',roomId:'room-1'},'/checkout');
assert.match(output.html,/Guest billing and payment/,'Anonymous checkout should render normally');
assert.equal(redirected,null,'Anonymous paid checkout must not redirect to login');
const credits=routes['/checkout']({product:'credits',credits:'400'},'/checkout');
assert.equal(credits,undefined,'Member credits are not publicly purchasable');
assert.match(redirected,/^\/login\?next=/,'Member-only credits must redirect to the existing login');
console.log('PASS: logged-out meeting-room checkout no longer dereferences user.id; member-only credits redirect safely.');
