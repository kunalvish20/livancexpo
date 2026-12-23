// Local-only Digio sandbox. No import of checkout, database or activation code.
import {Router} from 'express';
import {randomUUID,randomBytes} from 'node:crypto';
import {localRun} from './env.js';
import {normalizeProvider} from './digio-status.js';
const router=Router(), sessions=new Map();
let starts=[];
const env=process.env;
const credentials=()=>env.DIGIO_ENV==='sandbox'?[env.DIGIO_CLIENT_ID,env.DIGIO_CLIENT_SECRET,env.DIGIO_KYC_TEMPLATE]:[env.DIGIO_SANDBOX_CLIENT_ID,env.DIGIO_SANDBOX_CLIENT_SECRET,env.DIGIO_SANDBOX_TEMPLATE||'DIGILOCKER_AADHAAR_PAN'];
router.use((req,res,next)=>{
 res.set('Cache-Control','no-store');
 if(!localRun()||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||req.headers.origin!==env.PUBLIC_SITE_URL?.replace(/\/$/,'')||!req.is('application/json'))return res.status(403).json({error:'Use /test-check on your configured local development site.'});
 if(!credentials().every(Boolean))return res.status(503).json({error:'Add DIGIO_SANDBOX_CLIENT_ID and DIGIO_SANDBOX_CLIENT_SECRET to .env.local and restart.'});
 for(const [id,s] of sessions)if(s.expires<Date.now())sessions.delete(id);
 next();
});
async function call(path,body){
 const [id,password]=credentials();
 const r=await fetch('https://ext.digio.in:444/client/kyc/v2/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Basic '+Buffer.from(id+':'+password).toString('base64')},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Sandbox HTTP '+r.status);
 return r.json();
}
router.post('/start',async(req,res)=>{
 const email=String(req.body.email||'').trim().toLowerCase(),name=String(req.body.name||'').trim();
 if(req.body.consent!==true||name.length<2||name.length>120||email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return res.status(400).json({error:'Valid demo details and consent are required.'});
 starts=starts.filter(t=>t>Date.now()-3600000);
 if(starts.length>=15)return res.status(429).json({error:'Sandbox session limit reached. Try again later.'});
 starts.push(Date.now());
 try{
  const r=await call('request/with_template',{customer_identifier:email,customer_name:name,template_name:credentials()[2],notify_customer:false,generate_access_token:true,reference_id:'demo_'+randomUUID().replaceAll('-','')});
  const id=r.id||r.request_id||r.kyc_request_id||r.data?.id;
  if(!/^KID[A-Za-z0-9_-]{6,}$/.test(id))throw Error();
  const token=randomBytes(32).toString('base64url');
  sessions.set(token,{id,email,expires:Date.now()+1800000});
  res.json({token,environment:'sandbox',request_id:id,identifier:email,access_token:r.access_token||r.token_id||r.data?.access_token});
 }catch{res.status(502).json({error:'Could not start Digio sandbox. Check sandbox credentials and workflow name.'});}
});
router.post('/status',async(req,res)=>{
 const s=sessions.get(req.body.token);
 if(!s)return res.status(404).json({error:'Demo expired. Start again.'});
 if(s.last>Date.now()-5000)return res.json({status:s.status||'pending'});
 s.last=Date.now();
 try{
  const r=await call(encodeURIComponent(s.id)+'/response'),o=r.response||r.data||r;
  const id=o.id||o.request_details?.id||o.kyc_request?.id;
  if(id&&id!==s.id||o.customer_identifier&&o.customer_identifier.toLowerCase()!==s.email)throw Error();
  s.status=normalizeProvider(r);
  res.json({status:s.status});
 }catch{res.status(502).json({error:'Unable to check sandbox status. Try Check status again.'});}
});
export default router;
