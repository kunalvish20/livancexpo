import assert from 'node:assert/strict';
Object.assign(process.env,{LIVANCE_CLIENT_DEMO:'true',VERCEL:'1',VERCEL_ENV:'preview',NODE_ENV:'production',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_TEST_MODE_ENABLED:'true',RAZORPAY_PRODUCTION_ENABLED:'false',DIGIO_ENV:'sandbox',DEMO_BUYER_EMAIL:'test@example.org'});
const {demoMode,quoteCheckout}=await import('../server/checkout.js');
const quote=()=>quoteCheckout({kind:'dedicated_desk',centre:'gurugram'},{name:'Test buyer'},{centres:[{key:'gurugram',active:true}]});
assert.equal(demoMode(),true);
assert.equal(quote().quote.amount_paise,11800);
for(const [key,value] of Object.entries({VERCEL_ENV:'production',RAZORPAY_PRODUCTION_ENABLED:'true',DIGIO_ENV:'production',DEMO_BUYER_EMAIL:''})){
 const old=process.env[key];process.env[key]=value;assert.equal(demoMode(),false);assert.throws(quote);process.env[key]=old;
}
