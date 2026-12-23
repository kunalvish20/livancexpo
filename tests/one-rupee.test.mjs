import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID,randomBytes} from 'node:crypto';
Object.assign(process.env,{NODE_ENV:'test',VERCEL:'',RAZORPAY_MODE:'live',DIGIO_ENV:'production',CHECKOUT_AMOUNT_INR:'1',PUBLIC_SITE_URL:'http://localhost:5173',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_ANON_KEY:'sb_publishable_fixture',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_fixture',RAZORPAY_KEY_ID:'rzp_live_fixture',RAZORPAY_KEY_SECRET:'fixture',DIGIO_CLIENT_ID:'fixture',DIGIO_CLIENT_SECRET:'fixture',DIGIO_SANDBOX_CLIENT_ID:'demo',DIGIO_SANDBOX_CLIENT_SECRET:'demo',DIGIO_AGREEMENT_LEGAL_APPROVED:'true',DESK_MONTHLY_INR_GURUGRAM:'7500',DESK_CAPACITY_GURUGRAM:'10',ALLOW_HOSTED_ONE_RUPEE:'false'});
let kyc,tries=0,readsToFail=0,captured=false;
const original=global.fetch,orders=[],charges=[],demo=[];
const reply=data=>Response.json(data);
global.fetch=async (input,init={})=>{
 const u=new URL(input.url||input);
 if(u.hostname==='api.razorpay.com'&&u.pathname==='/v1/orders'){
  const data=JSON.parse(init.body);charges.push(data.amount);
  return reply({id:'order_'+charges.length,amount:data.amount,currency:data.currency});
 }
 if(u.hostname==='api.razorpay.com'&&u.pathname==='/v1/orders/order_3/payments'){
  return reply({items:captured?[{id:'pay_server',order_id:'order_3',status:'captured',amount:100,currency:'INR'}]:[]});
 }
 if(u.hostname==='api.digio.in'){
  assert.equal(JSON.parse(init.body).notify_customer,false);
  assert.equal(u.pathname,'/client/kyc/v2/request/with_template');
  if(++tries===1)return Response.json({},{status:400});
  await new Promise(resolve=>setTimeout(resolve,75));
  return reply({id:'KIDabc12345678',access_token:{id:'provider-token'}});
 }
 if(u.hostname==='ext.digio.in'){
  assert.equal(init.headers.Authorization,'Basic '+Buffer.from('demo:demo').toString('base64'));
  demo.push(u.pathname);
  return reply({id:'KIDdemo123456',status:'approved',access_token:{id:'demo'}});
 }
 assert.equal(u.hostname,'fixture.supabase.co');
 if(u.pathname.includes('/storage/v1/object/sign/'))return reply({signedURL:'/fixture'});
 if(u.pathname.endsWith('/livance_public_state'))return reply([{payload:{centres:[{key:'gurugram',active:true,totalSeats:20}],rooms:[{id:'ggn-a',centre:'gurugram',active:true,seats:4,name:'Room A'}]}}]);
 if(u.pathname.endsWith('/livance_digio_kyc')){
  if(init.method==='POST'){
   kyc={...JSON.parse(init.body),id:randomUUID()};
   return reply(kyc);
  }
  if(readsToFail>0){readsToFail--;throw Error('test network fault')}
  return reply(kyc?[kyc]:[]);
 }
 if(u.pathname.endsWith('/livance_checkout_orders')&&init.method==='PATCH'){
  const row=orders.find(o=>'eq.'+o.id===u.searchParams.get('id'));
  if(u.searchParams.has('status')&&u.searchParams.get('status').startsWith('in.')){
   Object.assign(row,JSON.parse(init.body));return reply([row]);
  }
  const expected=row.kyc_requested_at?'eq.'+row.kyc_requested_at:'is.null';
  assert.equal(u.searchParams.get('kyc_requested_at'),expected);
  Object.assign(row,JSON.parse(init.body));return reply([{id:row.id}]);
 }
 if(u.pathname.endsWith('/livance_checkout_orders'))return reply(orders.filter(o=>'eq.'+o.attempt_id===u.searchParams.get('attempt_id')||'eq.'+o.id===u.searchParams.get('id')));
 if(u.pathname.endsWith('/rpc/livance_create_checkout')){
  const o={...JSON.parse(init.body).p_payload,id:randomUUID(),currency:'INR',status:'created'};
  orders.push(o);return reply(o);
 }
 throw Error('Unexpected fixture request '+u.pathname);
};
const {default:app}=await import('../server/index.js');
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
const call=async(path,body)=>{
 const response=await original('http://127.0.0.1:'+server.address().port+'/api/v2/'+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:5173'},body:JSON.stringify(body)});
 return [response.status,await response.json()];
};
try{
 const d=new Date(Date.now()+3*86400000);if(d.getUTCDay()===0)d.setUTCDate(d.getUTCDate()+1);
 const date=d.toISOString().slice(0,10);
 for(const [kind,params] of Object.entries({meeting_room:{date,roomId:'ggn-a',start:11,hours:2},day_pass:{date,qty:5},virtual_office:{months:24,plan:'gst',addons:['mail']},dedicated_desk:{}})){
  const b={selection:{kind,centre:'gurugram',business:'Example Ltd',params},billing:{name:'Example Ltd'},customer:{name:'Example Buyer',email:'buyer@example.org',phone:'9999999999'},attempt:randomUUID(),claim_token:randomBytes(32).toString('base64url'),termsAccepted:true,amount_paise:999999};
  const [status,r]=await call('guest/orders',b);
  assert.equal(status,201,r.error);
  assert.equal(r.amount_paise,100);assert.equal(r.mode,'live');assert.ok(r.quote.standard_amount_paise>100);
  assert.equal((await call('digio/start',{...b,consent:true}))[0],409);
  if(kind==='virtual_office'){
   const order=orders.at(-1);
   const verify=()=>call('guest/verify',{id:r.id,claim_token:b.claim_token,razorpay_order_id:r.razorpay_order_id,razorpay_payment_id:'pay_untrusted',razorpay_signature:'0'.repeat(64)});
   assert.equal((await verify())[0],400);assert.equal(order.status,'created');
   captured=true;
   const recovered=await verify();assert.equal(recovered[0],200,JSON.stringify(recovered));
   assert.equal(order.razorpay_payment_id,'pay_server');
   console.log('PASS signature mismatch cannot mark unpaid order paid, server capture recovers without trusting callback ID');
   const start=()=>call('digio/start',{attempt:b.attempt,claim_token:b.claim_token,consent:true});
   order.kyc_requested_at=new Date().toISOString();
   readsToFail=2;
   const failed=await start();assert.equal(failed[0],503);assert.match(failed[1].diagnostic_id,/^KYC-LOOKUP-/);
   readsToFail=1;
   assert.equal((await start())[0],409);assert.equal(tries,0);
   console.log('PASS temporary database failure retry, safe fault identification and zero provider starts');
   order.kyc_requested_at=new Date(Date.now()-120000).toISOString();
   assert.equal((await start())[0],502);assert.equal(order.kyc_requested_at,null);
   const [one,two]=await Promise.all([start(),start()]);
   assert.equal(one[0],201,one[1].error);assert.equal(two[1].request_id,one[1].request_id);
   assert.equal((await start())[1].resumed,true);assert.equal(tries,2);
   assert.equal(charges.length,3);
   console.log('PASS saved payment with stale timestamp, retry after provider rejection, simultaneous clicks and saved request reuse');
  }
 }
 assert.deepEqual(charges,[100,100,100,100]);assert.deepEqual(orders.map(o=>o.amount_paise),charges);
 const [code,session]=await call('test-check/start',{name:'Demo Buyer',email:'demo@example.org',consent:true});
 assert.equal(code,200,session.error);assert.equal(session.environment,'sandbox');
 assert.equal((await call('test-check/status',{token:session.token}))[1].status,'verified');
 assert.equal(orders.length,4);assert.equal(charges.length,4);assert.equal(demo.length,2);
 process.env.VERCEL='1';
 assert.equal((await call('test-check/start',{}))[0],403);
 assert.equal((await call('guest/orders',{}))[0],503);
 console.log('PASS 4 live-mode mocked gateway orders at 100 paise, unpaid KYC blocked, isolated sandbox and hosted guard');
}finally{server.close();global.fetch=original}
