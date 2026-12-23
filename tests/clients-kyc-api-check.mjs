// Local integration test: real Express routes and Supabase SDK against controlled stand-ins
// for the database, Razorpay and Digio. No hosted service is contacted.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
const admin=randomUUID(),member=randomUUID(),kycId=randomUUID(),orderId=randomUUID(),paidAttempt=randomUUID();
const PAN='ABCDE1234F',STREET='1 Example Road';
const tables={livance_checkout_orders:[],livance_digio_kyc:[],livance_vo_agreements:[],livance_kyc_records:[],livance_kyc_access_log:[],livance_discounts:[],livance_guest_documents:[]};
let calls=[],denyLog=false,razorpayOrders=0;
const token=sub=>[{alg:'HS256'},{sub,exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.sig';
const say=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body))};
const database=createServer((req,res)=>{let raw='';req.on('data',d=>raw+=d);req.on('end',()=>{
 const url=new URL(req.url,'http://x'),path=url.pathname,body=raw?JSON.parse(raw):null;
 const who=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1]||'';
 let sub='';try{sub=JSON.parse(Buffer.from(who.split('.')[1],'base64url')).sub}catch{}
 calls.push(req.method+' '+path);
 // A token whose signature Supabase does not accept is refused, whatever its contents say.
 if(path==='/auth/v1/user')return who.endsWith('.sig')?say(res,200,{id:sub,email:sub===admin?'admin@example.invalid':'member@example.invalid',aud:'authenticated',user_metadata:{},app_metadata:{}}):say(res,401,{code:'bad_jwt',message:'bad token'});
 if(path==='/rest/v1/rpc/lv_my_access')return say(res,404,{code:'PGRST202',message:'not installed yet'});
 if(path==='/rest/v1/rpc/is_admin')return say(res,200,sub===admin);
 if(path==='/rest/v1/profiles')return say(res,200,[{id:sub,role:sub===admin?'admin':'member',full_name:'Person'}]);
 if(path==='/rest/v1/livance_public_state')return say(res,200,[{version:1,payload:{centres:[{key:'gurugram',active:true,totalSeats:20}],rooms:[{id:'room-a',centre:'gurugram',active:true,seats:4,name:'Room A',capacity:4}]}}]);
 if(path==='/rest/v1/rpc/livance_create_checkout'){
  const p=body.p_payload;if(tables.livance_checkout_orders.some(x=>x.attempt_id===p.attempt_id))return say(res,409,{code:'23505',message:'duplicate'});
  const row={id:randomUUID(),status:'created',currency:'INR',coupon_code:null,hold_until:new Date(Date.now()+9e5).toISOString(),...p};tables.livance_checkout_orders.push(row);return say(res,200,row);
 }
 const name=path.replace('/rest/v1/',''),table=tables[name];if(!table)return say(res,404,{code:'PGRST205',message:'missing '+name});
 const match=x=>[...url.searchParams].every(([k,v])=>{const m=/^(not\.)?(eq|in|is)\.(.*)$/.exec(v);if(!m||!(k in x)&&k.includes('>'))return true;
  const ok=m[2]==='eq'?String(x[k])===m[3]:m[2]==='in'?m[3].slice(1,-1).split(',').map(s=>s.replaceAll('"','')).includes(String(x[k])):x[k]==null;return m[1]?!ok:ok});
 if(req.method==='POST'){
  if(name==='livance_kyc_access_log'&&denyLog)return say(res,500,{code:'XX000',message:'log down'});
  const old=url.searchParams.get('on_conflict')&&table.find(x=>x.attempt_id===body.attempt_id);
  old?Object.assign(old,body):table.push(name==='livance_kyc_access_log'?{action:'details',created_at:new Date().toISOString(),...body}:body);res.writeHead(201);return res.end();
 }
 const rows=table.filter(match);if(req.method==='PATCH')rows.forEach(x=>Object.assign(x,body));
 (req.headers.accept||'').includes('vnd.pgrst.object')?rows.length===1?say(res,200,rows[0]):say(res,406,{code:'PGRST116',message:'none',details:'0 rows'}):say(res,200,rows);
})});
database.listen(0,'127.0.0.1');await once(database,'listening');
for(const k of ['CHECKOUT_AMOUNT_INR','LIVANCE_CLIENT_DEMO','VERCEL','VERCEL_ENV','DIGIO_SANDBOX_CLIENT_ID','DIGIO_SANDBOX_CLIENT_SECRET','VO_ADMIN_APPROVAL'])process.env[k]='';
Object.assign(process.env,{NODE_ENV:'test',SUPABASE_URL:`http://127.0.0.1:${database.address().port}`,VITE_SUPABASE_URL:'',SUPABASE_ANON_KEY:'sb_publishable_fixture',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_fixture',
 RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture-secret',DIGIO_ENV:'sandbox',DIGIO_CLIENT_ID:'fixture',DIGIO_CLIENT_SECRET:'fixture',DIGIO_KYC_TEMPLATE:'FIXTURE',KYC_DATA_KEY:randomBytes(32).toString('base64')});
const network=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const url=String(input?.url||input);if(url.startsWith('http://127.0.0.1:'))return network(input,init);
 calls.push('EXTERNAL '+new URL(url).hostname);
 if(url==='https://api.razorpay.com/v1/orders'){razorpayOrders++;const b=JSON.parse(init.body);return Response.json({id:'order_fixture'+razorpayOrders,amount:b.amount,currency:'INR',status:'created'})}
 if(url.startsWith('https://api.razorpay.com/'))return Response.json({items:[]});
 if(url.includes('digio.in')&&url.includes('/v2/media/'))return url.endsWith('/RIDfixture1?doc_type=PAN')?new Response('%PDF-1.4 PANFILE'):new Response('<html>not a file</html>');
 if(url.includes('digio.in')&&url.endsWith('/with_template'))return Response.json({id:'KIDrestarted1',access_token:'x'});
 if(url.includes('digio.in')&&url.endsWith('/response'))return Response.json({id:'KID1',customer_identifier:'buyer@example.invalid',status:'approved',actions:[{type:'digilocker',status:'approved',execution_request_id:'RIDfixture1',details:{aadhaar:{id_number:'XXXXXXXX1234',name:'Test Buyer',dob:'01/01/1990',gender:'F',current_address:STREET,image:'PHOTO'},pan:{id_number:PAN,name:'TEST BUYER'}}}]});
 throw Error('Unexpected external call '+url);
};
let server;
try{
 const {default:app}=await import('../server/index.js');server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const base=`http://127.0.0.1:${server.address().port}/api/v2`;
 const ask=async(method,path,{as,body}={})=>{calls=[];const r=await network(base+path,{method,headers:{...(as?{Authorization:'Bearer '+as}:{}),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const type=r.headers.get('content-type')||'';return {status:r.status,type,body:type.includes('json')?await r.json():await r.text()}};

 // ---- Prepared payment order ----
 const attempt=randomUUID(),claim=randomBytes(32).toString('base64url');
 const selection={kind:'virtual_office',centre:'gurugram',params:{plan:'gst',centre:'gurugram',months:12}};
 const order=(extra={})=>({attempt,claim_token:claim,termsAccepted:true,customer:{name:'Test Buyer',email:'buyer@example.invalid',phone:'9999999999'},selection:{...selection,business:'Test Traders'},billing:{name:'Test Buyer'},...extra});
 const early=await ask('POST','/guest/prepare',{body:{attempt,selection}});
 assert.equal(early.status,201,JSON.stringify(early.body));assert.deepEqual(Object.keys(early.body),['prepared']);assert.equal(tables.livance_checkout_orders.length,0,'preparing saves nothing');
 const made=await ask('POST','/guest/orders',{body:order({prepared:early.body.prepared})});
 assert.equal(made.status,201,JSON.stringify(made.body));assert.equal(razorpayOrders,1);assert.ok(!calls.some(c=>c.startsWith('EXTERNAL')),'no payment-provider wait after the click');
 assert.equal(made.body.razorpay_order_id,'order_fixture1');
 assert.ok(!('guest_claim_hash' in made.body));
 const again=await ask('POST','/guest/orders',{body:order({prepared:early.body.prepared})});
 assert.equal(again.body.id,made.body.id,'a retry returns the same order');assert.equal(tables.livance_checkout_orders.length,1);
 assert.notEqual((await ask('POST','/guest/orders',{body:order({prepared:early.body.prepared,claim_token:randomBytes(32).toString('base64url')})})).status,200,'someone else cannot reuse the attempt');
 const forged=await ask('POST','/guest/orders',{body:order({attempt:randomUUID(),prepared:early.body.prepared.replace(/^./,'f')})});
 assert.equal(forged.status,201);assert.equal(razorpayOrders,2,'an altered note is ignored and a normal order is created');
 assert.equal((await ask('POST','/guest/orders',{body:order({attempt:randomUUID(),termsAccepted:false})})).status,400);

 // ---- Admin access ----
 tables.livance_checkout_orders.push({id:orderId,attempt_id:paidAttempt,mode:'test',guest_name:'Test Buyer',guest_email:'buyer@example.invalid',guest_phone:'9999999999',billing:{name:'Test Buyer'},selection,kind:'virtual_office',amount_paise:1416000,status:'paid',paid_at:new Date().toISOString(),razorpay_payment_id:'pay_fixture'});
 tables.livance_digio_kyc.push({id:kycId,attempt_id:paidAttempt,status:'pending',environment:'sandbox',digio_request_id:'KID1',customer_email:'buyer@example.invalid',consent_at:new Date().toISOString(),verified_at:null});
 const details='/digio/admin/'+paidAttempt+'/details',sync='/digio/admin/'+paidAttempt+'/sync';
 for(const [method,path] of [['GET','/digio/admin'],['POST',details],['POST',sync]]){
  assert.equal((await ask(method,path)).status,401,path+' needs sign-in');
  assert.equal((await ask(method,path,{as:token(member)})).status,403,path+' refuses members');
  assert.equal((await ask(method,path,{as:token(admin).replace(/sig$/,'forged')})).status,401,path+' refuses a forged admin token');
 }
 const boss={as:token(admin)};
 let list=await ask('GET','/digio/admin',boss);
 assert.equal(list.status,200,JSON.stringify(list.body));assert.equal(list.body.rows.length,1,'only paid customers');assert.equal(list.body.rows[0].stage,'kyc');assert.equal(list.body.storage,'ready');

 // ---- Details are saved, encrypted, listed masked, and opened only with a log entry ----
 const synced=await ask('POST',sync,boss);assert.equal(synced.status,200,JSON.stringify(synced.body));assert.deepEqual(synced.body,{status:'verified',saved:true});
 const stored=JSON.stringify(tables.livance_kyc_records);
 for(const secret of [PAN,STREET,'PHOTO','Test Buyer'])assert.ok(!stored.includes(secret),'stored in plain text: '+secret);
 list=await ask('GET','/digio/admin',boss);const row=list.body.rows[0];
 assert.equal(row.kyc,'verified');assert.equal(row.saved.aadhaar_last4,'1234');assert.equal(row.saved.pan_last4,'234F');assert.notEqual(row.stage,'kyc');
 for(const secret of [PAN,STREET])assert.ok(!JSON.stringify(list.body).includes(secret),'the list must stay masked');
 const opened=await ask('POST',details,boss);assert.equal(opened.body.pan.number,PAN);assert.equal(opened.body.aadhaar.current_address.full,STREET);assert.ok(!JSON.stringify(opened.body).includes('PHOTO'));
 assert.equal(tables.livance_kyc_access_log.length,1);assert.equal(tables.livance_kyc_access_log[0].admin_id,admin);
 denyLog=true;const blocked=await ask('POST',details,boss);assert.equal(blocked.status,503);assert.ok(!JSON.stringify(blocked.body).includes(PAN));
 denyLog=false;
 // ---- Documents, timeline, private link and restart ----
 const root='/digio/admin/'+paidAttempt;
 for(const [method,path] of [['GET',root+'/file'],['POST',root+'/documents/pan'],['POST',root+'/link'],['POST',root+'/reset']]){
  assert.equal((await ask(method,path)).status,401,path);assert.equal((await ask(method,path,{as:token(member)})).status,403,path);
 }
 tables.livance_guest_documents.push({id:randomUUID(),order_id:orderId,document_no:1,document_type:'payment_receipt',email_status:'sent',created_at:new Date().toISOString()});
 Object.assign(tables.livance_checkout_orders.find(x=>x.id===orderId),{guest_claim_hash:'d'.repeat(64),guest_claimed_at:null,quote:{},created_at:new Date().toISOString()});
 const file=await ask('GET',root+'/file',boss);assert.equal(file.status,200,JSON.stringify(file.body));
 assert.deepEqual(file.body.documents.map(d=>[d.type,d.ready]),[['receipt',true],['aadhaar',true],['pan',true],['agreement',false],['signed',false]]);
 assert.ok(file.body.timeline.some(x=>x.label==='KYC details opened'&&x.by));
 const pan=await ask('POST',root+'/documents/pan',boss);assert.equal(pan.status,200,JSON.stringify(pan.body));assert.match(pan.type,/pdf/);assert.match(pan.body,/PANFILE/);
 assert.equal(tables.livance_kyc_access_log.at(-1).action,'pan');
 assert.equal((await ask('POST',root+'/documents/aadhaar',boss)).status,502,'anything that is not a real document is refused');
 const receipt=await ask('POST',root+'/documents/receipt',boss);assert.equal(receipt.status,200,JSON.stringify(receipt.body));assert.match(receipt.body,/^%PDF-/);
 assert.equal((await ask('POST',root+'/documents/signed',boss)).status,404);assert.equal((await ask('POST',root+'/documents/secrets',boss)).status,404);
 denyLog=true;const silent=await ask('POST',root+'/documents/pan',boss);assert.equal(silent.status,503);assert.ok(!calls.some(c=>c.startsWith('EXTERNAL')),'no log entry, no document');denyLog=false;
 const link=await ask('POST',root+'/link',boss);assert.equal(link.status,200);const secret=/#livance_onboarding=[0-9a-f-]{36}\.([\w-]{43})$/.exec(link.body.url)[1];
 const paid=tables.livance_checkout_orders.find(x=>x.id===orderId);assert.equal(paid.guest_recovery_hash,createHash('sha256').update(secret).digest('hex'));assert.ok(!JSON.stringify(tables).includes(secret),'only the hash is stored');
 assert.equal((await ask('POST',root+'/reset',boss)).status,409,'a verified customer is never reset');
 const kyc=tables.livance_digio_kyc[0];kyc.status='rejected';
 assert.equal((await ask('POST',root+'/reset',boss)).status,200);assert.equal(kyc.status,'pending');assert.equal(kyc.digio_request_id,'KIDrestarted1');
 // ---- A day pass needs no KYC: payment, then straight to the account ----
 const dayId=randomUUID(),dayToken=randomBytes(32).toString('base64url');
 tables.livance_checkout_orders.push({id:dayId,attempt_id:randomUUID(),mode:'test',guest_name:'Day Buyer',guest_email:'day@example.invalid',guest_phone:'9999999999',billing:{},selection:{kind:'day_pass',centre:'gurugram',params:{qty:1}},quote:{},kind:'day_pass',amount_paise:59000,status:'paid',paid_at:new Date().toISOString(),razorpay_payment_id:'pay_day',guest_claim_hash:createHash('sha256').update(dayToken).digest('hex'),guest_claimed_at:null});
 const next=await ask('POST','/guest/'+dayId+'/onboarding-status',{body:{claim_token:dayToken}});
 assert.equal(next.status,200,JSON.stringify(next.body));assert.equal(next.body.kyc,'not_required');assert.equal(next.body.next_action,'account');assert.equal(next.body.activation,'ready_for_account');
 assert.notEqual((await ask('POST','/guest/'+dayId+'/onboarding-status',{body:{claim_token:'x'.repeat(43)}})).status,200);
 list=await ask('GET','/digio/admin',boss);const day=list.body.rows.find(x=>x.order_id===dayId);assert.equal(day.kyc,'not_required');assert.equal(day.stage,'account');assert.deepEqual(day.steps.map(x=>x.key),['payment','account']);
 console.log('PASS: documents (receipt, PAN file, refused fakes, logged), timeline, private link, KYC restart, day pass without KYC.');
 console.log('PASS: prepared order (no provider call after the click, retry, altered note), admin access (anonymous, member, forged token), KYC details saved encrypted, masked list, logged opening.');
}finally{server?.closeAllConnections();server?.close();database.closeAllConnections();database.close();globalThis.fetch=network;}
