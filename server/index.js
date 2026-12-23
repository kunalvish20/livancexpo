import {missing,setupMessage,trialHostAllowed} from './env.js';
import express from 'express';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import cors from 'cors';
import helmet from 'helmet';
import { createClient } from '@supabase/supabase-js';
import liveRouter from './live.js';
import checkoutRouter,{checkoutWebhook} from './checkout.js';
import testCheckRouter from './test-check.js';
import guestRouter,{processPendingReceipts} from './guest-checkout.js';
import digioRouter from './digio.js';
import voAgreementsRouter from './vo-agreements.js';
import discountsRouter from './discounts.js';
import teamRouter from './team.js';
const app=express();
app.disable('x-powered-by');app.use(helmet({contentSecurityPolicy:false,crossOriginOpenerPolicy:{policy:'same-origin-allow-popups'}}));
const origin=process.env.CLIENT_ORIGIN||'http://localhost:5173';app.use(cors({origin}));
app.use((req,res,next)=>trialHostAllowed(req)?next():res.status(403).json({error:'This is a test setup and works only on its Vercel link.'}));
// Razorpay signs the exact raw webhook bytes; JSON parsing must come afterwards.
app.post('/api/v2/checkout/webhook',express.raw({type:'application/json',limit:'256kb'}),checkoutWebhook);
app.use(express.json({limit:'2mb'}));
app.use('/api/v2/checkout',checkoutRouter);
app.use('/api/v2/test-check',testCheckRouter);
app.use('/api/v2/guest',guestRouter);
app.use('/api/v2/digio',digioRouter);
app.use('/api/v2/agreements',voAgreementsRouter);
app.use('/api/v2/discounts',discountsRouter);
app.use('/api/v2/team',teamRouter);
app.use('/api/v2',liveRouter);
const url=process.env.SUPABASE_URL, key=process.env.SUPABASE_ANON_KEY;
if(missing.length&&process.env.NODE_ENV!=='test')console.warn('[setup] '+setupMessage());
const db=()=>{if(!url||!key)throw Error('Configure SUPABASE_URL and SUPABASE_ANON_KEY');return createClient(url,key,{auth:{persistSession:false}})};
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
app.get('/api/health',(req,res)=>res.json({ok:true,configured:missing.length===0}));
const auth=asyncRoute(async(req,res,next)=>{const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');if(!token)return res.status(401).json({error:'Sign in required'});const client=db();const {data:{user},error}=await client.auth.getUser(token);if(error||!user)return res.status(401).json({error:'Invalid session'});req.user=user;req.db=createClient(url,key,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false}});next()});
const admin=asyncRoute(async(req,res,next)=>{const {data,error}=await req.db.rpc('is_admin');if(error)throw error;if(data!==true)return res.status(403).json({error:'Administrator access required'});next()});
const allowed={locations:['name','slug','city','address','description','image','active','desk_price'],rooms:['location_id','name','capacity','price_hour','image','active'],leads:['name','email','phone','message','status'],bookings:['room_id','location_id','booking_date','start_time','end_time','type','status','total_amount','notes'],content:['title','slug','excerpt','body','type','published'],tickets:['subject','message','status'],coupons:['code','discount_percent','active']};
app.get('/api/public/:table',asyncRoute(async(req,res)=>{const t=req.params.table;if(!['locations','rooms','content'].includes(t))return res.status(404).end();let q=db().from(t).select('*');if(t==='content')q=q.eq('published',true);else q=q.eq('active',true);const {data,error}=await q.order('created_at',{ascending:false});if(error)throw error;res.json(data)}));
app.post('/api/contact',asyncRoute(async(req,res)=>{const {name,email,phone,message}=req.body;if(typeof name!=='string'||name.trim().length<2||typeof email!=='string'||!/^\S+@\S+\.\S+$/.test(email)||typeof message!=='string'||message.trim().length<5)return res.status(400).json({error:'Please provide valid name, email and message'});const {error}=await db().from('leads').insert({name:name.slice(0,120),email:email.slice(0,254),phone:String(phone||'').slice(0,30),message:message.slice(0,4000)});if(error)throw error;res.status(201).json({ok:true})}));
app.get('/api/me/bookings',auth,asyncRoute(async(req,res)=>{const {data,error}=await req.db.from('bookings').select('*,rooms(name),locations(name)').order('created_at',{ascending:false});if(error)throw error;res.json(data)}));
app.post('/api/bookings',(_req,res)=>res.status(409).json({error:'Use guest checkout to book this service.'}));
app.get('/api/admin/:table',auth,admin,asyncRoute(async(req,res)=>{const t=req.params.table;if(!allowed[t])return res.status(404).end();const {data,error}=await req.db.from(t).select('*').order('created_at',{ascending:false}).limit(500);if(error)throw error;res.json(data)}));
app.post('/api/admin/:table',auth,admin,asyncRoute(async(req,res)=>{const t=req.params.table;if(!allowed[t])return res.status(404).end();let input=Object.fromEntries(Object.entries(req.body||{}).filter(([k])=>allowed[t].includes(k)));if(t==='bookings')return res.status(403).json({error:'Create bookings through the authenticated booking endpoint'});const {data,error}=await req.db.from(t).insert(input).select().single();if(error)throw error;res.status(201).json(data)}));
app.patch('/api/admin/:table/:id',auth,admin,asyncRoute(async(req,res)=>{const t=req.params.table;if(!allowed[t])return res.status(404).end();const input=Object.fromEntries(Object.entries(req.body||{}).filter(([k])=>allowed[t].includes(k)));const {data,error}=await req.db.from(t).update(input).eq('id',req.params.id).select().single();if(error)throw error;res.json(data)}));
app.delete('/api/admin/:table/:id',auth,admin,asyncRoute(async(req,res)=>{const t=req.params.table;if(!allowed[t]||['bookings','leads'].includes(t))return res.status(403).end();const {error}=await req.db.from(t).delete().eq('id',req.params.id);if(error)throw error;res.status(204).end()}));
const dist=fileURLToPath(new URL('../dist/',import.meta.url));
if(process.env.VERCEL!=='1'&&existsSync(resolve(dist,'index.html'))){
 app.use(express.static(dist,{index:false,redirect:false,setHeaders(res,file){
  // Built files carry a content hash in their name; photos and fonts rarely change.
  if(/[\\/]assets[\\/]/.test(file))res.set('Cache-Control','public, max-age=31536000, immutable');
  else if(/\.(webp|jpg|png|svg|woff2)$/.test(file))res.set('Cache-Control','public, max-age=604800, stale-while-revalidate=2592000');
 }}));
 app.get('*',(req,res,next)=>{if(req.path.startsWith('/api/'))return next();const p=req.path.replace(/\/$/,'')||'/';if(p==='/')return res.sendFile(resolve(dist,'index.html'));if(p==='/dedicated-desk')return res.redirect(301,'/dedicated-seats');if(p==='/locations/cyber-city-gurugram')return res.redirect(301,'/locations/nh-8');if(p==='/locations/ghitorni-delhi')return res.redirect(301,'/locations/ghitorni');if(p==='/landing'||p==='/hot-desk'){const name=p==='/landing'?'virtual-office':'workspaces';return res.sendFile(resolve(dist,'site-pages',name+'.html'));}if(/^\/(admin|dashboard|success)(\/|$)/.test(p)||['/test-check','/dedicated-seats/checkout','/virtual-office/checkout','/book','/user-login','/login','/checkout','/checkout-vo','/onboarding','/virtual-office/documents'].includes(p))return res.sendFile(resolve(dist,'portal.html'));if(!/^\/[a-z0-9/-]+$/.test(p))return res.status(404).sendFile(resolve(dist,'404.html'));const file=resolve(dist,'site-pages',p.slice(1).replaceAll('/','--')+'.html');if(existsSync(file))return res.sendFile(file);return res.status(404).sendFile(resolve(dist,'404.html'));});
}
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:process.env.NODE_ENV==='production'?'Request failed':err.message})});
if (process.env.VERCEL !== '1' && process.env.NODE_ENV !== 'test') app.listen(Number(process.env.PORT)||3001,process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1',()=>console.log('Livance API on port '+(process.env.PORT||3001)));
export default app;

if(process.env.LOCAL_RECEIPT_WORKER==='true'&&process.env.NODE_ENV!=='production'&&process.env.NODE_ENV!=='test'&&process.env.VERCEL!=='1'){
 let running=false;
 setInterval(async()=>{
  if(running)return;
  running=true;
  try{await processPendingReceipts()}catch(e){console.error('[receipt retry]',e.code||e.status||'unavailable')}finally{running=false}
 },60000).unref();
}
