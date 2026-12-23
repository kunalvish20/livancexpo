import {checkoutScope} from './trial.js';
import {trial as localTrial} from './env.js';
import {SOLUTIONS,CENTRES,SOURCES,PLANS,TIMELINES,STAGES,solutionKey,centreKey} from '../shared/crm-options.js';
import {invalidateCatalogue,catalogueGeneration,primeCatalogue} from './catalogue-cache.js';
import {indiaDate} from './date-utils.js';
import {dbFailure} from './db-errors.js';
import {identity,asTeam,service as teamService} from './identity.js';
import {can} from '../shared/team-access.js';
import {missing,setupMessage} from './env.js';
import {Router} from 'express';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {paymentDocument,internalDocument} from './customer-documents.js';
import {bookingAcknowledgement} from './booking-acknowledgement.js';
import {smtpConfigured,smtpSend} from './smtp-mailer.js';
const siteSettings=JSON.parse(readFileSync(new URL('../content/settings.json',import.meta.url),'utf8'));
const sitePages=new Set(JSON.parse(readFileSync(new URL('../content/pages.json',import.meta.url),'utf8')).map(p=>p.path));
const formNeeds=new Set(['Virtual office','Dedicated seat','Private cabin or team office','Hot desk','Day pass','Meeting room','Managed office','Site visit']);
const formServices=new Set(['virtual-office','virtual-office-company-registration','virtual-office-gst-registration','business-address','workspace','dedicated-seat','private-cabin','hot-desk','day-pass','meeting-room','managed-office','site-visit']);
const formCentres=new Set(['delhi','gurgaon','not-sure']);
const formTimelines=new Set(['This week','This month','In 1 to 3 months','Just exploring']);
import {createClient} from '@supabase/supabase-js';
const router=Router();
const url=process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key=process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const base=()=>{if(missing.length)throw fail(503,setupMessage());return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})};
const run=f=>(req,res,next)=>Promise.resolve(f(req,res,next)).catch(next);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const text=(v,max=200)=>String(v??'').trim().slice(0,max);
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const email=v=>{const e=text(v,254).toLowerCase();if(!emailPattern.test(e))throw fail(400,'Enter a valid email address');return e};
const limit=new Map();
function basicLimit(req,rate=12,period=3600000){const ip=String(req.headers['x-forwarded-for']||req.ip||'').split(',')[0];const k=`${req.path}/${ip}`;const now=Date.now();const r=limit.get(k)||{n:0,end:now+period};if(r.end<now){r.end=now+period;r.n=0}r.n++;limit.set(k,r);if(limit.size>10000)limit.clear();if(r.n>rate)throw fail(429,'Too many requests. Please try again later.')}
// All email is server-side, sent through the configured SMTP account, never through Resend.
function htmlEscape(s){return String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))}
const configuredMail=()=>smtpConfigured();
async function deliver(to,subject,body,kind='transactional',opt={}){
 if(!configuredMail())throw fail(503,'SMTP is not configured. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM.');
 const recipient=email(to),title=text(subject,240),content=text(body,9000);
 if(!title||!content)throw fail(400,'Email subject and body are required');
 const html='<div style="font:15px/1.7 Arial,sans-serif;color:#253047;max-width:680px">'+htmlEscape(content).replace(/\n/g,'<br>')+(opt.unsubscribe?`<hr><p style="font-size:12px;color:#667085">To stop marketing email, <a href="${htmlEscape(opt.unsubscribe)}">unsubscribe here</a>.</p>`:'')+'</div>';
 return smtpSend({to:recipient,subject:title,text:content,html,unsubscribe:opt.unsubscribe});
}
router.get('/health',(_req,res)=>res.json({ok:true,backend:'livance',supabase:missing.length===0,...(missing.length?{setup:setupMessage()}:{}),email:configuredMail(),paymentMode:process.env.RAZORPAY_PRODUCTION_ENABLED==='true'?'service_checkout':'booking_request_only'}));
router.get('/session',run(async(req,res)=>{const a=await identity(req,{fresh:true});res.json({id:a.user.id,email:a.user.email,role:a.role,owner:a.owner,permissions:a.permissions,name:a.name,phone:a.user.user_metadata?.phone||''})}));
router.get('/public-state',run(async(_req,res)=>{const revision=catalogueGeneration();const {data,error}=await base().from('livance_public_state').select('payload,version').eq('id',1).maybeSingle();if(error)throw dbFailure('Public catalogue unavailable',error);primeCatalogue(data?.payload,revision);res.json({version:data?.version||0,data:data?.payload||null})}));
let inventoryClient;
router.get('/availability',run(async(req,res)=>{
 const started=performance.now();
 if(missing.length)throw fail(503,setupMessage());
 const service=inventoryClient??=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const today=indiaDate(),end=new Date(Date.parse(today+'T00:00:00Z')+60*86400000).toISOString().slice(0,10);
 const [bookings,holds]=await Promise.all([
  service.from('livance_booking_requests').select('kind,centre,room_id,booking_date,start_hour,end_hour,quantity').eq('status','confirmed').gte('booking_date',today).lte('booking_date',end).in('kind',['meeting_room','day_pass']).limit(3000),
  service.from('livance_checkout_orders').select('kind,selection,room_id,booking_date,start_hour,end_hour').eq('mode',process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')?'test':'live').in('status',['created','authorized','paid']).is('booking_request_id',null).or('status.eq.paid,hold_until.gt.'+new Date().toISOString()).gte('booking_date',today).lte('booking_date',end).limit(3000)
 ]);if(bookings.error||holds.error)throw dbFailure('Live availability unavailable',bookings.error||holds.error);
 res.set('Server-Timing','availability;dur='+Math.round(performance.now()-started));
 res.set('Cache-Control','no-store').json([...bookings.data,...holds.data.map(h=>({kind:h.kind,centre:h.selection?.centre,room_id:h.room_id,booking_date:h.booking_date,start_hour:h.start_hour,end_hour:h.end_hour,quantity:h.selection?.params?.qty}))]);
}));
router.get('/admin/state',run(async(req,res)=>{const a=await asTeam(req,'catalogue','view');const {data,error}=await a.db.from('livance_state').select('payload,version').eq('id',1).maybeSingle();if(error)throw fail(503,error.message);const saved=data?.payload||null;res.json({version:data?.version||0,data:saved&&a.role==='staff'?{centres:saved.centres,rooms:saved.rooms}:saved})}));
// Single-writer optimistic concurrency: never silently overwrite another admin's changes.
router.put('/admin/state',run(async(req,res)=>{
 const a=await asTeam(req,'catalogue','edit'),expected=Number(req.body?.version),data=req.body?.data;
 if(!Number.isInteger(expected)||expected<0||!data||typeof data!=='object'||Array.isArray(data))throw fail(400,'Invalid state payload');
 let obj=structuredClone(data);
 // Staff may change rooms and seats only; everything else keeps its saved value.
 if(a.role==='staff'){
  const {data:now,error:readError}=await a.db.from('livance_state').select('payload').eq('id',1).maybeSingle();
  if(readError||!now)throw fail(503,'Unable to load the current catalogue.');
  if(!Array.isArray(data.centres)||!Array.isArray(data.rooms))throw fail(400,'Invalid catalogue.');
  obj={...now.payload,centres:structuredClone(data.centres),rooms:structuredClone(data.rooms)};
 }
 delete obj.session;delete obj.access_token;delete obj.refresh_token;
 if(Array.isArray(obj.users))obj.users=obj.users.map(u=>{const {password,token,refreshToken,...rest}=u;return rest});
 // Do not allow fake paid orders from the browser to be treated as real payment evidence.
 if(Array.isArray(obj.orders))obj.orders=obj.orders.map(o=>({...o,status:o.status==='paid'?'unverified':o.status}));
 if(JSON.stringify(obj).length>1500000)throw fail(413,'State exceeds 1.5 MB');
 let response;
 if(expected===0){const {data:row,error}=await a.db.from('livance_state').insert({id:1,payload:obj,version:1}).select('version').single();if(error){if(error.code==='23505')throw fail(409,'The state was initialized in another session');throw fail(503,error.message)}response=row}
 else {const {data:row,error}=await a.db.from('livance_state').update({payload:obj,version:expected+1,updated_at:new Date().toISOString()}).eq('id',1).eq('version',expected).select('version').maybeSingle();if(error)throw fail(503,error.message);if(!row)throw fail(409,'Another admin changed the data. Reload to review before saving.');response=row}
 invalidateCatalogue();res.json({ok:true,version:response.version});
}));
router.post('/enquiries',run(async(req,res)=>{
 basicLimit(req);if(req.body?.website)return res.status(202).json({ok:true});
 const b=req.body||{};const siteForm=b.formVersion==='seo-v3';
 if(siteForm){if(process.env.NODE_ENV==='production'&&!siteSettings.privacyApproved)throw fail(403,'Online enquiries are not yet enabled. Please call the centre.');if(!formNeeds.has(b.solution)||!formCentres.has(b.centre)||!sitePages.has(b.page)||!formServices.has(b.service)||(b.sourceService&&!formServices.has(b.sourceService))||(b.sourceCentre&&!formCentres.has(b.sourceCentre))||(b.timeline&&!formTimelines.has(b.timeline)))throw fail(400,'Select a valid service, centre and timeline.');}
 let phone=text(b.phone,20).replace(/\D/g,'');if(phone.length===12&&phone.startsWith('91'))phone=phone.slice(2);
 if(text(b.name,100).length<2||!/^\d{10}$/.test(phone))throw fail(400,'Enter your name and 10-digit mobile');
 const id=randomUUID(); const seatCount=b.seats==null||b.seats===''?null:Number(b.seats);if(seatCount!==null&&(!Number.isInteger(seatCount)||seatCount<1||seatCount>500))throw fail(400,'Enter a valid team size');
 const row={id,name:text(b.name,100),email:text(b.email,254)?email(b.email):null,phone,company:text(b.company,140)||null,solution:text(b.solution,80)||null,vo_plan:text(b.voPlan,50)||null,seats:seatCount,centre:text(b.centre,80)||null,message:text(b.message,1500)||null,source:text(b.source,150)||'Website',marketing_opt_in:siteForm?false:b.marketingOptIn===true,...(siteForm?{source:b.page,service:b.service,source_service:b.sourceService||null,source_centre:b.sourceCentre||null,timeline:text(b.timeline,50)||null,budget:text(b.budget,100)||null}:{})};
 const {error}=await base().from('livance_enquiries').insert(row);if(error){console.error('Enquiry save failed:',error.code);throw fail(503,'Unable to save the enquiry. Please call the centre.');}
 // Best-effort notifications; a lead is saved even if the email provider is unavailable.
 if(configuredMail()&&process.env.NOTIFY_EMAIL){deliver(process.env.NOTIFY_EMAIL,'New Livance enquiry: '+row.name,`New enquiry received.\n\nName: ${row.name}\nEmail: ${row.email}\nPhone: ${row.phone}\nSolution: ${row.solution||'—'}\nCentre: ${row.centre||'—'}\nMessage: ${row.message||'—'}`,'lead').catch(e=>console.error('Lead email failed:',e.message))}
 res.status(201).json({ok:true,id});
}));
// Manual CRM lead creation is restricted to a verified administrator; no marketing consent inferred.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const crmDate=v=>{if(!v)return null;if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw fail(400,'Enter a valid date.');return v;};
async function crmLeadRow(a,b,existing){let phone=text(b.phone,20).replace(/\D/g,'');if(phone.length===12&&phone.startsWith('91'))phone=phone.slice(2);
 if(text(b.name,100).length<2||!/^\d{10}$/.test(phone))throw fail(400,'Enter a name and valid 10-digit mobile number.');
 const solution=solutionKey(b.solution),centre=centreKey(b.centre);if((!SOLUTIONS.includes(solution)&&(!existing||solution!==solutionKey(existing.solution)))||(!CENTRES.some(x=>x[0]===centre)&&(!existing||centre!==centreKey(existing.centre))))throw fail(400,'Select a valid service and centre.');
 const source=text(b.source,150)||'CRM manual';if(!SOURCES.includes(source)&&source!==existing?.source)throw fail(400,'Choose a valid source.');
 const seats=b.seats==null||b.seats===''?null:Number(b.seats);if(seats!==null&&(!Number.isInteger(seats)||seats<1||seats>500))throw fail(400,'Seats must be between 1 and 500.');
 const value=Number(b.value||0),paise=Math.round(value*100);if(!Number.isSafeInteger(paise)||paise<0||paise>1000000000000)throw fail(400,'Enter a valid deal value.');
 const owner=text(b.owner_id,36)||null;if(owner){if(!uuid.test(owner))throw fail(400,'Choose a valid owner.');if(owner!==existing?.owner_id&&!(await leadOwners()).some(x=>x.id===owner))throw fail(400,'The selected owner is unavailable.');}
 const plan=solution==='Virtual office'?text(b.vo_plan,50)||null:null;if(plan&&!PLANS.some(x=>x[0]===plan))throw fail(400,'Choose a valid virtual office plan.');
 const stage=b.stage||'new',kind=b.lead_kind||'new';if(!STAGES.includes(stage)||!['new','renewal'].includes(kind))throw fail(400,'Choose a valid stage and lead type.');
 const renewal=kind==='renewal'?crmDate(b.renewal_date):null;if(kind==='renewal'&&!renewal)throw fail(400,'Choose a renewal date.');
 const timeline=text(b.timeline,50)||null;if(timeline&&!TIMELINES.includes(timeline))throw fail(400,'Choose a valid timeline.');
 return {name:text(b.name,100),phone,email:text(b.email,254)?email(b.email):null,company:text(b.company,140)||null,solution,centre,source,seats,vo_plan:plan,message:text(b.message,1500)||null,timeline,budget:text(b.budget,100)||null,owner_id:owner,deal_value_paise:paise,tags:[...new Set(text(b.tags,500).split(',').map(x=>x.trim().toLowerCase().slice(0,40)).filter(Boolean))].slice(0,20),lead_kind:kind,renewal_date:renewal,stage,follow_up:crmDate(b.follow_up)};
}
router.post('/admin/enquiries',run(async(req,res)=>{const a=await asTeam(req,'leads','edit'),b=req.body||{};const row=await crmLeadRow(a,b);const id=randomUUID();const {error}=await a.db.from('livance_enquiries').insert({id,...row,marketing_opt_in:false});if(error)throw dbFailure('Unable to save lead',error);res.status(201).json({ok:true,id});}));
router.patch('/admin/enquiries/:id',run(async(req,res)=>{const a=await asTeam(req,'leads','edit');if(!uuid.test(req.params.id))throw fail(400,'Invalid lead');const {data:existing,error}=await a.db.from('livance_enquiries').select('*').eq('id',req.params.id).maybeSingle();if(error)throw dbFailure('Unable to load lead',error);if(!existing)throw fail(404,'Lead not found');const row=await crmLeadRow(a,req.body||{},existing);const r=await a.db.from('livance_enquiries').update(row).eq('id',req.params.id);if(r.error)throw dbFailure('Unable to update lead',r.error);res.json({ok:true});}));
// People a lead can be assigned to: owners, administrators and staff who work on leads.
async function leadOwners(){
 const db=teamService();
 const [admins,team]=await Promise.all([db.from('profiles').select('id,full_name').eq('role','admin').order('full_name'),db.from('livance_team').select('user_id,full_name,role,permissions').eq('active',true).order('full_name')]);
 if(admins.error)throw dbFailure('Unable to load team',admins.error);
 // Before the team part of the SQL has been run there are only the original administrators.
 if(team.error&&!['42P01','PGRST205'].includes(team.error.code))throw dbFailure('Unable to load team',team.error);
 const list=(admins.data||[]).map(p=>({id:p.id,full_name:p.full_name}));
 for(const m of team.data||[])if(can(m,'leads','edit')&&!list.some(x=>x.id===m.user_id))list.push({id:m.user_id,full_name:m.full_name});
 return list;
}
router.get('/admin/team',run(async(req,res)=>{await asTeam(req,'leads','view');const db=teamService();res.json(await Promise.all((await leadOwners()).map(async p=>{if(p.full_name)return p;const r=await db.auth.admin.getUserById(p.id);return {...p,full_name:r.data?.user?.email||'Administrator '+p.id.slice(0,8)}})));}));
router.get('/admin/enquiries',run(async(req,res)=>{const a=await asTeam(req,'leads','view');const {data,error}=await a.db.from('livance_enquiries').select('*').order('created_at',{ascending:false}).limit(500);if(error)throw fail(503,error.message);res.json(data)}));
router.post('/booking-requests',run(async(req,res)=>{
 basicLimit(req,18);const a=await identity(req),b=req.body||{};
 const kind=text(b.kind,40);if(kind!=='credits')throw fail(400,'Invalid booking type');
 const p=b.params&&typeof b.params==='object'&&!Array.isArray(b.params)?b.params:{};
 const date=text(p.date,10),start=Number(p.start),end=start+Number(p.hours);
 if(kind==='meeting_room'&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!(start>=(String(b.centre||p.centre)==='ghitorni'?8:9)&&end<=20&&start<end)||!text(p.roomId,80)))throw fail(400,'Select a valid date, room and timeslot');
 if(kind==='day_pass'&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(Number(p.qty))||Number(p.qty)<1||Number(p.qty)>5))throw fail(400,'Select a valid day pass date and quantity');
 if(['meeting_room','day_pass'].includes(kind)&&date<indiaDate())throw fail(400,'The selected date is in the past');
 // Customer totals are unverified hints, never an authoritative booking price.
 const customerEstimate=Math.max(0,Math.min(1000000000,Math.round(Number(b.total)||0)));
 const row={user_id:a.user.id,member_email:a.user.email,kind,centre:text(b.centre||p.centre,80)||null,room_id:kind==='meeting_room'?text(p.roomId,80):null,booking_date:date||null,start_hour:kind==='meeting_room'?start:null,end_hour:kind==='meeting_room'?end:null,quantity:kind==='day_pass'?Number(p.qty):null,business:text(b.business,180)||null,requested_total_paise:0,parameters:{...p,customer_estimate_paise:customerEstimate},billing:typeof b.billing==='object'&&b.billing?b.billing:{},status:'requested'};
 const {data,error}=await a.client.from('livance_booking_requests').insert(row).select('id,status,created_at').single();if(error)throw fail(503,error.message);
 if(configuredMail()&&process.env.NOTIFY_EMAIL){deliver(process.env.NOTIFY_EMAIL,'New Livance booking request',`A new ${kind} booking request was submitted.\nReference: ${data.id}\nMember: ${a.user.email}\nCentre: ${row.centre||'—'}\nDate: ${date||'—'}\nCustomer estimate (unverified): ₹${(customerEstimate/100).toFixed(2)}\nStatus: Awaiting manual confirmation. No payment was taken.`,'booking').catch(e=>console.error('Booking email failed:',e.message))}
 res.status(201).json({ok:true,...data});
}));
// Account-scoped payment receipts include historical captured payments, even if booking reconciliation is pending.
router.get('/my/documents',run(async(req,res)=>{
 const a=await identity(req);
 const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!serviceKey)throw fail(503,'Document service is not configured.');
 const service=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const [payments,invoices]=await Promise.all([
  service.from('livance_checkout_orders').select('id,mode,kind,paid_at,razorpay_payment_id,razorpay_order_id,amount_paise,billing,member_email,status,refund_amount_paise,booking_request_id,selection,quote,guest_claimed_at').eq('user_id',a.user.id).eq('mode','live').not('paid_at','is',null).order('paid_at',{ascending:false}).limit(200),
  service.from('livance_manual_invoices').select('id,invoice_no,description,created_at,due_date,customer_name,customer_email,amount_paise,status,payment_reference').eq('customer_id',a.user.id).order('created_at',{ascending:false}).limit(200)
 ]);
 if(payments.error||invoices.error)throw dbFailure('Unable to load billing documents',payments.error||invoices.error);
 res.set('Cache-Control','private, no-store').json([...payments.data.map(paymentDocument).filter(Boolean),...invoices.data.map(internalDocument)].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)));
}));
router.get('/my/booking-requests',run(async(req,res)=>{const a=await identity(req);const {data,error}=await a.client.from('livance_booking_requests').select('*').eq('user_id',a.user.id).order('created_at',{ascending:false}).limit(100);if(error)throw fail(503,error.message);res.json(data)}));
router.get('/my/booking-requests/:id/acknowledgement',run(async(req,res)=>{
 const a=await identity(req);
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id))throw fail(400,'Invalid booking reference');
 const {data,error}=await a.client.from('livance_booking_requests').select('id,user_id,member_email,kind,centre,booking_date,business,requested_total_paise,status,created_at').eq('id',req.params.id).eq('user_id',a.user.id).maybeSingle();
 if(error)throw fail(503,'Unable to load your booking request');
 if(!data)throw fail(404,'Booking request not found');
 if(Number(data.requested_total_paise)>0)throw fail(409,'For paid bookings, use the verified payment receipt in your dashboard.');
 res.set('Cache-Control','private, no-store').type('html').send(bookingAcknowledgement(data));
}));
router.get('/admin/booking-requests',run(async(req,res)=>{const a=await asTeam(req,'bookings','view');const {data,error}=await a.db.from('livance_booking_requests').select('*').order('created_at',{ascending:false}).limit(500);if(error)throw fail(503,error.message);res.json(data)}));
router.patch('/admin/booking-requests/:id',run(async(req,res)=>{const a=await asTeam(req,'bookings','edit');const status=text(req.body?.status,30);if(!['requested','confirmed','rejected','cancelled'].includes(status))throw fail(400,'Invalid status');const {data:existing,error:lookup}=await a.db.from('livance_booking_requests').select('parameters').eq('id',req.params.id).single();if(lookup)throw fail(404,'Booking not found');if(existing.parameters?.checkout_order_id&&['cancelled','rejected'].includes(status))throw fail(409,'Paid bookings must be cancelled through the payment/refund workflow.');const {data,error}=await a.db.from('livance_booking_requests').update({status,updated_at:new Date().toISOString()}).eq('id',req.params.id).select('id,status,member_email,kind,booking_date').single();if(error){if(error.code==='23P01')throw fail(409,'Another confirmed booking already occupies that room and time');throw fail(503,error.message)}
 if(configuredMail()&&data.member_email&&['confirmed','rejected','cancelled'].includes(status)){
   deliver(data.member_email,'Livance booking '+status,`Your ${data.kind.replaceAll('_',' ')} booking request ${data.id} is now ${status}.\nDate: ${data.booking_date||'See your dashboard'}\n\nThis is a booking status update, not a payment receipt.`,'booking').catch(e=>console.error('Booking status email failed:',e.message));
 }
 res.json({id:data.id,status:data.status})}));
function monthRange(raw){const m=text(raw,7);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))throw fail(400,'Choose a valid month.');const [year,month]=m.split('-').map(Number);const next=new Date(Date.UTC(year,month,1)).toISOString().slice(0,10);return {start:m+'-01',end:next};}
router.get('/admin/revenue',run(async(req,res)=>{const a=await asTeam(req,'targets','view'),{start,end}=monthRange(req.query.month);const service=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});const startUtc=new Date(start+'T00:00:00+05:30').toISOString(),endUtc=new Date(end+'T00:00:00+05:30').toISOString();let captured=0,refund=0;for(let offset=0;;offset+=500){const {data,error}=await service.from('livance_checkout_orders').select('id,amount_paise,refund_amount_paise,status').eq('mode','live').not('paid_at','is',null).not('razorpay_payment_id','is',null).gte('paid_at',startUtc).lt('paid_at',endUtc).order('id').range(offset,offset+499);if(error)throw dbFailure('Revenue report unavailable',error);for(const r of data){captured+=Number(r.amount_paise||0);if(['refunded','partially_refunded'].includes(r.status))refund+=Number(r.refund_amount_paise||0)}if(data.length<500)break;if(offset>=49500)throw fail(503,'Report exceeds its safe processing limit.');}const {data,error}=await a.db.from('livance_revenue_targets').select('target_paise').eq('month',start).maybeSingle();if(error)throw dbFailure('Target unavailable',error);res.json({captured_paise:captured,refund_paise:refund,target_paise:Number(data?.target_paise||0)});}));
router.put('/admin/revenue',run(async(req,res)=>{const a=await asTeam(req,'targets','edit'),{start}=monthRange(req.body?.month),paise=Math.round(Number(req.body?.target)*100);if(!Number.isSafeInteger(paise)||paise<0||paise>1000000000000)throw fail(400,'Enter a valid target.');const {error}=await a.db.from('livance_revenue_targets').upsert({month:start,target_paise:paise,updated_at:new Date().toISOString()});if(error)throw dbFailure('Unable to save target',error);res.json({ok:true});}));
router.post('/admin/tickets',run(async(req,res)=>{const a=await asTeam(req,'tickets','edit'),b=req.body||{},subject=text(b.subject,180),message=text(b.message,5000);if(!uuid.test(b.user_id||'')||!subject||!message)throw fail(400,'Customer, subject and message are required.');const {error}=await a.db.from('tickets').insert({user_id:b.user_id,subject,message,status:'open'});if(error)throw dbFailure('Unable to create ticket',error);res.status(201).json({ok:true});}));
router.get('/admin/customers',run(async(req,res)=>{await asTeam(req,['customers','tickets'],'view');const service=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});const page=Math.max(1,Number(req.query.page)||1);const {data,error}=await service.auth.admin.listUsers({page,perPage:100});if(error)throw fail(503,error.message);res.json(data.users.map(u=>({id:u.id,email:u.email,name:u.user_metadata?.full_name||'',phone:u.user_metadata?.phone||'',created_at:u.created_at,confirmed:!!u.email_confirmed_at})));}));
router.get('/admin/payments',run(async(req,res)=>{const a=await asTeam(req,['payments','virtual_offices'],'view');const service=checkoutScope(createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}}));const page=Math.max(1,Number(req.query.page)||1);let list=service.from('livance_checkout_orders').select('*').eq('mode','live');if(!can(a,'payments'))list=list.eq('kind','virtual_office');const {data,error}=await list.order('created_at',{ascending:false}).range((page-1)*100,page*100-1);if(error)throw fail(503,error.message);
 const ids=(data||[]).filter(o=>o.guest_claim_hash).map(o=>o.id);
 let documents=[];
 if(ids.length){const result=await service.from('livance_guest_documents').select('order_id,document_no,document_type,email_status,email_sent_at,email_attempts').in('order_id',ids);if(result.error)console.error('[CRM guest documents]',result.error.code);else documents=result.data||[];}
 const byOrder=new Map(documents.map(d=>[d.order_id,d]));
 res.set('Cache-Control','private, no-store').json((data||[]).map(({guest_claim_hash,guest_recovery_hash,...safe})=>({...safe,localTrial,guest_document:byOrder.get(safe.id)||null})));}));
router.post('/admin/payment-receipt/:id/email',run(async(req,res)=>{
 basicLimit(req,30,3600000);
 const a=await asTeam(req,['payments','virtual_offices'],'edit');
 if(!uuid.test(req.params.id))throw fail(400,'Invalid payment reference');
 const service=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const {data:order,error:lookup}=await service.from('livance_checkout_orders').select('id,mode,paid_at,razorpay_payment_id,razorpay_order_id,amount_paise,refund_amount_paise,billing,member_email,status,booking_request_id,selection,kind,quote').eq('id',req.params.id).eq('mode','live').maybeSingle();
 if(lookup)throw dbFailure('Unable to retrieve verified payment',lookup);
 if(order&&order.kind!=='virtual_office'&&!can(a,'payments','edit'))throw fail(403,'You can only resend virtual office receipts.');
 const receipt=order&&paymentDocument(order);
 if(!receipt)throw fail(409,'Verified paid payment receipt is not available');
 const recipient=email(order.member_email);
 const price=(Number(receipt.amount_paise)/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const message=[`Your Livance payment receipt ${receipt.number}`,`Service: ${receipt.description}`,`Amount received: INR ${price}`,`Date: ${receipt.date}`,`Razorpay reference: ${receipt.payment_reference}`,`Booking reference: ${receipt.booking_reference||'Processing'}`,`Status: ${receipt.status}`,'','This is a payment receipt, not a statutory GST tax invoice.'];
 const subject=`Livance payment receipt ${receipt.number}`;
 const {data:log,error:logError}=await a.db.from('livance_email_logs').insert({event_key:randomUUID(),recipient,subject,body:message.join('\n'),kind:'payment_receipt',status:'pending'}).select('id').single();
 if(logError)throw dbFailure('Unable to record email attempt',logError);
 try{const id=await deliver(recipient,subject,message.join('\n'),'transactional');await a.db.from('livance_email_logs').update({status:'sent',provider_id:id}).eq('id',log.id);res.json({ok:true,recipient,receipt_number:receipt.number,provider_id:id});}
 catch(e){await a.db.from('livance_email_logs').update({status:'failed',error:e.message}).eq('id',log.id);throw e;}
}));
router.post('/admin/email',run(async(req,res)=>{
 basicLimit(req,100,3600000);const a=await asTeam(req,'email','edit'),b=req.body||{};const to=email(b.to),subject=text(b.subject,240),body=text(b.body,9000);
 if(!subject||!body)throw fail(400,'Subject and body required');
 const {data:log,error:le}=await a.db.from('livance_email_logs').insert({event_key:randomUUID(),recipient:to,subject,body,kind:text(b.kind,50)||'crm',status:'pending'}).select('id').single();if(le)throw fail(503,le.message);
 try{const id=await deliver(to,subject,body,b.kind);await a.db.from('livance_email_logs').update({status:'sent',provider_id:id}).eq('id',log.id);res.json({ok:true,id})}
 catch(e){await a.db.from('livance_email_logs').update({status:'failed',error:e.message}).eq('id',log.id);throw e}
}));
router.post('/admin/bulk-email',run(async(req,res)=>{
 basicLimit(req,10,3600000);const a=await asTeam(req,'email','edit'),jobs=req.body?.jobs;
 if(!Array.isArray(jobs)||jobs.length<1||jobs.length>20)throw fail(400,'Send between 1 and 20 emails at a time');
 if(!configuredMail())throw fail(503,'Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM');
 const {data:consented,error:e}=await a.db.from('livance_enquiries').select('email').eq('marketing_opt_in',true).in('email',jobs.map(x=>email(x.to)));
 if(e)throw fail(503,e.message);
 const allow=new Set(consented.filter(x=>x.email).map(x=>x.email.toLowerCase()));const {data:blocked,error:be}=await a.db.from('livance_suppressions').select('email');if(be)throw fail(503,be.message);
 const suppressed=new Set(blocked.map(x=>x.email.toLowerCase()));const results=[];
 for(const item of jobs){const to=email(item.to);if(!allow.has(to)||suppressed.has(to)){results.push({to,status:'skipped',error:'No marketing opt-in or unsubscribed'});continue;}
  try{const baseUrl=process.env.PUBLIC_SITE_URL||'';const newToken=randomUUID();const {error:te}=await a.db.from('livance_unsubscribe_tokens').insert({token:newToken,email:to});if(te)throw fail(503,te.message);const unsubscribe=baseUrl?`${baseUrl.replace(/\/$/,'')}/api/v2/unsubscribe?token=${newToken}`:null;const id=await deliver(to,item.subject,item.body,'marketing',{unsubscribe});const {error:le}=await a.db.from('livance_email_logs').insert({event_key:randomUUID(),recipient:to,subject:text(item.subject,240),kind:'marketing',status:'sent',provider_id:id});if(le)console.error('Email log:',le.message);results.push({to,status:'sent',id})}catch(e){results.push({to,status:'failed',error:e.message})}
 }
 res.json({results});
}));
router.get('/unsubscribe',run(async(req,res)=>{const uuid=text(req.query.token,80);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid))throw fail(403,'Invalid unsubscribe link');const {data,error}=await base().rpc('livance_unsubscribe',{p_token:uuid});if(error)throw fail(503,error.message);if(!data)throw fail(403,'The unsubscribe link has expired');res.type('html').send('<!doctype html><title>Unsubscribed — Livance</title><main style="font:18px Arial;max-width:500px;margin:12vh auto"><h1>You are unsubscribed.</h1><p>You will not receive further Livance marketing emails.</p></main>')}));
// Error handler local to the live API (never expose secrets/stacktraces).
router.use((err,req,res,_next)=>{if(!err.status){console.error('[live]',req.method,req.path,err.name,err.message);const known=/websocket|supabaseurl|supabasekey|fetch failed|invalid url/i.test(String(err.message));if(known)return res.status(503).json({error:'Account service configuration or connection failed. Use Node.js 22+ and run npm run check:db.',code:'BACKEND_CONNECTION'});}else if(err.status!==503||!missing.length)console.error('[live]',req.path,err.code||err.status);res.status(err.status||500).json({error:err.status?err.message:'Server could not complete this request. Check the API terminal for the error.',...(err.code?{code:err.code}:{})})});
export default router;
