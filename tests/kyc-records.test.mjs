import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readKycDetails,seal,unseal,saveKycRecord,openKycRecord} from '../server/kyc-records.js';
import {issuePreparedOrder,readPreparedOrder} from '../server/prepared-order.js';
import {clientStages} from '../server/client-stages.js';
process.env.KYC_DATA_KEY=randomBytes(32).toString('base64');
process.env.RAZORPAY_KEY_SECRET='fixture';
// Field names match a real Digio sandbox response. All values are invented.
const response=number=>({id:'KIDexample1',status:'approved',transaction_id:'CRNexample',actions:[{type:'digilocker',status:'success',completed_at:'2026-12-23 10:00:00',details:{
 aadhaar:{id_number:number,name:'Test Person',dob:'01/01/1990',gender:'F',father_name:'Test Parent',image:'BASE64PHOTO',current_address:'1 Test Road',permanent_address:'1 Test Road',current_address_details:{address:'1 Test Road',district_or_city:'Test City',state:'Haryana',pincode:'122016'},permanent_address_details:{}},
 pan:{id_number:'abcde1234f',name:'TEST PERSON',dob:'01/01/1990',gender:'F'}}}]});
test('reads Digio details and never keeps a full Aadhaar number or photo',()=>{
 for(const number of ['xxxxxxxx1234','999988881234']){
  const d=readKycDetails(response(number)),text=JSON.stringify(d);
  assert.equal(d.aadhaar.last4,'1234');assert.equal(d.pan.number,'ABCDE1234F');assert.equal(d.father_name,'Test Parent');
  assert.equal(d.aadhaar.current_address.pincode,'122016');
  assert.ok(!text.includes('99998888'));assert.ok(!text.includes('BASE64PHOTO'));
 }
 assert.equal(readKycDetails({actions:[]}),null);
});
test('a record opens only for its own customer, unchanged, with the right key',()=>{
 const a=randomUUID(),sealed=seal({pan:'ABCDE1234F'},a);
 assert.ok(!sealed.includes('ABCDE'));assert.deepEqual(unseal(sealed,a),{pan:'ABCDE1234F'});
 assert.throws(()=>unseal(sealed,randomUUID()));
 const parts=sealed.split('.');parts[3]=(parts[3][0]==='A'?'B':'A')+parts[3].slice(1);assert.throws(()=>unseal(parts.join('.'),a));
 const key=process.env.KYC_DATA_KEY;process.env.KYC_DATA_KEY=randomBytes(32).toString('base64');assert.throws(()=>unseal(sealed,a));process.env.KYC_DATA_KEY=key;
});
test('plain identity numbers never reach the database, and opening is logged first',async()=>{
 let row,log=[],logFails=false;
 const db={from:t=>({upsert:async v=>{row=v;return {}},insert:async v=>logFails?{error:{code:'X'}}:(log.push(v),{}),select:()=>({eq:()=>({maybeSingle:async()=>({data:row})})})})};
 const kyc={id:randomUUID(),attempt_id:randomUUID(),environment:'sandbox'},admin={id:randomUUID(),email:'admin@example.org'};
 assert.equal(await saveKycRecord(db,kyc,response('xxxxxxxx1234')),'saved');
 assert.ok(!JSON.stringify(row).includes('ABCDE1234F'));assert.ok(!JSON.stringify(row).includes('Test Person'));
 assert.equal((await openKycRecord(db,kyc.attempt_id,admin)).pan.number,'ABCDE1234F');assert.equal(log.length,1);
 logFails=true;await assert.rejects(openKycRecord(db,kyc.attempt_id,admin),/access log/);
});
test('a prepared order cannot be altered, reused for another attempt, or used late',()=>{
 const attempt=randomUUID(),t=issuePreparedOrder({id:'order_abc',amount:59000,attempt});
 assert.equal(readPreparedOrder(t,attempt).amount,59000);
 assert.equal(readPreparedOrder(t,randomUUID()),null);
 assert.equal(readPreparedOrder(t,attempt,Date.now()+21*60000),null);
 const forged=Buffer.from(JSON.stringify({id:'order_abc',amount:100,attempt,exp:Date.now()+1e6})).toString('base64url')+'.'+t.split('.')[1];
 assert.equal(readPreparedOrder(forged,attempt),null);
 for(const bad of [null,'','a.b','a.b.c',{}])assert.equal(readPreparedOrder(bad,attempt),null);
});
test('stages follow payment, KYC, agreement, eSign and activation in order',()=>{
 const paid={kind:'virtual_office',status:'paid',paid_at:'2026-12-23'};
 assert.equal(clientStages(paid,null,null).stage,'kyc');
 assert.equal(clientStages(paid,{status:'verified'},null,{manual:true}).stage,'approval');
 assert.equal(clientStages(paid,{status:'verified'},null).stage,'agreement');
 assert.equal(clientStages(paid,{status:'verified'},{accepted_at:'x'}).stage,'esign');
 assert.equal(clientStages(paid,{status:'verified'},{accepted_at:'x',esign_verified_at:'x',activated_at:'x'}).stage,'complete');
 assert.equal(clientStages({...paid,status:'refunded'},null,null).stage,'closed');
 assert.equal(clientStages({...paid,kind:'day_pass'},{status:'verified'},null).stage,'account');
});
