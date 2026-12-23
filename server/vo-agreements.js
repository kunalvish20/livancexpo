/** Post-payment agreement/eSign adapter. Fail closed until approved Digio templates exist. */
import {readFile} from 'node:fs/promises';
import {trial} from './env.js';
const bucket=trial?'livance-trial-agreements':'livance-signed-agreements';
const sandboxPdf=()=>trial||process.env.RAZORPAY_MODE==='test'&&checkoutMode==='test'&&process.env.DIGIO_ENV==='sandbox'&&process.env.NODE_ENV!=='production'&&!process.env.VERCEL;
import {digest as pdfHash,fillAgreement} from './agreement-pdf.js';
import {Router} from 'express';
import {createHash,timingSafeEqual} from 'node:crypto';
import {demoMode,checkoutDatabase,checkoutUser,checkoutMode} from './checkout.js';
const router=Router();
const route=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const sha=v=>createHash('sha256').update(String(v)).digest('hex');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&/^[a-f0-9]{64}$/.test(a)&&/^[a-f0-9]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const digioBase=()=>process.env.DIGIO_ENV==='production'?'https://api.digio.in':'https://ext.digio.in:444';
const ready=()=>!!(process.env.DIGIO_CLIENT_ID&&process.env.DIGIO_CLIENT_SECRET&&process.env.DIGIO_ESIGN_TEMPLATE_ID&&process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION&&/^[a-zA-Z0-9_-]+$/.test(process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION)&&(sandboxPdf()||demoMode()||process.env.DIGIO_AGREEMENT_LEGAL_APPROVED==='true'));
export const agreementConfigured=ready;
async function digio(path,{binary=false,...options}={}){
 if(!ready())throw fail(503,'An approved Digio agreement template and review document must be configured first.');
 const step=binary?'download':options.body?'upload':'status';
 const r=await fetch(digioBase()+path,{...options,headers:{Authorization:'Basic '+Buffer.from(process.env.DIGIO_CLIENT_ID+':'+process.env.DIGIO_CLIENT_SECRET).toString('base64'),...(options.body?{'Content-Type':'application/json'}:{}),...options.headers},signal:AbortSignal.timeout(15000)}).catch(err=>{
  throw fail(503,'Digio '+step+' '+(err.name==='TimeoutError'?'timed out':'connection failed')+'. Payment saved. Check signing status before retrying.');
 });
 if(!r.ok)throw Object.assign(fail(r.status===429?429:502,'Digio '+step+' failed (HTTP '+r.status+'). Payment saved. '+([401,403].includes(r.status)?'Contact Livance to check eSign access.':'Check status before retrying.')),{rejected:[400,401,403,404,422,429].includes(r.status)});
 return binary?Buffer.from(await r.arrayBuffer()):r.json();
}
async function paid(req,db){
 const orderId=String(req.body?.order_id||''),secret=String(req.body?.claim_token||'');
 if(!UUID.test(orderId)||!TOKEN.test(secret))throw fail(400,'Valid paid guest onboarding session required.');
 const {data:order,error}=await db.from('livance_checkout_orders').select('*').eq('id',orderId).eq('mode',checkoutMode).maybeSingle();
 if(error)throw fail(503,'Unable to retrieve order.');
 if(!order||!eq(sha(secret),order.guest_claim_hash)&&!eq(sha(secret),order.guest_recovery_hash))throw fail(404,'Order not found.');
 if((order.kind!=='virtual_office'&&!(order.kind==='dedicated_desk'))||order.status!=='paid'||!order.paid_at||!order.razorpay_payment_id)throw fail(409,'A verified paid agreement order is required.');
 const {data:kyc,error:ke}=await db.from('livance_digio_kyc').select(process.env.VO_ADMIN_APPROVAL==='true'?'status,admin_approved_at,environment':'status,environment').eq('attempt_id',order.attempt_id).maybeSingle();
 if(ke)throw fail(503,'Cannot verify KYC approval.');
 if(order.mode==='test'&&(kyc?.environment!=='sandbox'||process.env.DIGIO_ENV!=='sandbox'))throw fail(409,'Test agreements require sandbox KYC and signing.');
 if(kyc?.status!=='verified'||order.mode==='live'&&(kyc.environment!==process.env.DIGIO_ENV||process.env.DIGIO_ENV!==(trial?'sandbox':'production'))||process.env.VO_ADMIN_APPROVAL==='true'&&!kyc.admin_approved_at)throw fail(409,'Approved Digio KYC is required before agreement signing.');
 return order;
}
async function record(db,orderId){const {data,error}=await db.from('livance_vo_agreements').select('*').eq('order_id',orderId).maybeSingle();if(error)throw fail(503,'Apply SQL migration 021.');return data;}
const view=x=>x?{id:x.id,status:x.status,review_hash:x.review_url?.startsWith("private:")?x.review_url.slice(8):null,template_version:x.template_version,reviewed_at:x.reviewed_at,accepted_at:x.accepted_at,sign_requested:!!x.digio_document_id,signed:!!x.esign_verified_at,activated:!!x.activated_at}:null;
router.post('/status',route(async(req,res)=>{
 const db=checkoutDatabase(),order=await paid(req,db),doc=await record(db,order.id);
 res.set('Cache-Control','no-store').json({trial,configured:ready(),agreement:view(doc),next:doc?.activated_at?'account':!doc?'prepare':!doc.accepted_at?'review':!doc.digio_document_id?'esign':'status'});
}));
router.post('/prepare',route(async(req,res)=>{
 const db=checkoutDatabase(),order=await paid(req,db);
 if(!ready())throw fail(503,'Approved agreement template, version and preview PDF are required before accepting customer consent.');
 const version=process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION;
 const current=await record(db,order.id);
 if(current){if(current.template_id!==process.env.DIGIO_ESIGN_TEMPLATE_ID||current.template_version!==process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION)throw fail(409,'Agreement version changed. Contact Livance for a new approved version.');return res.set('Cache-Control','no-store').json(view(current));}
 const storage=db.storage.from(bucket);
 const prefix=order.kind==='dedicated_desk'?'desk-':'';
 let bytes;
 if(sandboxPdf()&&order.kind==='virtual_office'){
  const {sandboxAgreement}=await import('./sandbox-agreement.js');
  bytes=await sandboxAgreement(order);
 }else{
 const template=sandboxPdf()?{data:new Blob([await readFile(new URL('../sandbox/templates/'+prefix+'v1.pdf',import.meta.url))])}:await storage.download('templates/'+prefix+version+'.pdf');
 if(template.error||!template.data)throw fail(503,'The approved PDF is being prepared. Contact Livance with your booking reference.');
 bytes=await fillAgreement(await template.data.arrayBuffer(),order);
 }
 const hash=pdfHash(bytes);
 const result=await storage.upload(order.id+'/review-'+hash+'.pdf',bytes,{contentType:'application/pdf',upsert:false});
 if(result.error&&!/already exists|duplicate/i.test(result.error.message))throw fail(503,'Unable to store agreement securely.');
 const {data,error}=await db.from('livance_vo_agreements').upsert({order_id:order.id,template_id:process.env.DIGIO_ESIGN_TEMPLATE_ID,template_version:process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION,review_url:"private:"+hash},{onConflict:'order_id',ignoreDuplicates:true}).select('*').maybeSingle();
 if(error)throw fail(503,'Unable to prepare agreement.');
 res.set('Cache-Control','no-store').json(view(data||await record(db,order.id)));
}));
async function reviewFile(db,order,doc){
 if(!/^private:[a-f0-9]{64}$/.test(doc?.review_url||''))throw fail(409,'This earlier agreement needs review by Livance.');
 const hash=doc.review_url.slice(8);
 const {data,error}=await db.storage.from(bucket).download(order.id+'/review-'+hash+'.pdf');
 if(error||!data)throw fail(503,'Agreement file unavailable.');
 const bytes=Buffer.from(await data.arrayBuffer());
 if(pdfHash(bytes)!==hash)throw fail(409,'Review document changed. Contact Livance.');
 return bytes;
}
router.post('/preview',route(async(req,res)=>{
 const db=checkoutDatabase(),order=await paid(req,db),doc=await record(db,order.id);
 const bytes=await reviewFile(db,order,doc);
 if(!doc.reviewed_at){
  const {error}=await db.from('livance_vo_agreements').update({reviewed_at:new Date().toISOString()}).eq('id',doc.id);
  if(error)throw fail(503,'Could not register agreement review.');
 }
 res.set({'Content-Type':'application/pdf','Cache-Control':'private,no-store'}).send(bytes);
}));
router.post('/accept',route(async(req,res)=>{
 const db=checkoutDatabase(),order=await paid(req,db),doc=await record(db,order.id);
 if(!doc||!ready()||doc.template_id!==process.env.DIGIO_ESIGN_TEMPLATE_ID||doc.template_version!==process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION)throw fail(409,'Agreement review is not ready.');
 if(!doc.reviewed_at||doc.review_url!=="private:"+req.body?.hash||req.body?.consent!==true||req.body?.version!==doc.template_version)throw fail(400,'Explicit consent to the correct agreement version is required.');
 if(doc.accepted_at)return res.set('Cache-Control','no-store').json(view(doc));
 const now=new Date().toISOString();
 const {data,error}=await db.from('livance_vo_agreements').update({accepted_at:now,status:'accepted',updated_at:now}).eq('id',doc.id).is('accepted_at',null).select('*').maybeSingle();
 if(error)throw fail(503,'Unable to save agreement acceptance.');
 res.set('Cache-Control','no-store').json(view(data||await record(db,order.id)));
}));
router.post('/request-sign',route(async(req,res)=>{
 const db=checkoutDatabase(),order=await paid(req,db),doc=await record(db,order.id);
 if(!ready()||!doc?.accepted_at)throw fail(409,'Review and accept the approved agreement before Aadhaar eSign.');
 const session={environment:process.env.DIGIO_ENV,identifier:order.guest_email};
 if(doc.digio_document_id)return res.set('Cache-Control','no-store').json({...session,request_id:doc.digio_document_id,resumed:true});
 const person=String(order.guest_name||'').replace(/[<>";=%!*+?]/g,'').slice(0,100);
 if(doc.template_id!==process.env.DIGIO_ESIGN_TEMPLATE_ID||doc.template_version!==process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION)throw fail(409,'Template changed. Contact Livance before signing.');
 const file=await reviewFile(db,order,doc);
 const payload={file_name:'Livance-'+order.id+'.pdf',file_data:file.toString('base64'),
  reference_id:order.id,expire_in_days:7,notify_signers:!trial,send_sign_link:!trial,generate_access_token:true,
  signers:[{identifier:order.guest_email,name:person,sign_type:'aadhaar'}]};
 const lock=await db.from('livance_vo_agreements').update({esign_requested_at:new Date().toISOString()}).eq('id',doc.id).is('esign_requested_at',null).eq('status','accepted').select('id').maybeSingle();
 if(lock.error||!lock.data)throw fail(409,'Signing request in progress. Check status before retrying.');
 let reply;
 try{reply=await digio('/v2/client/document/uploadpdf',{method:'POST',body:JSON.stringify(payload)});}
 catch(e){
  if(e.rejected)await db.from('livance_vo_agreements').update({esign_requested_at:null}).eq('id',doc.id).is('digio_document_id',null);
  throw e;
 }
 const id=String(reply?.id||reply?.document_id||reply?.data?.id||'');
 if(!/^DID[A-Za-z0-9_-]{8,}$/.test(id))throw fail(502,'Digio did not return a valid document reference. Contact support before retrying.');
 const {error}=await db.from('livance_vo_agreements').update({digio_document_id:id,esign_requested_at:new Date().toISOString(),status:'sign_requested',updated_at:new Date().toISOString()}).eq('id',doc.id).is('digio_document_id',null);
 if(error)throw fail(503,'Signing request created but its ID could not be stored. Contact Livance; do not restart signing.');
 res.set('Cache-Control','no-store').json({...session,request_id:id,access_token:reply.access_token||reply.token_id||reply.data?.access_token,notified_email:!trial});
}));
router.post('/verify-sign',route(async(req,res)=>{
 const db=checkoutDatabase(),order=await paid(req,db),doc=await record(db,order.id);
 if(!doc?.digio_document_id||!doc.accepted_at)throw fail(409,'A signed agreement request is required.');
 if(trial&&doc.esign_verified_at&&doc.signed_storage_key)return res.json({status:'trial_signed'});
 if(doc.activated_at)return res.set('Cache-Control','no-store').json({status:'activated'});
 const provider=await digio('/v2/client/document/'+encodeURIComponent(doc.digio_document_id));
 if(String(provider?.id||provider?.document_id||'')!==doc.digio_document_id)throw fail(502,'Signing document identity mismatch.');
 if(String(provider.agreement_status||provider.status||'').toLowerCase()!=='completed')return res.set('Cache-Control','no-store').json({status:'pending',provider_status:String(provider.status||'unknown')});
 const signers=provider.signing_parties||provider.signers||[];
 if(!Array.isArray(signers)||!signers.length||!signers.some(s=>String(s.identifier||s.email||'').toLowerCase()===String(order.guest_email).toLowerCase()&&(!s.sign_type||String(s.sign_type).toLowerCase()==='aadhaar')&&['signed','completed'].includes(String(s.status||s.signing_status||s.signature_status||'').toLowerCase())))throw fail(409,'Waiting for authenticated signer confirmation.');
 const file=await digio('/v2/client/document/download?document_id='+encodeURIComponent(doc.digio_document_id),{binary:true});
 if(file.length<100||file.subarray(0,5).toString()!=='%PDF-')throw fail(502,'Provider signed PDF download is invalid.');
 const storageKey=order.id+'/'+doc.digio_document_id+'.pdf';
 const {error:storeError}=await db.storage.from(bucket).upload(storageKey,file,{contentType:'application/pdf',upsert:false});
 if(storeError&&!/already exists/i.test(storeError.message||''))throw fail(503,'Unable to securely store signed agreement.');
 const digest=createHash('sha256').update(file).digest('hex');
 const {error:writeError}=await db.from('livance_vo_agreements').update({esign_verified_at:new Date().toISOString(),signed_storage_key:storageKey,signed_sha256:digest,status:'signed',updated_at:new Date().toISOString()}).eq('id',doc.id).is('esign_verified_at',null);
 if(writeError)throw fail(503,'Unable to record verified signed document.');
 if(trial)return res.set('Cache-Control','no-store').json({status:'trial_signed'});
 const {data:activated,error:activationError}=await db.rpc('livance_activate_signed_virtual_office',{p_order_id:order.id});
 if(activationError)throw fail(503,'Signature verified; service activation needs review.');
 res.set('Cache-Control','no-store').json({status:'activated',activated_at:activated});
}));
// Private signed-agreement download; claim must be associated with the signed-in user.
router.get('/my/:orderId/signed-pdf',route(async(req,res)=>{
 const user=await checkoutUser(req),db=checkoutDatabase(),orderId=String(req.params.orderId||'');
 if(!UUID.test(orderId))throw fail(404,'Signed agreement not found.');
 const {data:order,error:orderError}=await db.from('livance_checkout_orders').select('id,user_id,kind,status').eq('id',orderId).eq('mode',checkoutMode).maybeSingle();
 if(orderError||!order||order.user_id!==user.id||(order.kind!=='virtual_office'&&!(order.kind==='dedicated_desk'))||order.status!=='paid')throw fail(404,'Signed agreement not found.');
 const agreement=await record(db,orderId);
 if((!trial&&!agreement?.activated_at)||!agreement?.esign_verified_at||!agreement.signed_storage_key)throw fail(404,'Signed agreement is not available.');
 const {data:file,error}=await db.storage.from(bucket).download(agreement.signed_storage_key);
 if(error||!file)throw fail(503,'Signed agreement storage is unavailable.');
 const bytes=Buffer.from(await file.arrayBuffer());
 if(createHash('sha256').update(bytes).digest('hex')!==agreement.signed_sha256)throw fail(503,'Signed agreement integrity verification failed.');
 res.set({'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="livance-signed-agreement-${orderId}.pdf"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}).send(bytes);
}));
router.use((err,_req,res,_next)=>{console.error('[VO agreement]',err.status||500,err.message);res.status(err.status||500).json({error:err.status?err.message:'Agreement signing is temporarily unavailable.'});});
export default router;
