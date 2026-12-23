// Runs sql/LIVANCE_COMPLETE.sql on in-memory PostgreSQL databases: empty, current and older.
// Needs PGlite: npm install --no-save @electric-sql/pglite, then node tests/isolated-sql.mjs
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const sql=fs.readFileSync('sql/LIVANCE_COMPLETE.sql','utf8'),fixture=fs.readFileSync('tests/database-baseline.fixture','utf8'),assert=(x,m)=>{if(!x)throw Error('FAIL '+m);console.log('PASS',m)};
const boot="create role anon;create role authenticated;create role service_role bypassrls;alter default privileges in schema public grant all on tables to anon,authenticated,service_role;alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;create schema auth;create schema storage;create table storage.buckets(id text primary key,name text,public boolean);create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb);create function auth.uid() returns uuid language sql as $$select null::uuid$$;create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;";
const fresh=async()=>{const db=new PGlite({extensions:{btree_gist,pgcrypto}});await db.exec(boot);return db};
const last=r=>r.at(-1).rows[0];
async function journey(db,tag){
 const user=crypto.randomUUID();await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'test@example.org',now())",[user]);
 const mk=async(kind)=>{const a={attempt_id:crypto.randomUUID(),mode:'test',amount_paise:100,guest_name:'Test User',guest_email:'test@example.org',guest_phone:'9999999999',guest_claim_hash:'d'.repeat(64),kind,selection:{centre:'gurugram',params:{qty:1,capacity:1}},quote:{},billing:{},booking_date:['meeting_room','day_pass'].includes(kind)?'2030-01-02':null,room_id:kind==='meeting_room'?'ggn-a':null,start_hour:11,end_hour:12};
  return {a,o:(await db.query('select * from public.livance_create_checkout($1::jsonb)',[JSON.stringify(a)])).rows[0]}};
 for(const kind of ['meeting_room','day_pass','virtual_office','dedicated_desk']){
  const {a,o}=await mk(kind),link=(h='d')=>db.query('select public.livance_claim_guest_checkout($1,$2,$3) as b',[o.id,user,h.repeat(64)]).then(r=>r.rows[0].b);
  const no=async(re,h)=>{let e;try{await link(h)}catch(x){e=x}if(!e||!re.test(e.message))throw Error(kind+' expected '+re+' got '+e?.message)};
  await no(/paid guest/);
  await db.query("update public.livance_checkout_orders set status='paid',paid_at=now(),razorpay_payment_id=$2 where id=$1",[o.id,'pay_'+kind+tag]);
  await no(/paid guest/,'e');
  if(['virtual_office','dedicated_desk'].includes(kind)){
   await no(/Digio/);
   await db.query("insert into public.livance_digio_kyc(attempt_id,claim_hash,identity_hash,customer_email,customer_phone,customer_name,selection,billing,digio_request_id,status,environment,consent_at,verified_at) values($1,repeat('d',64),repeat('a',64),'test@example.org','9999999999','T','{}','{}',$2,'verified','sandbox',now(),now())",[a.attempt_id,'KID'+kind+tag]);
   await no(/signed agreement/);
   await db.query("insert into public.livance_vo_agreements(order_id,template_id,template_version,review_url,reviewed_at,accepted_at,digio_document_id,esign_verified_at,signed_storage_key,signed_sha256,status) values($1,'f','1','x',now(),now(),$2,now(),'k',repeat('a',64),'signed')",[o.id,'DID'+kind+tag]);
   await db.query('select public.livance_activate_signed_virtual_office($1)',[o.id]);
  }
  const b=await link();assert(b&&b===await link(),`${tag} ${kind}: ${['meeting_room','day_pass'].includes(kind)?'payment then account, no KYC':'KYC + signed agreement required'}, one booking only`);
 }
 const other=crypto.randomUUID();await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'thief@example.org',now())",[other]);
 const {o}=await mk('day_pass');await db.query("update public.livance_checkout_orders set status='paid',paid_at=now(),razorpay_payment_id=$2 where id=$1",[o.id,'pay_x'+tag]);
 let blocked='';try{await db.query('select public.livance_claim_guest_checkout($1,$2,$3)',[o.id,other,'d'.repeat(64)])}catch(e){blocked=e.message}assert(/purchasing email/.test(blocked),tag+' another email cannot take the booking');
}
async function security(db,tag){
 const open=(await db.query("select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity")).rows.map(x=>x.relname);assert(!open.length,tag+' row security on every table '+open);
 const leak=(await db.query("select relname,r from pg_class,unnest(array['anon','authenticated']) r where relnamespace='public'::regnamespace and relname ~ '(kyc|vo_agreements|guest_documents|discount_codes|lv_trial)' and relkind='r' and has_table_privilege(r,oid,'select,insert,update,delete')")).rows;assert(!leak.length,tag+' KYC, agreement and trial tables closed to browsers '+JSON.stringify(leak));
 const f=(await db.query("select proname from pg_proc where pronamespace='public'::regnamespace and proname in ('livance_claim_guest_checkout','livance_create_checkout','livance_fulfill_checkout','livance_activate_signed_virtual_office') and has_function_privilege('anon',oid,'execute')")).rows;assert(!f.length,tag+' payment functions closed to browsers');
 await db.exec("set role service_role;insert into public.livance_kyc_access_log(attempt_id,admin_id,action) values(gen_random_uuid(),gen_random_uuid(),'pan');insert into public.lv_trial_kyc_access_log(attempt_id,admin_id) values(gen_random_uuid(),gen_random_uuid());select * from public.livance_kyc_records,public.livance_digio_kyc limit 1;reset role");
 let del='';try{await db.exec('set role service_role;delete from public.livance_kyc_access_log')}catch(e){del=e.message}await db.exec('reset role');assert(/denied/.test(del),tag+' access log cannot be erased by the app');
}
// Staff see and change only the sections switched on for them; nobody can promote themselves.
async function team(db,tag){
 await db.exec("create or replace function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$");
 const person=async(email,confirmed=true)=>{const id=crypto.randomUUID();await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[id,email,confirmed?new Date():null]);return id};
 const owner=await person('labs@seoinformatica.com'),admin=await person('admin@example.org'),staff=await person('staff@example.org'),customer=await person('customer@example.org'),waiting=await person('waiting@example.org',false);await db.query("insert into public.profiles(id,role) values($1,'admin') on conflict(id) do update set role='admin'",[owner]);
 const add=(id,email,role,permissions)=>db.query('insert into public.livance_team(user_id,email,role,permissions) values($1,$2,$3,$4)',[id,email,role,JSON.stringify(permissions)]);
 await add(admin,'admin@example.org','admin',{});await add(staff,'staff@example.org','staff',{leads:'view',accounts:'edit',tickets:'edit'});await add(waiting,'waiting@example.org','admin',{});
 const as=async(id,f)=>{await db.exec(`set test.uid='${id}';set role authenticated`);try{return await f()}finally{await db.exec("reset role;set test.uid=''")}};
 const refused=async f=>{try{const r=await f();return !r.affectedRows}catch(e){return /row-level security|permission denied/.test(e.message)}};
 const role=id=>as(id,async()=>(await db.query('select public.lv_my_access() a,public.is_admin() b')).rows[0]);
 assert((await role(owner)).a.role==='owner'&&(await role(owner)).b,tag+' the fixed emails stay owners');
 assert((await role(admin)).b&&!(await role(staff)).b&&!(await role(customer)).b,tag+' only administrators are administrators');
 assert((await role(waiting)).a.role==='member',tag+' an unconfirmed email gets no access');
 const lead=crypto.randomUUID();await db.query("insert into public.livance_enquiries(id,name,phone) values($1,'Lead','9999999999')",[lead]);
 await db.query("insert into public.livance_manual_invoices(customer_email,customer_name,description,amount_paise,due_date) values('a@example.org','A','x',100,'2030-01-01')");
 await db.query("insert into public.tickets(user_id,subject,message) values($1,'s','m')",[customer]);
 const count=t=>db.query('select count(*)::int n from public.'+t).then(r=>r.rows[0].n);
 await as(staff,async()=>{
  assert(await count('livance_enquiries')>=1&&await count('livance_manual_invoices')>=1&&await count('tickets')>=1,tag+' staff see their sections');
  assert(await count('livance_state')===0&&await count('livance_email_logs')===0&&await count('livance_booking_requests')===0&&await count('livance_revenue_targets')===0,tag+' staff see nothing else');
  assert(await refused(()=>db.query("update public.livance_enquiries set stage='won' where id=$1",[lead])),tag+' view only means no changes');
  assert(await refused(()=>db.query("insert into public.livance_crm_notes(subject_type,subject_id,body) values('lead',$1,'x')",[lead])),tag+' view only means no notes');
  assert(!await refused(()=>db.query("update public.tickets set status='closed'")),tag+' full access can change');
  assert(!await refused(()=>db.query("insert into public.livance_expenses(description,category,amount_paise,expense_date) values('d','c',1,'2030-01-01')")),tag+' full access can add');
  assert(await refused(()=>db.query("update public.livance_team set role='admin'"))&&await refused(()=>db.query("update public.profiles set role='admin'"))&&await refused(()=>db.query('select * from public.livance_team')),tag+' staff cannot give themselves access');
 });
 await as(customer,async()=>assert(await count('livance_enquiries')===0&&await count('livance_manual_invoices')===0,tag+' customers see no admin data'));
 await as(admin,async()=>assert(!await refused(()=>db.query("update public.livance_enquiries set stage='won' where id=$1",[lead])),tag+' an added administrator works like the owner'));
 await db.query("update public.livance_team set permissions='{\"leads\":\"edit\"}' where user_id=$1",[staff]);
 await as(staff,async()=>assert(!await refused(()=>db.query("update public.livance_enquiries set stage='lost' where id=$1",[lead]))&&!await refused(()=>db.query("insert into public.livance_crm_notes(subject_type,subject_id,body) values('lead',$1,'x')",[lead]))&&await refused(()=>db.query("insert into public.livance_crm_notes(subject_type,subject_id,body) values('customer',$1,'x')",[lead]))&&await count('livance_manual_invoices')===0,tag+' a change of access works at once'));
 await db.query('update public.livance_team set active=false where user_id=$1',[staff]);
 assert((await role(staff)).a.role==='member',tag+' paused staff have no access');
 await db.query("update public.livance_team set active=true where user_id=$1",[staff]);await db.query("update auth.users set email='other@example.org' where id=$1",[staff]);
 assert((await role(staff)).a.role==='member',tag+' access does not follow a changed email');
 await db.exec("set role anon");const shut=await refused(()=>db.query('select public.lv_my_access()'));await db.exec('reset role');assert(shut,tag+' visitors cannot ask');
}
const only=process.argv[2];
if(only!=='old'){const db=await fresh();console.log(last(await db.exec(sql)));console.log(last(await db.exec(sql)));assert(true,'empty project: installs, and runs again');await security(db,'fresh');await journey(db,'fresh');await team(db,'fresh');console.log(last(await db.exec(sql)));assert(true,'runs again with bookings present');await db.close()}
if(only!=='new')for(const [name,setup] of [['v56 full database',fixture],['older database (012)',fixture.split('execute $baseline$')[1].split('$baseline$;')[0].split('-- V12:')[0].replaceAll("'day_pass','dedicated_desk','virtual_office'","'day_pass','virtual_office'")]]){
 const db=await fresh();await db.exec(setup);const id=crypto.randomUUID();
 await db.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'owner@example.org',now())",[id]);
 await db.query("insert into public.livance_checkout_orders(id,user_id,attempt_id,member_email,mode,razorpay_order_id,kind,selection,quote,billing,amount_paise) values ($1,$1,$1,'owner@example.org','live','order_old','virtual_office','{}','{}','{}',47200)",[id]);
 const before=JSON.stringify((await db.query('select payload from public.livance_state')).rows);
 await db.exec(sql);await db.exec(sql);
 assert((await db.query("select 1 from public.livance_checkout_orders where id=$1 and amount_paise=47200",[id])).rows.length&&before===JSON.stringify((await db.query('select payload from public.livance_state')).rows),name+': old order and prices unchanged, ran twice');
 await security(db,name);await journey(db,name);await team(db,name);await db.close();
}
{const db=await fresh();await db.exec('create table public.shop(id int)');let m='';try{await db.exec(sql)}catch(e){m=e.message}await db.exec('rollback');assert(/other tables/.test(m)&&!(await db.query("select to_regclass('public.profiles') r")).rows[0].r,'unrelated project is refused, nothing changed');await db.close()}
