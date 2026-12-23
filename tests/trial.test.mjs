import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
Object.assign(process.env,{NODE_ENV:'test',VERCEL:'',PUBLIC_SITE_URL:'http://localhost:5173',RAZORPAY_MODE:'live',DIGIO_ENV:'sandbox',CHECKOUT_AMOUNT_INR:'1',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_ANON_KEY:'sb_publishable_example',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_example',RAZORPAY_KEY_ID:'rzp_live_example',RAZORPAY_KEY_SECRET:'fixture',DIGIO_SANDBOX_CLIENT_ID:'trial',DIGIO_SANDBOX_CLIENT_SECRET:'fixture',SMTP_HOST:''});
for(const extra of [{VERCEL:'1'},{CHECKOUT_AMOUNT_INR:'5'},{NODE_ENV:'production'}]){
 assert.notEqual(spawnSync(process.execPath,['server/env.js'],{env:{...process.env,...extra}}).status,0);
}
const hosted=process.argv.includes('hosted'),SITE=hosted?'https://livance-test.vercel.app':'http://localhost:5173';
const vercel={VERCEL:'1',NODE_ENV:'production',PUBLIC_SITE_URL:'https://livance-test.vercel.app',ALLOW_HOSTED_ONE_RUPEE:'true',RAZORPAY_WEBHOOK_SECRET:'fixture-webhook',SMTP_HOST:'127.0.0.1',SMTP_PORT:'465',SMTP_USER:'a@example.org',SMTP_PASSWORD:'x',EMAIL_FROM:'a@example.org'};
const starts=extra=>spawnSync(process.execPath,['server/env.js'],{env:{...process.env,...vercel,...extra}}).status===0;
assert.ok(starts({}),'Vercel link starts');
for(const extra of [{PUBLIC_SITE_URL:'https://livance.co.in'},{PUBLIC_SITE_URL:'https://evil.example/x.vercel.app'},{PUBLIC_SITE_URL:'https://x.vercel.app.example.org'},{PUBLIC_SITE_URL:'http://localhost:5173'},{CHECKOUT_AMOUNT_INR:''},{CHECKOUT_AMOUNT_INR:'5'},{ALLOW_HOSTED_ONE_RUPEE:''}])assert.ok(!starts(extra),'refused '+JSON.stringify(extra));
if(hosted)Object.assign(process.env,vercel);
const original=global.fetch,user={id:randomUUID(),email:'trial@example.org',email_confirmed_at:new Date().toISOString()};
let order,kyc,agreement,charges=0,doc;
let simulateDownloadFailure=true;
const files=new Map();
const json=x=>Response.json(x);
const violations=[];
global.fetch=async (input,init={})=>{
 const url=new URL(input.url||input),path=url.pathname,method=init.method||'GET';
 const body=typeof init.body==='string'?JSON.parse(init.body):{};
 const single=(row)=>json(new Headers(init.headers).get('Accept')?.includes('object')?row:row?[row]:[]);
 if(url.hostname==='api.razorpay.com'){
  if(path==='/v1/orders'){assert.equal(body.amount,100);return json({id:'order_'+(++charges),amount:100,currency:'INR'})}
  if(path==='/v1/orders/'+order.razorpay_order_id+'/payments')return json({items:[{id:'pay_example',order_id:order.razorpay_order_id,amount:100,currency:'INR',status:'captured'}]});
 }
 if(url.hostname==='ext.digio.in'){
  assert.equal(url.port,'444');
  assert.equal(init.headers.Authorization,'Basic '+Buffer.from('trial:fixture').toString('base64'));
  if(path.endsWith('/request/with_template'))return json({id:'KIDtrial'+charges+'00000',access_token:{id:'token'}});
  if(path.endsWith('/response'))return json({id:kyc.digio_request_id,status:'approved'});
  if(path.endsWith('/uploadpdf')){assert.equal(body.signers[0].sign_type,'aadhaar');doc=Buffer.from(body.file_data,'base64');return json({id:'DIDexample12345',access_token:{id:'sign'}})}
  if(path==='/v2/client/document/download'&&url.searchParams.get('document_id')==='DIDexample12345'){
   if(simulateDownloadFailure){simulateDownloadFailure=false;return new Response('',{status:503})}
   return new Response(doc);
  }
  if(path.endsWith('/DIDexample12345'))return json({id:'DIDexample12345',agreement_status:'completed',signing_parties:[{identifier:user.email,status:'signed'}]});
 }
 if(url.hostname==='fixture.supabase.co'){
  if(path==='/auth/v1/user')return json(user);
  if(path.endsWith('/livance_public_state')&&method==='GET')return single({payload:{centres:[{key:'gurugram',active:true,totalSeats:20}],rooms:[{id:'ggn-a',active:true,centre:'gurugram',name:'Room',seats:4}]}});
  if(path.includes('/livance-trial-agreements/')){
   const key=path.split('/livance-trial-agreements/')[1];
   if(method==='POST'){files.set(key,init.body);return json({Key:key})}
   return new Response(files.get(key));
  }
  if(path.endsWith('/lv_trial_checkout_orders')){
   if(method==='POST')order={...body,id:randomUUID(),kyc_requested_at:null,status:'created',currency:'INR'};
   if(method==='PATCH')Object.assign(order,body);
   return single(order);
  }
  if(path.endsWith('/lv_trial_guest_documents'))return single({id:'d1',document_no:1,email_status:'sent',email_attempts:1});
  if(path.endsWith('/lv_trial_digio_kyc')){
   if(method==='POST')kyc={...body,id:randomUUID()};
   if(method==='PATCH')Object.assign(kyc,body);
   return single(kyc);
  }
  if(path.endsWith('/lv_trial_vo_agreements')){
   if(method==='POST')agreement={...body,id:randomUUID(),status:'ready'};
   if(method==='PATCH')Object.assign(agreement,body);
   return single(agreement);
  }
 }
 violations.push(path);throw Error('Unmocked destination '+path);
};
const {default:app}=await import('../server/index.js');
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
const call=async(path,body,expected=200)=>{
 const r=await original('http://127.0.0.1:'+server.address().port+'/api/v2/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer fixture','Content-Type':'application/json',Origin:SITE,...(hosted?{'x-forwarded-host':'livance-test.vercel.app'}:{})},body:body?JSON.stringify(body):undefined});
 if(r.status!==expected)throw Error(path+' '+r.status+' '+await r.text()+' '+violations);
 return r.headers.get('Content-Type').includes('pdf')?r.arrayBuffer():r.json();
};
try{
 if(hosted){
  const at=host=>original('http://127.0.0.1:'+server.address().port+'/api/v2/guest/config',{headers:{'x-forwarded-host':host}});
  assert.equal((await at('livance.co.in')).status,403);assert.equal((await at('x.vercel.app.example.org')).status,403);
  const config=await (await at('livance-test.vercel.app')).json();assert.deepEqual([config.enabled,config.trial,config.fixed],[true,true,true],JSON.stringify(config));
 }
 const d=new Date(Date.now()+3*86400000);if(d.getUTCDay()===0)d.setUTCDate(d.getUTCDate()+1);
 const date=d.toISOString().slice(0,10);
 for(const [kind,params] of Object.entries({meeting_room:{date,roomId:'ggn-a',start:11,hours:1},day_pass:{date,qty:2},virtual_office:{months:12,plan:'gst',addons:[]},dedicated_desk:{}})){
  order=kyc=agreement=null;
  const claim_token=randomBytes(32).toString('base64url'),attempt=randomUUID();
  const row=await call('guest/orders',{attempt,claim_token,termsAccepted:true,selection:{kind,params,centre:'gurugram',business:'Trial Ltd'},billing:{name:'Trial Ltd'},customer:{name:'Trial Buyer',email:user.email,phone:'9999999999'}},201);
  assert.equal(row.amount_paise,100);
  const k={attempt,claim_token,consent:true},a={claim_token,order_id:row.id},claim={id:row.id,claim_token};
  await call('digio/start',k,409);
  await call('guest/'+row.id+'/status',{claim_token});
  assert.equal(order.status,'paid');
  if(['meeting_room','day_pass'].includes(kind)){
   // No identity check: Digio is never called and payment alone unlocks the account.
   await call('digio/start',k,400);assert.equal(kyc,null);
  }else{
   await call('guest/claim',claim,409);
   assert.equal((await call('digio/start',k,201)).environment,'sandbox');
   await call('digio/status',k);
   assert.equal(kyc.status,'verified');
  }
  if(['virtual_office','dedicated_desk'].includes(kind)){
   await call('guest/claim',claim,409);
   const doc=await call('agreements/prepare',a);
   await call('agreements/preview',a);
   await call('agreements/accept',{...a,consent:true,version:'v1',hash:doc.review_hash});
   assert.equal((await call('agreements/request-sign',a)).environment,'sandbox');
   if(kind==='virtual_office'){
    assert.match((await call('agreements/verify-sign',a,502)).error,/download failed .*503/);
    assert.equal(agreement.status,'sign_requested');
    assert.equal((await call('agreements/request-sign',a)).resumed,true);
   }
   assert.equal((await call('agreements/verify-sign',a)).status,'trial_signed');
   assert.ok(!agreement.activated_at);
  }
  assert.ok((await call('guest/claim',claim)).trial);
  const history=await call('checkout');
  assert.ok(history[0].trial&&!history[0].active&&!history[0].booking_request_id);
  console.log('PASS isolated paid test',kind,hosted?'on a Vercel link':'on localhost');
 }
 assert.equal(charges,4);assert.deepEqual(violations,[]);
}finally{server.close();global.fetch=original}
