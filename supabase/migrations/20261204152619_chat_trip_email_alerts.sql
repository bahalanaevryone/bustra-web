-- Opt-in trip notifications are separate from anonymous travel/training observations.
-- Only account IDs are stored: recipients come from the current verified Auth email.
create table private.trip_alert_delivery (
 id boolean primary key default true check(id),
 ready boolean not null default false,
 checked_at timestamptz,
 failure_code text
);
insert into private.trip_alert_delivery(id) values(true);
alter table private.trip_alert_delivery enable row level security;
revoke all on private.trip_alert_delivery from public,anon,authenticated;
create function public.trip_alert_delivery_status() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('ready',ready and checked_at>now()-interval '15 minutes') from private.trip_alert_delivery where id;
$$;
create function public.set_trip_alert_delivery(p_ready boolean,p_code text default null) returns void language sql security definer set search_path='' as $$
 update private.trip_alert_delivery set ready=coalesce(p_ready,false),checked_at=now(),failure_code=case when p_ready then null else left(p_code,60) end where id;
$$;
revoke all on function public.trip_alert_delivery_status(),public.set_trip_alert_delivery(boolean,text) from public,anon,authenticated;
grant execute on function public.trip_alert_delivery_status() to anon,authenticated;
grant execute on function public.set_trip_alert_delivery(boolean,text) to service_role;

create table private.trip_alert_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 trip_id uuid not null references public.trips(id) on delete cascade,
 enabled boolean not null default true,
 unsubscribe_token uuid not null default gen_random_uuid(),
 created_at timestamptz not null default now(),
 checked_at timestamptz not null default '-infinity',
 expires_at timestamptz not null,
 unique(user_id,trip_id)
);
create table private.trip_alert_outbox (
 id uuid primary key default gen_random_uuid(),
 subscription_id uuid not null references private.trip_alert_subscriptions(id) on delete cascade,
 kind text not null check(kind in('near','arrived','delayed','cancelled')),
 payload jsonb not null default '{}',
 created_at timestamptz not null default now(),
 state text not null default 'pending' check(state in('pending','sending','sent','failed','skipped')),
 attempts integer not null default 0,
 available_at timestamptz not null default now(),
 lease_id uuid,
 sent_at timestamptz,
 failure_code text,
 unique(subscription_id,kind)
);
alter table private.trip_alert_subscriptions enable row level security;
alter table private.trip_alert_outbox enable row level security;
revoke all on private.trip_alert_subscriptions,private.trip_alert_outbox from public,anon,authenticated;
create index trip_alert_active_trip on private.trip_alert_subscriptions(trip_id) where enabled;
create index trip_alert_due on private.trip_alert_outbox(available_at) where state in('pending','sending');

create function private.queue_trip_alert(p_trip uuid,p_kind text,p_payload jsonb default '{}') returns void
language sql security definer set search_path='' as $$
 insert into private.trip_alert_outbox(subscription_id,kind,payload)
 select s.id,p_kind,p_payload from private.trip_alert_subscriptions s
 where s.trip_id=p_trip and s.enabled and s.expires_at>now()
 on conflict(subscription_id,kind) do nothing;
$$;

create function public.set_trip_alert(p_trip uuid,p_enabled boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.trips; sid uuid;
begin
 if auth.uid() is null or private.current_role() is null then raise exception 'Sign in with a verified email to manage alerts.' using errcode='42501';end if;
 if p_enabled is null then raise exception 'Choose whether to enable alerts.';end if;
 -- Serialize a user's subscriptions so concurrent requests cannot bypass the limit.
 perform 1 from auth.users where id=auth.uid() for update;
 if not p_enabled then
  update private.trip_alert_subscriptions set enabled=false,unsubscribe_token=gen_random_uuid() where user_id=auth.uid() and trip_id=p_trip;
  return jsonb_build_object('enabled',false);
 end if;
 if not exists(select 1 from private.trip_alert_delivery where id and ready and checked_at>now()-interval '15 minutes') then raise exception 'Email updates are temporarily unavailable. SMTP delivery must pass its server check first.';end if;
 select * into t from public.trips where id=p_trip for share;
 if not found or t.archived_at is not null or t.terminal_review_required or t.destination_terminal_id is null or t.status not in('scheduled','active','delayed') then raise exception 'Choose a published upcoming or active trip with registered terminals.';end if;
 if (select count(*) from private.trip_alert_subscriptions where user_id=auth.uid() and enabled and expires_at>now() and trip_id<>p_trip)>=10 then raise exception 'You can follow up to 10 trips. Turn off another alert first.';end if;
 insert into private.trip_alert_subscriptions(user_id,trip_id,expires_at)
 values(auth.uid(),p_trip,greatest(now()+interval '1 day',t.scheduled_arrival_at+interval '2 days'))
 on conflict(user_id,trip_id) do update set enabled=true,expires_at=excluded.expires_at
 returning id into sid;
 if t.status='delayed' then perform private.queue_trip_alert(p_trip,'delayed',jsonb_build_object('reason','published_status'));end if;
 return jsonb_build_object('enabled',true,'id',sid);
end $$;

create function public.my_trip_alerts() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.current_role() is null then raise exception 'Verified account required.' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('trip_id',s.trip_id,'enabled',s.enabled and s.expires_at>now(),'expires_at',s.expires_at,'events',coalesce((select jsonb_agg(jsonb_build_object('kind',o.kind,'state',o.state,'sent_at',o.sent_at,'failure_code',o.failure_code)) from private.trip_alert_outbox o where o.subscription_id=s.id),'[]'::jsonb))) from private.trip_alert_subscriptions s where s.user_id=auth.uid()),'[]'::jsonb);
end $$;

create function private.trip_alert_status_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status in('delayed','cancelled') and new.status is distinct from old.status then
  perform private.queue_trip_alert(new.id,new.status,jsonb_build_object('reason','published_status'));
 end if;
 if new.actual_arrival_at is not null and new.arrival_method is not null and old.actual_arrival_at is null and new.status in('arrived','completed') then
  perform private.queue_trip_alert(new.id,'arrived',jsonb_build_object('actual_arrival_at',new.actual_arrival_at));
 end if;
 return new;
end $$;
create trigger trip_alert_status_changed after update of status,actual_arrival_at on public.trips for each row execute function private.trip_alert_status_changed();

-- These service-only RPCs are used by the scheduled worker. Browsers cannot enqueue mail.
create function public.trip_alert_candidates() returns jsonb language plpgsql security definer set search_path='' as $$
declare ids uuid[];
begin
 select array_agg(x.trip_id) into ids from (
 select t.id as trip_id from public.trips t where t.status='active' and not t.terminal_review_required and t.archived_at is null
 and exists(select 1 from private.trip_alert_subscriptions s where s.trip_id=t.id and s.enabled and s.expires_at>now()
 and (not exists(select 1 from private.trip_alert_outbox o where o.subscription_id=s.id and o.kind='near') or not exists(select 1 from private.trip_alert_outbox o where o.subscription_id=s.id and o.kind='delayed')))
 order by (select min(s.checked_at) from private.trip_alert_subscriptions s where s.trip_id=t.id and s.enabled),t.id limit 30
 ) x;
 update private.trip_alert_subscriptions set checked_at=now() where trip_id=any(ids);
 return coalesce((select jsonb_agg(jsonb_build_object('trip_id',id)) from unnest(ids) id),'[]'::jsonb);
end
$$;

create function public.queue_trip_estimate_alert(p_trip uuid,p_fix timestamptz,p_minutes double precision,p_source text) returns void
language plpgsql security definer set search_path='' as $$
declare t public.trips; payload jsonb;
begin
 if p_minutes is null or p_minutes<0 or p_minutes>1440 or p_source is null or p_source not in('routing','ai') then return;end if;
 select * into t from public.trips where id=p_trip and status='active' and not terminal_review_required and archived_at is null;
 if not found or not exists(select 1 from public.bus_location where trip_id=p_trip and updated_at=p_fix and updated_at>=now()-interval '90 seconds' and updated_at<=now()+interval '5 seconds' and accuracy_m between 0 and 25) then return;end if;
 payload:=jsonb_build_object('minutes',p_minutes,'source',p_source,'fix_at',p_fix,'expected_at',p_fix+p_minutes*interval '1 minute');
 if p_minutes<=10 then perform private.queue_trip_alert(p_trip,'near',payload);end if;
 if p_fix+p_minutes*interval '1 minute'>t.scheduled_arrival_at+interval '5 minutes' then perform private.queue_trip_alert(p_trip,'delayed',payload||'{"reason":"arrival_estimate"}'::jsonb);end if;
end $$;

create function public.claim_trip_alerts(p_limit integer default 10) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 -- Remove old personal subscriptions and their delivery records automatically.
 delete from private.trip_alert_subscriptions where expires_at<now()-interval '30 days';
 update private.trip_alert_outbox o set state='skipped',failure_code='expired_or_unsubscribed'
 from private.trip_alert_subscriptions s join auth.users u on u.id=s.user_id join public.trips t on t.id=s.trip_id
 where o.subscription_id=s.id and o.state in('pending','sending') and (
 not s.enabled or s.expires_at<=now() or u.email_confirmed_at is null or u.deleted_at is not null or u.banned_until>now() or u.email is null
 or o.created_at<now()-interval '24 hours' or o.attempts>=5
 or (o.kind='near' and (t.status<>'active' or o.created_at<now()-interval '5 minutes'))
 or (o.kind='delayed' and t.status in('arrived','completed','cancelled')));
 with due as (
 select o.id from private.trip_alert_outbox o where o.state in('pending','sending') and o.available_at<=now()
 order by o.created_at,o.id for update skip locked limit greatest(1,least(coalesce(p_limit,10),10))
 ), claimed as (
 update private.trip_alert_outbox o set state='sending',attempts=attempts+1,lease_id=gen_random_uuid(),available_at=now()+interval '5 minutes'
 from due where o.id=due.id returning o.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'lease_id',o.lease_id,'kind',o.kind,'payload',o.payload,'created_at',o.created_at,'subscription_id',s.id,'unsubscribe_token',s.unsubscribe_token,'email',u.email,'trip_id',t.id,'bus',b.plate_number,'terminal',d.name,'scheduled_arrival_at',t.scheduled_arrival_at)),'[]'::jsonb) into result
 from claimed o join private.trip_alert_subscriptions s on s.id=o.subscription_id join auth.users u on u.id=s.user_id join public.trips t on t.id=s.trip_id join public.buses b on b.id=t.bus_id join public.terminals d on d.id=t.destination_terminal_id;
 return result;
end $$;

create function public.finish_trip_alert(p_id uuid,p_lease uuid,p_success boolean,p_code text default null) returns void
language sql security definer set search_path='' as $$
 update private.trip_alert_outbox set state=case when p_success then 'sent' when attempts>=5 then 'failed' else 'pending' end,
 sent_at=case when p_success then now() else null end,
 failure_code=case when p_success then null else left(coalesce(p_code,'delivery_error'),60) end,
 available_at=now()+least(60,power(2,attempts)::integer)*interval '1 minute'
 where id=p_id and lease_id=p_lease and state='sending';
$$;
create function public.unsubscribe_trip_alert(p_id uuid,p_token uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update private.trip_alert_subscriptions set enabled=false,unsubscribe_token=gen_random_uuid() where id=p_id and unsubscribe_token=p_token;
 return found;
end $$;

revoke all on function private.queue_trip_alert(uuid,text,jsonb),private.trip_alert_status_changed() from public,anon,authenticated;
revoke all on function public.set_trip_alert(uuid,boolean),public.my_trip_alerts() from public,anon,authenticated;
grant execute on function public.set_trip_alert(uuid,boolean),public.my_trip_alerts() to authenticated;
revoke all on function public.trip_alert_candidates(),public.queue_trip_estimate_alert(uuid,timestamptz,double precision,text),public.claim_trip_alerts(integer),public.finish_trip_alert(uuid,uuid,boolean,text),public.unsubscribe_trip_alert(uuid,uuid) from public,anon,authenticated;
grant execute on function public.trip_alert_candidates(),public.queue_trip_estimate_alert(uuid,timestamptz,double precision,text),public.claim_trip_alerts(integer),public.finish_trip_alert(uuid,uuid,boolean,text),public.unsubscribe_trip_alert(uuid,uuid) to service_role;
