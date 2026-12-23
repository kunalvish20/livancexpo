// One place that answers "who is calling, and are they an administrator?".
// The three checks run together, and repeated reads by the same signed-in person
// within a few seconds share one answer. Every write is checked afresh.
import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {missing,setupMessage} from './env.js';
import {dbFailure} from './db-errors.js';
import {can,cleanPermissions} from '../shared/team-access.js';
const url=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
const key=process.env.SUPABASE_ANON_KEY||process.env.VITE_SUPABASE_ANON_KEY;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const REUSE_MS=15000;
const recent=new Map();
const bearer=req=>{const m=/^Bearer (\S+)$/i.exec(req.headers.authorization||'');if(!m)throw fail(401,'Sign in required');return m[1]};
function claims(access){try{return JSON.parse(Buffer.from(access.split('.')[1],'base64url').toString('utf8'))||{}}catch{return {}}}
async function load(access){
 if(missing.length)throw fail(503,setupMessage());
 const client=createClient(url,key,{global:{headers:{Authorization:`Bearer ${access}`}},auth:{persistSession:false,autoRefreshToken:false}});
 // The unverified subject only chooses which row to request. Row security uses the
 // verified token, and the result is discarded unless Supabase confirms the same user.
 const checking=client.auth.getUser(access);
 const claimed=claims(access).sub;
 const subject=/^[0-9a-f-]{36}$/i.test(String(claimed))?claimed:(await checking).data?.user?.id;
 const [auth,profile,admin]=await Promise.all([
  checking,
  subject?client.from('profiles').select('id,role,full_name').eq('id',subject).maybeSingle():{},
  subject?client.rpc('lv_my_access'):{}
 ]);
 const user=auth.data?.user,error=auth.error;
 if(error){
  if(error.status===401||error.status===403||error.code==='session_not_found'||error.code==='bad_jwt')throw fail(401,'Your session has expired. Sign in again.');
  throw dbFailure('Account service unavailable',error);
 }
 if(!user||user.id!==subject)throw fail(401,'Your session has expired. Sign in again.');
 if(profile.error)throw dbFailure('Could not load member profile',profile.error);
 let role='member',owner=false,permissions={};
 if(admin.error?.code==='PGRST202'){
  // The team part of LIVANCE_COMPLETE.sql has not been run yet: only the original administrators.
  if(profile.data?.role==='admin'){
   const check=await client.rpc('is_admin');
   if(check.error)throw dbFailure('Could not check administrator access',check.error);
   if(check.data===true){role='admin';owner=true}
  }
 }else{
  if(admin.error)throw dbFailure('Could not check administrator access',admin.error);
  const access=admin.data;
  if(access?.role==='owner'){role='admin';owner=true}
  else if(access?.role==='admin')role='admin';
  else if(access?.role==='staff'){role='staff';permissions=cleanPermissions(access.permissions)}
 }
 return {user,client,role,owner,permissions,name:profile.data?.full_name||user.user_metadata?.full_name||''};
}
export async function identity(req,{fresh=false}={}){
 const access=bearer(req);
 if(req.method!=='GET')return load(access);
 const id=createHash('sha256').update(access).digest('hex'),now=Date.now(),hit=recent.get(id);
 if(!fresh&&hit&&now<hit.until)return hit.promise;
 if(recent.size>500)recent.clear();
 const expires=Number(claims(access).exp)*1000||0;
 const entry={until:Math.min(now+REUSE_MS,expires),promise:load(access)};
 recent.set(id,entry);
 entry.promise.catch(()=>{if(recent.get(id)===entry)recent.delete(id)});
 return entry.promise;
}
/** After someone's access changes, forget earlier answers on this server at once. */
export const forgetIdentities=()=>recent.clear();
let serviceClient;
export const service=()=>serviceClient??=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
/** Admin, or staff who were given one of these sections at this level. Staff have no direct
    database rights for these tables, so after this check their request uses the server's own. */
export async function asTeam(req,sections,level='view'){
 const actor=await identity(req);
 if(![sections].flat().some(section=>can(actor,section,level)))throw fail(403,actor.role==='staff'?'You do not have access to this. Ask your administrator.':'Administrator access required');
 return {...actor,db:actor.role==='admin'?actor.client:service()};
}
export async function asAdmin(req){const actor=await identity(req);if(actor.role!=='admin')throw fail(403,'Administrator access required');return actor}
