import {trial,missing,setupMessage} from '../server/env.js';
import {createClient} from '@supabase/supabase-js';
if(missing.length){console.error(setupMessage());process.exit(1)}
if(Number(process.versions.node.split('.')[0])<22){console.error('Use Node.js 22 or newer.');process.exit(1)}
const url=process.env.SUPABASE_URL,opts={auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init={})=>fetch(input,{...init,signal:AbortSignal.timeout(15000)})}};
let pub,service;
try{pub=createClient(url,process.env.SUPABASE_ANON_KEY,opts);service=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,opts)}catch{console.error('Could not initialize Supabase. Check URL/key types and Node version.');process.exit(1)}
const checks=[
 ['Public catalogue (public key)',()=>pub.from('livance_public_state').select('id,version,payload').eq('id',1).maybeSingle(),r=>r.data?.payload?.centres?.length>0&&r.data?.payload?.rooms?.length>0],
 ['Server authentication (private key)',()=>service.auth.admin.listUsers({page:1,perPage:1})],
 ['Member profiles',()=>service.from('profiles').select('id,role,full_name').limit(1)],
 ['Booking availability',()=>service.from('livance_booking_requests').select('id,kind,centre,room_id,booking_date,start_hour,end_hour,quantity,status').limit(1)],
 ['Checkout orders',()=>service.from('livance_checkout_orders').select('id,mode,status,hold_until,booking_date,paid_at').limit(1)],
 ['Guest checkout columns',()=>service.from('livance_checkout_orders').select('id,guest_name,guest_email,guest_phone,guest_claim_hash,guest_recovery_hash,guest_terms_accepted_at').limit(1)],
 ['Guest invoice/email queue',()=>service.from('livance_guest_documents').select('id,order_id,document_no,email_status').limit(1)],
 ['Billing documents',()=>service.from('livance_manual_invoices').select('id,customer_id,invoice_no').limit(1)],
 ['CRM workflow fields',()=>service.from('livance_enquiries').select('id,owner_id,lead_kind,tags,deal_value_paise').limit(1)],
 ['Revenue targets',()=>service.from('livance_revenue_targets').select('month,target_paise').limit(1)],
 ['Digio KYC',()=>service.from('livance_digio_kyc').select('id,status,environment,attempt_id,identity_hash,digio_request_id,admin_approved_at,consent_at').limit(1)],
 ['Agreement records',()=>service.from('livance_vo_agreements').select('id,status,activated_at').limit(1)],
 ['Private agreement storage',()=>service.storage.getBucket('livance-signed-agreements'),r=>r.data?.public===false],
 ['Server catalogue access',()=>service.from('livance_public_state').select('id').limit(1)]
];
if(trial){
 for(const name of ['checkout_orders','guest_documents','digio_kyc','vo_agreements']){
  checks.push(['Trial '+name,()=>service.from('lv_trial_'+name).select('id').limit(1)]);
 }
 checks.push(['Private sandbox PDFs',()=>service.storage.getBucket('livance-trial-agreements'),r=>r.data?.public===false]);
}
let failed=0;
async function runCheck([label,query,valid]){try{const result=await query();if(result.error||valid&&!valid(result)){failed++;const code=String(result.error?.code||result.error?.status||'CATALOGUE_EMPTY').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40);console.error(`FAIL ${label}: ${code}`);if(code==='42501')console.error('  Check the grants in sql/LIVANCE_COMPLETE.sql.');else if(['42P01','42703','PGRST204','PGRST205','PGRST202'].includes(code))console.error('  Review the existing schema against sql/LIVANCE_COMPLETE.sql.');else if(code==='CATALOGUE_EMPTY')console.error('  Configure and publish the actual room catalogue in CRM.');else console.error('  Check project URL, API key type, schema, and connectivity.');}else console.log(`PASS ${label}`)}catch(e){failed++;console.error(`FAIL ${label}: connection/SDK error (${e.name})`)}}
for(let i=0;i<checks.length;i+=4)await Promise.all(checks.slice(i,i+4).map(runCheck));
console.log(failed?`${failed} check(s) failed. Do not launch checkout yet.`:'Database connectivity checks passed. Member sign-in and actual Razorpay capture still require verification.');process.exitCode=failed?1:0;
if(!trial&&process.env.RAZORPAY_MODE==='live'){
 const {fillAgreement}=await import('../server/agreement-pdf.js');
 for(const prefix of ['','desk-']){
  const key='templates/'+prefix+process.env.DIGIO_AGREEMENT_TEMPLATE_VERSION+'.pdf';
  try{
   const {data,error}=await service.storage.from('livance-signed-agreements').download(key);
   if(error||!data)throw Error();
   await fillAgreement(await data.arrayBuffer(),{guest_name:'Test Buyer',id:crypto.randomUUID(),amount_paise:100,selection:{business:'Test',centre:'gurugram',params:{plan:'Sample',months:12}}});
   console.log('PASS fillable template',key);
  }catch{console.error('Contract services only — missing or invalid template in livance-signed-agreements/',key);process.exitCode=1;}
 }
}
