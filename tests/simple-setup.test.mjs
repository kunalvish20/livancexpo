import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fillAgreement} from '../server/agreement-pdf.js';
import {spawnSync} from 'node:child_process';
const sandbox={PATH:process.env.PATH,RAZORPAY_MODE:'test',SUPABASE_URL:'https://lvtest.supabase.co',SUPABASE_ANON_KEY:'sb_publishable_testonly',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_fixture',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture',DIGIO_CLIENT_ID:'fixture',DIGIO_CLIENT_SECRET:'fixture',SMTP_HOST:'',RAZORPAY_WEBHOOK_SECRET:''};
const check=(extras,expected)=>{
 const r=spawnSync(process.execPath,['scripts/check-env.mjs'],{env:{...sandbox,...extras},encoding:'utf8'});
 assert.equal(r.status,expected,r.stderr);
};
check({},0);
check({RAZORPAY_KEY_ID:'rzp_live_fixture'},1);
check({RAZORPAY_MODE:'live',RAZORPAY_KEY_ID:'rzp_live_fixture'},1);
check({DIGIO_CLIENT_SECRET:''},1);
for(const prefix of ['','desk-']){
 const bytes=await readFile('sandbox/templates/'+prefix+'v1.pdf');
 const pdf=await fillAgreement(bytes,{id:crypto.randomUUID(),guest_name:'Test User',amount_paise:31800,selection:{business:'Test Ltd',centre:'gurugram',params:{plan:'Sample',months:12}}});
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
}
console.log('PASS local configuration, live guards and both packaged PDFs');
