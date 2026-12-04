-- Terminal revision. No historical record is deleted and no terminal association is guessed.
-- Take a protected data/schema backup before applying to an existing project.
begin;

-- Retire pickup API dependencies before moving history out of the exposed schema.
drop trigger finish_requests on public.trips;
drop trigger eta_discard_ended on public.trips;
drop trigger eta_verify_arrivals on public.bus_location;
drop trigger eta_request_closed on public.pickup_requests;
do $$ declare f record; begin
 for f in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where
 (n.nspname='public' and p.proname in ('request_pickup','respond_pickup','cancel_pickup','check_pickup_location','eta_collection_targets','record_eta_sample','record_eta_rejection','eta_note_collection','eta_context','eta_diagnostic_context','eta_ai_status'))
 or (n.nspname='private' and p.proname in ('finish_requests','eta_request_closed','eta_verify_arrivals','eta_discard_ended','pickup_assessment','valid_pickup_coordinates','pickup_route_distance'))
 loop execute format('drop function %I.%I(%s)',f.nspname,f.proname,f.args); end loop;
end $$;
alter table public.pickup_requests set schema private;
alter table private.pickup_requests rename to legacy_pickup_requests;
alter table public.eta_training_samples set schema private;
alter table private.eta_training_samples rename to legacy_pickup_eta_samples;
revoke all on private.legacy_pickup_requests,private.legacy_pickup_eta_samples from public,anon,authenticated;
create table private.legacy_route_pickup_points as select id as route_id,legacy_pickup_points as payload from public.routes;
alter table private.legacy_route_pickup_points add primary key(route_id),add foreign key(route_id) references public.routes(id);
alter table private.legacy_route_pickup_points enable row level security;
revoke all on private.legacy_route_pickup_points from public,anon,authenticated;
alter table public.routes drop column legacy_pickup_points;
-- Postgres maintains the historical FK between these tables and the original trips.

create table public.terminals (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 160),
 address text not null check(length(trim(address)) between 1 and 500),
 latitude numeric(9,6) not null check(latitude between -90 and 90),
 longitude numeric(9,6) not null check(longitude between -180 and 180),
 status text not null default 'active' check(status in ('active','inactive')),
 archived_at timestamptz,
 created_at timestamptz not null default now()
);
create unique index terminals_name_location on public.terminals(lower(name),latitude,longitude);
alter table public.terminals enable row level security;
revoke all on public.terminals from public,anon,authenticated;
grant select on public.terminals to anon,authenticated;
create policy terminals_read on public.terminals for select to anon,authenticated using(true);

alter table public.buses add column name text check(length(trim(name)) between 1 and 160),
 add column home_terminal_id uuid references public.terminals(id),
 add column status text not null default 'active' check(status in ('active','inactive')),
 add column terminal_review_required boolean not null default true;
alter table public.buses alter column terminal_review_required set default false;
alter table public.buses add constraint buses_terminal_review check(terminal_review_required or (home_terminal_id is not null and name is not null));
create index buses_home_terminal on public.buses(home_terminal_id);
alter table public.routes add column origin_terminal_id uuid references public.terminals(id),
 add column destination_terminal_id uuid references public.terminals(id);
create unique index routes_terminal_pair on public.routes(origin_terminal_id,destination_terminal_id);
create index routes_destination_terminal on public.routes(destination_terminal_id);
alter table public.routes add constraint route_terminals_distinct check(origin_terminal_id is null or destination_terminal_id is null or origin_terminal_id<>destination_terminal_id);
alter table public.trips add column origin_terminal_id uuid references public.terminals(id),
 add column destination_terminal_id uuid references public.terminals(id),
 add column scheduled_arrival_at timestamptz,
 add column actual_arrival_at timestamptz,
 add column arrival_method text check(arrival_method in ('gps_dwell','employee_confirmed')),
 add column terminal_review_required boolean not null default true,
 add column terminal_dwell_at timestamptz,
 add column terminal_dwell_fixes integer not null default 0;
alter table public.trips alter column terminal_review_required set default false;
alter table public.trips drop constraint trips_status_check;
alter table public.trips add constraint trips_status_check check(status in ('scheduled','active','arrived','completed','cancelled','delayed'));
alter table public.trips add constraint trip_terminal_schedule check(terminal_review_required or
 (origin_terminal_id is not null and destination_terminal_id is not null and origin_terminal_id<>destination_terminal_id and scheduled_arrival_at is not null and scheduled_arrival_at>departure_at));
alter table public.trips add constraint trip_verified_arrival check((actual_arrival_at is null and arrival_method is null) or (actual_arrival_at is not null and arrival_method is not null and actual_arrival_at>=departure_at));
create index trips_terminal_arrival on public.trips(destination_terminal_id,scheduled_arrival_at);
create index trips_terminal_departure on public.trips(origin_terminal_id,departure_at);
drop index public.one_active_bus;
drop index public.one_active_driver;
create unique index one_active_bus on public.trips(bus_id) where status in ('active','arrived');
create unique index one_active_driver on public.trips(driver_id) where status in ('active','arrived');

create table private.operations_audit (
 id uuid primary key default gen_random_uuid(),event text not null,
 actor_id uuid,trip_id uuid references public.trips(id),profile_id uuid,
 details jsonb not null default '{}',created_at timestamptz not null default now()
);
alter table private.operations_audit enable row level security;
create index operations_audit_trip on private.operations_audit(trip_id);
revoke all on private.operations_audit from public,anon,authenticated;

create function private.active_employee(p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=p_user and p.role='employee'
 and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null) and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()));
$$;
create function private.require_employee() returns void language plpgsql stable security definer set search_path='' as $$
begin if auth.uid() is null or not private.active_employee(auth.uid()) then raise exception 'Employee access required. Admin schedules are read only.' using errcode='42501';end if;end;
$$;
create function private.require_admin() returns void language plpgsql stable security definer set search_path='' as $$
begin if auth.uid() is null or not private.active_admin(auth.uid()) then raise exception 'Active administrator access required.' using errcode='42501';end if;end;
$$;

create or replace function private.protect_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.id<>old.id then raise exception 'Profile identifiers cannot be changed.';end if;
 if old.role='admin' and (tg_op='DELETE' or new.role<>'admin') and not exists(select 1 from public.profiles p where p.id<>old.id and p.role='admin' and private.active_admin(p.id)) then
  raise exception 'The last active administrator cannot be removed or demoted. Assign another active administrator first.';
 end if;
 if tg_op='UPDATE' and old.role='employee' and new.role<>'employee' and exists(select 1 from public.trips where driver_id=old.id and status in('scheduled','active','arrived','delayed')) then
  raise exception 'Reassign unfinished trips before changing this employee role.';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;

-- Keep role promotion in one transaction, preserving auth identity/email/password.
drop function public.set_employee_role(uuid,text);
revoke all on function private.admin_update_user(uuid,text,text,text,boolean,text) from public,anon,authenticated;
drop function public.admin_update_user(uuid,text,text,text,boolean,text);
create function public.admin_update_user(p_user uuid,p_first_name text,p_last_name text,p_role text,p_confirm_admin boolean default false,p_expected_role text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.require_admin();
 perform private.admin_update_user(p_user,p_first_name,p_last_name,p_role,p_confirm_admin,p_expected_role);
end $$;

create function private.validate_terminal_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if row(new.latitude,new.longitude,new.status,new.archived_at) is distinct from row(old.latitude,old.longitude,old.status,old.archived_at)
 and exists(select 1 from public.trips where status in ('active','arrived') and (origin_terminal_id=old.id or destination_terminal_id=old.id)) then
  raise exception 'Finish active terminal trips before changing coordinates or availability.';
 end if;
 return new;
end $$;
create trigger validate_terminal_change before update on public.terminals for each row execute function private.validate_terminal_change();

-- Serialize schedule mutations; simple, low-volume capstone workload. The lock also covers resource changes.
create or replace function private.validate_trip() returns trigger language plpgsql security definer set search_path='' as $$
declare b public.buses; r public.routes;
begin
 perform pg_advisory_xact_lock(hashtextextended('bustra-terminal-schedules',0));
 select * into b from public.buses where id=new.bus_id for update;
 if not found or new.onboard_count>b.capacity then raise exception 'Passenger count exceeds bus capacity.';end if;
 if new.driver_id is not null and not private.active_employee(new.driver_id) then raise exception 'Assigned driver must be an active employee.';end if;
 if new.status='active' and (new.driver_id is null or not private.active_employee(new.driver_id)) then raise exception 'An active trip needs an assigned, authorized Employee.';end if;
 if new.terminal_review_required then
  if new.status='active' and (tg_op='INSERT' or old.status<>'active') then raise exception 'Review the legacy terminal assignments before starting this trip.';end if;
  if tg_op='INSERT' or not old.terminal_review_required then raise exception 'Registered terminals and scheduled arrival are required.';end if;
  return new; -- Historical records stay intact; the RPC only allows review or ending/cancellation.
 end if;
 if not isfinite(new.departure_at) or not isfinite(new.scheduled_arrival_at) then raise exception 'Use finite schedule timestamps.';end if;
 select * into r from public.routes where id=new.route_id;
 if row(r.origin_terminal_id,r.destination_terminal_id) is distinct from row(new.origin_terminal_id,new.destination_terminal_id) then raise exception 'The route must match the registered trip terminals.';end if;
 if (tg_op='INSERT' or (new.status='active' and old.status<>'active') or row(new.bus_id,new.origin_terminal_id,new.destination_terminal_id,new.departure_at,new.scheduled_arrival_at,new.driver_id) is distinct from row(old.bus_id,old.origin_terminal_id,old.destination_terminal_id,old.departure_at,old.scheduled_arrival_at,old.driver_id)) then
  if b.status<>'active' or b.home_terminal_id is null or b.terminal_review_required then raise exception 'Choose an active bus with a reviewed home terminal.';end if;
  if (select count(*) from public.terminals where id in (new.origin_terminal_id,new.destination_terminal_id) and status='active' and archived_at is null)<>2 then raise exception 'Choose two different active registered terminals.';end if;
 end if;
 if new.status not in ('completed','cancelled') then
  if exists(select 1 from public.trips t where t.id<>new.id and t.status not in ('completed','cancelled') and
   (t.bus_id=new.bus_id or (new.driver_id is not null and t.driver_id=new.driver_id)) and
   (t.terminal_review_required or tstzrange(t.departure_at,t.scheduled_arrival_at,'[)')&&tstzrange(new.departure_at,new.scheduled_arrival_at,'[)')
    or (new.status in ('active','arrived') and t.status in ('active','arrived')))) then
   raise exception 'The bus or driver has an overlapping trip, or an unfinished legacy schedule needs review.';
  end if;
 end if;
 return new;
end $$;
drop trigger validate_trip on public.trips;
create trigger validate_trip before insert or update of bus_id,route_id,driver_id,onboard_count,status,departure_at,scheduled_arrival_at,origin_terminal_id,destination_terminal_id,terminal_review_required on public.trips for each row execute function private.validate_trip();

create function private.terminal_route(p_origin uuid,p_destination uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare a public.terminals;b public.terminals;saved uuid;
begin
 select * into a from public.terminals where id=p_origin and status='active' and archived_at is null for share;
 if not found then raise exception 'Select an active origin terminal.';end if;
 select * into b from public.terminals where id=p_destination and status='active' and archived_at is null for share;
 if not found or p_origin=p_destination then raise exception 'Select a different active destination terminal.';end if;
 select id into saved from public.routes where origin_terminal_id=p_origin and destination_terminal_id=p_destination;
 if saved is null then
  insert into public.routes(route_name,origin,destination,origin_lat,origin_lng,destination_lat,destination_lng,origin_latitude,origin_longitude,destination_latitude,destination_longitude,origin_terminal_id,destination_terminal_id,is_approved)
  values(a.name||' → '||b.name,a.name,b.name,a.latitude,a.longitude,b.latitude,b.longitude,a.latitude,a.longitude,b.latitude,b.longitude,a.id,b.id,false) returning id into saved;
 end if;
 return saved;
end $$;

create or replace function public.manage_trip(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare t public.trips;saved uuid;r uuid;next_status text;origin_id uuid;destination_id uuid;
begin
 perform private.require_employee();
 perform pg_advisory_xact_lock(hashtextextended('bustra-terminal-schedules',0));
 if p_id is not null then
  select * into t from public.trips where id=p_id for update;
  if not found then raise exception 'Schedule not found.';end if;
  if t.created_by<>auth.uid() and t.driver_id is distinct from auth.uid() then raise exception 'Only the creating or assigned employee can update this schedule.' using errcode='42501';end if;
  if t.status in ('completed','cancelled') or t.archived_at is not null then raise exception 'Finished schedules remain in history and cannot be changed.';end if;
 end if;
 next_status:=coalesce(p_data->>'status',case when p_id is null then 'scheduled' else t.status end);
 if next_status not in('scheduled','active','arrived','completed','cancelled') then raise exception 'Choose a supported terminal-trip status.';end if;
 if p_id is null and next_status<>'scheduled' then raise exception 'Create a scheduled trip before starting it.';end if;
 if next_status='arrived' then raise exception 'Use verified terminal arrival confirmation.';end if;
 if next_status='completed' and t.status<>'arrived' then raise exception 'Verify terminal arrival before completing a trip.';end if;
 if next_status='active' and (not private.active_employee(auth.uid()) or coalesce(nullif(p_data->>'driver_id','')::uuid,t.driver_id) is distinct from auth.uid()) then raise exception 'Only the assigned authorized Employee can start this trip.' using errcode='42501';end if;
 if p_id is not null and t.status in ('active','arrived') and t.driver_id is distinct from auth.uid() then raise exception 'Only the assigned driver can update active trip operations.' using errcode='42501';end if;
 if t.status='arrived' and next_status not in ('completed','cancelled') then raise exception 'Complete the arrived trip.';end if;
 if t.status='active' and next_status not in ('active','cancelled') then raise exception 'Verify arrival or cancel this active trip.';end if;
 if p_id is not null and p_data - 'status'='{}'::jsonb then
  update public.trips set status=next_status where id=p_id returning id into saved;return saved;
 end if;
 origin_id:=(p_data->>'origin_terminal_id')::uuid;destination_id:=(p_data->>'destination_terminal_id')::uuid;
 if t.status in ('active','arrived') and not t.terminal_review_required and
  row((p_data->>'bus_id')::uuid,origin_id,destination_id,nullif(p_data->>'driver_id','')::uuid,(p_data->>'departure_at')::timestamptz,(p_data->>'scheduled_arrival_at')::timestamptz)
  is distinct from row(t.bus_id,t.origin_terminal_id,t.destination_terminal_id,t.driver_id,t.departure_at,t.scheduled_arrival_at) then raise exception 'Active trip assignments and times are locked.';end if;
 r:=private.terminal_route(origin_id,destination_id);
 if p_id is null then
  insert into public.trips(bus_id,route_id,origin_terminal_id,destination_terminal_id,departure_at,scheduled_arrival_at,driver_id,created_by,status,terminal_review_required)
  values((p_data->>'bus_id')::uuid,r,origin_id,destination_id,(p_data->>'departure_at')::timestamptz,(p_data->>'scheduled_arrival_at')::timestamptz,nullif(p_data->>'driver_id','')::uuid,auth.uid(),next_status,false) returning id into saved;
 else
  update public.trips set bus_id=(p_data->>'bus_id')::uuid,route_id=r,origin_terminal_id=origin_id,destination_terminal_id=destination_id,
   departure_at=(p_data->>'departure_at')::timestamptz,scheduled_arrival_at=(p_data->>'scheduled_arrival_at')::timestamptz,driver_id=nullif(p_data->>'driver_id','')::uuid,status=next_status,terminal_review_required=false where id=p_id returning id into saved;
 end if;
 return saved;
end $$;
-- Obsolete private schedule writers are no longer callable by browser roles.
drop function private.manage_trip(uuid,jsonb);
drop function private.manage_trip_registered(uuid,jsonb);
drop function private.place_coordinates(text);

create or replace function public.admin_save(p_entity text,p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;home uuid;
begin
 perform private.require_admin();
 if p_entity='terminals' then
  if p_id is null then
   insert into public.terminals(name,address,latitude,longitude,status) values(trim(p_data->>'name'),trim(p_data->>'address'),(p_data->>'latitude')::numeric,(p_data->>'longitude')::numeric,coalesce(p_data->>'status','active')) returning id into saved;
  else
   update public.terminals set name=trim(p_data->>'name'),address=trim(p_data->>'address'),latitude=(p_data->>'latitude')::numeric,longitude=(p_data->>'longitude')::numeric,status=p_data->>'status',archived_at=case when p_data->>'status'='active' then null else archived_at end where id=p_id returning id into saved;
   update public.routes r set origin=a.name,destination=b.name,origin_lat=a.latitude,origin_lng=a.longitude,destination_lat=b.latitude,destination_lng=b.longitude,
    origin_latitude=a.latitude,origin_longitude=a.longitude,destination_latitude=b.latitude,destination_longitude=b.longitude
    from public.terminals a,public.terminals b where a.id=r.origin_terminal_id and b.id=r.destination_terminal_id and p_id in(a.id,b.id);
  end if;
 elsif p_entity='buses' then
  home:=(p_data->>'home_terminal_id')::uuid;
  if not exists(select 1 from public.terminals where id=home and status='active' and archived_at is null) then raise exception 'Select an active registered home terminal.';end if;
  if p_id is null then insert into public.buses(plate_number,name,capacity,home_terminal_id,status,terminal_review_required) values(upper(trim(p_data->>'plate_number')),trim(p_data->>'name'),(p_data->>'capacity')::integer,home,coalesce(p_data->>'status','active'),false) returning id into saved;
  else
   if p_data->>'status'='inactive' and exists(select 1 from public.trips where bus_id=p_id and status in('active','arrived')) then raise exception 'Complete the active bus trip before making it inactive.';end if;
   update public.buses set plate_number=upper(trim(p_data->>'plate_number')),name=trim(p_data->>'name'),capacity=(p_data->>'capacity')::integer,home_terminal_id=home,status=p_data->>'status',terminal_review_required=false where id=p_id returning id into saved;
  end if;
 elsif p_entity='routes' and p_id is not null then
  if exists(select 1 from public.trips where route_id=p_id and status='active') then raise exception 'Finish active trips before changing the reviewed road path.';end if;
  update public.routes set is_approved=coalesce((p_data->>'is_approved')::boolean,false),road_path=nullif(p_data->'road_path','null'::jsonb) where id=p_id returning id into saved;
 else raise exception 'Admins manage terminals, buses and accounts. Schedules belong to Employees.' using errcode='42501';
 end if;
 if saved is null then raise exception 'Registry record not found.';end if;return saved;
end $$;
drop function private.admin_save(text,uuid,jsonb);
create or replace function public.admin_delete(p_entity text,p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.require_admin();
 if p_entity='terminals' then delete from public.terminals where id=p_id;
 elsif p_entity='buses' then delete from public.buses where id=p_id;
 else raise exception 'Schedules and route history are preserved; Admin schedule monitoring is read only.' using errcode='42501';end if;
end $$;
create function public.archive_terminal(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin perform private.require_admin();update public.terminals set status='inactive',archived_at=now() where id=p_id;if not found then raise exception 'Terminal not found.';end if;end $$;
-- Existing archive operation is monitoring-only and preserves finished history; no operational schedule writes.
drop function public.archive_trip(uuid,boolean);
drop function private.archive_trip(uuid,boolean);

-- Explicit registry review never creates invented terminals or assigns them automatically.
create function public.review_legacy_route(p_route uuid,p_origin uuid,p_destination uuid) returns void language plpgsql security definer set search_path='' as $$
declare a public.terminals;b public.terminals;
begin
 perform private.require_admin();
 if p_origin=p_destination then raise exception 'Origin and destination must differ.';end if;
 select * into a from public.terminals where id=p_origin and status='active' and archived_at is null;
 select * into b from public.terminals where id=p_destination and status='active' and archived_at is null;
 if a.id is null or b.id is null then raise exception 'Select registered active terminals.';end if;
 if exists(select 1 from public.routes where origin_terminal_id=p_origin and destination_terminal_id=p_destination and id<>p_route) then raise exception 'A route for this terminal pair already exists. Employees can select the registered pair when reviewing legacy schedules.';end if;
 update public.routes set origin_terminal_id=a.id,destination_terminal_id=b.id,origin=a.name,destination=b.name,
 origin_lat=a.latitude,origin_lng=a.longitude,destination_lat=b.latitude,destination_lng=b.longitude,
 origin_latitude=a.latitude,origin_longitude=a.longitude,destination_latitude=b.latitude,destination_longitude=b.longitude,is_approved=false,road_path=null where id=p_route and origin_terminal_id is null;
 if not found then raise exception 'Select an unmapped legacy route.';end if;
end $$;

create table public.eta_training_samples (
 id uuid primary key default gen_random_uuid(),trip_id uuid not null references public.trips(id),
 bus_id uuid not null references public.buses(id),origin_terminal_id uuid not null references public.terminals(id),destination_terminal_id uuid not null references public.terminals(id),
 observed_at timestamptz not null,remaining_road_distance_m numeric check(remaining_road_distance_m>0 and remaining_road_distance_m<=2000000),
 routing_minutes numeric check(routing_minutes>0 and routing_minutes<=720),speed_kmh numeric check(speed_kmh between 0 and 200),
 actual_arrival_at timestamptz,actual_remaining_minutes numeric,
 sample_state text not null check(sample_state in('pending','verified','rejected')),rejection_reason text,attempted_at timestamptz not null default now(),
 unique(trip_id,observed_at),
 check((sample_state='rejected' and rejection_reason is not null) or (remaining_road_distance_m is not null and routing_minutes is not null)),
 check((sample_state<>'verified' and actual_arrival_at is null and actual_remaining_minutes is null) or
 (sample_state='verified' and actual_arrival_at>observed_at and actual_remaining_minutes>0 and actual_remaining_minutes<=720 and abs(actual_remaining_minutes-extract(epoch from(actual_arrival_at-observed_at))/60)<0.00001))
);
create index terminal_eta_pending on public.eta_training_samples(trip_id,observed_at) where sample_state='pending';
create index terminal_eta_bus on public.eta_training_samples(bus_id);
create index terminal_eta_origin on public.eta_training_samples(origin_terminal_id);
create index terminal_eta_destination on public.eta_training_samples(destination_terminal_id);
alter table public.eta_training_samples enable row level security;
revoke all on public.eta_training_samples from public,anon,authenticated;
grant select on public.eta_training_samples to authenticated;
create policy terminal_samples_admin on public.eta_training_samples for select to authenticated using((select private.current_role())='admin');
grant all on public.eta_training_samples to service_role;
create policy terminal_samples_service on public.eta_training_samples for all to service_role using(true) with check(true);

create function public.record_terminal_observation(p_trip uuid,p_observed timestamptz,p_distance numeric,p_minutes numeric,p_reason text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.trips;l public.bus_location;reason text:=p_reason;
begin
 select * into t from public.trips where id=p_trip for update;
 select * into l from public.bus_location where trip_id=p_trip;
 if t.id is null or t.status<>'active' or t.terminal_review_required then return jsonb_build_object('status','skipped','reason','terminal_review_required');end if;
 if exists(select 1 from public.buses where id=t.bus_id and plate_number~*'^(DEMO|TEST)([[:space:]_-]|$)') then return jsonb_build_object('status','skipped','reason','demo_trip');end if;
 if l.trip_id is null then return jsonb_build_object('status','skipped','reason','gps_missing');end if;
 if l.updated_at is distinct from p_observed then return jsonb_build_object('status','skipped','reason','location_changed');end if;
 if p_observed<now()-interval '90 seconds' or p_observed>now()+interval '10 seconds' then reason:='gps_stale';
 elsif l.accuracy_m is null or l.accuracy_m>25 then reason:='gps_inaccurate';
 elsif reason is null and (p_distance is null or p_minutes is null or p_distance<=100 or p_distance>2000000 or p_minutes<=0 or p_minutes>720) then reason:='features_invalid';end if;
 if exists(select 1 from public.eta_training_samples where trip_id=p_trip and observed_at>=p_observed-interval '60 seconds') then return jsonb_build_object('status','throttled','reason','sample_interval');end if;
 insert into public.eta_training_samples(trip_id,bus_id,origin_terminal_id,destination_terminal_id,observed_at,remaining_road_distance_m,routing_minutes,speed_kmh,sample_state,rejection_reason)
 values(t.id,t.bus_id,t.origin_terminal_id,t.destination_terminal_id,p_observed,case when reason is null then p_distance end,case when reason is null then p_minutes end,l.speed_kmh,case when reason is null then 'pending' else 'rejected' end,left(reason,100));
 update public.bus_location set eta_collection_status=jsonb_build_object('checked_at',now(),'status',coalesce(reason,'recorded'),'recorded',case when reason is null then 1 else 0 end) where trip_id=p_trip;
 return jsonb_build_object('status',case when reason is null then 'recorded' else 'rejected' end,'reason',reason);
end $$;

create function private.finish_terminal_samples() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.actual_arrival_at is not null and old.actual_arrival_at is null then
  update public.eta_training_samples set sample_state=case when new.actual_arrival_at>observed_at and new.actual_arrival_at<=observed_at+interval '12 hours' then 'verified' else 'rejected' end,
   rejection_reason=case when new.actual_arrival_at>observed_at and new.actual_arrival_at<=observed_at+interval '12 hours' then null else 'invalid_arrival_interval' end,
   actual_arrival_at=case when new.actual_arrival_at>observed_at and new.actual_arrival_at<=observed_at+interval '12 hours' then new.actual_arrival_at end,
   actual_remaining_minutes=case when new.actual_arrival_at>observed_at and new.actual_arrival_at<=observed_at+interval '12 hours' then extract(epoch from(new.actual_arrival_at-observed_at))/60 end
   where trip_id=new.id and sample_state='pending';
 elsif new.status in('completed','cancelled') and old.status is distinct from new.status then
  update public.eta_training_samples set sample_state='rejected',rejection_reason='trip_ended_without_verified_arrival' where trip_id=new.id and sample_state='pending';
 end if;return new;
end $$;
create trigger finish_terminal_samples after update of status,actual_arrival_at on public.trips for each row execute function private.finish_terminal_samples();

create function private.verify_terminal_gps() returns trigger language plpgsql security definer set search_path='' as $$
declare t public.trips;d public.terminals;near_terminal boolean;continuous boolean;candidate timestamptz;fixes integer;
begin
 select * into t from public.trips where id=new.trip_id and status='active' for update;
 if not found or t.terminal_review_required then return new;end if;
 select * into d from public.terminals where id=t.destination_terminal_id;
 continuous:=tg_op='UPDATE' and new.updated_at-old.updated_at between interval '2 seconds' and interval '90 seconds'
  and old.accuracy_m<=100 and new.accuracy_m<=100 and private.eta_metres(old.latitude,old.longitude,new.latitude,new.longitude)/greatest(1,extract(epoch from(new.updated_at-old.updated_at)))<=55.56;
 if tg_op='UPDATE' and not coalesce(continuous,false) then
  update public.eta_training_samples set sample_state='rejected',rejection_reason='gps_gap_or_jump' where trip_id=t.id and sample_state='pending';
 end if;
 near_terminal:=new.accuracy_m<=25 and new.updated_at between now()-interval '90 seconds' and now()+interval '10 seconds'
  and private.eta_metres(new.latitude,new.longitude,d.latitude,d.longitude)<=50 and (new.speed_kmh is null or new.speed_kmh<=2);
 candidate:=case when near_terminal then case when continuous and old.accuracy_m<=25 and private.eta_metres(old.latitude,old.longitude,d.latitude,d.longitude)<=50 then coalesce(t.terminal_dwell_at,new.updated_at) else new.updated_at end end;
 fixes:=case when candidate is null then 0 when candidate=t.terminal_dwell_at then t.terminal_dwell_fixes+1 else 1 end;
 update public.trips set terminal_dwell_at=candidate,terminal_dwell_fixes=fixes where id=t.id;
 if candidate is not null and fixes>=2 and new.updated_at>=candidate+interval '30 seconds' and candidate>=t.departure_at and new.speed_kmh is not null and new.speed_kmh<=2 then
  update public.trips set status='arrived',actual_arrival_at=candidate,arrival_method='gps_dwell' where id=t.id;
  insert into private.operations_audit(event,trip_id,details) values('terminal_arrival_gps',t.id,jsonb_build_object('accuracy_m',new.accuracy_m,'dwell_seconds',extract(epoch from(new.updated_at-candidate)),'fixes',fixes));
 end if;return new;
end $$;
create trigger verify_terminal_gps after insert or update of latitude,longitude,updated_at,accuracy_m,speed_kmh on public.bus_location for each row execute function private.verify_terminal_gps();

create function public.confirm_terminal_arrival(p_trip uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare t public.trips;l public.bus_location;d public.terminals;
begin
 perform private.require_employee();
 select * into t from public.trips where id=p_trip for update;
 if t.driver_id is distinct from auth.uid() or not private.active_employee(auth.uid()) or t.status<>'active' or t.terminal_review_required then raise exception 'Only the assigned authorized Employee can confirm an active terminal arrival.' using errcode='42501';end if;
 select * into l from public.bus_location where trip_id=p_trip;
 select * into d from public.terminals where id=t.destination_terminal_id;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Explain the terminal arrival confirmation (5–500 characters).';end if;
 if l.trip_id is null or l.updated_at<now()-interval '90 seconds' or l.accuracy_m is null or l.accuracy_m>25 or private.eta_metres(l.latitude,l.longitude,d.latitude,d.longitude)>50
 or t.terminal_dwell_at is null or t.terminal_dwell_fixes<2 or l.updated_at<t.terminal_dwell_at+interval '30 seconds' or t.terminal_dwell_at<t.departure_at or l.speed_kmh>2 then raise exception 'Arrival needs fresh accurate GPS within 50 m and consecutive terminal fixes spanning at least 30 seconds. Continue location sharing.';end if;
 update public.trips set status='arrived',actual_arrival_at=t.terminal_dwell_at,arrival_method='employee_confirmed' where id=p_trip;
 insert into private.operations_audit(event,actor_id,trip_id,details) values('terminal_arrival_confirmed',auth.uid(),p_trip,jsonb_build_object('reason',trim(p_reason),'gps_updated_at',l.updated_at,'accuracy_m',l.accuracy_m,'fixes',t.terminal_dwell_fixes));
end $$;

create or replace function public.publish_location(p_trip uuid,p_lat numeric,p_lng numeric,p_speed numeric default null,p_accuracy numeric default null) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.active_employee(auth.uid()) or not exists(select 1 from public.trips where id=p_trip and driver_id=auth.uid() and status='active' and not terminal_review_required) then raise exception 'Location sharing requires the assigned authorized Employee and a reviewed active terminal trip.' using errcode='42501';end if;
 if p_accuracy is null or p_accuracy>100 then raise exception 'Wait for GPS accuracy within 100 m.';end if;
 insert into public.bus_location(trip_id,latitude,longitude,speed_kmh,accuracy_m,updated_at) values(p_trip,p_lat,p_lng,p_speed,p_accuracy,now())
 on conflict(trip_id) do update set latitude=excluded.latitude,longitude=excluded.longitude,speed_kmh=excluded.speed_kmh,accuracy_m=excluded.accuracy_m,updated_at=now();
end $$;
create or replace function public.adjust_passengers(p_trip uuid,p_delta integer) returns integer language plpgsql security definer set search_path='' as $$
declare result integer;
begin
 if not private.active_employee(auth.uid()) or p_delta not in(-1,1) or p_delta is null then raise exception 'Assigned authorized operator and a count change of one are required.' using errcode='42501';end if;
 update public.trips set onboard_count=onboard_count+p_delta where id=p_trip and driver_id=auth.uid() and status='active' returning onboard_count into result;
 if not found then raise exception 'Select your active assigned trip.';end if;return result;
end $$;

create function public.terminal_eta_context(p_trip uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('trip_id',t.id,'trip_status',t.status,'scheduled_arrival_at',t.scheduled_arrival_at,'actual_arrival_at',t.actual_arrival_at,'terminal_review_required',t.terminal_review_required,
 'bus',jsonb_build_object('id',b.id,'plate_number',b.plate_number),'destination',case when d.id is null then null else jsonb_build_object('id',d.id,'name',d.name,'latitude',d.latitude,'longitude',d.longitude) end,
 'route',jsonb_build_object('id',r.id,'is_approved',r.is_approved,'road_path',r.road_path,'origin_lat',o.latitude,'origin_lng',o.longitude,'destination_lat',d.latitude,'destination_lng',d.longitude),
 'location',(select jsonb_build_object('trip_id',l.trip_id,'latitude',l.latitude,'longitude',l.longitude,'accuracy_m',l.accuracy_m,'speed_kmh',l.speed_kmh,'course_degrees',l.course_degrees,'updated_at',l.updated_at) from public.bus_location l where l.trip_id=t.id))
 from public.trips t join public.buses b on b.id=t.bus_id join public.routes r on r.id=t.route_id left join public.terminals o on o.id=t.origin_terminal_id left join public.terminals d on d.id=t.destination_terminal_id
 where t.id=p_trip and t.status in('active','arrived') and t.archived_at is null;
$$;
create function public.terminal_collection_authorized(p_trip uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if not private.active_employee(auth.uid()) or not exists(select 1 from public.trips where id=p_trip and driver_id=auth.uid() and status='active' and not terminal_review_required) then raise exception 'Assigned authorized Employee access required.' using errcode='42501';end if;return true;
end $$;
create function public.eta_ai_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_admin();
 return jsonb_build_object('prediction_target','destination_terminal','total_observations',(select count(*) from public.eta_training_samples where remaining_road_distance_m is not null),
 'verified_arrivals',(select count(*) from public.eta_training_samples where sample_state='verified'),'completed_trips',(select count(distinct s.trip_id) from public.eta_training_samples s join public.trips t on t.id=s.trip_id where s.sample_state='verified' and t.status='completed'),
 'incomplete_observations',(select count(*) from public.eta_training_samples where sample_state='pending'),'rejected_checks',(select count(*) from public.eta_training_samples where sample_state='rejected'),
 'rejection_reasons',coalesce((select jsonb_object_agg(reason,n) from(select rejection_reason reason,count(*) n from public.eta_training_samples where sample_state='rejected' group by rejection_reason)x),'{}'::jsonb),
 'legacy_buses',(select count(*) from public.buses where terminal_review_required),'legacy_trips',(select count(*) from public.trips where terminal_review_required),
 'active_trips',coalesce((select jsonb_agg(jsonb_build_object('trip_id',t.id,'bus',b.plate_number,'demo_data',b.plate_number~*'^(DEMO|TEST)([[:space:]_-]|$)','terminal_review_required',t.terminal_review_required,'operator_authorized',coalesce(private.active_employee(t.driver_id),false),'gps_updated_at',l.updated_at,'gps_accuracy_m',l.accuracy_m,'collection',l.eta_collection_status)) from public.trips t join public.buses b on b.id=t.bus_id left join public.profiles p on p.id=t.driver_id left join public.bus_location l on l.trip_id=t.id where t.status='active'),'[]'::jsonb));
end $$;
create or replace function public.public_feed() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('terminals',coalesce((select jsonb_agg(to_jsonb(d) order by d.name) from public.terminals d),'[]'::jsonb),
 'buses',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'plate_number',b.plate_number,'name',b.name,'capacity',b.capacity,'home_terminal_id',b.home_terminal_id,'status',b.status,'terminal_review_required',b.terminal_review_required)) from public.buses b),'[]'::jsonb),
 'routes',coalesce((select jsonb_agg(to_jsonb(r)) from public.routes r),'[]'::jsonb),
 'trips',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'bus_id',t.bus_id,'route_id',t.route_id,'origin_terminal_id',t.origin_terminal_id,'destination_terminal_id',t.destination_terminal_id,'departure_at',t.departure_at,'scheduled_arrival_at',t.scheduled_arrival_at,'actual_arrival_at',t.actual_arrival_at,'onboard_count',t.onboard_count,'status',t.status,'terminal_review_required',t.terminal_review_required) order by t.departure_at) from public.trips t where t.archived_at is null and t.status in('scheduled','active','arrived','delayed') and (t.status in('active','arrived') or t.departure_at between now()-interval '1 day' and now()+interval '30 days')),'[]'::jsonb),
 'locations',coalesce((select jsonb_agg(jsonb_build_object('trip_id',l.trip_id,'latitude',l.latitude,'longitude',l.longitude,'updated_at',l.updated_at,'speed_kmh',l.speed_kmh,'accuracy_m',l.accuracy_m,'course_degrees',l.course_degrees)) from public.bus_location l join public.trips t on t.id=l.trip_id where t.status='active'),'[]'::jsonb));
$$;

-- No browser writes to registry/schedule/GPS/sample tables. Mutation RPCs enforce roles using database profiles.
revoke all on function public.admin_update_user(uuid,text,text,text,boolean,text),public.archive_terminal(uuid),public.review_legacy_route(uuid,uuid,uuid),public.confirm_terminal_arrival(uuid,text),public.terminal_collection_authorized(uuid),public.eta_ai_status() from public,anon,authenticated;
grant execute on function public.admin_update_user(uuid,text,text,text,boolean,text),public.archive_terminal(uuid),public.review_legacy_route(uuid,uuid,uuid),public.confirm_terminal_arrival(uuid,text),public.terminal_collection_authorized(uuid),public.eta_ai_status() to authenticated;
revoke all on function public.record_terminal_observation(uuid,timestamptz,numeric,numeric,text) from public,anon,authenticated;
grant execute on function public.record_terminal_observation(uuid,timestamptz,numeric,numeric,text) to service_role;
revoke all on function public.terminal_eta_context(uuid) from public;
grant execute on function public.terminal_eta_context(uuid) to anon,authenticated;
do $$ declare f record;begin
 for f in select p.oid::regprocedure fn from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname in('active_employee','require_employee','require_admin','validate_terminal_change','terminal_route','finish_terminal_samples','verify_terminal_gps') loop execute format('revoke all on function %s from public,anon,authenticated',f.fn);end loop;
end $$;
-- Private routines execute only inside guarded SECURITY DEFINER RPCs. Existing role management uses its guarded private implementation.
notify pgrst,'reload schema';
commit;
