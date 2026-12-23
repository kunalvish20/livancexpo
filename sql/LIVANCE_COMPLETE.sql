-- LIVANCE: the one complete database file.
-- Supabase > SQL Editor > New query > paste this whole file > Run.
--   Empty project: installs everything.
--   Existing Livance project: adds only what is missing. Bookings, customers, prices and admins stay as they are.
-- Safe to run again. It runs as one transaction: if anything fails, nothing is changed.
-- Existing project: take a backup first (Database > Backups) and run it at a quiet time.
-- New project only: the three administrator emails appear below. Change them before running if needed.
begin;
do $gate$
begin
 if not pg_try_advisory_xact_lock(hashtext('livance-001-023')) then raise exception 'Another Livance migration is running. Try again in a minute.'; end if;
 if to_regclass('public.profiles') is null then
  if exists(select 1 from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','v','m','f','S'))
   or exists(select 1 from pg_proc where pronamespace='public'::regnamespace and (proname like 'livance_%' or proname in ('new_profile','is_admin')))
  then raise exception 'This project already holds other tables. Use an empty project or your existing Livance project. Nothing was changed.'; end if;
  execute $baseline$
-- Livance V7. Run in Supabase SQL editor; back up existing project first.
-- Run first in Supabase SQL Editor. Safe to rerun; preserves existing rows.

create extension if not exists pgcrypto;
create extension if not exists btree_gist;
create table if not exists public.profiles(id uuid primary key references auth.users(id) on delete cascade,full_name text,role text not null default 'member' check(role in('member','admin','staff')),created_at timestamptz default now());
create or replace function public.new_profile() returns trigger language plpgsql security definer set search_path='' as $$begin insert into public.profiles(id,full_name) values(new.id,coalesce(new.raw_user_meta_data->>'full_name','')) on conflict(id) do nothing;return new;end$$;
drop trigger if exists auth_new_profile on auth.users;
create trigger auth_new_profile after insert on auth.users for each row execute procedure public.new_profile();
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=auth.uid() and p.role='admin' and lower(u.email) in ('kunalvishwakarmaa20@gmail.com','shwetaansh@livance.co.in','labs@seoinformatica.com'))$$;
create table if not exists public.locations(id uuid primary key default gen_random_uuid(),name text not null,slug text unique not null,city text not null,address text not null default '',description text default '',image text,desk_price integer not null default 7000,active boolean default true,created_at timestamptz default now());
create table if not exists public.rooms(id uuid primary key default gen_random_uuid(),location_id uuid not null references public.locations(id) on delete cascade,name text not null,capacity int not null default 4 check(capacity>0),price_hour integer not null default 1000 check(price_hour>=0),image text,active boolean default true,created_at timestamptz default now());
create table if not exists public.bookings(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),room_id uuid references public.rooms(id),location_id uuid references public.locations(id),booking_date date not null,start_time time,end_time time,type text not null check(type in('meeting','day_pass','virtual_office','desk')),status text not null default 'pending' check(status in('pending','confirmed','cancelled','completed')),total_amount integer not null default 0,notes text default '',created_at timestamptz default now(),constraint valid_meeting_times check(type<>'meeting' or(room_id is not null and start_time is not null and end_time is not null and start_time<end_time)));
-- Price ordinary booking inserts from the room catalogue, not the caller's payload.
create or replace function public.bookings_price_insert() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_room public.rooms%rowtype;
begin
 if new.type='meeting' then
  if new.room_id is null or new.start_time is null or new.end_time is null or new.start_time>=new.end_time then
   raise exception 'Choose a room and valid meeting times';
  end if;
  select * into v_room from public.rooms where id=new.room_id and active=true;
  if not found then raise exception 'Meeting room unavailable'; end if;
  if new.location_id is not null and new.location_id<>v_room.location_id then
   raise exception 'Room and location do not match';
  end if;
  new.location_id:=v_room.location_id;
  new.total_amount:=ceil(extract(epoch from (new.end_time-new.start_time))/3600.0*v_room.price_hour)::integer;
 else
  new.total_amount:=0;
 end if;
 return new;
end$$;
drop trigger if exists bookings_price_insert on public.bookings;
create trigger bookings_price_insert before insert on public.bookings
for each row execute function public.bookings_price_insert();
-- Prevent double booking of confirmed/pending meeting rooms even under concurrent requests.
do $$begin
 if not exists(select 1 from pg_catalog.pg_constraint where conrelid='public.bookings'::regclass and conname='bookings_meeting_times_present') then
  -- NOT VALID protects all future writes without rewriting or deleting legacy records.
  alter table public.bookings add constraint bookings_meeting_times_present check
   (type<>'meeting' or(room_id is not null and start_time is not null and end_time is not null and start_time<end_time)) not valid;
 end if;
 if not exists(select 1 from pg_catalog.pg_constraint where conrelid='public.bookings'::regclass and conname='no_meeting_overlap') then
  alter table public.bookings add constraint no_meeting_overlap exclude using gist
   (room_id with =,booking_date with =,tsrange(booking_date + start_time,booking_date + end_time,'[)') with &&)
   where(type='meeting' and status in('pending','confirmed'));
 end if;
end$$;
create table if not exists public.leads(id uuid primary key default gen_random_uuid(),name text not null,email text not null,phone text default '',message text not null,status text not null default 'new',created_at timestamptz default now());
create table if not exists public.tickets(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),subject text not null,message text not null,status text not null default 'open',created_at timestamptz default now());
create table if not exists public.content(id uuid primary key default gen_random_uuid(),title text not null,slug text unique not null,excerpt text default '',body text default '',type text not null default 'blog',published boolean default false,created_at timestamptz default now());
create table if not exists public.coupons(id uuid primary key default gen_random_uuid(),code text unique not null,discount_percent int not null default 0 check(discount_percent between 0 and 100),active boolean default true,created_at timestamptz default now());
-- RLS on ALL application tables, including future admin direct-client queries.
do $$declare t text;begin foreach t in array array['profiles','locations','rooms','bookings','leads','tickets','content','coupons'] loop execute format('alter table public.%I enable row level security',t); end loop;end$$;
-- Replace only application-owned policies; leave all unrelated policies untouched.
do $$declare p record;begin for p in select * from (values
 ('profiles','profiles_self_or_admin_read'),('locations','locations_public_read'),('locations','locations_admin_write'),
 ('rooms','rooms_public_read'),('rooms','rooms_admin_write'),('bookings','bookings_own_or_admin_read'),
 ('bookings','bookings_member_create'),('bookings','bookings_admin_update'),('leads','leads_public_insert'),
 ('leads','leads_admin_read'),('leads','leads_admin_update'),('tickets','tickets_own_or_admin_read'),
 ('tickets','tickets_own_insert'),('tickets','tickets_admin_update'),('content','content_public_read'),
 ('content','content_admin_write'),('coupons','coupons_admin_all')
 ) as policies(tab,policy) loop execute format('drop policy if exists %I on public.%I',p.policy,p.tab); end loop;end$$;
create policy "profiles_self_or_admin_read" on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
create policy "locations_public_read" on public.locations for select to anon,authenticated using(active=true or public.is_admin());
create policy "locations_admin_write" on public.locations for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy "rooms_public_read" on public.rooms for select to anon,authenticated using(active=true or public.is_admin());
create policy "rooms_admin_write" on public.rooms for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy "bookings_own_or_admin_read" on public.bookings for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy "bookings_member_create" on public.bookings for insert to authenticated with check(user_id=auth.uid() and status='pending');
create policy "bookings_admin_update" on public.bookings for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy "leads_public_insert" on public.leads for insert to anon,authenticated with check(char_length(name)>=2 and char_length(message)>=5);
create policy "leads_admin_read" on public.leads for select to authenticated using(public.is_admin());
create policy "leads_admin_update" on public.leads for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy "tickets_own_or_admin_read" on public.tickets for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy "tickets_own_insert" on public.tickets for insert to authenticated with check(user_id=auth.uid());
create policy "tickets_admin_update" on public.tickets for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy "content_public_read" on public.content for select to anon,authenticated using(published or public.is_admin());
create policy "content_admin_write" on public.content for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy "coupons_admin_all" on public.coupons for all to authenticated using(public.is_admin()) with check(public.is_admin());
insert into public.locations(name,slug,city,address,description,image,desk_price) values
('Cyber City, Gurugram','cyber-city-gurugram','Gurugram','Enkay Tower, Udyog Vihar Phase V, Gurugram, Haryana 122016','Vibrant workspace near Cyber City with dedicated desks, premium meeting rooms and flexible plans.','/images/cc-open-desks.jpg',7000),
('Ghitorni, New Delhi','ghitorni-delhi','New Delhi','Ghitorni, New Delhi, Delhi','Flexible offices, elegant meeting areas and creative spaces for ambitious teams.','/images/gh-workspace.jpg',6500)
on conflict(slug) do nothing;
insert into public.rooms(location_id,name,capacity,price_hour,image)
select l.id,'Meeting Room A',4,1000,'/images/cc-meeting-room-a.jpg' from public.locations l where l.slug='cyber-city-gurugram' and not exists(select 1 from public.rooms where location_id=l.id and name='Meeting Room A');
insert into public.rooms(location_id,name,capacity,price_hour,image)
select l.id,'Meeting Room B',6,1500,'/images/cc-meeting-room-b.jpg' from public.locations l where l.slug='cyber-city-gurugram' and not exists(select 1 from public.rooms where location_id=l.id and name='Meeting Room B');
insert into public.rooms(location_id,name,capacity,price_hour,image)
select l.id,'Boardroom',10,2400,'/images/gh-boardroom.jpg' from public.locations l where l.slug='ghitorni-delhi' and not exists(select 1 from public.rooms where location_id=l.id and name='Boardroom');

-- LIVANCE exact-design live bridge. Run AFTER 001_schema.sql and 002_make_admin.sql.
-- No service-role key in the browser; RLS is the authoritative access control.

create extension if not exists pgcrypto;

create table if not exists public.livance_state (
 id int primary key default 1 check(id=1),
 version bigint not null default 1,
 payload jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now()
);
create table if not exists public.livance_public_state (
 id int primary key default 1 check(id=1),
 version bigint not null default 1,
 payload jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now()
);
create table if not exists public.livance_enquiries (
 id uuid primary key default gen_random_uuid(),
 name varchar(100) not null, email varchar(254), phone varchar(20) not null,
 company varchar(140), solution varchar(80), vo_plan varchar(50),
 seats int check(seats between 1 and 500), centre varchar(60), message varchar(1500),
 source varchar(150), marketing_opt_in boolean not null default false,
 created_at timestamptz not null default now(),
 check(char_length(trim(name))>=2), check(email ~* '^[^ @]+@[^ @]+\.[^ @]+$')
);
create index if not exists livance_enquiries_created_at_idx on public.livance_enquiries(created_at desc);
create table if not exists public.livance_booking_requests (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 member_email varchar(254),
 kind varchar(40) not null check(kind in ('meeting_room','day_pass','dedicated_desk','virtual_office','credits')),
 centre varchar(80), room_id varchar(80), booking_date date,
 start_hour int check(start_hour between 0 and 23),
 end_hour int check(end_hour between 1 and 24),
 quantity int check(quantity between 1 and 20),
 business varchar(180),
 requested_total_paise bigint not null default 0 check(requested_total_paise>=0),
 parameters jsonb not null default '{}'::jsonb,
 billing jsonb not null default '{}'::jsonb,
 status varchar(30) not null default 'requested' check(status in ('requested','confirmed','rejected','cancelled')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(kind <> 'meeting_room' or (room_id is not null and booking_date is not null and start_hour < end_hour))
);
create index if not exists livance_booking_user_idx on public.livance_booking_requests(user_id,created_at desc);
create table if not exists public.livance_email_logs (
 id uuid primary key default gen_random_uuid(),
 event_key varchar(160) unique, recipient varchar(254) not null,
 subject varchar(300) not null, kind varchar(50) not null default 'transactional',
 status varchar(30) not null default 'pending', provider_id text,
 error text, created_at timestamptz not null default now()
);
create table if not exists public.livance_suppressions (
 email varchar(254) primary key, created_at timestamptz not null default now()
);

alter table public.livance_state enable row level security;
alter table public.livance_public_state enable row level security;
alter table public.livance_enquiries enable row level security;
alter table public.livance_booking_requests enable row level security;
alter table public.livance_email_logs enable row level security;
alter table public.livance_suppressions enable row level security;

-- Admins can edit the original app JSON state, guests cannot read private data.
drop policy if exists "livance_state_admin" on public.livance_state;
create policy "livance_state_admin" on public.livance_state for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "livance_public_read" on public.livance_public_state;
create policy "livance_public_read" on public.livance_public_state for select to anon,authenticated using(true);
drop policy if exists "livance_enquiries_insert" on public.livance_enquiries;
create policy "livance_enquiries_insert" on public.livance_enquiries for insert to anon,authenticated with check(true);
drop policy if exists "livance_enquiries_admin" on public.livance_enquiries;
create policy "livance_enquiries_admin" on public.livance_enquiries for select to authenticated using(public.is_admin());
drop policy if exists "livance_booking_read" on public.livance_booking_requests;
create policy "livance_booking_read" on public.livance_booking_requests for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists "livance_booking_insert" on public.livance_booking_requests;
create policy "livance_booking_insert" on public.livance_booking_requests for insert to authenticated
with check(user_id=auth.uid() and status='requested' and requested_total_paise=0
  and lower(member_email)=lower(auth.jwt()->>'email'));
drop policy if exists "livance_booking_admin_update" on public.livance_booking_requests;
create policy "livance_booking_admin_update" on public.livance_booking_requests for update to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "livance_email_log_admin" on public.livance_email_logs;
create policy "livance_email_log_admin" on public.livance_email_logs for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "livance_suppress_admin" on public.livance_suppressions;
create policy "livance_suppress_admin" on public.livance_suppressions for all to authenticated using(public.is_admin()) with check(public.is_admin());

-- Only publish non-sensitive catalogue fields. No user, order, lead, KYC, or CRM fields are public.
create or replace function public.livance_publish_state() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.livance_public_state(id,version,payload,updated_at)
  values(1,new.version,jsonb_build_object(
    'centres',coalesce(new.payload->'centres','[]'::jsonb),
    'rooms',coalesce(new.payload->'rooms','[]'::jsonb),
    'posts',coalesce(new.payload->'posts','[]'::jsonb),
    'clients',coalesce(new.payload->'clients','[]'::jsonb),
    'docs',(select coalesce(jsonb_agg(d.elem),'[]'::jsonb) from jsonb_array_elements(coalesce(new.payload->'docs','[]'::jsonb)) d(elem) where d.elem->>'public'='true'),
    'seo',coalesce(new.payload->'seo','{}'::jsonb),
    'redirects',coalesce(new.payload->'redirects','[]'::jsonb)
  ),now())
  on conflict(id) do update set version=excluded.version,payload=excluded.payload,updated_at=now();
  return new;
end$$;
drop trigger if exists livance_state_publish on public.livance_state;
create trigger livance_state_publish after insert or update of payload on public.livance_state
for each row execute function public.livance_publish_state();

-- Read raw snapshots only through admin RLS and never grant clients an admin bypass.
grant usage on schema public to anon,authenticated;
grant select on public.livance_public_state to anon,authenticated;
grant select,insert on public.livance_enquiries to anon,authenticated;
grant select,insert on public.livance_booking_requests to authenticated;
grant select,insert,update,delete on public.livance_state to authenticated;
grant select on public.livance_email_logs to authenticated;
grant insert,update on public.livance_email_logs to authenticated;
grant select on public.livance_suppressions to authenticated;
grant insert on public.livance_suppressions to authenticated;
grant select on public.livance_enquiries to authenticated;
grant update on public.livance_booking_requests to authenticated;

-- Unsubscribe tokens: a recipient can opt out ONLY with a token generated for them.
create table if not exists public.livance_unsubscribe_tokens(
  token uuid primary key default gen_random_uuid(),
  email varchar(254) not null,
  created_at timestamptz not null default now()
);
alter table public.livance_unsubscribe_tokens enable row level security;
drop policy if exists "livance_tokens_admin" on public.livance_unsubscribe_tokens;
create policy "livance_tokens_admin" on public.livance_unsubscribe_tokens for all to authenticated using(public.is_admin()) with check(public.is_admin());
grant select,insert on public.livance_unsubscribe_tokens to authenticated;
create or replace function public.livance_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_email text;
begin
 select t.email into v_email from public.livance_unsubscribe_tokens t where t.token=p_token;
 if v_email is null then return false; end if;
 insert into public.livance_suppressions(email) values(v_email) on conflict(email) do nothing;
 delete from public.livance_unsubscribe_tokens where token=p_token;
 return true;
end$$;
revoke all on function public.livance_unsubscribe(uuid) from public;
grant execute on function public.livance_unsubscribe(uuid) to anon,authenticated;

-- Prevent two confirmed meeting room requests with overlapping times. Requested slots are not paid or reserved.
create extension if not exists btree_gist;
do $$ begin
 if not exists(select 1 from pg_catalog.pg_constraint where conrelid='public.livance_booking_requests'::regclass and conname='livance_meeting_times_present') then
   alter table public.livance_booking_requests add constraint livance_meeting_times_present check
   (kind <> 'meeting_room' or (room_id is not null and booking_date is not null and start_hour is not null and end_hour is not null and start_hour < end_hour)) not valid;
 end if;
 if not exists(select 1 from pg_catalog.pg_constraint where conrelid='public.livance_booking_requests'::regclass and conname='livance_no_confirmed_overlap') then
   alter table public.livance_booking_requests add constraint livance_no_confirmed_overlap exclude using gist
   (room_id with =, booking_date with =, int4range(start_hour,end_hour,'[)') with &&)
   where (kind='meeting_room' and status='confirmed');
 end if;
end$$;

-- Run after 001, 002 and 003. Rerunnable; no existing enquiry rows are changed.
-- Email is optional in the approved SEOILabs enquiry form. Existing email checks
-- continue to reject invalid non-NULL email addresses; SQL CHECK accepts NULL.

alter table public.livance_enquiries alter column email drop not null;

-- Run after 001-004. Safe to rerun on fresh and existing projects; no rows are deleted.

alter table public.livance_enquiries alter column email drop not null;
alter table public.livance_enquiries add column if not exists service varchar(80);
alter table public.livance_enquiries add column if not exists source_service varchar(80);
alter table public.livance_enquiries add column if not exists source_centre varchar(60);
alter table public.livance_enquiries add column if not exists timeline varchar(50);
alter table public.livance_enquiries add column if not exists budget varchar(100);

-- Apply after 003 and 007/008. Production orders are separate from the ₹1 pilot.

create extension if not exists btree_gist;

create table if not exists public.livance_checkout_orders (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 attempt_id uuid not null,
 member_email text,
 mode text not null check(mode in ('test','live')),
 razorpay_order_id text unique,
 razorpay_payment_id text unique,
 amount_paise bigint not null check(amount_paise >= 100),
 currency text not null default 'INR' check(currency = 'INR'),
 kind text not null check(kind in ('meeting_room','day_pass','dedicated_desk','virtual_office')),
 selection jsonb not null,
 quote jsonb not null,
 billing jsonb not null,
 status text not null default 'created' check(status in ('created','authorized','paid','failed','expired','refund_pending','refund_failed','refunded','partially_refunded','cancelled_no_refund')),
 booking_request_id uuid unique references public.livance_booking_requests(id),
 refund_id text unique,
 refund_amount_paise bigint check(refund_amount_paise>=0),
 cancelled_at timestamptz,
 room_id text,
 booking_date date,
 start_hour integer,
 end_hour integer,
 hold_until timestamptz not null default (now() + interval '15 minutes'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 paid_at timestamptz,
 unique(user_id,mode,attempt_id),
 check(kind <> 'meeting_room' or (room_id is not null and booking_date is not null and start_hour is not null and end_hour is not null and start_hour < end_hour))
);
create index if not exists livance_checkout_user_idx on public.livance_checkout_orders(user_id,created_at desc);
-- An unpaid order reserves a room briefly. A confirmed booking takes over the exclusion guard.
do $$ begin
 if not exists(select 1 from pg_constraint where conrelid='public.livance_checkout_orders'::regclass and conname='livance_checkout_room_hold') then
  alter table public.livance_checkout_orders add constraint livance_checkout_room_hold exclude using gist
   (room_id with =, booking_date with =, int4range(start_hour,end_hour,'[)') with &&)
   where (kind='meeting_room' and (status in ('created','authorized') or (status='paid' and booking_request_id is null)));
 end if;
end $$;

alter table public.livance_checkout_orders enable row level security;
revoke all on public.livance_checkout_orders from anon,authenticated;
grant select,insert,update on public.livance_checkout_orders to service_role;

-- Honour desk allocations and date overrides from the admin state as well as
-- the published total. This is the same stock shown by the customer calendar.
create or replace function public.livance_day_pass_capacity(p_centre text,p_date date)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_total integer; v_override integer; v_occupied integer;
begin
 select (c.value->>'totalSeats')::integer into v_total
  from public.livance_public_state s, lateral jsonb_array_elements(s.payload->'centres') c(value)
  where s.id=1 and c.value->>'key'=p_centre and coalesce((c.value->>'active')::boolean,false);
 if v_total is null then return 0; end if;
 select (s.payload->'overrides'->>(p_centre||'|'||p_date::text))::integer,
  (select coalesce(sum((d.value->>'seats')::integer),0)
   from jsonb_array_elements(coalesce(s.payload->'deskClients','[]'::jsonb)) d(value)
   where d.value->>'centre'=p_centre and d.value->>'start'<=p_date::text
    and (d.value->>'end' is null or d.value->>'end'>=p_date::text))
 into v_override,v_occupied from public.livance_state s where s.id=1;
 return greatest(0,coalesce(v_override,v_total-coalesce(v_occupied,0)));
end $$;
revoke all on function public.livance_day_pass_capacity(text,date) from public,anon,authenticated;
grant execute on function public.livance_day_pass_capacity(text,date) to service_role;

-- Serialize capacity checks and hold creation. Concurrent checkout attempts cannot
-- sell the same room slot or more day passes than the published centre capacity.
create or replace function public.livance_create_checkout(p_payload jsonb)
returns public.livance_checkout_orders language plpgsql security definer set search_path = '' as $$
declare v public.livance_checkout_orders%rowtype; v_kind text; v_centre text; v_date date;
 v_room text; v_start integer; v_end integer; v_qty integer; v_capacity integer; v_taken integer; v_held integer;
begin
 v_kind=p_payload->>'kind';v_centre=p_payload->'selection'->>'centre';
 v_date=(p_payload->>'booking_date')::date;v_room=p_payload->>'room_id';
 v_start=(p_payload->>'start_hour')::integer;v_end=(p_payload->>'end_hour')::integer;
 if v_kind='meeting_room' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('room|'||v_room||'|'||v_date::text));
  if exists(select 1 from public.livance_booking_requests where kind='meeting_room' and status='confirmed'
   and room_id=v_room and booking_date=v_date and start_hour<v_end and end_hour>v_start)
  then raise exception using errcode='23P01',message='Room is already booked'; end if;
 elsif v_kind='day_pass' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('pass|'||v_centre||'|'||v_date::text));
  v_capacity=public.livance_day_pass_capacity(v_centre,v_date);
  select coalesce(sum(quantity),0) into v_taken from public.livance_booking_requests
   where kind='day_pass' and status='confirmed' and centre=v_centre and booking_date=v_date;
  select coalesce(sum((selection->'params'->>'qty')::integer),0) into v_held
   from public.livance_checkout_orders where kind='day_pass' and selection->>'centre'=v_centre
   and booking_date=v_date and booking_request_id is null
   and (status='paid' or (status in ('created','authorized') and hold_until>now()));
  v_qty=(p_payload->'selection'->'params'->>'qty')::integer;
  if v_capacity is null or v_taken+v_held+v_qty>v_capacity
  then raise exception using errcode='23P01',message='Day passes are sold out'; end if;
 end if;
 insert into public.livance_checkout_orders
  (user_id,attempt_id,member_email,mode,razorpay_order_id,amount_paise,kind,selection,quote,billing,
   room_id,booking_date,start_hour,end_hour)
 values
  ((p_payload->>'user_id')::uuid,(p_payload->>'attempt_id')::uuid,p_payload->>'member_email',p_payload->>'mode',
   p_payload->>'razorpay_order_id',(p_payload->>'amount_paise')::bigint,v_kind,
   p_payload->'selection',p_payload->'quote',p_payload->'billing',v_room,v_date,v_start,v_end)
 returning * into v;
 return v;
end $$;
revoke all on function public.livance_create_checkout(jsonb) from public,anon,authenticated;
grant execute on function public.livance_create_checkout(jsonb) to service_role;

-- Staff confirmation also respects active room holds.
create or replace function public.livance_guard_room_checkout_hold()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.kind='meeting_room' and new.status='confirmed' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('room|'||new.room_id||'|'||new.booking_date::text));
  if exists(select 1 from public.livance_checkout_orders o
   where o.kind='meeting_room' and o.room_id=new.room_id and o.booking_date=new.booking_date
   and o.start_hour<new.end_hour and o.end_hour>new.start_hour
   and o.id::text<>coalesce(new.parameters->>'checkout_order_id','')
   and (o.status='paid' or (o.status in ('created','authorized') and o.hold_until>now())))
  then raise exception using errcode='23P01',message='Room has an active checkout hold'; end if;
 end if;
 return new;
end $$;
drop trigger if exists livance_guard_room_checkout_hold on public.livance_booking_requests;
create trigger livance_guard_room_checkout_hold before insert or update of status on public.livance_booking_requests
for each row execute function public.livance_guard_room_checkout_hold();

-- Called only after the server has checked the gateway's captured payment.
-- The row lock makes webhook and browser verification safe to run concurrently.
create or replace function public.livance_fulfill_checkout(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare o public.livance_checkout_orders%rowtype; v_booking_id uuid; v_capacity integer; v_sold integer; v_qty integer;
begin
 select * into o from public.livance_checkout_orders where id=p_order_id for update;
 if not found or o.status <> 'paid' then raise exception 'Captured checkout order required'; end if;
 if o.booking_request_id is not null then return o.booking_request_id; end if;
 if o.kind='day_pass' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('pass|'||(o.selection->>'centre')||'|'||o.booking_date::text));
  v_capacity=public.livance_day_pass_capacity(o.selection->>'centre',o.booking_date);
  select coalesce(sum(quantity),0) into v_sold from public.livance_booking_requests
   where kind='day_pass' and centre=o.selection->>'centre' and booking_date=o.booking_date and status='confirmed';
  v_qty=(o.selection->'params'->>'qty')::integer;
  if v_capacity is null or v_sold+v_qty>v_capacity then return null; end if;
 end if;
 begin
  insert into public.livance_booking_requests
   (user_id,member_email,kind,centre,room_id,booking_date,start_hour,end_hour,quantity,business,
    requested_total_paise,parameters,billing,status)
  values
   (o.user_id,o.member_email,o.kind,o.selection->>'centre',o.room_id,o.booking_date,o.start_hour,o.end_hour,
    case when o.kind='day_pass' then (o.selection->'params'->>'qty')::integer else null end,
    o.selection->>'business',o.amount_paise,
    (o.selection->'params') || jsonb_build_object('checkout_order_id',o.id,'razorpay_payment_id',o.razorpay_payment_id),
    o.billing,case when o.kind in ('meeting_room','day_pass') or exists(select 1 from public.livance_vo_agreements where order_id=o.id and activated_at is not null) then 'confirmed' else 'requested' end)
  returning id into v_booking_id;
 exception when exclusion_violation then
  -- A staff-confirmed booking won the race. The server must refund this payment.
  return null;
 end;
 update public.livance_checkout_orders set booking_request_id=v_booking_id,updated_at=now() where id=o.id;
 return v_booking_id;
end $$;
revoke all on function public.livance_fulfill_checkout(uuid) from public,anon,authenticated;
grant execute on function public.livance_fulfill_checkout(uuid) to service_role;

-- Booking cancellation and refund reservation are one transaction. The external
-- refund is submitted once by the API after this function returns.
create or replace function public.livance_begin_checkout_cancel(p_order_id uuid,p_user_id uuid,p_refund_paise bigint)
returns public.livance_checkout_orders language plpgsql security definer set search_path = '' as $$
declare o public.livance_checkout_orders%rowtype;
begin
 select * into o from public.livance_checkout_orders where id=p_order_id and user_id=p_user_id for update;
 if not found then raise exception 'Checkout order not found'; end if;
 if o.cancelled_at is not null then return o; end if;
 if o.status <> 'paid' or o.kind not in ('meeting_room','day_pass') or o.booking_request_id is null
 then raise exception 'This booking cannot be cancelled online'; end if;
 if p_refund_paise<0 or p_refund_paise>o.amount_paise then raise exception 'Invalid refund amount'; end if;
 update public.livance_booking_requests set status='cancelled',updated_at=now()
  where id=o.booking_request_id and status='confirmed';
 if not found then raise exception 'Booking is no longer confirmed'; end if;
 update public.livance_checkout_orders set cancelled_at=now(),refund_amount_paise=p_refund_paise,
  status=case when p_refund_paise>0 then 'refund_pending' else 'cancelled_no_refund' end,updated_at=now()
  where id=o.id returning * into o;
 return o;
end $$;
revoke all on function public.livance_begin_checkout_cancel(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.livance_begin_checkout_cancel(uuid,uuid,bigint) to service_role;

create or replace function public.livance_refund_unfulfilled_checkout(p_order_id uuid)
returns public.livance_checkout_orders language plpgsql security definer set search_path = '' as $$
declare o public.livance_checkout_orders%rowtype;
begin
 select * into o from public.livance_checkout_orders where id=p_order_id for update;
 if not found then raise exception 'Checkout order not found'; end if;
 if o.status='refund_pending' then return o; end if;
 if o.status<>'paid' or o.booking_request_id is not null then raise exception 'Unfulfilled captured order required'; end if;
 update public.livance_checkout_orders set status='refund_pending',refund_amount_paise=amount_paise,
  updated_at=now() where id=o.id returning * into o;
 return o;
end $$;
revoke all on function public.livance_refund_unfulfilled_checkout(uuid) from public,anon,authenticated;
grant execute on function public.livance_refund_unfulfilled_checkout(uuid) to service_role;

-- Run after 009. Preserves prior real data. No Aadhaar or third-party accounting integration.

alter table public.livance_enquiries add column if not exists stage text not null default 'new';
alter table public.livance_enquiries add column if not exists follow_up date;
alter table public.livance_email_logs add column if not exists body text;
create table if not exists public.livance_crm_notes (
 id uuid primary key default gen_random_uuid(), subject_type text not null check(subject_type in ('lead','customer','booking')),
 subject_id uuid not null, body text not null check(char_length(trim(body)) between 1 and 5000),
 author_id uuid not null default auth.uid() references auth.users(id), created_at timestamptz not null default now());
create index if not exists lv_notes_subject_idx on public.livance_crm_notes(subject_type,subject_id,created_at desc);
create table if not exists public.livance_expenses (
 id uuid primary key default gen_random_uuid(), description text not null, category text not null, vendor text,
 amount_paise bigint not null check(amount_paise>0), expense_date date not null, reference text,
 created_at timestamptz not null default now(), created_by uuid default auth.uid() references auth.users(id));
create table if not exists public.livance_manual_invoices (
 id uuid primary key default gen_random_uuid(), invoice_no bigint generated always as identity unique,
 customer_email text not null, customer_name text not null, description text not null,
 amount_paise bigint not null check(amount_paise>0), due_date date not null,
 status text not null default 'unpaid' check(status in ('unpaid','paid','void')),
 payment_reference text, created_at timestamptz not null default now(),
 check(status<>'paid' or nullif(trim(payment_reference),'') is not null));
do $$ declare t text; begin foreach t in array array['livance_crm_notes','livance_expenses','livance_manual_invoices'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('drop policy if exists lv_crm_admin on public.%I',t);
 execute format('create policy lv_crm_admin on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',t);
 execute format('grant select,insert,update on public.%I to authenticated',t);
end loop; end $$;
grant usage,select on sequence public.livance_manual_invoices_invoice_no_seq to authenticated;
drop policy if exists lv_enquiry_admin_update on public.livance_enquiries;
create policy lv_enquiry_admin_update on public.livance_enquiries for update to authenticated using(public.is_admin()) with check(public.is_admin());
grant update(stage,follow_up) on public.livance_enquiries to authenticated;
-- Public catalogue contains only sanitized fields, never customer lists or legacy credentials.
create or replace function public.livance_publish_state() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.livance_public_state(id,version,payload,updated_at) values(1,new.version,jsonb_build_object(
 'centres',(select coalesce(jsonb_agg(jsonb_build_object('key',c->>'key','name',c->>'name','active',c->'active','totalSeats',c->'totalSeats')),'[]'::jsonb) from jsonb_array_elements(coalesce(new.payload->'centres','[]'::jsonb)) c),
 'rooms',(select coalesce(jsonb_agg(jsonb_build_object('id',r->>'id','centre',r->>'centre','name',r->>'name','seats',r->'seats','active',r->'active')),'[]'::jsonb) from jsonb_array_elements(coalesce(new.payload->'rooms','[]'::jsonb)) r)),now())
 on conflict(id) do update set version=excluded.version,payload=excluded.payload,updated_at=now();return new;
end $$;
insert into public.livance_state(id,payload) values(1,'{"centres":[{"key":"gurugram","name":"Gurgaon (NH-8)","active":true,"totalSeats":0},{"key":"ghitorni","name":"Delhi (Ghitorni)","active":true,"totalSeats":0}],"rooms":[]}'::jsonb) on conflict(id) do nothing;
-- Republish existing catalogue, preserving private legacy data.
update public.livance_state set payload=payload where id=1;
-- Backfill profiles for existing authenticated accounts without changing roles.
insert into public.profiles(id,full_name) select id,raw_user_meta_data->>'full_name' from auth.users on conflict(id) do nothing;

-- The four room definitions and capacities below come from the supplied V4 UI, not newly invented inventory.
-- Confirm physical inventory in CRM Catalogue before taking public bookings.
-- Only fills missing/empty room lists; never replaces existing rooms.

update public.livance_state set payload=jsonb_set(payload,'{rooms}','[{"id":"ggn-a","centre":"gurugram","name":"Meeting Room A","seats":4,"active":true},{"id":"ggn-b","centre":"gurugram","name":"Meeting Room B","seats":4,"active":true},{"id":"dl-huddle","centre":"ghitorni","name":"Huddle Room","seats":6,"active":true},{"id":"dl-board","centre":"ghitorni","name":"Boardroom","seats":10,"active":true}]'::jsonb,true),version=version+1,updated_at=now()
where id=1 and version=1 and jsonb_array_length(coalesce(payload->'rooms','[]'::jsonb))=0;
-- Replace zero-capacity bootstrap centres only; preserve configured capacities.
update public.livance_state set payload=jsonb_set(payload,'{centres}','[{"key":"gurugram","name":"Gurgaon (NH-8)","active":true,"totalSeats":30},{"key":"ghitorni","name":"Delhi (Ghitorni)","active":true,"totalSeats":40}]'::jsonb,true),version=version+1,updated_at=now()
where id=1 and (jsonb_array_length(coalesce(payload->'centres','[]'::jsonb))=0 or payload->'centres'='[{"key":"gurugram","name":"Gurgaon (NH-8)","active":true,"totalSeats":0},{"key":"ghitorni","name":"Delhi (Ghitorni)","active":true,"totalSeats":0}]'::jsonb);

-- 012_customer_invoices.sql
-- Link internal receivables to a confirmed account; existing payment receipts are derived from checkout orders.

alter table public.livance_manual_invoices add column if not exists customer_id uuid references auth.users(id) on delete set null;
create index if not exists lv_manual_invoice_customer_idx on public.livance_manual_invoices(customer_id,created_at desc);
create or replace function public.livance_link_invoice_customer() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='UPDATE' then
  if new.customer_email is not distinct from old.customer_email then
   new.customer_id:=old.customer_id;
   return new;
  end if;
 end if;
 select u.id into new.customer_id from auth.users u where lower(u.email)=lower(trim(new.customer_email)) and u.email_confirmed_at is not null limit 1;
 return new;
end $$;
drop trigger if exists lv_link_invoice_customer on public.livance_manual_invoices;
create trigger lv_link_invoice_customer before insert or update of customer_email on public.livance_manual_invoices for each row execute function public.livance_link_invoice_customer();
revoke all on function public.livance_link_invoice_customer() from public,anon,authenticated;
update public.livance_manual_invoices i set customer_id=u.id from auth.users u where i.customer_id is null and lower(u.email)=lower(trim(i.customer_email)) and u.email_confirmed_at is not null;
-- Customer reads go through a server endpoint, not through the admin-only RLS policy.
grant select on public.livance_manual_invoices to service_role;

-- Livance V9: apply once to a V7/V8 database with SETUP_ALL already installed.
-- No booking, customer, invoice or payment rows are deleted.

grant usage on schema public to anon, authenticated, service_role;
-- Authenticated members can read only their own profile via existing RLS.
alter table public.profiles enable row level security;
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated, service_role;
drop policy if exists profiles_self_or_admin_read on public.profiles;
create policy profiles_self_or_admin_read on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
-- Public catalogue read and private availability read are separate.
grant select on public.livance_public_state to anon, authenticated, service_role;
grant select on public.livance_booking_requests to authenticated, service_role;
grant select, insert, update on public.livance_checkout_orders to service_role;
grant select on public.livance_manual_invoices to service_role;
grant select, insert, update on public.livance_state to authenticated;
grant insert on public.livance_enquiries to anon, authenticated;
grant select on public.livance_enquiries to authenticated;
grant update(stage,follow_up) on public.livance_enquiries to authenticated;
grant update on public.livance_booking_requests to authenticated;
grant select, insert, update on public.livance_email_logs, public.livance_crm_notes, public.livance_expenses, public.livance_manual_invoices to authenticated;
grant select, insert on public.livance_unsubscribe_tokens, public.livance_suppressions to authenticated;
grant usage, select on sequence public.livance_manual_invoices_invoice_no_seq to authenticated;
grant execute on function public.is_admin() to anon,authenticated,service_role;
-- Explicit grants for the retained legacy API (RLS remains enabled).
grant select on public.locations, public.rooms, public.content to anon, authenticated;
grant insert on public.leads to anon,authenticated;
grant select, update on public.leads to authenticated;
grant select, insert, update on public.bookings,public.tickets to authenticated;
grant insert, update, delete on public.locations,public.rooms,public.content to authenticated;
grant select, insert, update, delete on public.coupons to authenticated;
-- Older Auth accounts may predate the profile trigger.
insert into public.profiles(id,full_name,role)
select id,coalesce(raw_user_meta_data->>'full_name',''),'member' from auth.users
on conflict(id) do nothing;
notify pgrst, 'reload schema';

-- These should all return true. The application checker also validates network access.
select has_table_privilege('authenticated','public.profiles','SELECT') as member_profile_read,
 has_table_privilege('anon','public.livance_public_state','SELECT') as public_catalogue_read,
 has_table_privilege('service_role','public.livance_booking_requests','SELECT') as server_availability_read,
 has_table_privilege('service_role','public.livance_checkout_orders','SELECT') as server_order_read;


-- V12: additive live CRM details. Run once on V11, or use SETUP_ALL on a fresh database.

alter table public.livance_enquiries add column if not exists owner_id uuid references public.profiles(id) on delete set null;
alter table public.livance_enquiries add column if not exists deal_value_paise bigint not null default 0 check(deal_value_paise>=0);
alter table public.livance_enquiries add column if not exists tags text[] not null default '{}';
alter table public.livance_enquiries add column if not exists lead_kind text not null default 'new' check(lead_kind in ('new','renewal'));
alter table public.livance_enquiries add column if not exists renewal_date date;
alter table public.livance_enquiries add column if not exists last_activity_at timestamptz not null default now();
create index if not exists lv_lead_owner_idx on public.livance_enquiries(owner_id);
create index if not exists lv_lead_kind_idx on public.livance_enquiries(lead_kind,renewal_date);
create or replace function public.livance_touch_lead() returns trigger language plpgsql set search_path='' as $$begin new.last_activity_at=now();return new;end$$;
drop trigger if exists livance_touch_lead on public.livance_enquiries;
create trigger livance_touch_lead before update on public.livance_enquiries for each row execute function public.livance_touch_lead();
-- Non-admin public submissions may not spoof CRM workflow metadata.
drop policy if exists livance_enquiries_insert on public.livance_enquiries;
create policy livance_enquiries_insert on public.livance_enquiries for insert to anon,authenticated with check(public.is_admin() or (owner_id is null and deal_value_paise=0 and cardinality(tags)=0 and lead_kind='new' and renewal_date is null and stage='new' and follow_up is null));
grant update(name,phone,email,company,solution,centre,source,vo_plan,seats,message,timeline,budget,owner_id,deal_value_paise,tags,lead_kind,renewal_date,stage,follow_up) on public.livance_enquiries to authenticated;
create table if not exists public.livance_revenue_targets(month date primary key check(extract(day from month)=1),target_paise bigint not null check(target_paise>=0),updated_at timestamptz not null default now());
alter table public.livance_revenue_targets enable row level security;
drop policy if exists lv_targets_admin on public.livance_revenue_targets;
create policy lv_targets_admin on public.livance_revenue_targets for all to authenticated using(public.is_admin()) with check(public.is_admin());
grant select,insert,update on public.livance_revenue_targets to authenticated;
drop policy if exists tickets_own_insert on public.tickets;
create policy tickets_own_insert on public.tickets for insert to authenticated with check((user_id=auth.uid() or public.is_admin()) and status='open');
notify pgrst,'reload schema';

$baseline$;
  execute $admins$
create or replace function public.lv_confirm_admin() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.email_confirmed_at is not null and lower(new.email) in ('kunalvishwakarmaa20@gmail.com','shwetaansh@livance.co.in','labs@seoinformatica.com') then
 insert into public.profiles(id,role) values(new.id,'admin') on conflict(id) do update set role='admin';
 else
 update public.profiles set role='member' where id=new.id and role='admin';
 end if;
 return new;
end $$;
revoke all on function public.lv_confirm_admin() from public,anon,authenticated;
drop trigger if exists lv_admin_sync on auth.users;
create trigger lv_admin_sync after insert or update of email,email_confirmed_at on auth.users for each row execute function public.lv_confirm_admin();
update public.profiles p set role='admin' from auth.users u where p.id=u.id and u.email_confirmed_at is not null and lower(u.email) in ('kunalvishwakarmaa20@gmail.com','shwetaansh@livance.co.in','labs@seoinformatica.com');
$admins$;
 end if;
end $gate$;

-- ============ Checkout, agreements, bookings and CRM ============
set local lock_timeout='5s';
do $guard$
declare item text;
begin
 if not pg_try_advisory_xact_lock(hashtext('livance-001-023')) then raise exception 'Another migration is running';end if;
 foreach item in array array['profiles','livance_state','livance_public_state','livance_checkout_orders','livance_booking_requests','livance_manual_invoices','livance_enquiries','bookings']
 loop
  if to_regclass('public.'||item) is null then raise exception 'Missing public.%. Expected existing Livance 012 or later. No changes committed.',item;end if;
 end loop;
 if not exists(select 1 from public.livance_public_state where id=1) then raise exception 'Publish your Livance catalogue before upgrading';end if;
end $guard$;
grant usage on schema public to anon,authenticated,service_role;
grant select on public.livance_public_state to anon,authenticated,service_role;
grant select on public.profiles,public.livance_booking_requests,public.livance_manual_invoices to service_role;
grant select,insert,update on public.livance_checkout_orders to service_role;
-- Older standard installations omitted Dedicated Desk from the service list.
do $kinds$
declare tab text; cname text; tags text; expr text;
begin
 foreach tab in array array['livance_checkout_orders','livance_booking_requests'] loop
  cname=tab||'_kind_check';
  select pg_get_expr(conbin,conrelid) into expr from pg_constraint where conrelid=('public.'||tab)::regclass and conname=cname and contype='c' and cardinality(conkey)=1;
  if expr is not null and position('dedicated_desk' in expr)=0 then
   if expr not like '%meeting_room%' or expr not like '%virtual_office%' or expr not like '%day_pass%' or expr not like '%ANY%ARRAY%' then raise exception 'Custom constraint % needs review',cname;end if;
   -- Keep the original expression for all existing services.
   execute format('alter table public.%I drop constraint %I',tab,cname);
   execute format('alter table public.%I add constraint %I check ((%s) or kind=''dedicated_desk'')',tab,cname,expr);
  end if;
 end loop;
end $kinds$;
alter table public.livance_enquiries add column if not exists owner_id uuid references public.profiles(id) on delete set null;
alter table public.livance_enquiries add column if not exists deal_value_paise bigint not null default 0 check(deal_value_paise>=0);
alter table public.livance_enquiries add column if not exists tags text[] not null default '{}';
alter table public.livance_enquiries add column if not exists lead_kind text not null default 'new' check(lead_kind in ('new','renewal'));
alter table public.livance_enquiries add column if not exists renewal_date date;
alter table public.livance_enquiries add column if not exists last_activity_at timestamptz not null default now();
create index if not exists lv_lead_owner_idx on public.livance_enquiries(owner_id);
create index if not exists lv_lead_kind_idx on public.livance_enquiries(lead_kind,renewal_date);
create or replace function public.livance_touch_lead() returns trigger language plpgsql set search_path='' as $$begin new.last_activity_at=now();return new;end$$;
drop trigger if exists livance_touch_lead on public.livance_enquiries;
create trigger livance_touch_lead before update on public.livance_enquiries for each row execute function public.livance_touch_lead();
-- Non-admin public submissions may not spoof CRM workflow metadata.
drop policy if exists livance_enquiries_insert on public.livance_enquiries;
create policy livance_enquiries_insert on public.livance_enquiries for insert to anon,authenticated with check(public.is_admin() or (owner_id is null and deal_value_paise=0 and cardinality(tags)=0 and lead_kind='new' and renewal_date is null and stage='new' and follow_up is null));
grant update(name,phone,email,company,solution,centre,source,vo_plan,seats,message,timeline,budget,owner_id,deal_value_paise,tags,lead_kind,renewal_date,stage,follow_up) on public.livance_enquiries to authenticated;
create table if not exists public.livance_revenue_targets(month date primary key check(extract(day from month)=1),target_paise bigint not null check(target_paise>=0),updated_at timestamptz not null default now());
alter table public.livance_revenue_targets enable row level security;
drop policy if exists lv_targets_admin on public.livance_revenue_targets;
create policy lv_targets_admin on public.livance_revenue_targets for all to authenticated using(public.is_admin()) with check(public.is_admin());
grant select,insert,update on public.livance_revenue_targets to authenticated;
set local lock_timeout='4s';
do $$
begin
 if to_regprocedure('public.livance_fulfill_checkout(uuid)') is null
 or to_regprocedure('public.livance_day_pass_capacity(text,date)') is null
 or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='livance_enquiries' and column_name='deal_value_paise')
 or not exists(select 1 from pg_constraint where conrelid='public.livance_checkout_orders'::regclass and conname='livance_checkout_room_hold' and contype='x')
 then raise exception 'Expected Livance baseline 014 and room hold exclusion. Stop and compare schema.';end if;
end $$;
-- Preserves existing authenticated orders. No external KYC or provider integrations.

alter table public.livance_checkout_orders alter column user_id drop not null;
alter table public.livance_checkout_orders add column if not exists guest_name text;
alter table public.livance_checkout_orders add column if not exists guest_email text;
alter table public.livance_checkout_orders add column if not exists guest_phone text;
alter table public.livance_checkout_orders add column if not exists guest_claim_hash text;
alter table public.livance_checkout_orders add column if not exists guest_claimed_at timestamptz;
alter table public.livance_checkout_orders add column if not exists guest_recovery_hash text;
alter table public.livance_checkout_orders add column if not exists guest_terms_accepted_at timestamptz;
alter table public.livance_checkout_orders add column if not exists crm_lead_id uuid references public.livance_enquiries(id) on delete set null;
-- A mode/attempt pair must never create two orders, even while user_id is NULL.
create unique index if not exists lv_checkout_mode_attempt_unique on public.livance_checkout_orders(mode,attempt_id);
create index if not exists lv_checkout_guest_email_idx on public.livance_checkout_orders(guest_email,created_at desc);
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.livance_checkout_orders'::regclass and conname='lv_checkout_guest_identity_check') then
 alter table public.livance_checkout_orders add constraint lv_checkout_guest_identity_check check (
  user_id is not null or (guest_name is not null and guest_email is not null
    and guest_phone is not null and guest_claim_hash ~ '^[0-9a-f]{64}$')) not valid;
 end if;
end $$;
-- Invoice row is created exactly once for each verified captured payment.
create table if not exists public.livance_guest_documents (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.livance_checkout_orders(id) on delete restrict,
  document_no bigint generated always as identity unique,
  document_type text not null check(document_type in ('payment_receipt','tax_invoice')),
  email_status text not null default 'pending' check(email_status in ('pending','sending','sent','failed')),
  email_attempts int not null default 0 check(email_attempts>=0),
  email_sent_at timestamptz, email_last_error text, smtp_message_id text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.livance_guest_documents enable row level security;
revoke all on public.livance_guest_documents from anon,authenticated;
grant select,insert,update on public.livance_guest_documents to service_role;
grant usage,select on sequence public.livance_guest_documents_document_no_seq to service_role;

create or replace function public.livance_guard_room_checkout_hold()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='meeting_room' and new.status='confirmed' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('room|'||new.room_id||'|'||new.booking_date::text));
  if exists(select 1 from public.livance_checkout_orders o
   where o.kind='meeting_room' and o.room_id=new.room_id and o.booking_date=new.booking_date
   and o.start_hour<new.end_hour and o.end_hour>new.start_hour
   and o.id::text<>coalesce(new.parameters->>'checkout_order_id','')
   and (o.status='paid' or (o.status in ('created','authorized') and o.hold_until>now())))
  then raise exception using errcode='23P01',message='Room has an active checkout hold'; end if;
 end if;
 return new;
end $$;
-- Post-payment KYC storage.

create table if not exists public.livance_digio_kyc(
 id uuid primary key default gen_random_uuid(),
 attempt_id uuid not null unique,
 claim_hash text not null check(claim_hash ~ '^[0-9a-f]{64}$'),
 identity_hash text not null check(identity_hash ~ '^[0-9a-f]{64}$'),
 customer_email text not null,customer_phone text not null,customer_name text not null,
 selection jsonb not null,billing jsonb not null,
 digio_request_id text not null unique,status text not null default 'pending' check(status in ('pending','verified','review','rejected')),
 environment text not null check(environment in ('sandbox','production')),
 consent_at timestamptz not null,verified_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index if not exists lv_digio_customer_idx on public.livance_digio_kyc(customer_email,created_at desc);
alter table public.livance_digio_kyc enable row level security;
revoke all on public.livance_digio_kyc from anon,authenticated;
grant select,insert,update on public.livance_digio_kyc to service_role;
alter table public.livance_checkout_orders add column if not exists digio_kyc_id uuid references public.livance_digio_kyc(id) on delete restrict;


create table if not exists public.livance_discount_codes(
 id uuid primary key default gen_random_uuid(),code text not null unique check(code~'^[A-Z0-9_-]{4,30}$'),
 description text not null default '',discount_type text not null check(discount_type in ('percent','fixed')),
 value numeric(12,2) not null check(value>0),scope text not null default 'all' check(scope in ('all','virtual_office','day_pass','meeting_room')),
 minimum_paise bigint not null default 0 check(minimum_paise>=0),
 active boolean not null default true,featured boolean not null default false,
 starts_at timestamptz,ends_at timestamptz,created_at timestamptz not null default now()
);
alter table public.livance_discount_codes enable row level security;
revoke all on public.livance_discount_codes from anon,authenticated;
grant select,insert,update,delete on public.livance_discount_codes to service_role;
alter table public.livance_checkout_orders add column if not exists coupon_code text;
-- LIVANCE 018: PAYMENT FIRST, KYC DURING ONBOARDING
-- Idempotent function replacement; preserves stock locking, CRM inserts and purchase references.
-- Does NOT issue unsigned KYC documents or mark onboarding verified.

create or replace function public.livance_create_checkout(p_payload jsonb)
returns public.livance_checkout_orders language plpgsql security definer set search_path = '' as $$
declare v public.livance_checkout_orders%rowtype; v_kind text; v_centre text; v_date date;
 v_room text; v_start integer; v_end integer; v_qty integer; v_capacity integer; v_taken integer; v_held integer; v_lead uuid;
begin
 v_kind=p_payload->>'kind';v_centre=p_payload->'selection'->>'centre';
 v_date=(p_payload->>'booking_date')::date;v_room=p_payload->>'room_id';
 v_start=(p_payload->>'start_hour')::integer;v_end=(p_payload->>'end_hour')::integer;
 if v_kind='dedicated_desk' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('desk|'||v_centre));
  v_capacity=(p_payload->'selection'->'params'->>'capacity')::integer;
  select count(*) into v_taken from public.livance_checkout_orders where kind='dedicated_desk'
    and mode=p_payload->>'mode' and selection->>'centre'=v_centre
    and (status in ('paid','authorized','refund_pending','refund_failed','partially_refunded')
      or (status='created' and hold_until>now()));
  if v_capacity is null or v_taken>=v_capacity then raise exception using errcode='23P01',message='No dedicated desks left'; end if;
 elsif v_kind='meeting_room' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('room|'||v_room||'|'||v_date::text));
  update public.livance_checkout_orders set status='expired',updated_at=now()
   where kind='meeting_room' and room_id=v_room and booking_date=v_date
   and status='created' and hold_until<=now() and booking_request_id is null;
  if exists(select 1 from public.livance_booking_requests where kind='meeting_room' and status='confirmed'
   and room_id=v_room and booking_date=v_date and start_hour<v_end and end_hour>v_start)
  then raise exception using errcode='23P01',message='Room is already booked'; end if;
 elsif v_kind='day_pass' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('pass|'||v_centre||'|'||v_date::text));
  v_capacity=public.livance_day_pass_capacity(v_centre,v_date);
  select coalesce(sum(quantity),0) into v_taken from public.livance_booking_requests
   where kind='day_pass' and status='confirmed' and centre=v_centre and booking_date=v_date;
  select coalesce(sum((selection->'params'->>'qty')::integer),0) into v_held
   from public.livance_checkout_orders where kind='day_pass' and selection->>'centre'=v_centre
   and booking_date=v_date and booking_request_id is null
   and (status='paid' or (status in ('created','authorized') and hold_until>now()));
  v_qty=(p_payload->'selection'->'params'->>'qty')::integer;
  if v_capacity is null or v_taken+v_held+v_qty>v_capacity
  then raise exception using errcode='23P01',message='Day passes are sold out'; end if;
 end if;
 insert into public.livance_checkout_orders
  (user_id,attempt_id,member_email,mode,razorpay_order_id,amount_paise,kind,selection,quote,billing,
   room_id,booking_date,start_hour,end_hour,guest_name,guest_email,guest_phone,guest_claim_hash,guest_terms_accepted_at,digio_kyc_id,coupon_code)
 values
  ((p_payload->>'user_id')::uuid,(p_payload->>'attempt_id')::uuid,p_payload->>'member_email',p_payload->>'mode',
   p_payload->>'razorpay_order_id',(p_payload->>'amount_paise')::bigint,v_kind,
   p_payload->'selection',p_payload->'quote',p_payload->'billing',v_room,v_date,v_start,v_end,
  p_payload->>'guest_name',lower(p_payload->>'guest_email'),p_payload->>'guest_phone',p_payload->>'guest_claim_hash',case when p_payload->>'guest_claim_hash' is not null then now() else null end,(p_payload->>'digio_kyc_id')::uuid,p_payload->>'coupon_code')
 returning * into v;
 if v.user_id is null then
   insert into public.livance_enquiries
    (name,email,phone,company,solution,centre,source,marketing_opt_in,stage,deal_value_paise)
   values(left(v.guest_name,100),v.guest_email,v.guest_phone,left(v.selection->>'business',140),
    case v.kind when 'meeting_room' then 'Meeting room' when 'day_pass' then 'Day pass' when 'dedicated_desk' then 'Dedicated desk' else 'Virtual office' end,
    case v.selection->>'centre' when 'gurugram' then 'gurgaon' else 'delhi' end,'Website',false,'new',v.amount_paise)
   returning id into v_lead;
   update public.livance_checkout_orders set crm_lead_id=v_lead where id=v.id returning * into v;
 end if;
 return v;
end $$;

revoke all on function public.livance_create_checkout(jsonb) from public,anon,authenticated;
grant execute on function public.livance_create_checkout(jsonb) to service_role;
-- Livance booking-performance indexes, additive and idempotent.
-- production: CREATE INDEX without CONCURRENTLY can briefly lock writes.
-- No booking, payment or customer data is modified by this migration.

CREATE INDEX IF NOT EXISTS lv_booking_availability_lookup_idx
  ON public.livance_booking_requests (booking_date, kind, status, centre);
CREATE INDEX IF NOT EXISTS lv_checkout_room_expiry_idx
  ON public.livance_checkout_orders (room_id, booking_date, status, hold_until)
  WHERE kind='meeting_room' AND booking_request_id IS NULL;
CREATE INDEX IF NOT EXISTS lv_checkout_availability_holds_idx
  ON public.livance_checkout_orders (booking_date, status, hold_until)
  WHERE mode='live' AND booking_request_id IS NULL;
CREATE INDEX IF NOT EXISTS lv_checkout_daypass_centre_idx
  ON public.livance_checkout_orders ((selection->>'centre'), booking_date, status, hold_until)
  WHERE kind='day_pass' AND booking_request_id IS NULL;
-- Return paid guest orders whose receipt email is not sent, including orders
-- missing their document row due to a browser closing immediately after capture.
-- The worker uses compare-and-set email_status to avoid concurrent SMTP sends.

create or replace function public.livance_pending_guest_document_ids(p_limit integer default 15)
returns setof uuid language sql security definer set search_path = '' as $$
 select o.id
 from public.livance_checkout_orders o
 left join public.livance_guest_documents d on d.order_id=o.id
 where o.status='paid' and o.paid_at is not null
   and o.razorpay_payment_id is not null and o.guest_claim_hash is not null
   and (d.id is null or d.email_status in ('pending','failed')
        or (d.email_status='sending' and d.updated_at<now()-interval '5 minutes'))
   and (d.id is null or d.email_attempts<8)
 order by o.paid_at asc
 limit greatest(1,least(coalesce(p_limit,15),20));
$$;
revoke all on function public.livance_pending_guest_document_ids(integer) from public,anon,authenticated;
grant execute on function public.livance_pending_guest_document_ids(integer) to service_role;
-- LIVANCE 021 — guest virtual-office agreement/eSign state, apply after 018 and 020.
-- Requires operator-approved legal templates, Digio template setup and private Storage bucket.
-- NEVER apply unreviewed legal content as an automatic agreement.

create table if not exists public.livance_vo_agreements (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.livance_checkout_orders(id) on delete restrict,
 template_id text not null,
 template_version text not null,
 review_url text not null,
 reviewed_at timestamptz,
 accepted_at timestamptz,
 digio_document_id text unique,
 esign_requested_at timestamptz,
 esign_verified_at timestamptz,
 signed_storage_key text,
 signed_sha256 text,
 activated_at timestamptz,
 status text not null default 'ready' check(status in ('ready','accepted','sign_requested','signed','activated','rejected')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(accepted_at is null or reviewed_at is not null),
 check(activated_at is null or (accepted_at is not null and esign_verified_at is not null and signed_storage_key is not null))
);
create index if not exists livance_vo_agreement_status_idx on public.livance_vo_agreements(status,created_at);
alter table public.livance_vo_agreements enable row level security;
revoke all on public.livance_vo_agreements from anon,authenticated;
grant select,insert,update on public.livance_vo_agreements to service_role;
-- Returns only after every condition has passed; no user-facing endpoint can directly
-- set activated_at without this function AND the service-role authorization gate.
create or replace function public.livance_activate_signed_virtual_office(p_order_id uuid)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare v public.livance_vo_agreements%rowtype; o public.livance_checkout_orders%rowtype;
begin
 select * into o from public.livance_checkout_orders where id=p_order_id for update;
 if o.id is null or o.kind not in ('virtual_office','dedicated_desk') or o.status<>'paid' or o.paid_at is null or o.razorpay_payment_id is null then
  raise exception 'Verified paid Virtual Office order required'; end if;
 if not exists(select 1 from public.livance_digio_kyc k where k.attempt_id=o.attempt_id and k.status='verified'
 and lower(k.customer_email)=lower(o.guest_email)
 and k.verified_at is not null and k.environment=case when o.mode='test' then 'sandbox' else 'production' end) then
  raise exception 'Approved identity verification required';end if;
 select * into v from public.livance_vo_agreements where order_id=p_order_id for update;
 if v.id is null or v.status not in ('signed','activated') or v.reviewed_at is null or v.accepted_at is null or v.esign_verified_at is null or v.digio_document_id is null
    or v.signed_storage_key is null or v.signed_sha256 is null then
  raise exception 'Verified signed agreement required';end if;
 update public.livance_vo_agreements set activated_at=coalesce(activated_at,now()),status='activated',updated_at=now()
 where id=v.id returning * into v;
 return v.activated_at;
end $$;
revoke all on function public.livance_activate_signed_virtual_office(uuid) from public,anon,authenticated;
grant execute on function public.livance_activate_signed_virtual_office(uuid) to service_role;

-- Storage RLS: never grant public list/read; signed documents are served by an authenticated backend.
-- Links a paid guest booking to the customer account.

create or replace function public.livance_claim_guest_checkout(p_order_id uuid,p_user_id uuid,p_claim_hash text)
returns uuid language plpgsql security definer set search_path='' as $$
declare o public.livance_checkout_orders%rowtype; v_mail text; v_confirm timestamptz; v_booking uuid;
begin
 select * into o from public.livance_checkout_orders where id=p_order_id for update;
 if not found or nullif(trim(p_claim_hash),'') is null or o.guest_email is null or o.guest_claim_hash is null or (o.guest_claim_hash<>p_claim_hash and coalesce(o.guest_recovery_hash,'')<>p_claim_hash)
    or o.status<>'paid' or o.paid_at is null or o.razorpay_payment_id is null then
  raise exception 'Verified paid guest checkout unavailable';end if;
 if o.kind not in ('virtual_office','meeting_room','day_pass','dedicated_desk') then
  raise exception 'Unsupported onboarding service';end if;
 -- Meeting rooms and day passes need only a verified payment. Virtual offices and desks need KYC.
 if o.kind in ('virtual_office','dedicated_desk') and not exists(select 1 from public.livance_digio_kyc k where k.attempt_id=o.attempt_id and k.status='verified'
 and lower(k.customer_email)=lower(o.guest_email)
 and k.verified_at is not null and k.environment=case when o.mode='test' then 'sandbox' else 'production' end) then
  raise exception 'Verified Digio identity check required before account association';end if;
 if o.kind in ('virtual_office','dedicated_desk') and not exists
   (select 1 from public.livance_vo_agreements a where a.order_id=o.id and a.activated_at is not null
      and a.accepted_at is not null and a.esign_verified_at is not null) then
  raise exception 'Approved signed agreement and activation required before account association';end if;
 select lower(email),email_confirmed_at into v_mail,v_confirm from auth.users where id=p_user_id;
 if v_mail is null or v_confirm is null or v_mail<>lower(o.guest_email) then
  raise exception 'Confirm purchasing email before claiming this booking';end if;
 if o.user_id is not null then
  if o.user_id<>p_user_id then raise exception 'Booking already claimed';end if;
  return o.booking_request_id;
 end if;
 update public.livance_checkout_orders set user_id=p_user_id,member_email=v_mail,
  guest_claimed_at=now(),updated_at=now() where id=o.id;
 v_booking=public.livance_fulfill_checkout(o.id);
 if v_booking is null then raise exception 'Paid inventory conflict: contact Livance support for rebooking or refund';end if;
 return v_booking;
end $$;
revoke all on function public.livance_claim_guest_checkout(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.livance_claim_guest_checkout(uuid,uuid,text) to service_role;

do $$begin
 if exists(select 1 from storage.buckets where id='livance-signed-agreements' and public)
 then raise exception 'Signed agreements bucket must be private';end if;
end $$;
insert into storage.buckets (id,name,public) values ('livance-signed-agreements','livance-signed-agreements',false) on conflict(id) do nothing;
alter table public.livance_digio_kyc add column if not exists admin_approved_at timestamptz;
alter table public.livance_digio_kyc add column if not exists admin_approved_by uuid references auth.users(id);
create or replace function public.livance_fulfill_checkout(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare o public.livance_checkout_orders%rowtype; v_booking_id uuid; v_capacity integer; v_sold integer; v_qty integer;
begin
 select * into o from public.livance_checkout_orders where id=p_order_id for update;
 if not found or o.status <> 'paid' then raise exception 'Captured checkout order required'; end if;
 if o.booking_request_id is not null then return o.booking_request_id; end if;
 if o.kind='day_pass' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('pass|'||(o.selection->>'centre')||'|'||o.booking_date::text));
  v_capacity=public.livance_day_pass_capacity(o.selection->>'centre',o.booking_date);
  select coalesce(sum(quantity),0) into v_sold from public.livance_booking_requests
   where kind='day_pass' and centre=o.selection->>'centre' and booking_date=o.booking_date and status='confirmed';
  v_qty=(o.selection->'params'->>'qty')::integer;
  if v_capacity is null or v_sold+v_qty>v_capacity then return null; end if;
 end if;
 begin
  insert into public.livance_booking_requests
   (user_id,member_email,kind,centre,room_id,booking_date,start_hour,end_hour,quantity,business,
    requested_total_paise,parameters,billing,status)
  values
   (o.user_id,o.member_email,o.kind,o.selection->>'centre',o.room_id,o.booking_date,o.start_hour,o.end_hour,
    case when o.kind='day_pass' then (o.selection->'params'->>'qty')::integer else null end,
    o.selection->>'business',o.amount_paise,
    (o.selection->'params') || jsonb_build_object('checkout_order_id',o.id,'razorpay_payment_id',o.razorpay_payment_id),
    o.billing,case when o.kind in ('meeting_room','day_pass') or exists(select 1 from public.livance_vo_agreements where order_id=o.id and activated_at is not null) then 'confirmed' else 'requested' end)
  returning id into v_booking_id;
 exception when exclusion_violation then
  -- A staff-confirmed booking won the race. The server must refund this payment.
  return null;
 end;
 update public.livance_checkout_orders set booking_request_id=v_booking_id,updated_at=now() where id=o.id;
 return v_booking_id;
end $$;
revoke all on function public.livance_fulfill_checkout(uuid) from public,anon,authenticated;
grant execute on function public.livance_fulfill_checkout(uuid) to service_role;
-- Paid services are created only through the verified checkout claim.
drop policy if exists bookings_member_create on public.bookings;
revoke insert on public.bookings from public,anon,authenticated;
drop policy if exists livance_booking_insert on public.livance_booking_requests;
drop policy if exists livance_credit_request on public.livance_booking_requests;
create policy livance_credit_request on public.livance_booking_requests for insert to authenticated
 with check(kind='credits' and user_id=auth.uid() and status='requested' and requested_total_paise=0
 and lower(member_email)=lower(auth.jwt()->>'email'));
grant select,update on public.livance_enquiries to service_role;
grant select on public.livance_revenue_targets,public.livance_state to service_role;

-- ============ Private tables for the local INR 1 trial ============
-- Separate, private testing records. Never copied into live bookings.
create table if not exists public.lv_trial_checkout_orders (like public.livance_checkout_orders including defaults including identity,
 primary key(id), unique(attempt_id),unique(razorpay_order_id),unique(razorpay_payment_id),check(amount_paise=100 and mode='live' and booking_request_id is null and crm_lead_id is null and guest_claim_hash is not null));
alter table public.lv_trial_checkout_orders enable row level security;
revoke all on public.lv_trial_checkout_orders from public,anon,authenticated,service_role;
grant select,insert,update on public.lv_trial_checkout_orders to service_role;
create table if not exists public.lv_trial_digio_kyc (like public.livance_digio_kyc including defaults including identity,
 primary key(id), unique(attempt_id),unique(digio_request_id),foreign key(attempt_id) references public.lv_trial_checkout_orders(attempt_id),check(environment='sandbox'));
alter table public.lv_trial_digio_kyc enable row level security;
revoke all on public.lv_trial_digio_kyc from public,anon,authenticated,service_role;
grant select,insert,update on public.lv_trial_digio_kyc to service_role;
create table if not exists public.lv_trial_vo_agreements (like public.livance_vo_agreements including defaults including identity,
 primary key(id), unique(order_id),unique(digio_document_id),foreign key(order_id) references public.lv_trial_checkout_orders(id),check(activated_at is null));
alter table public.lv_trial_vo_agreements enable row level security;
revoke all on public.lv_trial_vo_agreements from public,anon,authenticated,service_role;
grant select,insert,update on public.lv_trial_vo_agreements to service_role;
create table if not exists public.lv_trial_guest_documents (like public.livance_guest_documents including defaults including identity,
 primary key(id), unique(order_id),foreign key(order_id) references public.lv_trial_checkout_orders(id));
alter table public.lv_trial_guest_documents enable row level security;
revoke all on public.lv_trial_guest_documents from public,anon,authenticated,service_role;
grant select,insert,update on public.lv_trial_guest_documents to service_role;
create index if not exists lv_trial_payments_user on public.lv_trial_checkout_orders(user_id,created_at desc);
insert into storage.buckets(id,name,public) values('livance-trial-agreements','livance-trial-agreements',false) on conflict(id) do nothing;
alter table public.lv_trial_digio_kyc add column if not exists admin_approved_at timestamptz;
alter table public.lv_trial_digio_kyc add column if not exists admin_approved_by uuid;

-- ============ KYC records ============
-- Verified identity details for the admin "Clients & KYC" section.
-- details_encrypted is AES-256-GCM ciphertext. The key (KYC_DATA_KEY) is never in the database.
create table if not exists public.livance_kyc_records(
 attempt_id uuid primary key,
 kyc_id uuid not null unique,
 environment text not null check(environment in ('sandbox','production')),
 details_encrypted text not null,
 aadhaar_last4 text check(aadhaar_last4 ~ '^[0-9]{4}$'),
 pan_last4 text check(length(pan_last4)<=4),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.livance_kyc_access_log(
 id bigint generated always as identity primary key,
 attempt_id uuid not null,
 admin_id uuid not null,
 admin_email text,
 created_at timestamptz not null default now()
);
-- Separate copies for the local INR 1 trial, so test identities never mix with real ones.
create table if not exists public.lv_trial_kyc_records(like public.livance_kyc_records including all);
create table if not exists public.lv_trial_kyc_access_log(like public.livance_kyc_access_log including all);
alter table public.livance_kyc_records enable row level security;
alter table public.livance_kyc_access_log enable row level security;
alter table public.lv_trial_kyc_records enable row level security;
alter table public.lv_trial_kyc_access_log enable row level security;
-- Server only. Browsers, including signed-in admins, have no direct access.
revoke all on public.livance_kyc_records,public.livance_kyc_access_log,public.lv_trial_kyc_records,public.lv_trial_kyc_access_log from public,anon,authenticated,service_role;
grant select,insert,update on public.livance_kyc_records,public.lv_trial_kyc_records to service_role;
-- The access log can be added to and read, never edited or deleted by the app.
grant select,insert on public.livance_kyc_access_log,public.lv_trial_kyc_access_log to service_role;
create index if not exists livance_kyc_access_log_attempt on public.livance_kyc_access_log(attempt_id,created_at desc);
-- Fast admin lists.
create index if not exists livance_checkout_paid_idx on public.livance_checkout_orders(mode,paid_at desc) where paid_at is not null;
-- What was opened or changed: details, a document, a private link or a KYC restart.
alter table public.livance_kyc_access_log add column if not exists action text not null default 'details';
alter table public.lv_trial_kyc_access_log add column if not exists action text not null default 'details';

-- ---------------------------------------------------------------------------
-- Team: administrators and staff added from Admin > Team, with access per section.
-- The three administrator emails above stay the owners. Nobody else is changed.
create table if not exists public.livance_team(
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null unique check(email=lower(email)),
 full_name text not null default '',
 role text not null check(role in ('admin','staff')),
 permissions jsonb not null default '{}'::jsonb check(jsonb_typeof(permissions)='object'),
 active boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.livance_team_log(
 id bigint generated always as identity primary key,
 actor_id uuid not null,
 actor_email text,
 action text not null,
 target_email text not null,
 detail jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
alter table public.livance_team enable row level security;
alter table public.livance_team_log enable row level security;
-- Server only. Nobody can give themselves access from a browser.
revoke all on public.livance_team,public.livance_team_log from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.livance_team to service_role;
grant select,insert on public.livance_team_log to service_role;

create or replace function public.lv_is_owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=auth.uid() and p.role='admin'
  and lower(u.email) in ('kunalvishwakarmaa20@gmail.com','shwetaansh@livance.co.in','labs@seoinformatica.com'))$$;
-- Access counts only while it is switched on and the login still uses the confirmed email it was given to.
create or replace function public.lv_my_access() returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.lv_is_owner() then '{"role":"owner"}'::jsonb else coalesce(
  (select jsonb_build_object('role',t.role,'permissions',t.permissions) from public.livance_team t join auth.users u on u.id=t.user_id
   where t.user_id=auth.uid() and t.active and u.email_confirmed_at is not null and lower(u.email)=t.email),
  '{"role":"member"}'::jsonb) end$$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select public.lv_my_access()->>'role' in ('owner','admin')$$;
create or replace function public.lv_can(p_section text,p_level text default 'view') returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(a->>'role' in ('owner','admin') or (a->>'role'='staff' and (a->'permissions'->>p_section='edit' or (p_level='view' and a->'permissions'->>p_section='view'))),false)
 from (select public.lv_my_access() a) x$$;
revoke all on function public.lv_is_owner(),public.lv_my_access(),public.lv_can(text,text) from public,anon;
grant execute on function public.lv_is_owner(),public.lv_my_access(),public.lv_can(text,text) to authenticated,service_role;
grant execute on function public.is_admin() to anon,authenticated,service_role;

-- What the admin panel reads or saves directly. Administrators keep their existing rules.
drop policy if exists lv_team_leads_view on public.livance_enquiries;
create policy lv_team_leads_view on public.livance_enquiries for select to authenticated using((select public.lv_can('leads')));
drop policy if exists lv_team_leads_edit on public.livance_enquiries;
create policy lv_team_leads_edit on public.livance_enquiries for update to authenticated using((select public.lv_can('leads','edit'))) with check((select public.lv_can('leads','edit')));
drop policy if exists lv_team_notes_view on public.livance_crm_notes;
create policy lv_team_notes_view on public.livance_crm_notes for select to authenticated using(case subject_type when 'lead' then (select public.lv_can('leads')) when 'customer' then (select public.lv_can('customers')) when 'booking' then (select public.lv_can('bookings')) else false end);
drop policy if exists lv_team_notes_add on public.livance_crm_notes;
create policy lv_team_notes_add on public.livance_crm_notes for insert to authenticated with check(author_id=(select auth.uid()) and case subject_type when 'lead' then (select public.lv_can('leads','edit')) when 'customer' then (select public.lv_can('customers','edit')) when 'booking' then (select public.lv_can('bookings','edit')) else false end);
drop policy if exists lv_team_expenses_view on public.livance_expenses;
create policy lv_team_expenses_view on public.livance_expenses for select to authenticated using((select public.lv_can('accounts')));
drop policy if exists lv_team_expenses_add on public.livance_expenses;
create policy lv_team_expenses_add on public.livance_expenses for insert to authenticated with check((select public.lv_can('accounts','edit')));
drop policy if exists lv_team_invoices_view on public.livance_manual_invoices;
create policy lv_team_invoices_view on public.livance_manual_invoices for select to authenticated using((select public.lv_can('accounts')));
drop policy if exists lv_team_invoices_add on public.livance_manual_invoices;
create policy lv_team_invoices_add on public.livance_manual_invoices for insert to authenticated with check((select public.lv_can('accounts','edit')));
drop policy if exists lv_team_invoices_edit on public.livance_manual_invoices;
create policy lv_team_invoices_edit on public.livance_manual_invoices for update to authenticated using((select public.lv_can('accounts','edit'))) with check((select public.lv_can('accounts','edit')));
drop policy if exists lv_team_email_view on public.livance_email_logs;
create policy lv_team_email_view on public.livance_email_logs for select to authenticated using((select public.lv_can('email')));
drop policy if exists lv_team_tickets_view on public.tickets;
create policy lv_team_tickets_view on public.tickets for select to authenticated using((select public.lv_can('tickets')));
drop policy if exists lv_team_tickets_edit on public.tickets;
create policy lv_team_tickets_edit on public.tickets for update to authenticated using((select public.lv_can('tickets','edit'))) with check((select public.lv_can('tickets','edit')));
-- The server acts for staff in these tables, after checking their access itself.
grant select,insert,update on public.livance_enquiries,public.livance_booking_requests,public.livance_email_logs,public.livance_revenue_targets,public.livance_state,public.tickets to service_role;
grant select,insert on public.livance_suppressions,public.livance_unsubscribe_tokens to service_role;

notify pgrst,'reload schema';
commit;
select 'Livance is ready' as result,
 (select count(*) from public.livance_checkout_orders) as orders,(select count(*) from public.profiles where role='admin') as admins;
