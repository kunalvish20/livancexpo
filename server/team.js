/** Admin panel > Team: who can open the admin panel, and which sections. */
import {Router} from 'express';
import {asAdmin,service,forgetIdentities} from './identity.js';
import {dbFailure} from './db-errors.js';
import {smtpConfigured,smtpSend} from './smtp-mailer.js';
import {cleanPermissions} from '../shared/team-access.js';
import {randomBytes} from 'node:crypto';
const router=Router();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const route=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const text=(v,max)=>String(v??'').trim().slice(0,max);
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const problem=(label,error)=>['42P01','PGRST205','PGRST202'].includes(error?.code)?fail(503,'Run the latest sql/LIVANCE_COMPLETE.sql in Supabase once to turn on Team.'):dbFailure(label,error);

async function owners(db){
 const {data,error}=await db.from('profiles').select('id,full_name').eq('role','admin');
 if(error)throw problem('Unable to load owners',error);
 return Promise.all((data||[]).map(async p=>{const {data:u}=await db.auth.admin.getUserById(p.id);return {user_id:p.id,name:p.full_name||'',email:u?.user?.email||''}}));
}
async function member(db,id){
 if(!UUID.test(id))throw fail(400,'Invalid team member.');
 const {data,error}=await db.from('livance_team').select('*').eq('user_id',id).maybeSingle();
 if(error)throw problem('Unable to load this person',error);
 if(!data)throw fail(404,'This person is no longer in the team. Refresh the page.');
 return data;
}
// Only an owner may create, change or remove an administrator, so an admin account
// can never be used to lock out or replace the others.
function mayManage(actor,...roles){if(!actor.owner&&roles.includes('admin'))throw fail(403,'Only an owner can add or change an administrator.')}
async function log(db,actor,action,target,detail={}){
 const {error}=await db.from('livance_team_log').insert({actor_id:actor.user.id,actor_email:actor.user.email,action,target_email:target,detail});
 if(error)throw problem('Unable to record this change',error);
}
const access=b=>{
 const role=b.role==='admin'?'admin':b.role==='staff'?'staff':null;
 if(!role)throw fail(400,'Choose Staff or Administrator.');
 const permissions=role==='staff'?cleanPermissions(b.permissions):{};
 if(role==='staff'&&!Object.keys(permissions).length)throw fail(400,'Give this person access to at least one section.');
 return {role,permissions};
};
async function linkFor(db,email,name){
 const first=await db.auth.admin.generateLink({type:'invite',email,options:{data:{full_name:name}}});
 if(!first.error)return first.data;
 if(first.error.code!=='email_exists')throw fail(502,'The account could not be created in Supabase. Try again.');
 // Already a confirmed Livance account, for example a customer.
 const again=await db.auth.admin.generateLink({type:'recovery',email});
 if(again.error)throw fail(502,'The account could not be opened in Supabase. Try again.');
 return again.data;
}
async function account(db,email,name){
 const made=await linkFor(db,email,name);
 if(made.user.email_confirmed_at)return {user:made.user};
 // Nobody has proved they own this email yet. Replace any password someone may have set on it.
 const {error}=await db.auth.admin.updateUserById(made.user.id,{password:randomBytes(36).toString('base64url')});
 if(error)throw fail(502,'The account could not be prepared in Supabase. Try again.');
 const link=await linkFor(db,email,name);
 return {user:link.user,token:link.properties.verification_type+'.'+link.properties.hashed_token};
}
async function invite(actor,row,token){
 if(!smtpConfigured())return {sent:false,reason:'Email is not set up on the server, so the invitation was not sent.'};
 const base=(process.env.PUBLIC_SITE_URL||(process.env.NODE_ENV==='production'?'https://livance.co.in':'http://localhost:5173')).replace(/\/$/,'');
 // The one-time code stays in the part of the address that browsers never send to a server.
 const url=base+'/admin'+(token?'#team_invite='+token:'');
 const role=row.role==='admin'?'administrator':'staff member',by=actor.name||'Livance';
 const step=token?'Set your password to open the Livance admin panel:':'Sign in with your existing Livance password. If you do not remember it, use Forgot password on that page:';
 const end=token?'This private link works once and for a limited time. If it has expired, ask your administrator to send a new one.':'';
 const body=`Hello ${row.full_name},\n\n${by} has added you to Livance as a ${role}.\n\n${step}\n${url}\n\n${end}\n\nIf you did not expect this email, you can ignore it.`;
 try{
  await smtpSend({to:row.email,subject:'Your Livance admin access',text:body,
   html:`<main style="font:16px/1.6 Arial,sans-serif;color:#253047;max-width:560px"><h1 style="font-size:24px;color:#0e1b36">Livance<span style="color:#c5480d">.</span></h1><p>Hello ${esc(row.full_name)},</p><p>${esc(by)} has added you to Livance as a ${role}.</p><p>${esc(step)}</p><p><a href="${esc(url)}" style="display:inline-block;padding:13px 22px;background:#c5480d;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold">${token?'Set your password':'Open the admin panel'}</a></p><p style="font-size:14px;color:#667289">${esc(end)}</p><p style="font-size:14px;color:#667289">If you did not expect this email, you can ignore it.</p></main>`});
  return {sent:true};
 }catch(e){return {sent:false,reason:'The invitation email could not be sent. Use Send link again.'}}
}

router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next()});
router.get('/',route(async(req,res)=>{
 const actor=await asAdmin(req),db=service();
 const [team,people,history]=await Promise.all([
  db.from('livance_team').select('user_id,email,full_name,role,permissions,active,created_at').order('created_at',{ascending:true}),
  owners(db),
  db.from('livance_team_log').select('id,actor_email,action,target_email,detail,created_at').order('created_at',{ascending:false}).limit(20)
 ]);
 if(team.error)throw problem('Unable to load the team',team.error);
 if(history.error)throw problem('Unable to load recent changes',history.error);
 const seen=await Promise.all(team.data.map(async m=>{const {data}=await db.auth.admin.getUserById(m.user_id);return {...m,joined:!!data?.user?.email_confirmed_at,last_sign_in_at:data?.user?.last_sign_in_at||null}}));
 res.json({me:actor.user.id,owner:actor.owner,owners:people,team:seen,history:history.data});
}));
router.post('/',route(async(req,res)=>{
 const actor=await asAdmin(req),db=service(),b=req.body||{},{role,permissions}=access(b);
 mayManage(actor,role);
 const email=text(b.email,254).toLowerCase(),full_name=text(b.name,100);
 if(full_name.length<2)throw fail(400,'Enter the person\u2019s name.');
 if(!EMAIL.test(email))throw fail(400,'Enter a valid email address.');
 if((await owners(db)).some(o=>o.email.toLowerCase()===email))throw fail(409,'This person is already an owner.');
 const old=await db.from('livance_team').select('user_id').eq('email',email).maybeSingle();
 if(old.error)throw problem('Unable to check the team',old.error);
 if(old.data)throw fail(409,'This person is already in the team. Use Edit to change their access.');
 const {user,token}=await account(db,email,full_name);
 const row={user_id:user.id,email,full_name,role,permissions,active:true,created_by:actor.user.id};
 const {error}=await db.from('livance_team').insert(row);
 if(error?.code==='23505')throw fail(409,'This person is already in the team. Refresh the page.');
 if(error)throw problem('Unable to add this person',error);
 forgetIdentities();
 await log(db,actor,'added',email,{role,permissions});
 res.status(201).json({ok:true,invitation:await invite(actor,row,token)});
}));
router.patch('/:id',route(async(req,res)=>{
 const actor=await asAdmin(req),db=service(),row=await member(db,req.params.id),b=req.body||{};
 if(row.user_id===actor.user.id)throw fail(403,'You cannot change your own access.');
 mayManage(actor,row.role);
 const patch={updated_at:new Date().toISOString()};
 if(typeof b.active==='boolean')patch.active=b.active;
 if(b.role!==undefined){Object.assign(patch,access(b));mayManage(actor,patch.role)}
 if(b.name!==undefined){patch.full_name=text(b.name,100);if(patch.full_name.length<2)throw fail(400,'Enter the person\u2019s name.')}
 const {error}=await db.from('livance_team').update(patch).eq('user_id',row.user_id);
 if(error)throw problem('Unable to save this change',error);
 forgetIdentities();
 await log(db,actor,patch.active===false?'paused':patch.active===true&&!row.active?'resumed':'changed access',row.email,patch.role?{role:patch.role,permissions:patch.permissions}:{});
 res.json({ok:true});
}));
router.post('/:id/invite',route(async(req,res)=>{
 const actor=await asAdmin(req),db=service(),row=await member(db,req.params.id);
 mayManage(actor,row.role);
 if(!row.active)throw fail(409,'Resume this person\u2019s access first.');
 const {user,token}=await account(db,row.email,row.full_name);
 if(user.id!==row.user_id)throw fail(409,'This email now belongs to another account. Remove this person and add them again.');
 await log(db,actor,'sent link',row.email);
 res.json({ok:true,invitation:await invite(actor,row,token)});
}));
// Takes away admin access only. The person's own Livance login and bookings stay.
router.delete('/:id',route(async(req,res)=>{
 const actor=await asAdmin(req),db=service(),row=await member(db,req.params.id);
 if(row.user_id===actor.user.id)throw fail(403,'You cannot remove yourself.');
 mayManage(actor,row.role);
 const {error}=await db.from('livance_team').delete().eq('user_id',row.user_id);
 if(error)throw problem('Unable to remove this person',error);
 forgetIdentities();
 await log(db,actor,'removed',row.email,{role:row.role});
 res.json({ok:true});
}));
router.use((err,_req,res,_next)=>{if(!err.status)console.error('[team]',err.name,err.message);res.status(err.status||500).json({error:err.status?err.message:'Team is temporarily unavailable.'})});
export default router;
