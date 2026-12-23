// Guest checkout is an additive adapter over the existing, server-authoritative
// Razorpay/Supabase checkout. No public Supabase access to payment tables.
import {trial,localRupee,digioIssue} from './env.js';
import {isDeepStrictEqual} from 'node:util';
import {Router} from 'express';
import {policyForService,nextOnboardingAction} from './service-onboarding-policy.js';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {smtpConfigured,smtpSend} from './smtp-mailer.js';
import {applyGuestCoupon} from './discounts.js';
import {buildGuestPdf,sellerConfigured} from './pdf-receipt.js';
import {asTeam} from './identity.js';
import {can} from '../shared/team-access.js';
import {readCatalogue} from './catalogue-cache.js';
import {issuePreparedOrder,readPreparedOrder} from './prepared-order.js';
import {demoMode,checkoutReady,checkoutSetupIssue,pricedCheckout,checkoutDatabase,checkoutMode,checkoutKeyId,razorpayCall,reconcileCheckoutOrder,verifyCheckoutSignature,checkoutUser} from './checkout.js';

const router=Router(),MAX_ATTEMPTS=30,rate=new Map();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=t=>createHash('sha256').update(String(t)).digest('hex');
const secureEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const token=()=>randomBytes(32).toString('base64url');
const validToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const text=(x,n=120)=>String(x??'').trim().slice(0,n);
const normalEmail=x=>text(x,254).toLowerCase();
const digits=x=>String(x||'').replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'');
const recipient=x=>/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x);
const safeOrder=x=>({id:x.id,hold_until:x.hold_until,status:x.status,kind:x.kind,mode:x.mode,key_id:checkoutKeyId,currency:x.currency,amount_paise:x.amount_paise,
  selection:x.selection,quote:x.quote,razorpay_order_id:x.razorpay_order_id,razorpay_payment_id:x.razorpay_payment_id,
  paid_at:x.paid_at,booking_request_id:x.booking_request_id,claimed:!!x.user_id});
function gate(req){
 const key=req.route.path+'|'+String(req.ip||req.socket?.remoteAddress||'unknown').slice(0,130),now=Date.now();
 if(rate.size>7000)rate.clear();const item=rate.get(key)||{end:now+3600000,count:0};
 if(now>item.end){item.end=now+3600000;item.count=0;}item.count++;rate.set(key,item);
 if(item.count>MAX_ATTEMPTS)throw fail(429,'Too many checkout attempts. Please retry later.');
}
function configIssue(){if(!checkoutReady())return checkoutSetupIssue();if(digioIssue())return digioIssue();if(!process.env.DIGIO_CLIENT_ID||!process.env.DIGIO_CLIENT_SECRET||!process.env.DIGIO_KYC_TEMPLATE||process.env.DIGIO_ENV!==(trial||checkoutMode==='test'?'sandbox':'production'))return 'Configure matching Digio credentials and a DigiLocker workflow.';
 if(checkoutMode==='test'||localRupee())return null;
 if(!/^https:\/\/[^/\s?#]+\/?$/.test(process.env.PUBLIC_SITE_URL||''))return 'Set the HTTPS public site origin.';
 if(!smtpConfigured())return 'Configure SMTP before accepting guest payments so paid bookings can be recovered by email.';if(!process.env.RAZORPAY_WEBHOOK_SECRET)return 'Configure Razorpay captured-payment webhook before enabling guest payments: browser-only verification cannot recover closed sessions.';return null;}
const getOrder=async (id,db,resumeToken)=>{if(!uuid.test(String(id)))throw fail(400,'Invalid checkout reference.');
 const {data,error}=await db.from('livance_checkout_orders').select('*').eq('id',id).eq('mode',checkoutMode).maybeSingle();
 if(error)throw fail(503,'Unable to load checkout record; apply SQL 015.');if(!data&&trial&&validToken(resumeToken)){
  const recovered=await db.recover(id,hash(resumeToken));
  if(recovered)return recovered;
 }
 if(!data)throw fail(404,'Checkout not found.');return data;
};
function guestAccess(row,secret){if(!row.guest_claim_hash||!validToken(secret)||!(secureEqual(hash(secret),row.guest_claim_hash)||secureEqual(hash(secret),row.guest_recovery_hash)))throw fail(404,'Checkout not found.');}
const paidStatus=x=>x?.status==='paid'&&!!x?.paid_at&&!!x?.razorpay_payment_id;
async function currentQuote(b,catalogue,db){return applyGuestCoupon(db,pricedCheckout(b.selection,b.billing,catalogue),b.coupon_code);}
async function catalogue(db){return readCatalogue(db);}

router.get('/config',(_req,res)=>{const issue=configIssue();res.set('Cache-Control','no-store').json({enabled:!issue,reason:issue||null,trial,mode:checkoutMode,fixed:process.env.CHECKOUT_AMOUNT_INR?.trim()==='1',demo:demoMode(),email:smtpConfigured(),pdf:true});});
router.post('/quote',wrap(async(req,res)=>{if(!checkoutReady())throw fail(503,checkoutSetupIssue());gate(req);const db=checkoutDatabase();const result=await currentQuote(req.body||{},await catalogue(db),db);res.json(result);}));
const newPaymentOrder=(quote,attempt)=>razorpayCall('/orders',{method:'POST',body:JSON.stringify({amount:quote.quote.amount_paise,currency:'INR',receipt:'lvg_'+randomUUID().replaceAll('-','').slice(0,27),notes:{kind:quote.selection.kind,channel:'guest',intent:attempt}})});
const validPaymentOrder=(payment,amount)=>/^order_[A-Za-z0-9_-]+$/.test(payment.id)&&payment.amount===amount&&payment.currency==='INR';
// Called when the checkout page opens. Takes the service choice only: no name, email or
// phone, nothing reserved and nothing saved. It removes the slowest step from the Pay click.
router.post('/prepare',wrap(async(req,res)=>{
 const issue=configIssue();if(issue)throw fail(503,issue);gate(req);
 const attempt=text(req.body?.attempt,40);if(!uuid.test(attempt))throw fail(400,'A valid checkout session is required.');
 const db=checkoutDatabase(),placeholder='Prepared checkout';
 const cost=await currentQuote({selection:{...req.body?.selection,business:placeholder},billing:{name:placeholder},coupon_code:req.body?.coupon_code},await catalogue(db),db);
 const payment=await newPaymentOrder(cost,attempt);
 if(!validPaymentOrder(payment,cost.quote.amount_paise))throw fail(502,'Unexpected payment order from Razorpay.');
 res.set('Cache-Control','no-store').status(201).json({prepared:issuePreparedOrder({id:payment.id,amount:payment.amount,attempt})});
}));
// The approved agreement file rarely changes; a successful check is reused for five minutes.
const agreementChecked=new Map();
async function requireAgreementFile(name){
 if(Date.now()<(agreementChecked.get(name)||0))return;
 const check=await checkoutDatabase().storage.from('livance-signed-agreements').createSignedUrl('templates/'+name,60);
 if(check.error||!check.data?.signedUrl)throw fail(503,'The approved agreement is unavailable.');
 agreementChecked.set(name,Date.now()+300000);
}
router.post('/orders',wrap(async(req,res)=>{
 const orderStart=performance.now();const timings={};let last=orderStart;
 const mark=name=>{const now=performance.now();timings[name]=Math.round(now-last);last=now;};
 const finishTiming=()=>res.set('Server-Timing',Object.entries({...timings,total:Math.round(performance.now()-orderStart)}).map(([name,ms])=>name+';dur='+ms).join(', '));
 const issue=configIssue();if(issue)throw fail(503,issue);gate(req);
 if(checkoutMode==='live'&&!trial){

  if(process.env.DIGIO_ENV!=='production'||!process.env.DIGIO_CLIENT_ID||!process.env.DIGIO_CLIENT_SECRET||!process.env.DIGIO_KYC_TEMPLATE)throw fail(503,'Live identity verification is not configured.');
  if(['virtual_office','dedicated_desk'].includes(String(req.body?.selection?.kind||'').trim())){
   const {agreementConfigured}=await import('./vo-agreements.js');
   if(!agreementConfigured())throw fail(503,'Upload the approved agreement and enable DIGIO_AGREEMENT_LEGAL_APPROVED before payment.');
   const name=(String(req.body.selection.kind).trim()==='dedicated_desk'?'desk-':'')+process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION+'.pdf';
   await requireAgreementFile(name);
  }
 }
 const b=req.body||{},attempt=text(b.attempt,40),secret=b.claim_token;
 if(!uuid.test(attempt)||!validToken(secret))throw fail(400,'A valid checkout session is required.');
 if(b.termsAccepted!==true)throw fail(400,'Accept the Terms, Privacy and Refund policies to continue.');
 const customer=b.customer||{},email=normalEmail(customer.email),phone=digits(customer.phone),name=text(customer.name,120);
 if(demoMode()&&email!==normalEmail(process.env.DEMO_BUYER_EMAIL))throw fail(403,'Use the designated demo mailbox.');
 if(!recipient(email)||!/^[6-9]\d{9}$/.test(phone)||name.length<2)throw fail(400,'Enter your name, valid mobile and email.');
 const db=checkoutDatabase();
 // Independent DB reads run concurrently; the server remains price-authoritative.
 const findAttempt=()=>db.from('livance_checkout_orders').select('*').eq('attempt_id',attempt).eq('mode',checkoutMode).maybeSingle();
 // A signed prepared order belongs to a new attempt, so the lookup is only needed if
 // the database later reports that this attempt was already saved.
 const held=readPreparedOrder(b.prepared,attempt);
 const [previous,liveCatalogue]=await Promise.all([
  held?{data:null}:findAttempt().then(value=>{timings.attempt=Math.round(performance.now()-orderStart);return value;}),
  catalogue(db).then(value=>{timings.catalogue=Math.round(performance.now()-orderStart);return value;})
 ]);
 mark('lookup_total');
 const {data:existing,error:oldErr}=previous;
 if(oldErr)throw fail(503,'Checkout lookup failed. Run npm run check:db against your existing project.');
 const cost=await currentQuote(b,liveCatalogue,db);mark('quote');
 const answerExisting=async existing=>{guestAccess(existing,secret);
  if(Number(existing.amount_paise)!==cost.quote.amount_paise)throw fail(409,'An earlier checkout has a different amount. Check its payment status and start a new checkout after its hold expires.');
  if(existing.guest_email!==email||existing.guest_phone!==phone||!isDeepStrictEqual(existing.selection,cost.selection)||!isDeepStrictEqual(existing.billing,cost.billing)||existing.coupon_code!==(cost.quote.discount_code||null))throw fail(409,'Checkout details changed. Start a new payment attempt.');
  const up=await reconcileCheckoutOrder(existing,db).catch(()=>existing);mark('recovery');finishTiming();return res.json(safeOrder(up));
 };
 if(existing)return answerExisting(existing);
  // The database checkout RPC checks active day-pass holds transactionally;
  // it does not need a write-heavy cleanup of every historic order.
  // Room exclusion constraints require clearing only expired holds for this slot.
  if(cost.selection.kind==='meeting_room'&&process.env.LIVANCE_ATOMIC_HOLDS!=='true'){
    const room=cost.selection.params.roomId,date=cost.selection.params.date;
    const {error:expireError}=await db.from('livance_checkout_orders').update({status:'expired',updated_at:new Date().toISOString()})
      .eq('kind','meeting_room').eq('room_id',room).eq('booking_date',date)
      .eq('status','created').lt('hold_until',new Date().toISOString());
    if(expireError)throw fail(503,'Unable to clear expired room reservations.');
  }
 mark('cleanup');
 const payment=held?.amount===cost.quote.amount_paise?{id:held.id,amount:held.amount,currency:'INR'}:await newPaymentOrder(cost,attempt);
 if(!validPaymentOrder(payment,cost.quote.amount_paise))throw fail(502,'Unexpected payment order from Razorpay.');
 mark('razorpay');
 const p=cost.selection.params;
 const payload={user_id:null,attempt_id:attempt,member_email:email,mode:checkoutMode,razorpay_order_id:payment.id,
  amount_paise:cost.quote.amount_paise,kind:cost.selection.kind,selection:cost.selection,quote:cost.quote,billing:cost.billing,
  guest_name:name,guest_email:email,guest_phone:phone,guest_claim_hash:hash(secret),
  ...(cost.quote.discount_code?{coupon_code:cost.quote.discount_code}:{}),
  ...(cost.selection.kind==='meeting_room'?{room_id:p.roomId,booking_date:p.date,start_hour:p.start,end_hour:p.start+p.hours}:cost.selection.kind==='day_pass'?{booking_date:p.date}:{})};
 if(trial)payload.quote={...payload.quote,trial:true};
 const {data:created,error:e}=trial?await db.from('livance_checkout_orders').insert(payload).select('*').single():await db.rpc('livance_create_checkout',{p_payload:payload});
 if(e&&['23505','23P01'].includes(e.code)){
  // The same attempt may already be saved (a retry or a second tab). Reuse it.
  const again=await findAttempt();
  if(again.data)return answerExisting(again.data);
 }
 if(e){if(e.code==='23P01')throw fail(409,cost.selection.kind==='dedicated_desk'?'No desks available at this centre.':'Someone just reserved this slot. Choose another one.');console.error('[guest create]',e.code);throw fail(503,'Order created with Razorpay but not saved. No payment started. Review your checkout before retrying.');}
 mark('supabase');finishTiming();
 res.status(201).json(safeOrder(Array.isArray(created)?created[0]:created));
}));
router.post('/verify',wrap(async(req,res)=>{
 const {id,claim_token:secret,razorpay_order_id:orderId,razorpay_payment_id:paymentId,razorpay_signature:rawSignature}=req.body||{};
 const signature=typeof rawSignature==='string'?rawSignature.trim():'';
 // Razorpay's own signature proves the pair is genuine, so its record can be fetched
 // while the saved order loads. Nothing is trusted until both agree below.
 const fetched=verifyCheckoutSignature(orderId,paymentId,signature)?razorpayCall('/payments/'+encodeURIComponent(paymentId)):null;
 fetched?.catch(()=>{});
 const db=checkoutDatabase(),row=await getOrder(id,db);guestAccess(row,secret);
 if(!row.razorpay_order_id||row.razorpay_order_id!==orderId||!verifyCheckoutSignature(row.razorpay_order_id,paymentId,signature)){
  const reason=orderId!==row.razorpay_order_id?'ORDER_MISMATCH':
   !/^pay_[A-Za-z0-9_-]+$/.test(paymentId||'')?'PAYMENT_ID':
   !/^[a-f0-9]{64}$/i.test(signature)?'SIGNATURE_FORMAT':'SIGNATURE_MISMATCH';
  console.warn('[payment callback rejected]',reason);
  // Discard the callback. Independently check only the order saved for this guest.
  if(reason==='SIGNATURE_MISMATCH'&&row.mode===checkoutMode){
   const recovered=paidStatus(row)?row:await reconcileCheckoutOrder(row,db);
   if(paidStatus(recovered)){
    console.info('[payment recovery] Paid order confirmed independently. Callback discarded.');
    return res.set('Cache-Control','no-store').json(safeOrder(recovered));
   }
   console.warn('[payment recovery] Capture not confirmed. Check the active Razorpay key pair and account.');
  }
  throw fail(400,'Invalid Razorpay payment signature.');
 }
 const verified=await reconcileCheckoutOrder(row,db,paymentId,fetched);
 // Receipt delivery is scheduled separately; do not block a verified payment response.
 // A durable scheduler must call the document worker after deployment (see OPS-REMAINING.md).
 res.set('Cache-Control','no-store').json(safeOrder(verified));
}));
router.post('/:id/status',wrap(async(req,res)=>{
 const db=checkoutDatabase(),row=await getOrder(req.params.id,db,req.body?.claim_token);guestAccess(row,req.body?.claim_token);
 const current=paidStatus(row)?row:await reconcileCheckoutOrder(row,db);
 // Status polling must never synchronously send an email or build a PDF.
 res.set('Cache-Control','no-store').json(safeOrder(current));
}));
router.post('/:id/receipt',wrap(async(req,res)=>{
 const db=checkoutDatabase(),row=await getOrder(req.params.id,db,req.body?.claim_token);
 guestAccess(row,req.body?.claim_token);
 if(!paidStatus(row))throw fail(409,'Payment not yet verified.');
 gate(req);
 const result=await ensureGuestDocument(row);
 res.set('Cache-Control','no-store').json({status:result?.email_status||'pending'});
}));
router.post('/:id/onboarding-status',wrap(async(req,res)=>{
 const db=checkoutDatabase(),row=await getOrder(req.params.id,db,req.body?.claim_token);
 guestAccess(row,req.body?.claim_token);
 if(!paidStatus(row))throw fail(409,'Complete verified payment before onboarding.');
 const policy=policyForService(row.kind);
 const required=policy.kyc;
 const manual=policy.manualApproval&&process.env.VO_ADMIN_APPROVAL==='true';
 let kycStatus='not_required';
 const agreementRead=policy.agreement?db.from('livance_vo_agreements').select('status,activated_at,esign_verified_at').eq('order_id',row.id).maybeSingle().then(r=>r):null;
 if(required){
  const {data,error}=await db.from('livance_digio_kyc').select(manual?'status,admin_approved_at':'status').eq('attempt_id',row.attempt_id).maybeSingle();
  if(error)throw fail(503,'KYC status is temporarily unavailable.');
  kycStatus=manual&&data?.status==='verified'&&!data.admin_approved_at?'admin_review':data?.status||'not_started';
 }
 let activation=(!required||kycStatus==='verified')&&!policy.agreement?'ready_for_account':'pending';
 let agreement=policy.agreement?'requires_approved_document':'not_required';
 let esign=policy.esign?'required':'not_required';
 if(policy.agreement&&kycStatus==='verified'){
  const {data:doc,error}=await agreementRead;
  if(error)throw fail(503,'Agreement status is temporarily unavailable.');
  if(doc)agreement=doc.status;
  if(doc?.esign_verified_at)esign='verified';
  if(doc?.activated_at&&doc.esign_verified_at&&doc.status==='activated')activation='activated';
 }
 res.set('Cache-Control','no-store').json({payment:'verified',trial,digioEnvironment:process.env.DIGIO_ENV,test:row.mode==='test',amount:row.amount_paise,attempt:row.attempt_id,service:row.kind,kyc:kycStatus,
  agreement,esign,activation,next_action:nextOnboardingAction({kind:row.kind,kyc:kycStatus,activation}),policy});
}));
router.post('/claim',wrap(async(req,res)=>{
 const user=await checkoutUser(req),id=text(req.body?.id,40),secret=req.body?.claim_token;
 if(!validToken(secret)||!uuid.test(id))throw fail(400,'Invalid booking recovery code.');
 const db=checkoutDatabase(),row=await getOrder(id,db);guestAccess(row,secret);
 if(!paidStatus(row))throw fail(409,'Payment has not been verified. Check the payment status first.');
 // Virtual office and desk purchases need server-verified Digio KYC first. Rooms and day passes do not.
 const policy=policyForService(row.kind);
 if(policy.kyc){
  const {data:kyc,error:kycError}=await db.from('livance_digio_kyc').select('status,environment,verified_at').eq('attempt_id',row.attempt_id).maybeSingle();
  if(kycError)throw fail(503,'Unable to check identity verification.');
  if(kyc?.status!=='verified'||kyc.environment!==process.env.DIGIO_ENV||!kyc.verified_at)throw fail(409,'Complete Digio KYC before signing in to manage this purchase.');
 }
 if(policy.agreement){
  const {data:agreement,error:agreementError}=await db.from('livance_vo_agreements').select('activated_at,accepted_at,esign_verified_at,signed_storage_key,status').eq('order_id',row.id).maybeSingle();
  if(agreementError||(trial?!(agreement?.status==='signed'&&agreement.accepted_at&&agreement.esign_verified_at&&agreement.signed_storage_key):!agreement?.activated_at))throw fail(409,'Complete approved agreement signing and service activation before claiming this purchase.');
 }
 // Never link a paid purchase to a different account or to an unconfirmed address.
 // Give the UI a stable, non-sensitive state; only the server log includes diagnostics.
 if(normalEmail(user.email)!==normalEmail(row.guest_email)){
  console.warn('[guest claim] EMAIL_MISMATCH',id);
  return res.status(409).json({ok:false,code:'PURCHASING_EMAIL_REQUIRED',error:'Your payment is saved.'});
 }
 if(!user.email_confirmed_at){
  console.info('[guest claim] EMAIL_CONFIRMATION_PENDING',id);
  return res.status(409).json({ok:false,code:'EMAIL_CONFIRMATION_PENDING',error:'Your payment is saved.'});
 }
 if(trial){
  const {data:linked,error}=await db.from('livance_checkout_orders').update({user_id:user.id,guest_claimed_at:new Date().toISOString()}).eq('id',id).eq('status','paid').or('user_id.is.null,user_id.eq.'+user.id).select('id').maybeSingle();
  if(error||!linked)throw fail(409,'Unable to link the sandbox receipt to this account.');
  return res.set('Cache-Control','no-store').json({ok:true,trial:true,account_email:user.email});
 }
 const {data:bookingId,error}=await db.rpc('livance_claim_guest_checkout',{p_order_id:id,p_user_id:user.id,p_claim_hash:hash(secret)});
 if(error){
  console.error('[guest claim]',error.code||'DB_ERROR',error.message);
  return res.status(409).json({ok:false,code:'BOOKING_LINK_PENDING',error:'Your payment is saved.'});
 }
 res.set('Cache-Control','no-store').json({ok:true,booking_request_id:bookingId,account_email:user.email});
}));

// Email status is a DB-backed outbox. SMTP acceptance is recorded, not inbox delivery.
export async function ensureGuestDocument(row,{force=false}={}){
 if(!row?.guest_claim_hash||!paidStatus(row))return null;
 const db=checkoutDatabase();
 const docType=sellerConfigured()&&!row.quote?.override?'tax_invoice':'payment_receipt';
 const {data:inserted,error:addError}=await db.from('livance_guest_documents').upsert({order_id:row.id,document_type:docType},{onConflict:'order_id',ignoreDuplicates:true}).select('*').maybeSingle();
 if(addError)throw fail(503,'Unable to create payment document.');
 let doc=inserted;if(!doc){const r=await db.from('livance_guest_documents').select('*').eq('order_id',row.id).single();if(r.error)throw fail(503,'Unable to load payment document.');doc=r.data;}
 if(row.crm_lead_id){const crm=await db.from('livance_enquiries').update({stage:'won'}).eq('id',row.crm_lead_id);if(crm.error)console.error('[guest CRM update]',crm.error.code);}
 if(trial&&row.quote?.previousReceipt){if(doc.email_status!=='original')await db.from('livance_guest_documents').update({email_status:'original'}).eq('id',doc.id);return {email_status:'original'};}
 if(!smtpConfigured()&&(row.mode==='test'||localRupee()))return {email_status:'disabled'};
 if(!force&&(doc.email_status==='sent'||doc.email_attempts>=8))return doc;
 if(doc.email_status==='sending'&&Date.now()-Date.parse(doc.updated_at)<5*60000)return doc;
 const reserved=await db.from('livance_guest_documents').update({email_status:'sending',updated_at:new Date().toISOString(),email_attempts:doc.email_attempts+1}).eq('id',doc.id).eq('email_status',doc.email_status).eq('email_attempts',doc.email_attempts).select('*').maybeSingle();
 if(reserved.error)throw fail(503,'Unable to reserve receipt delivery.');
 if(!reserved.data)return {email_status:'sending'};
 try{
 // A fresh recovery code is generated for each retry; browser claim token stays valid.
 const recovery=token();
 const saved=await db.from('livance_checkout_orders').update({guest_recovery_hash:hash(recovery)}).eq('id',row.id);
 if(saved.error)throw fail(503,'Unable to prepare secure booking recovery.');
 const file=await buildGuestPdf(row,reserved.data);
 const base=(process.env.PUBLIC_SITE_URL||(process.env.NODE_ENV==='production'?'https://livance.co.in':'http://localhost:5173')).replace(/\/$/,'');
 if(!/^https:\/\//.test(base)&&process.env.NODE_ENV==='production')throw fail(503,'PUBLIC_SITE_URL must be HTTPS in production.');
 const link=`${base}/onboarding?order=${row.id}#livance_onboarding=${row.id}.${recovery}`;
 const title=trial?'Test checkout · real INR 1 receipt · no service':row.mode==='test'?'TEST ONLY - simulated payment':file.tax?'GST tax invoice':'Verified payment receipt';
 const message=`${row.mode==='test'?'SANDBOX - no real charge or service. ':''}Payment received and verified by Livance.\n\n${title}: ${file.number}\nService: ${row.kind.replaceAll('_',' ')}\nAmount: INR ${(row.amount_paise/100).toFixed(2)}\nPayment reference: ${row.razorpay_payment_id}\n\nContinue your secure service onboarding using this recovery link: ${link}\nAfter onboarding, sign in or create an account using ${row.guest_email}.\n\nDo not pay again if you have already been charged. Contact hello@livance.co.in for assistance.`;
  const providerId=await smtpSend({to:row.guest_email,subject:`Livance ${row.kind.replaceAll('_',' ')} · ${title} ${file.number}`,text:message,
   html:`<main style="font-family:Arial,sans-serif;max-width:600px"><h1>${row.mode==='test'?'SANDBOX - no real charge or service. ':''}Livance payment confirmed</h1>${trial?'<p>Real INR 1 payment. Sandbox verification only. No service or booking.</p>':''}<p>Service · ${row.kind.replaceAll('_',' ')}</p><p>Your ${file.tax?'GST tax invoice':'payment receipt'} is attached.</p><p><b>Reference:</b> ${file.number}</p><p><b>Amount:</b> INR ${(row.amount_paise/100).toFixed(2)}</p><p>To finish your booking, <a href="${link}">resume your secure onboarding</a>. This link is private; do not forward it.</p></main>`,
   attachments:[{filename:file.filename,content:file.content,contentType:'application/pdf'}]});
  const logged=await db.from('livance_guest_documents').update({email_status:'sent',smtp_message_id:providerId,email_sent_at:new Date().toISOString(),email_last_error:null,updated_at:new Date().toISOString()}).eq('id',doc.id);
  if(logged.error)console.error('[guest mail log]',logged.error.code);
  return {email_status:'sent'};
 }catch(e){
  await db.from('livance_guest_documents').update({email_status:'failed',email_last_error:text(e.message,250),updated_at:new Date().toISOString()}).eq('id',doc.id);
  throw e;
 }
}
// Invoke using Vercel Cron with Authorization: Bearer <CRON_SECRET>.
// The SQL RPC returns only unsent/retryable paid guest orders in bounded batches.
router.get('/jobs/documents',wrap(async(req,res)=>{
 const configured=process.env.CRON_SECRET;
 if(!configured||configured.length<24||!secureEqual(req.headers.authorization,`Bearer ${configured}`))throw fail(401,'Unauthorized');
 const counts=await processPendingReceipts();
 res.set('Cache-Control','no-store').json({ok:true,...counts});
}));
export async function processPendingReceipts(){
 const db=checkoutDatabase();
 if(trial){
  if(!smtpConfigured())return {processed:0,failed:0};
  const {data,error}=await db.from('livance_guest_documents').select('order_id').in('email_status',['pending','failed','sending']).lt('email_attempts',8).limit(15);
  if(error)throw fail(503,'Trial receipt lookup unavailable');
  let processed=0,failed=0;
  for(const item of data){try{await ensureGuestDocument(await getOrder(item.order_id,db));processed++}catch{failed++}}
  return {processed,failed};
 }
 const {data:ids,error}=await db.rpc('livance_pending_guest_document_ids',{p_limit:15});
 if(error)throw fail(503,'Apply SQL migration 020 before enabling document worker.');
 let processed=0,failed=0;
 for(const id of ids||[]){
  try{const row=await getOrder(id,db);await ensureGuestDocument(row);processed++;}
  catch(e){failed++;console.error('[document worker]',String(e.code||e.message).slice(0,100));}
 }
 return {processed,failed};
}

// Claimed customers download exactly the PDF document created for their own captured payment.
// The booking secret is NEVER accepted as public document authorization.
router.get('/my/:id/document',wrap(async(req,res)=>{
 const user=await checkoutUser(req),db=checkoutDatabase();
 const row=await getOrder(req.params.id,db,req.body?.claim_token);
 if(!row.guest_claim_hash||row.user_id!==user.id||!paidStatus(row))throw fail(404,'Your payment document was not found.');
 const {data:doc,error}=await db.from('livance_guest_documents').select('*').eq('order_id',row.id).maybeSingle();
 if(error||!doc)throw fail(404,'Your payment document is not yet available.');
 const pdf=await buildGuestPdf(row,doc);
 res.set({'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${pdf.filename}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
 res.send(pdf.content);
}));

// Restricted retry from CRM admin; never exposes guest claim or recovery hashes.
router.post('/admin/:id/resend',wrap(async(req,res)=>{
 const actor=await asTeam(req,['payments','virtual_offices'],'edit'),db=checkoutDatabase();
 const row=await getOrder(req.params.id,db,req.body?.claim_token);if(!paidStatus(row)||!row.guest_claim_hash)throw fail(404,'Paid guest order unavailable.');
 if(row.kind!=='virtual_office'&&!can(actor,'payments','edit'))throw fail(403,'You can only resend virtual office receipts.');
 await ensureGuestDocument(row,{force:true});res.json({ok:true});
}));
router.use((err,_req,res,_next)=>{console.error('[guest checkout]',err.status||500,err.code||'');res.status(err.status||500).json({error:err.status?err.message:'Guest checkout is temporarily unavailable.'});});
export default router;
export {configIssue as guestSetupIssue};
