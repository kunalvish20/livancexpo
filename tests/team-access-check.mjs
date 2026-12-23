// Admin > Team over real Express routes and the Supabase SDK, against a stand-in database.
// No hosted service is contacted and no email is sent.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import nodemailer from 'nodemailer';
const mails=[];nodemailer.createTransport=()=>({async sendMail(m){mails.push(m);return {accepted:[m.to],messageId:'x'}}});
const users=new Map(),addUser=(email,confirmed=true)=>{const u={id:randomUUID(),aud:'authenticated',email,email_confirmed_at:confirmed?'2026-01-01T00:00:00Z':null,user_metadata:{},app_metadata:{}};users.set(u.id,u);return u};
const owner=addUser('owner@example.test'),customer=addUser('customer@example.test');
let installed=true,passwords=0;
const t={livance_team:[],livance_team_log:[],profiles:[{id:owner.id,role:'admin',full_name:'Owner'}],livance_enquiries:[],livance_checkout_orders:[{id:randomUUID(),mode:'live',kind:'virtual_office',amount_paise:100},{id:randomUUID(),mode:'live',kind:'day_pass',amount_paise:100}],livance_state:[{id:1,version:3,payload:{centres:[],rooms:[],secret:'keep'}}],livance_booking_requests:[],livance_guest_documents:[],livance_discount_codes:[],livance_revenue_targets:[]};
const token=u=>[{alg:'HS256'},{sub:u.id,exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.sig';
const say=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(body))};
const database=createServer((req,res)=>{let raw='';req.on('data',d=>raw+=d);req.on('end',()=>{
 const url=new URL(req.url,'http://x'),path=url.pathname,body=raw?JSON.parse(raw):null,who=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1]||'';
 let sub='';try{sub=JSON.parse(Buffer.from(who.split('.')[1],'base64url')).sub}catch{}
 const server=who==='sb_secret_fixture'||req.headers.apikey==='sb_secret_fixture';
 if(path==='/auth/v1/user')return users.has(sub)?say(res,200,users.get(sub)):say(res,401,{code:'bad_jwt',message:'bad'});
 if(path==='/auth/v1/admin/generate_link'){assert.ok(server);let u=[...users.values()].find(x=>x.email===body.email);
  if(body.type==='invite'&&u?.email_confirmed_at)return say(res,422,{code:422,error_code:'email_exists',msg:'exists'});u??=addUser(body.email,false);
  return say(res,200,{...u,action_link:'x',email_otp:'1',hashed_token:'hash_'+randomUUID().replaceAll('-',''),redirect_to:'',verification_type:body.type})}
 if(path.startsWith('/auth/v1/admin/users/')){assert.ok(server);const u=users.get(path.split('/').at(-1));if(req.method==='PUT'&&body.password)passwords++;return say(res,200,u)}
 if(path==='/auth/v1/admin/users')return say(res,200,{users:[...users.values()],aud:''});
 if(path==='/rest/v1/rpc/lv_my_access'){if(!installed)return say(res,404,{code:'PGRST202',message:'missing'});const m=t.livance_team.find(x=>x.user_id===sub&&x.active);return say(res,200,sub===owner.id?{role:'owner'}:m&&users.get(sub).email_confirmed_at?{role:m.role,permissions:m.permissions}:{role:'member'})}
 if(path==='/rest/v1/rpc/is_admin')return say(res,200,sub===owner.id);
 const name=path.replace('/rest/v1/',''),table=t[name];if(!table||!installed&&name.startsWith('livance_team'))return say(res,404,{code:'PGRST205',message:'missing '+name});
 const match=x=>[...url.searchParams].every(([k,v])=>{const m=/^(eq|in)\.(.*)$/.exec(v);return !m||(m[1]==='eq'?String(x[k])===m[2]:m[2].slice(1,-1).split(',').map(s=>s.replaceAll('"','')).includes(String(x[k])))});
 if(req.method==='POST'){for(const b of [body].flat())table.push({id:randomUUID(),created_at:new Date().toISOString(),...b});res.writeHead(201);return res.end()}
 const rows=table.filter(match);if(req.method==='PATCH')rows.forEach(x=>Object.assign(x,body));if(req.method==='DELETE')rows.forEach(x=>table.splice(table.indexOf(x),1));
 (req.headers.accept||'').includes('vnd.pgrst.object')?rows.length===1?say(res,200,rows[0]):say(res,406,{code:'PGRST116',message:'none',details:'0 rows'}):say(res,200,rows);
})});
database.listen(0,'127.0.0.1');await once(database,'listening');
for(const k of ['CHECKOUT_AMOUNT_INR','LIVANCE_CLIENT_DEMO','VERCEL','VERCEL_ENV','VO_ADMIN_APPROVAL','DIGIO_SANDBOX_CLIENT_ID','DIGIO_SANDBOX_CLIENT_SECRET'])process.env[k]='';
Object.assign(process.env,{NODE_ENV:'test',SUPABASE_URL:`http://127.0.0.1:${database.address().port}`,VITE_SUPABASE_URL:'',SUPABASE_ANON_KEY:'sb_publishable_fixture',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_fixture',PUBLIC_SITE_URL:'http://localhost:5173',
 RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'x',DIGIO_ENV:'sandbox',DIGIO_CLIENT_ID:'x',DIGIO_CLIENT_SECRET:'x',SMTP_HOST:'smtp.test',SMTP_PORT:'587',SMTP_USER:'x',SMTP_PASSWORD:'x',EMAIL_FROM:'Livance <a@example.test>',SMTP_SEND_INTERVAL_MS:'1000'});
let server;
try{
 const {default:app}=await import('../server/index.js');server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const ask=async(as,method,path,body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/api/v2${path}`,{method,headers:{...(as?{Authorization:'Bearer '+token(as)}:{}),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json().catch(()=>({}))}};
 // Before the SQL is run: the original administrator still works, Team explains what to do.
 installed=false;assert.equal((await ask(owner,'GET','/session')).body.role,'admin');assert.match((await ask(owner,'GET','/team')).body.error,/LIVANCE_COMPLETE\.sql/);assert.equal((await ask(owner,'GET','/admin/team')).status,200);installed=true;
 // Only administrators reach Team.
 assert.equal((await ask(null,'GET','/team')).status,401);assert.equal((await ask(customer,'GET','/team')).status,403);assert.equal((await ask(customer,'POST','/team',{name:'Me',email:'x@example.test',role:'admin'})).status,403);
 // Add staff.
 assert.equal((await ask(owner,'POST','/team',{name:'Sam',email:'sam@example.test',role:'staff',permissions:{}})).status,400,'no empty access');
 const made=await ask(owner,'POST','/team',{name:'Sam',email:'Sam@Example.test',role:'staff',permissions:{leads:'view',virtual_offices:'view',catalogue:'edit',hack:'edit',email:'boss'}});
 assert.equal(made.status,201,JSON.stringify(made.body));assert.equal(made.body.invitation.sent,true);assert.ok(!JSON.stringify(made.body).includes('hash_'),'the link never returns to the browser');
 assert.equal(passwords,1,'an unproven email gets a fresh random password');
 assert.match(mails[0].text,/http:\/\/localhost:5173\/admin#team_invite=invite\.hash_/);assert.equal(mails[0].to,'sam@example.test');
 const sam=[...users.values()].find(u=>u.email==='sam@example.test');assert.deepEqual(t.livance_team[0].permissions,{leads:'view',virtual_offices:'view',catalogue:'edit'});
 assert.equal((await ask(sam,'GET','/admin/enquiries')).status,403,'not before the email is confirmed');
 users.get(sam.id).email_confirmed_at='2026-01-02T00:00:00Z';await new Promise(r=>setTimeout(r,20));
 assert.equal((await ask(owner,'POST','/team',{name:'Sam',email:'sam@example.test',role:'staff',permissions:{leads:'view'}})).status,409);
 // An existing customer keeps their password and gets no link.
 assert.equal((await ask(owner,'POST','/team',{name:'Cus Tomer',email:'customer@example.test',role:'admin'})).status,201);assert.equal(passwords,1);assert.ok(!mails[1].text.includes('team_invite'));
 // What Sam can and cannot do.
 const me=(await ask(sam,'GET','/session')).body;assert.equal(me.role,'staff');assert.equal(me.permissions.leads,'view');
 assert.equal((await ask(sam,'GET','/admin/enquiries')).status,200);
 const lead={name:'Test Lead',phone:'9999999999',solution:'Virtual office',centre:'gurugram',source:'CRM manual'};
 for(const [m,p,b] of [['POST','/admin/enquiries',lead],['GET','/admin/customers'],['GET','/admin/booking-requests'],['PATCH','/admin/booking-requests/'+randomUUID(),{status:'confirmed'}],['GET','/admin/revenue?month=2026-12'],['PUT','/admin/revenue',{month:'2026-12',target:1}],['POST','/admin/tickets',{}],['POST','/admin/email',{to:'a@example.test',subject:'s',body:'b'}],['POST','/admin/bulk-email',{jobs:[{to:'a@example.test'}]}],['GET','/digio/admin'],['POST','/digio/admin/'+randomUUID()+'/details'],['GET','/discounts/admin'],['POST','/discounts/admin',{code:'FREE'}],['POST','/checkout/admin/reconcile'],['POST','/guest/admin/'+randomUUID()+'/resend'],['POST','/admin/payment-receipt/'+randomUUID()+'/email'],['GET','/team'],['POST','/team',{name:'Me too',email:'z@example.test',role:'admin'}],['PATCH','/team/'+sam.id,{role:'admin'}],['DELETE','/team/'+customer.id]])
  assert.equal((await ask(sam,m,p,b)).status,403,'staff refused: '+m+' '+p);
 const paid=await ask(sam,'GET','/admin/payments');assert.equal(paid.status,200);assert.deepEqual(paid.body.map(x=>x.kind),['virtual_office'],'only virtual office orders');
 const cat=await ask(sam,'GET','/admin/state');assert.deepEqual(Object.keys(cat.body.data).sort(),['centres','rooms']);
 assert.equal((await ask(sam,'PUT','/admin/state',{version:3,data:{centres:[],rooms:[{id:'a'}],secret:'changed'}})).status,200);assert.equal(t.livance_state[0].payload.secret,'keep','staff change rooms and seats only');assert.equal(t.livance_state[0].payload.rooms.length,1);
 // Added administrator: everything, except other administrators.
 assert.equal((await ask(customer,'GET','/team')).status,200);assert.equal((await ask(customer,'POST','/admin/enquiries',lead)).status,201);
 assert.equal((await ask(customer,'POST','/team',{name:'Another',email:'b@example.test',role:'admin'})).status,403);assert.equal((await ask(customer,'PATCH','/team/'+sam.id,{role:'admin'})).status,403);assert.equal((await ask(customer,'PATCH','/team/'+customer.id,{active:false})).status,403);
 assert.equal((await ask(customer,'PATCH','/team/'+owner.id,{active:false})).status,404,'owners cannot be touched');
 // A change applies at once.
 assert.equal((await ask(customer,'PATCH','/team/'+sam.id,{role:'staff',permissions:{leads:'edit'}})).status,200);
 assert.equal((await ask(sam,'POST','/admin/enquiries',{...lead,owner_id:sam.id})).status,201,'leads can be assigned to staff');assert.equal((await ask(sam,'GET','/admin/payments')).status,403);
 assert.equal((await ask(owner,'PATCH','/team/'+sam.id,{active:false})).status,200);assert.equal((await ask(sam,'GET','/admin/enquiries')).status,403);assert.equal((await ask(sam,'GET','/session')).body.role,'member');
 assert.equal((await ask(owner,'DELETE','/team/'+sam.id)).status,200);assert.ok(users.has(sam.id),'the login itself stays');
 const list=(await ask(owner,'GET','/team')).body;assert.equal(list.owners[0].email,'owner@example.test');assert.equal(list.team.length,1);assert.ok(list.history.length>=5);
 console.log('PASS team: owner, administrator and staff access, invitations, pause, removal and audit');
}finally{server?.close();database.close();database.closeAllConnections?.()}
process.exit(0);
