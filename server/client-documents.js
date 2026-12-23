// Everything an administrator can see about one paid customer: documents and timeline.
// Aadhaar and PAN files stay with Digio. They are fetched when opened and never stored here.
import {createHash} from 'node:crypto';
import {trial} from './env.js';
import {checkoutMode} from './checkout.js';
import {buildGuestPdf} from './pdf-receipt.js';
import {policyForService} from './service-onboarding-policy.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const bucket=trial?'livance-trial-agreements':'livance-signed-agreements';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const LOG='livance_kyc_access_log';
export const DOCUMENT_TYPES=['receipt','aadhaar','pan','agreement','signed'];
const NAMES={receipt:'Payment receipt',aadhaar:'Aadhaar (DigiLocker)',pan:'PAN card (DigiLocker)',agreement:'Agreement',signed:'Signed agreement'};
const policyOf=kind=>{try{return policyForService(kind)}catch{return {}}};
async function rows(db,attempt){
 const {data:order,error}=await db.from('livance_checkout_orders').select('*').eq('attempt_id',attempt).eq('mode',checkoutMode).maybeSingle();
 if(error)throw fail(503,'Unable to load this customer.');
 if(!order?.paid_at)throw fail(404,'Paid customer not found.');
 const [kyc,agreement,receipt]=await Promise.all([
  db.from('livance_digio_kyc').select('*').eq('attempt_id',attempt).maybeSingle(),
  db.from('livance_vo_agreements').select('*').eq('order_id',order.id).maybeSingle(),
  db.from('livance_guest_documents').select('*').eq('order_id',order.id).maybeSingle()
 ]);
 if(kyc.error||agreement.error||receipt.error)throw fail(503,'Unable to load this customer’s records.');
 return {order,kyc:kyc.data,agreement:agreement.data,receipt:receipt.data};
}
// Every opening and every admin action is written down first. No log entry, no document.
export async function logAccess(db,attempt,admin,action){
 const {error}=await db.from(LOG).insert({attempt_id:attempt,admin_id:admin.id,admin_email:admin.email,action});
 if(error){console.error('[KYC access log]',error.code||'DB_ERROR');throw fail(503,'The access log is unavailable, so nothing was opened. Run sql/LIVANCE_COMPLETE.sql once in Supabase.');}
}
const ACTIONS={details:'KYC details opened',link:'Private link created',reset:'KYC restarted',...Object.fromEntries(DOCUMENT_TYPES.map(t=>[t,NAMES[t]+' opened']))};
export async function clientFile(db,attempt){
 const [{order,kyc,agreement,receipt},saved,log]=await Promise.all([rows(db,attempt),
  db.from('livance_kyc_records').select('aadhaar_last4,pan_last4').eq('attempt_id',attempt).maybeSingle(),
  db.from(LOG).select('action,admin_email,created_at').eq('attempt_id',attempt).order('created_at',{ascending:false}).limit(30)]);
 const policy=policyOf(order.kind),verified=kyc?.status==='verified',hint=saved.data;
 const documents=[{type:'receipt',ready:!!receipt,at:receipt?.created_at}];
 if(policy.kyc||kyc)for(const type of ['aadhaar','pan'])if(!hint||hint[type+'_last4'])documents.push({type,ready:verified,at:kyc?.verified_at});
 if(policy.agreement){
  documents.push({type:'agreement',ready:!!agreement?.review_url?.startsWith('private:'),at:agreement?.created_at});
  documents.push({type:'signed',ready:!!agreement?.signed_storage_key,at:agreement?.esign_verified_at});
 }
 const timeline=[
  ['Checkout started',order.created_at],['Terms accepted',order.guest_terms_accepted_at],['Payment received',order.paid_at],
  ['Receipt emailed',receipt?.email_sent_at],['KYC started with consent',kyc?.consent_at],['KYC verified',kyc?.verified_at],
  ['Approved by Livance',kyc?.admin_approved_at],['Agreement prepared',agreement?.created_at],['Agreement opened by customer',agreement?.reviewed_at],
  ['Agreement accepted',agreement?.accepted_at],['Aadhaar eSign requested',agreement?.esign_requested_at],['Agreement signed',agreement?.esign_verified_at],
  ['Service activated',agreement?.activated_at],['Account linked',order.guest_claimed_at]
 ].filter(([,at])=>at).map(([label,at])=>({label,at}));
 for(const x of log.data||[])timeline.push({label:ACTIONS[x.action]||'Record opened',at:x.created_at,by:x.admin_email||'Admin'});
 timeline.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
 return {documents:documents.map(d=>({...d,name:d.type==='receipt'&&receipt?.document_type==='tax_invoice'?'GST invoice':NAMES[d.type],at:d.ready?d.at||null:null})),
  timeline,email_status:receipt?.email_status||null,agreement_status:agreement?.status||null};
}
const KINDS=[['%PDF-','application/pdf','pdf'],['\x89PNG','image/png','png'],['\xff\xd8\xff','image/jpeg','jpg'],['PK\x03\x04','application/zip','zip']];
function identify(bytes){
 const head=bytes.subarray(0,8).toString('latin1'),kind=KINDS.find(([magic])=>head.startsWith(magic));
 if(!kind)throw fail(502,'Digio did not return a readable document.');
 return {mime:kind[1],ext:kind[2]};
}
async function stored(db,path,expected){
 const {data,error}=await db.storage.from(bucket).download(path);
 if(error||!data)throw fail(503,'The stored agreement is unavailable.');
 const bytes=Buffer.from(await data.arrayBuffer());
 if(sha(bytes)!==expected)throw fail(409,'This file no longer matches its original fingerprint, so it was not opened.');
 return bytes;
}
/** @param provider {record(kycRow), media(executionId, docType)} supplied by the Digio adapter. */
export async function clientDocument(db,attempt,type,admin,provider){
 if(!DOCUMENT_TYPES.includes(type))throw fail(404,'Unknown document.');
 const {order,kyc,agreement,receipt}=await rows(db,attempt);
 const done=(bytes,ext='pdf',mime='application/pdf')=>({bytes,mime,filename:`livance-${type}-${order.id.slice(0,8)}.${ext}`});
 if(type==='receipt'){
  if(!receipt)throw fail(404,'The receipt has not been created yet.');
  await logAccess(db,attempt,admin,type);
  return done((await buildGuestPdf(order,receipt)).content);
 }
 if(type==='agreement'){
  const hash=/^private:([a-f0-9]{64})$/.exec(agreement?.review_url||'')?.[1];
  if(!hash)throw fail(404,'The agreement has not been prepared yet.');
  await logAccess(db,attempt,admin,type);
  return done(await stored(db,order.id+'/review-'+hash+'.pdf',hash));
 }
 if(type==='signed'){
  if(!agreement?.signed_storage_key||!agreement.signed_sha256)throw fail(404,'The agreement has not been signed yet.');
  await logAccess(db,attempt,admin,type);
  return done(await stored(db,agreement.signed_storage_key,agreement.signed_sha256));
 }
 if(kyc?.status!=='verified')throw fail(404,'KYC is not verified yet.');
 await logAccess(db,attempt,admin,type);
 const response=await provider.record(kyc),root=response?.response||response?.data||response||{};
 const id=(Array.isArray(root.actions)?root.actions:[]).find(a=>a?.details?.[type]&&/^[A-Za-z0-9_-]{6,80}$/.test(a.execution_request_id||''))?.execution_request_id;
 if(!id)throw fail(404,'Digio has no '+NAMES[type]+' file for this customer.');
 const bytes=await provider.media(id,type.toUpperCase());
 const {mime,ext}=identify(bytes);
 return done(bytes,ext,mime);
}
