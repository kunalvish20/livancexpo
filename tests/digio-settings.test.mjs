import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const base={PATH:process.env.PATH,NODE_ENV:'test',RAZORPAY_MODE:'live',CHECKOUT_AMOUNT_INR:'1',PUBLIC_SITE_URL:'http://localhost:5173',DIGIO_ENV:'sandbox',RAZORPAY_KEY_ID:'rzp_live_example',RAZORPAY_KEY_SECRET:'example',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_ANON_KEY:'sb_publishable_fixture',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_fixture',DIGIO_CLIENT_ID:'',DIGIO_CLIENT_SECRET:'',DIGIO_SANDBOX_CLIENT_ID:'',DIGIO_SANDBOX_CLIENT_SECRET:''};
function check(env,code,pattern){
 const result=spawnSync(process.execPath,['scripts/check-env.mjs'],{env:{...base,...env},encoding:'utf8'});
 assert.equal(result.status,code,result.stderr);assert.match(result.stdout+result.stderr,pattern);
 assert.ok(!result.stdout.includes('hidden_example'));
}
check({},1,/Missing DIGIO_SANDBOX_CLIENT_ID and DIGIO_SANDBOX_CLIENT_SECRET/);
check({DIGIO_CLIENT_ID:'old',DIGIO_CLIENT_SECRET:'hidden_example'},0,/pair present/);
check({DIGIO_SANDBOX_CLIENT_ID:'new',DIGIO_CLIENT_SECRET:'hidden_example'},1,/Missing DIGIO_SANDBOX_CLIENT_SECRET/);
check({DIGIO_SANDBOX_CLIENT_ID:'new',DIGIO_SANDBOX_CLIENT_SECRET:'hidden_example'},0,/pair present/);
