import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {policyForService,nextOnboardingAction} from '../server/service-onboarding-policy.js';
// Rooms and day passes: form, payment, sign in. No identity check at any point.
for(const name of ['meeting_room','day_pass']){
 assert.equal(policyForService(name).kyc,false);
 for(const kyc of [undefined,'not_required','pending','rejected'])assert.equal(nextOnboardingAction({kind:name,kyc}),'account');
}
for(const name of ['virtual_office','dedicated_desk']){
 const policy=policyForService(name);
 assert.equal(policy.kyc,true,`${name} must require post-payment Digio KYC`);
 assert.equal(nextOnboardingAction({kind:name,kyc:'pending'}),'kyc');
 assert.equal(nextOnboardingAction({kind:name,kyc:'rejected'}),'kyc');
 assert.equal(nextOnboardingAction({kind:name,kyc:'verified'}),policy.agreement?'agreement':'account');
}
assert.equal(policyForService('meeting_room').esign,false);
assert.equal(policyForService('day_pass').esign,false);
assert.equal(policyForService('virtual_office').esign,true);
assert.throws(()=>policyForService('unknown'));
const text=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8');
const digio=text('server/digio.js'), guest=text('server/guest-checkout.js'),sql=text('sql/LIVANCE_COMPLETE.sql');
assert.ok(digio.includes("paidOrder.status!=='paid'")&&digio.includes('paidOrder.razorpay_payment_id'));
assert.ok(guest.includes("kyc?.status!=='verified'")&&guest.includes('policyForService(row.kind)'));
assert.ok(sql.includes("k.status='verified'")&&sql.includes("o.kind in ('virtual_office','dedicated_desk')"));
assert.ok(sql.includes("if o.kind in ('virtual_office','dedicated_desk') and not exists(select 1 from public.livance_digio_kyc"),'the database applies the same rule');
console.log('PASS: rooms and day passes without KYC, office and desk KYC policies, paid-order gate, account claim gate and signing split.');
