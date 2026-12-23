import {trial} from './env.js';
import {normalizeProvider} from './digio-status.js';
/** Digio DigiStudio KYC server adapter. Provider data never becomes payment authority. */
import {Router} from 'express';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {checkoutDatabase,checkoutMode} from './checkout.js';
import {asTeam} from './identity.js';
import {saveKycRecord,kycHints,openKycRecord,kycStorageReady} from './kyc-records.js';
import {clientStages} from './client-stages.js';
import {clientFile,clientDocument,logAccess} from './client-documents.js';
import {policyForService,SERVICE_POLICIES} from './service-onboarding-policy.js';
const router=Router();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const route=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const env=()=>String(process.env.DIGIO_ENV||'sandbox').toLowerCase();
const host=()=>env()==='production'?'https://api.digio.in':'https://ext.digio.in:444';
const configured=()=>!!(process.env.DIGIO_CLIENT_ID&&process.env.DIGIO_CLIENT_SECRET&&process.env.DIGIO_KYC_TEMPLATE&&['sandbox','production'].includes(env()));
export const requiresDigio=x=>policyForService(x?.kind).kyc;
const sha=v=>createHash('sha256').update(String(v)).digest('hex');
const idRE=/^[0-9a-f]{8}-[0-9a-f-]{27}$/i,tokenRE=/^[A-Za-z0-9_-]{43}$/;
const validEmail=e=>/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e);
const stable=x=>JSON.stringify(x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(JSON.parse(JSON.stringify(x[k]??null)))])):Array.isArray(x)?x.map(stable):x);
const equalHash=(a,b)=>typeof a==='string'&&typeof b==='string'&&/^[0-9a-f]{64}$/.test(a)&&/^[0-9a-f]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
async function request(path,options={}){
 if(!configured())throw fail(503,'Digio KYC is not configured. Set client credentials and workflow template.');
 const url=host()+path;
 const reply=await fetch(url,{...options,headers:{Authorization:'Basic '+Buffer.from(process.env.DIGIO_CLIENT_ID+':'+process.env.DIGIO_CLIENT_SECRET).toString('base64'),'Content-Type':'application/json',...options.headers},signal:AbortSignal.timeout(15000)});
 const body=await reply.json().catch(()=>({}));
 if(!reply.ok){
  console.error('[digio]',reply.status);
  if(reply.status===429)throw Object.assign(fail(429,'Digio is busy. Wait before trying again.'),{rejected:true});
  if(reply.status===405)throw fail(502,'Digio rejected the API method for this request. Check the Digio endpoint/version.');
  const action=path.endsWith('/with_template')?'start':'check';
  console.error('[digio operation]',action,env());
  const help=[401,403].includes(reply.status)?'Livance needs to check Digio access. Please contact support.': 'Please try again later or contact Livance.';
  const issue=fail(reply.status===401?503:502,'Unable to '+action+' identity verification. Your payment is saved. '+help);
  
  issue.definiteRejection=[400,401,403,422].includes(reply.status);
  issue.diagnostic='DIGIO-'+action.toUpperCase()+'-'+reply.status;
  throw issue;
 }
 return body;
}
async function published(db){const {data,error}=await db.from('livance_public_state').select('payload').eq('id',1).maybeSingle();if(error||!data?.payload)throw fail(503,'Published catalogue unavailable.');return data.payload}
const normPerson=x=>({name:String(x?.name||'').trim().slice(0,120),email:String(x?.email||'').trim().toLowerCase().slice(0,254),phone:String(x?.phone||'').replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'')});
const identityHash=(customer,quote)=>sha(JSON.stringify({customer,selection:quote.selection,billing:quote.billing}));
const validSecret=(row,attempt,secret)=>row?.attempt_id===attempt&&tokenRE.test(secret)&&equalHash(row.claim_hash,sha(secret));
// Request creation and status polling need separate limits. The former creates billable
// provider requests; the latter reads an already-created request and must not use up
// the same quota. Production deployments should replace the in-memory map with Redis.
const limits=new Map();
function throttle(req,kind){
 const key=kind+'|'+(kind==='status'?String(req.body?.attempt||'').slice(0,36):'')+'|'+String(req.ip||req.socket?.remoteAddress||'unknown').slice(0,120);
 const now=Date.now(),max=kind==='start'?12:260,windowMs=3600000;
 const p=limits.get(key)||{until:now+windowMs,count:0};
 if(now>p.until){p.until=now+windowMs;p.count=0;}
 p.count++;limits.set(key,p);
 if(limits.size>4000)limits.clear();
 if(p.count>max)throw fail(429,kind==='start'
  ?'Too many new KYC sessions. Do not create another verification; use your existing request or contact support.'
  :'Too many status checks. Please try again later.');
}
// Throttle provider reads by KYC request, not just IP. Do not cache failures as success.
const lastProviderCheck=new Map();
const providerMinGap=12000;

// Reads the provider's record for one request and confirms it belongs to this customer.
async function providerRecord(row){
 // Digio's DigiStudio Client Get Details API uses POST for /client/kyc/v2/{id}/response.
 const response=await request('/client/kyc/v2/'+encodeURIComponent(row.digio_request_id)+'/response',{method:'POST'});
 const obj=response?.response||response?.data||response||{};
 const providerId=String(obj?.id||obj?.request_details?.id||obj?.kyc_request?.id||'');
 if(providerId&&providerId!==row.digio_request_id)throw fail(502,'Digio request identity mismatch; contact support.');
 const providerEmail=String(obj?.customer_identifier||obj?.request_details?.customer_identifier||'').toLowerCase();
 if(providerEmail&&providerEmail!==String(row.customer_email).toLowerCase())throw fail(502,'Digio customer identity mismatch; contact support.');
 return response;
}
// Completion alone is not a successful identity check. Provider result must explicitly indicate verified/approved.
async function reconcile(db,row){
 if(!row||!row.digio_request_id||row.status==='verified')return row;
 const now=Date.now(),previous=lastProviderCheck.get(row.digio_request_id);
 // A fresh check of this provider request cannot be forced by repeated UI clicks.
 if(previous&&now-previous.at<providerMinGap){
  if(previous.error)throw fail(previous.code||503,previous.error);
  return row;
 }
 lastProviderCheck.set(row.digio_request_id,{at:now});
 let response;
 try{
  response=await providerRecord(row);
 }catch(e){
  lastProviderCheck.set(row.digio_request_id,{at:now,error:e.message,code:e.status});
  throw e;
 }
 const status=normalizeProvider(response);
 lastProviderCheck.set(row.digio_request_id,{at:now});
 if(status!==row.status){
  // Saving the details never blocks or fails the customer's verification. An
  // administrator can fetch them again if this copy did not go through.
  const details=status==='verified'?saveKycRecord(db,row,response).catch(e=>{console.error('[KYC record]',e.code||e.name)}):null;
  const {data,error}=await db.from('livance_digio_kyc').update({status,updated_at:new Date().toISOString(),...(status==='verified'?{verified_at:new Date().toISOString()}:{})}).eq('id',row.id).eq('status',row.status).select('*').single();
  await details;
  if(error)throw fail(503,'Unable to save verification status; apply SQL 016.');return data;
 }
 return row;
}

router.post('/admin/:id/approve',route(async(req,res)=>{
 if(process.env.VO_ADMIN_APPROVAL!=='true'||!idRE.test(req.params.id))throw fail(400,'Review unavailable.');
 const {user}=await asTeam(req,'kyc','edit'),db=checkoutDatabase();
 const {data,error}=await db.from('livance_digio_kyc').update({admin_approved_at:new Date().toISOString(),admin_approved_by:user.id})
  .eq('id',req.params.id).eq('status','verified').in('selection->>kind',['virtual_office','dedicated_desk']).is('admin_approved_at',null).select('id').maybeSingle();
 if(error||!data)throw fail(409,'Approval unavailable. Refresh records.');
 res.json({ok:true});
}));
// One row per paid customer: contact, service, payment, KYC, agreement and current stage.
const PAGE=100;
router.get('/admin',route(async(req,res)=>{
 await asTeam(req,'kyc');
 const db=checkoutDatabase(),page=Math.max(1,Math.min(500,Number.parseInt(req.query.page,10)||1)),manual=process.env.VO_ADMIN_APPROVAL==='true';
 const {data:orders,error}=await db.from('livance_checkout_orders')
  .select('id,attempt_id,guest_name,guest_email,guest_phone,member_email,billing,selection,kind,amount_paise,status,paid_at,razorpay_payment_id,guest_claimed_at')
  .eq('mode',checkoutMode).not('paid_at','is',null).order('paid_at',{ascending:false}).range((page-1)*PAGE,page*PAGE);
 if(error)throw fail(503,'Unable to load customers.');
 const rows=orders.slice(0,PAGE),attempts=rows.map(o=>o.attempt_id);
 const [kyc,docs,hints]=rows.length?await Promise.all([
  db.from('livance_digio_kyc').select('id,attempt_id,status,environment,consent_at,verified_at'+(manual?',admin_approved_at':'')).in('attempt_id',attempts),
  db.from('livance_vo_agreements').select('order_id,status,accepted_at,esign_verified_at,activated_at').in('order_id',rows.map(o=>o.id)),
  kycHints(db,attempts)
 ]):[{data:[]},{data:[]},{state:kycStorageReady()?'ready':'key_missing',rows:[]}];
 if(kyc.error||docs.error)throw fail(503,'Unable to load onboarding records.');
 const by=(list,key)=>new Map(list.map(x=>[x[key],x]));
 const kycs=by(kyc.data,'attempt_id'),agreements=by(docs.data,'order_id'),saved=by(hints.rows,'attempt_id');
 res.set('Cache-Control','private, no-store').json({page,more:orders.length>PAGE,storage:hints.state,rows:rows.map(o=>{
  const k=kycs.get(o.attempt_id),h=saved.get(o.attempt_id);
  return {id:o.attempt_id,order_id:o.id,name:o.guest_name||o.billing?.name||'',email:o.guest_email||o.member_email||'',phone:o.guest_phone||'',
   billing:{name:o.billing?.name||'',gstin:o.billing?.gstin||'',address:o.billing?.address||''},
   kind:o.kind,centre:o.selection?.centre||'',plan:o.selection?.params?.plan||'',business:o.selection?.business||'',
   amount_paise:o.amount_paise,payment_status:o.status,paid_at:o.paid_at,payment_id:o.razorpay_payment_id,
   kyc_id:k?.id||null,kyc:k?.status||(policyForServiceSafe(o.kind)?.kyc?'not_started':'not_required'),consent_at:k?.consent_at||null,verified_at:k?.verified_at||null,
   claimed:!!o.guest_claimed_at,needs_approval:manual&&policyForServiceSafe(o.kind)?.manualApproval===true&&k?.status==='verified'&&!k.admin_approved_at,
   saved:h?{aadhaar_last4:h.aadhaar_last4,pan_last4:h.pan_last4,at:h.updated_at}:null,
   ...clientStages(o,k,agreements.get(o.id),{manual})};
 })});
}));
const policyForServiceSafe=kind=>{try{return policyForService(kind)}catch{return null}};
async function adminKyc(req,level='edit'){
 const actor=await asTeam(req,'kyc',level);
 if(!idRE.test(req.params.id))throw fail(400,'Invalid customer reference.');
 return {actor,db:checkoutDatabase()};
}
// Ask Digio again: updates a waiting verification, or fetches details not saved yet.
router.post('/admin/:id/sync',route(async(req,res)=>{
 const {db}=await adminKyc(req);
 const {data:row,error}=await db.from('livance_digio_kyc').select('*').eq('attempt_id',req.params.id).maybeSingle();
 if(error)throw fail(503,'Unable to load this verification.');
 if(!row)throw fail(404,'This customer has not started KYC.');
 if(row.environment!==env())throw fail(409,'This verification belongs to another environment.');
 let saved='not_verified',current=row;
 if(row.status!=='verified')current=await reconcile(db,row);
 if(row.status==='verified')saved=await saveKycRecord(db,row,await providerRecord(row));
 else if(current.status==='verified')saved=(await kycHints(db,[row.attempt_id])).rows.length?'saved':'failed';
 const problem={key_missing:'Set KYC_DATA_KEY on the server.',table_missing:'Run sql/LIVANCE_COMPLETE.sql in Supabase first.',failed:'The details could not be saved. Try again.',no_details:'Digio returned no Aadhaar or PAN details for this customer.'}[saved];
 if(problem)throw fail(503,problem);
 res.set('Cache-Control','no-store').json({status:current.status,saved:saved==='saved'});
}));
router.post('/admin/:id/details',route(async(req,res)=>{
 const {actor,db}=await adminKyc(req);
 res.set('Cache-Control','no-store').json(await openKycRecord(db,req.params.id,actor.user));
}));
// Documents and timeline of one customer.
router.get('/admin/:id/file',route(async(req,res)=>{
 const {db}=await adminKyc(req,'view');
 res.set('Cache-Control','private, no-store').json(await clientFile(db,req.params.id));
}));
// Digio "Download Media": GET /client/kyc/v2/media/{execution_request_id}?doc_type=AADHAAR|PAN
async function media(id,docType){
 if(!configured())throw fail(503,'Digio KYC is not configured.');
 const reply=await fetch(host()+'/client/kyc/v2/media/'+encodeURIComponent(id)+'?doc_type='+docType,{headers:{Authorization:'Basic '+Buffer.from(process.env.DIGIO_CLIENT_ID+':'+process.env.DIGIO_CLIENT_SECRET).toString('base64')},signal:AbortSignal.timeout(20000)}).catch(()=>{throw fail(503,'Digio did not respond. Try again in a minute.')});
 if(!reply.ok){console.error('[digio media]',reply.status);throw fail(502,[401,403].includes(reply.status)?'Digio has not enabled document download for this account. Ask Digio support to enable the Media API.':'Digio could not provide this document. Try again later.');}
 if(Number(reply.headers.get('content-length'))>15e6)throw fail(502,'This document is too large to open here.');
 return Buffer.from(await reply.arrayBuffer());
}
router.post('/admin/:id/documents/:type',route(async(req,res)=>{
 const {actor,db}=await adminKyc(req);
 const file=await clientDocument(db,req.params.id,req.params.type,actor.user,{record:providerRecord,media});
 res.set({'Content-Type':file.mime,'Content-Disposition':`attachment; filename="${file.filename}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}).send(file.bytes);
}));
async function openOrder(db,attempt){
 const {data:order,error}=await db.from('livance_checkout_orders').select('id,attempt_id,kind,status,paid_at,guest_name,guest_email,guest_claim_hash,guest_claimed_at').eq('attempt_id',attempt).eq('mode',checkoutMode).maybeSingle();
 if(error)throw fail(503,'Unable to load this customer.');
 if(!order?.guest_claim_hash||order.status!=='paid'||!order.paid_at)throw fail(409,'Only a paid booking can be continued.');
 return order;
}
// The customer's private link to continue. It replaces any link sent by email earlier, and
// still needs the customer's own confirmed email before an account can be linked.
router.post('/admin/:id/link',route(async(req,res)=>{
 const {actor,db}=await adminKyc(req),order=await openOrder(db,req.params.id);
 if(order.guest_claimed_at)throw fail(409,'This customer already has an account. They can sign in.');
 await logAccess(db,order.attempt_id,actor.user,'link');
 const secret=randomBytes(32).toString('base64url');
 const {error}=await db.from('livance_checkout_orders').update({guest_recovery_hash:sha(secret)}).eq('id',order.id);
 if(error)throw fail(503,'Unable to create the link.');
 const base=(process.env.PUBLIC_SITE_URL||'https://livance.co.in').replace(/\/$/,'');
 res.set('Cache-Control','no-store').json({url:`${base}/onboarding?order=${order.id}#livance_onboarding=${order.id}.${secret}`});
}));
// A rejected or stuck verification gets a new Digio request. Verified customers are never reset.
router.post('/admin/:id/reset',route(async(req,res)=>{
 const {actor,db}=await adminKyc(req),order=await openOrder(db,req.params.id);
 if(!requiresDigio({kind:order.kind}))throw fail(400,'This service does not need KYC.');
 const {data:row,error}=await db.from('livance_digio_kyc').select('*').eq('attempt_id',order.attempt_id).maybeSingle();
 if(error)throw fail(503,'Unable to load this verification.');
 if(!row)throw fail(404,'This customer has not started KYC.');
 if(row.environment!==env())throw fail(409,'This verification belongs to another environment.');
 // Ask Digio first, so a customer who has just finished is not sent back to the start.
 const current=row.status==='rejected'?row:await reconcile(db,row);
 if(current.status==='verified')throw fail(409,'This customer is already verified.');
 await logAccess(db,order.attempt_id,actor.user,'reset');
 const provider=await request('/client/kyc/v2/request/with_template',{method:'POST',body:JSON.stringify({customer_identifier:row.customer_email,customer_name:row.customer_name,template_name:process.env.DIGIO_KYC_TEMPLATE,notify_customer:false,generate_access_token:true,reference_id:'lv_'+order.attempt_id.replaceAll('-','')+'_'+Date.now().toString(36)})});
 const id=String(provider?.id||provider?.request_id||provider?.kyc_request_id||provider?.data?.id||'');
 if(!/^KID[A-Za-z0-9_-]{6,}$/.test(id))throw fail(502,'Digio returned an unexpected KYC request ID.');
 const {data:next,error:saveError}=await db.from('livance_digio_kyc').update({digio_request_id:id,status:'pending',updated_at:new Date().toISOString()}).eq('id',row.id).eq('digio_request_id',row.digio_request_id).neq('status','verified').select('id').maybeSingle();
 if(saveError||!next)throw fail(409,'This verification changed while restarting. Refresh and check.');
 res.set('Cache-Control','no-store').json({status:'pending'});
}));
router.get('/config',(_req,res)=>res.set('Cache-Control','no-store').json({required_for_virtual_office:true,required_services:Object.keys(SERVICE_POLICIES).filter(kind=>SERVICE_POLICIES[kind].kyc),enabled:configured(),environment:env(),reason:configured()?null:'Configure Digio credentials and the DigiStudio KYC template on the server.'}));
// Limit each database operation. Only repeat reads, never repeat a provider start.
async function dbStep(stage,build,{read=false,ms=3000}={}){
 const started=Date.now();
 for(let n=0;n<(read?2:1);n++){
  const signal=AbortSignal.timeout(ms);
  let result;
  try{result=await build(signal).retry(false)}
  catch{result={error:{code:'NETWORK'}}}
  const {error,status}=result;
  if(!error)return result;
  const code=signal.aborted?'TIMEOUT':/^[0-9A-Z_]{1,15}$/.test(error.code||'')?error.code:'NETWORK';
  console.warn('[KYC]',stage,code,'ms',Date.now()-started);
  if(!read||n||!(code==='TIMEOUT'||code==='NETWORK'||status>=500)){
   result.diagnostic='KYC-'+stage+'-'+code;
   return result;
  }
 }
}
function unavailable(result,message){
 return Object.assign(fail(503,message),{diagnostic:result.diagnostic});
}
router.post('/start',route(async(req,res)=>{
 throttle(req,'start');
 if(!configured())throw fail(503,'Digio has not been configured.');
 const b=req.body||{},attempt=String(b.attempt||''),secret=String(b.claim_token||'');
 if(!idRE.test(attempt)||!tokenRE.test(secret)||b.consent!==true)throw fail(400,'Consent and a valid paid verification session are required.');
 const db=checkoutDatabase();
 // Resolve customer and plan from the trusted, verified paid order. Never trust
 // the caller's arbitrary customer/selection fields when creating KYC.
 const early=findSession(db,attempt);
 const orderResult=await dbStep('ORDER',signal=>db.from('livance_checkout_orders').select('*').eq('attempt_id',attempt).abortSignal(signal).maybeSingle(),{read:true});
 const {data:paidOrder,error:paidError}=orderResult;
 if(paidError)throw unavailable(orderResult,'Paid checkout lookup is unavailable.');
 if(!paidOrder||paidOrder.mode!==checkoutMode||paidOrder.status!=='paid'||!paidOrder.paid_at||!paidOrder.razorpay_payment_id)throw fail(409,'Complete verified payment before starting KYC.');
 if(!paidOrder.guest_claim_hash||!(equalHash(paidOrder.guest_claim_hash,sha(secret))||equalHash(paidOrder.guest_recovery_hash,sha(secret))))throw fail(404,'Paid checkout not found.');
 if((paidOrder.mode==='test'&&env()!=='sandbox')||paidOrder.mode==='live'&&env()!==(trial?'sandbox':'production'))throw fail(409,'Live verification is unavailable. Your payment is saved. Contact Livance.');
 const customer=normPerson({name:paidOrder.guest_name,email:paidOrder.guest_email,phone:paidOrder.guest_phone});
 if(customer.name.length<2||!validEmail(customer.email)||!/^[6-9]\d{9}$/.test(customer.phone))throw fail(409,'Paid booking customer information is incomplete.');
 const quote={selection:paidOrder.selection,billing:paidOrder.billing};
 if(!requiresDigio(quote.selection))throw fail(400,'This service does not require Digio KYC.');
 // The in-flight promise is discarded on both failure and success.
 // Reuse an existing request before acquiring a short cross-instance lease.
 const key=paidOrder.id;
 let pending=starts.get(key);
 if(!pending){
  pending=getOrCreateSession(db,attempt,customer,quote,secret,paidOrder,early).finally(()=>starts.delete(key));
  starts.set(key,pending);
 }
 const session=await pending;
 res.set('Cache-Control','no-store').status(session.resumed?200:201).json(session);
}));
const starts=new Map();
const findSession=(db,attempt)=>dbStep('LOOKUP',signal=>db.from('livance_digio_kyc').select('id,environment,identity_hash,digio_request_id,customer_email,status').eq('attempt_id',attempt).abortSignal(signal).maybeSingle(),{read:true});
async function getOrCreateSession(db,attempt,customer,quote,secret,paidOrder,early){
 const proof=identityHash(customer,quote);
 let lookup=await early;
 // Without the reservation column, look again so a request created a moment ago is reused.
 if(!lookup.data&&paidOrder.kyc_requested_at===undefined)lookup=await findSession(db,attempt);
 const {data:existing,error:oldError}=lookup;
 if(oldError)throw unavailable(lookup,'Unable to read the KYC record. Check database access.');
 if(existing){if(existing.environment!==env())throw fail(409,"This verification belongs to another environment. Contact Livance.");if(!equalHash(existing.identity_hash,proof))throw fail(409,'Plan or identity details have changed. Start a new verification session.');
  return {id:existing.id,request_id:existing.digio_request_id,identifier:existing.customer_email,status:existing.status,environment:env(),resumed:true};}
 // Compare-and-set using the existing optional timestamp. An abandoned start
 // expires. Never stamp an unpaid order or overwrite another worker's lease.
 const previous=paidOrder.kyc_requested_at;
 const stamp=new Date().toISOString();
 const busy=()=>fail(409,'A verification was started recently. Check status in a minute. Do not pay again.');
 if(previous!==undefined){
  if(previous && Date.now()-Date.parse(previous)<60000)throw busy();
  const update=db.from('livance_checkout_orders').update({kyc_requested_at:stamp}).eq('id',paidOrder.id).eq('status','paid');
  const result=await dbStep('RESERVE',signal=>(previous===null?update.is('kyc_requested_at',null):update.eq('kyc_requested_at',previous)).select('id').abortSignal(signal).maybeSingle());
  if(result.error)throw unavailable(result,'Unable to reserve verification. Check database access.');
  if(!result.data)throw busy();
 }
 const referenceId='lv_'+attempt.replaceAll('-','');
 let provider;
 try{
 provider=await request('/client/kyc/v2/request/with_template',{method:'POST',body:JSON.stringify({customer_identifier:customer.email,customer_name:customer.name,template_name:process.env.DIGIO_KYC_TEMPLATE,notify_customer:false,generate_access_token:true,reference_id:referenceId})});
 }catch(error){
  if(error.definiteRejection && previous!==undefined){
   await dbStep('RELEASE',signal=>db.from('livance_checkout_orders').update({kyc_requested_at:null}).eq('id',paidOrder.id).eq('kyc_requested_at',stamp).abortSignal(signal));
  }
  if(!error.status){
   const code=error.name==='TimeoutError'?'TIMEOUT':String(error.cause?.code||'NETWORK');
   throw Object.assign(fail(503,'Digio did not confirm the request. Contact Livance before retrying. Your payment is saved.'),{diagnostic:'DIGIO-START-'+(/^[A-Z_0-9]{1,28}$/.test(code)?code:'NETWORK')});
  }
  throw error;
 }
 const requestId=String(provider?.id||provider?.request_id||provider?.kyc_request_id||provider?.data?.id||'');
 if(!/^KID[A-Za-z0-9_-]{6,}$/.test(requestId))throw fail(502,'Digio returned an unexpected KYC request ID. Check workflow configuration.');
 const save=()=>dbStep('SAVE',signal=>db.from('livance_digio_kyc').insert({attempt_id:attempt,claim_hash:sha(secret),identity_hash:proof,customer_email:customer.email,customer_phone:customer.phone,customer_name:customer.name,selection:quote.selection,billing:quote.billing,digio_request_id:requestId,status:'pending',consent_at:new Date().toISOString(),environment:env()}).select('id').abortSignal(signal).single());
 let saved=await save();
 let {data:created,error}=saved;
 // Retry the same unique request ID, never the billable Digio call.
 if(error && (!error.code || /^08|^53|^57/.test(error.code))){
  saved=await save();({data:created,error}=saved);
 }
 if(error?.code==='23505'){
  const {data:other}=await dbStep('RECOVER',signal=>db.from('livance_digio_kyc').select('*').eq('attempt_id',attempt).abortSignal(signal).maybeSingle());
  if(other?.environment===env()&&equalHash(other.identity_hash,proof))return {id:other.id,request_id:other.digio_request_id,identifier:other.customer_email,status:other.status,environment:env(),resumed:true};
 }
 if(error)throw unavailable(saved,'Digio request was created but could not be saved. Contact support to avoid duplicate KYC charges.');
 return {id:created.id,request_id:requestId,identifier:customer.email,status:'pending',environment:env(),access_token:provider?.access_token||provider?.token_id||provider?.data?.access_token||null};
}
router.post('/status',route(async(req,res)=>{
 throttle(req,'status');
 const attempt=String(req.body?.attempt||''),secret=String(req.body?.claim_token||'');
 if(!idRE.test(attempt)||!tokenRE.test(secret))throw fail(400,'Invalid verification session.');
 const db=checkoutDatabase(),kycRead=db.from('livance_digio_kyc').select('*').eq('attempt_id',attempt).maybeSingle().then(r=>r);
 const {data:errorOrder,error:paidError}=await db.from('livance_checkout_orders').select('status,paid_at,razorpay_payment_id,guest_claim_hash,guest_recovery_hash').eq('attempt_id',attempt).maybeSingle();
 if(paidError||!errorOrder||errorOrder.status!=='paid'||!errorOrder.paid_at||!errorOrder.razorpay_payment_id||
   !(equalHash(errorOrder.guest_claim_hash,sha(secret))||equalHash(errorOrder.guest_recovery_hash,sha(secret))))throw fail(404,'Paid checkout not found.');
 const {data,error}=await kycRead;
 if(error)throw fail(503,'Unable to load Digio verification.');if(!data)throw fail(404,'Verification not found.');
 if(data.environment!==env())throw fail(409,'Verification environment mismatch. Contact Livance.');
 let row=await reconcile(db,data);
 res.set('Cache-Control','no-store').json({status:row.status,verified_at:row.verified_at||null,request_id:row.digio_request_id});
}));
export async function ensureVerifiedKyc(db,{attempt,secret,customer,quote}){
 if(!requiresDigio(quote.selection))return null;
 if(!configured())throw fail(503,'Digio verification is not configured.');
 const person=normPerson(customer),{data,error}=await db.from('livance_digio_kyc').select('*').eq('attempt_id',attempt).maybeSingle();
 if(error||!data)throw fail(409,'Complete Digio KYC during post-payment onboarding.');
 if(!validSecret(data,attempt,secret)||!equalHash(data.identity_hash,identityHash(person,quote))||data.environment!==env())throw fail(409,'Identity or plan details changed after KYC. Start verification again.');
 if(Date.now()-Date.parse(data.consent_at)>48*3600000)throw fail(409,'KYC verification expired; start again.');
 const current=await reconcile(db,data);
 if(current.status!=='verified')throw fail(409,'Digio KYC is not yet verified. Complete verification or contact support for a review.');
 return current;
}
router.use((err,_req,res,_next)=>{console.error('[digio KYC]',err.status||500,err.diagnostic||err.name);res.status(err.status||500).json({error:err.status?err.message:'Digio verification is temporarily unavailable.',diagnostic_id:err.diagnostic});});
export default router;
