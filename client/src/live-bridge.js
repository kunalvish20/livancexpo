import {configured} from './public-config.js';
const getAuth=async()=> (await import('./supabase.js')).supabase.auth;
let version=0;
let lastError='';
const errString=e=>e?.message||'Unknown error';
async function deadline(promise,ms,label='The server'){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(`${label} did not respond within ${Math.ceil(ms/1000)} seconds. Please try again.`)),ms)})])}finally{clearTimeout(timer)}}
const pendingPublicReads=new Map();
function request(path,options={}){
 const method=String(options.method||'GET').toUpperCase();
 const dedupe=method==='GET'&&!options.authenticated&&!options.body&&
  ['/health','/public-state','/availability','/checkout/config'].includes(path);
 if(!dedupe)return requestOnce(path,options);
 const key=path+'|'+String(options.timeout||20000);
 if(pendingPublicReads.has(key))return pendingPublicReads.get(key);
 const promise=requestOnce(path,options).finally(()=>{
  if(pendingPublicReads.get(key)===promise)pendingPublicReads.delete(key);
 });
 pendingPublicReads.set(key,promise);
 return promise;
}
async function requestOnce(path,{method='GET',body,authenticated=false,timeout=20000,session:knownSession}={}){
 const session=authenticated?(knownSession||await getSession(timeout)):null;
 if(authenticated&&!session?.access_token)throw Error('Please sign in first.');
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeout);
 let response;
 const early=method==='GET'&&!authenticated&&window.lvInitialReads?.get(path);
 if(early)window.lvInitialReads.delete(path);
 try{response=early?await early:await fetch('/api/v2'+path,{method,signal:controller.signal,headers:{'Content-Type':'application/json',...(session?.access_token?{Authorization:'Bearer '+session.access_token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})})}
 catch(error){if(error.name==='AbortError')throw Error(`API ${path} did not respond within ${Math.ceil(timeout/1000)} seconds. Please try again.`);throw error}
 finally{clearTimeout(timer)}
 const data=await response.json().catch(()=>({}));if(!response.ok)throw Object.assign(Error((data?.error||`Request failed (${response.status})`)+(data?.diagnostic_id?' Support reference: '+data.diagnostic_id:'')),{status:response.status,code:data?.code});return data;
}
async function getSession(timeout=5000){const {data,error}=await deadline((await getAuth()).getSession(),timeout,'Supabase session');if(error)throw Error(`Supabase session: ${error.message}`);return data?.session||null}
async function currentIdentity(){const session=await getSession();if(!session?.access_token)return null;try{return await request('/session',{authenticated:true,session,timeout:12000})}catch(e){if(e.status===401){await (await getAuth()).signOut({scope:'local'});return null}throw e}}
async function downloadBookingDocument(id,documentType){
 if(!/^[0-9a-f-]{36}$/i.test(String(id)))throw Error('Invalid booking reference');
 if(!['acknowledgement','test-receipt'].includes(documentType))throw Error('Invalid document');
 const session=await getSession();if(!session?.access_token)throw Error('Please sign in first.');
 const response=await fetch(`/api/v2/my/booking-requests/${encodeURIComponent(id)}/${documentType}`,{headers:{Authorization:'Bearer '+session.access_token}});
 if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||'Could not download document.');}
 const url=URL.createObjectURL(await response.blob());
 const link=document.createElement('a');link.href=url;link.download=`livance-${documentType}-${id}.html`;document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function numericId(uuid){return 10000000000+Number.parseInt(String(uuid).replace(/-/g,'').slice(0,12),16)}
function convertLead(x){return {id:numericId(x.id),external_id:x.id,name:x.name,email:x.email||'',phone:x.phone,company:x.company,solution:x.solution,voPlan:x.vo_plan,seats:x.seats,centre:x.centre,message:x.message,source:x.source,service:x.service||'',sourceService:x.source_service||'',sourceCentre:x.source_centre||'',timeline:x.timeline||'',budget:x.budget||'',kind:'new',stage:'new',ownerId:null,createdAt:Date.parse(x.created_at),updatedAt:Date.parse(x.created_at),lastActivityAt:Date.parse(x.created_at),tags:[],unsub:!x.marketing_opt_in,marketingOptIn:x.marketing_opt_in,utm:{}}}
function convertBooking(b){const params=b.parameters||{};return {id:numericId(b.id),external_id:b.id,orderId:null,userId:numericId(b.user_id),kind:b.kind,centre:b.centre,roomId:b.room_id&&/^\d+$/.test(b.room_id)?Number(b.room_id):b.room_id,date:b.booking_date,start:b.start_hour,end:b.end_hour,qty:b.quantity,status:b.status==='requested'?'pending':b.status,params,total:b.requested_total_paise,requested:true,business:b.business,createdAt:Date.parse(b.created_at)}}
function withoutDemoRecords(seed){const clean=structuredClone(seed);
 // Original source contains SAMPLE people, invoices, payments and staff. Never migrate them to production as real records.
 for(const t of ['coupons','users','bookings','orders','invoices','vos','leads','reservations','deskClients','acts','rems','props','camps','outbox','mails','tickets','tmsgs','ledger'])if(Array.isArray(clean[t]))clean[t]=[];
 clean.session=null; delete clean.zoho; for(const c of clean.centres||[]){delete c.zoho;delete c.gstin;} clean.overrides={};clean.clients=[];clean.redirects=[];
 // Seeding catalogue, articles, document templates and display settings is intentional.
 return clean;
}
const reportError=(error)=>{lastError=errString(error);window.dispatchEvent(new CustomEvent('livance-live-error',{detail:lastError}));return lastError};
// Account linking is separate from payment capture. Never imply a captured payment failed.
// A paid claim remains recoverable until the signed-in, confirmed purchasing email is used.
const pendingClaimNotices=new Set();
async function claimPendingAfterAuth(identity){
 let claim;try{claim=JSON.parse(sessionStorage.getItem('livance-pending-claim')||'null')}catch{}
 if(!claim?.id||!claim?.token)return;
 try{
  const result=await bridge.guestClaim({id:claim.id,claim_token:claim.token});
  if(result?.ok){sessionStorage.removeItem('livance-pending-claim');pendingClaimNotices.delete(claim.id);return;}
 }catch(e){
  // Do not log the claim token, customer email, or the raw API error to the browser.
  // Payment state is server-authoritative; a claim failure must not create a new order.
  if(!pendingClaimNotices.has(claim.id)){
   pendingClaimNotices.add(claim.id);
   reportError(Error(e.code==='PURCHASING_EMAIL_REQUIRED'?'Your payment is saved. Sign out and use the email you entered at checkout.':e.code==='EMAIL_CONFIRMATION_PENDING'?'Confirm your booking email and sign in again.':'Your payment is saved. If the booking is missing, reopen your onboarding link.'));
  }
 }
}
const bridge={
 testCheck:window.location.pathname==='/test-check',
 enabled:configured,
 pilot:false,
 checkout:true,
 checkoutAmount:null,
 checkoutAvailability:{enabled:false,reason:'Checking secure checkout…'},
 availabilityReady:false,
 get lastError(){return lastError},
 numericId,
 publicPreview:withoutDemoRecords,
 async bootstrap(seed){
  if(!configured)return {data:withoutDemoRecords(seed),identity:null,version:0};
  // The logged-out login form does not depend on booking data.
  const loginOnly=['/user-login','/login'].includes(window.location.pathname);
  // Start independent network calls together. Sequential auth -> health -> catalogue
  // previously delayed the first meaningful public render by several RTTs.
  // Booking pages are guest-first. Reading an unrelated login session or making
  // a separate health request must not block the first booking render.
  const guestBookingRoute=['/book','/test-check','/checkout','/checkout-vo','/virtual-office/checkout'].includes(window.location.pathname);
  // Session, catalogue and configuration must not form a serial request waterfall.
  // The member dashboard does not need public catalogue/config to authorize its shell.
  const memberDashboard=window.location.pathname.startsWith('/dashboard');
  const healthPromise=(guestBookingRoute||memberDashboard||loginOnly)?Promise.resolve({supabase:true}):request('/health',{timeout:8000});
  const snapshotPromise=(memberDashboard||loginOnly?Promise.resolve({version:0,data:null}):request('/public-state',{timeout:8000})).catch(error=>{reportError(error);return {version:0,data:null}});
  const checkoutConfigPromise=(bridge.testCheck?Promise.resolve({enabled:true,mode:'test',override_amount_paise:0}):memberDashboard||loginOnly?Promise.resolve({enabled:false}):request('/checkout/config',{timeout:8000})).catch(e=>({enabled:false,reason:e.message}));
  const identityPromise=guestBookingRoute?Promise.resolve(null):currentIdentity();
  // Availability is not needed for the shell or catalogue. Update the booking
  // calendar asynchronously when real availability arrives; never invent seats.
  let available=null,availabilityFinished=false,bootstrapFinished=false;
  // Account and login routes never display a live public booking calendar.
  // Avoid the expensive bookings/holds query on these routes altogether.
  const needsAvailability=!(memberDashboard||loginOnly||['/checkout-vo','/virtual-office/checkout'].includes(location.pathname));
  bridge.availabilityPending=needsAvailability;
  const availabilityPromise=(needsAvailability?request('/availability',{timeout:12000}):Promise.resolve(null)).catch(error=>{reportError(error);return null}).then(rows=>{
    bridge.availabilityPending=false;available=rows;availabilityFinished=true;
    bridge.latestAvailabilityRows=Array.isArray(rows)?rows.map(b=>({kind:b.kind,centre:b.centre,roomId:b.room_id,date:b.booking_date,start:b.start_hour,end:b.end_hour,qty:b.quantity,status:'confirmed'})):[];
    if(bootstrapFinished){
      bridge.availabilityReady=needsAvailability&&bridge.publishedReady&&Array.isArray(rows);
      window.dispatchEvent(new CustomEvent('livance-availability-updated',{detail:{
        ready:bridge.availabilityReady,
        rows:bridge.latestAvailabilityRows
      }}));
    }
  });
  let identity=null;
  try{identity=await identityPromise}catch(e){reportError(e);throw e}
  if(identity && sessionStorage.getItem('livance-pending-claim'))await claimPendingAfterAuth(identity);
  if(loginOnly&&!identity)return {data:withoutDemoRecords(seed),identity:null,version:0};
  const healthState=await healthPromise;if(!healthState.supabase)throw Error(healthState.setup||'Supabase backend is not configured. Run npm run check:env and restart.');
  if(window.location?.pathname.startsWith('/admin')&&!identity)return {data:withoutDemoRecords(seed),identity:null,version:0};
  const admin=false;
  const [snap,config,leadsResult,bookingsResult]=await Promise.all([
   snapshotPromise,checkoutConfigPromise,
   admin?request('/admin/enquiries',{authenticated:true,timeout:12000}).then(data=>({data})).catch(error=>({data:[],error})):Promise.resolve({data:[]}),
   identity?request(admin?'/admin/booking-requests':'/my/booking-requests',{authenticated:true,timeout:8000}).then(data=>({data})).catch(error=>({data:[],error})):Promise.resolve({data:[]})
  ]);
  if(leadsResult.error)reportError(leadsResult.error);
  if(bookingsResult.error)reportError(bookingsResult.error);
  const leads=leadsResult.data,bookings=bookingsResult.data;
  version=Number(snap.version)||0;
  const clean=withoutDemoRecords(seed);let data={...clean};
  const published=snap.data;
  if(published){data.centres=(published.centres||[]).map(c=>({...clean.centres.find(x=>x.key===c.key),...c}));data.rooms=(published.rooms||[]).map(r=>({...{features:[],photos:[]},...clean.rooms.find(x=>String(x.id)===String(r.id)),...r,id:String(r.id)}));}
  // Keep only catalogue metadata plus public, anonymised availability; account data stays scoped.
  if(!data.centres.length)data.centres=clean.centres.map(c=>({...c,active:false}));
  bridge.checkoutAmount=config.override_amount_paise??null;
  bridge.checkoutAvailability=published?config:{enabled:false,reason:'Live service catalogue unavailable. Refresh to retry.'};
  bridge.publishedReady=!!published;
  bridge.availabilityReady=needsAvailability&&!!published&&Array.isArray(available);
  data.publicBusy=bridge.latestAvailabilityRows||[];
  bootstrapFinished=true;
  // Admin records are merged by server UUID, so page reloads do not duplicate them.
  if(admin){let seen=new Set((data.leads||[]).map(x=>x.external_id));for(const row of leads){if(!seen.has(row.id))data.leads.push(convertLead(row))}seen=new Set((data.bookings||[]).map(x=>x.external_id));for(const row of bookings){if(!seen.has(row.id))data.bookings.push(convertBooking(row))}}
  if(!admin){data.bookings=bookings.map(convertBooking);data.orders=[];data.leads=[];data.users=[];data.invoices=[];data.mails=[];data.tickets=[];data.props=[];data.acts=[];data.rems=[];data.camps=[];data.outbox=[];data.vos=[];data.ledger=[];}
  // Initial setup: only a legitimately authenticated administrator can initialize the state.
  if(admin&&!snap.data){try{const saved=await request('/admin/state',{method:'PUT',authenticated:true,body:{version:0,data}});version=saved.version}catch(error){if(!/another session|already exists/i.test(error.message))throw error;const latest=await request('/admin/state',{authenticated:true});version=latest.version;data=latest.data||data}}
  return {data,identity,version};
 },
 async signIn(email,password){if(!configured)throw Error('Supabase login is not configured yet. Add the publishable key and restart the dev server.');const {error}=await deadline((await getAuth()).signInWithPassword({email,password}),12000,'Supabase sign-in');if(error)throw Error(error.message);const identity=await currentIdentity();if(!identity)throw Error('Sign-in session expired. Please sign in again.');await claimPendingAfterAuth(identity);return identity},
 async signUp({name,email,phone,password,next}){if(!configured)throw Error('Supabase login is not configured yet. Add the publishable key and restart the dev server.');const {data,error}=await deadline((await getAuth()).signUp({email,password,options:{data:{full_name:name,phone},emailRedirectTo:location.origin+'/user-login?next='+encodeURIComponent(next||'/dashboard')}}),20000,'Account creation');if(error)throw Error(error.message);/* Supabase returns no identities, and sends no email, when a confirmed account already exists. */if(data.user&&!data.session&&data.user.identities?.length===0)return {existing:true};const identity=data.session?await currentIdentity():null;if(identity)await claimPendingAfterAuth(identity);return {needsVerification:!data.session,identity}},
 async resetPassword(email){if(!configured)throw Error('Account service is not configured.');const {error}=await deadline((await getAuth()).resetPasswordForEmail(email.trim().toLowerCase(),{redirectTo:location.origin+'/user-login?recovery=1'}),15000,'Password reset');if(error)throw Error(error.message);},
 async signOut(){const {error}=await (await getAuth()).signOut({scope:'local'});if(error)throw Error(error.message);version=0},
 async persist(data){if(!configured)return;const result=await request('/admin/state',{method:'PUT',authenticated:true,body:{version,data}});version=result.version;return version},

 async guestPdf(id,signed=false){
  const session=await getSession();if(!session?.access_token)throw Error('Sign in to download your invoice.');
  if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Invalid invoice reference.');
  const result=await fetch(signed?'/api/v2/agreements/my/'+encodeURIComponent(id)+'/signed-pdf':'/api/v2/guest/my/'+encodeURIComponent(id)+'/document',{headers:{Authorization:'Bearer '+session.access_token}});
  if(!result.ok)throw Error('Your PDF is not available yet. Try again or contact support.');
  const blob=await result.blob();const name=(signed?'Livance-agreement-':'Livance-payment-')+id+'.pdf';
  const href=URL.createObjectURL(blob);const a=document.createElement('a');a.href=href;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),60000);
 },
 digioConfig:()=>request('/digio/config',{timeout:10000}),
 digioStart:payload=>request('/digio/start',{method:'POST',body:payload,timeout:45000}),
 digioStatus:payload=>request('/digio/status',{method:'POST',body:payload,timeout:24000}),
 guestOnboarding:(id,claim_token)=>request('/guest/'+encodeURIComponent(id)+'/onboarding-status',{method:'POST',body:{claim_token},timeout:12000}),
 guestConfig:()=>request('/guest/config',{timeout:10000}),
 guestQuote:payload=>request('/guest/quote',{method:'POST',body:payload}),
 guestPrepare:payload=>request('/guest/prepare',{method:'POST',body:payload,timeout:12000}),
 guestOrder:payload=>request('/guest/orders',{method:'POST',body:payload}),
 guestVerify:payload=>request('/guest/verify',{method:'POST',body:payload,timeout:7500}),
 guestStatus:(id,secret)=>request('/guest/'+encodeURIComponent(id)+'/status',{method:'POST',body:{claim_token:secret},timeout:15000}),
 guestClaim:payload=>request('/guest/claim',{method:'POST',authenticated:true,body:payload}),
 submitLead:d=>request('/enquiries',{method:'POST',body:d}),
 submitBooking:d=>request('/booking-requests',{method:'POST',body:d,authenticated:true}),
 checkoutConfig:()=>request('/checkout/config'),
 quoteCheckout:d=>request('/checkout/quote',{method:'POST',body:d,authenticated:true}),
 resumeCheckout:id=>request('/checkout/'+encodeURIComponent(id)+'/resume',{method:'POST',authenticated:true}),
 createCheckout:d=>request('/checkout/orders',{method:'POST',body:d,authenticated:true}),
 verifyCheckout:d=>request('/checkout/verify',{method:'POST',body:d,authenticated:true}),
 reportCheckoutFailure:d=>request('/checkout/failure',{method:'POST',body:d,authenticated:true,timeout:8000}),
 checkoutOrders:()=>request('/checkout',{authenticated:true}),
 billingDocuments:()=>request('/my/documents',{authenticated:true}),
 cancelCheckout:id=>request('/checkout/'+encodeURIComponent(id)+'/cancel',{method:'POST',authenticated:true}),
 downloadBookingAcknowledgement:id=>downloadBookingDocument(id,'acknowledgement'),
 sendEmail:d=>request('/admin/email',{method:'POST',body:d,authenticated:true}),
 bulkEmail:jobs=>request('/admin/bulk-email',{method:'POST',body:{jobs},authenticated:true}),
 async updateBooking(externalId,status){return request(`/admin/booking-requests/${encodeURIComponent(externalId)}`,{method:'PATCH',body:{status:status==='pending'?'requested':status},authenticated:true})}
};
export default bridge;
