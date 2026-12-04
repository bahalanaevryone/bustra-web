-- Aggregate operational observations only: no passenger identities or browser sessions.
create table private.terminal_hour_observations (
 terminal_id uuid not null references public.terminals(id),
 hour_start timestamptz not null,
 boardings integer not null check(boardings between 0 and 100000),
 verified_bus_arrivals integer not null check(verified_bus_arrivals>=0),
 recorded_by uuid not null references auth.users(id),
 recorded_at timestamptz not null default now(),
 revision integer not null default 1,
 primary key(terminal_id,hour_start),
 check(hour_start=date_trunc('hour',hour_start))
);
alter table private.terminal_hour_observations enable row level security;
revoke all on private.terminal_hour_observations from public,anon,authenticated;
create index terminal_verified_arrival_time on public.trips(destination_terminal_id,actual_arrival_at) where actual_arrival_at is not null;

-- A narrow RPC is necessary because private counts are not exposed through the Data API.
-- Current database roles, rather than client metadata, authorize every call.
create function public.record_terminal_hour(p_terminal uuid,p_hour timestamptz,p_boardings integer,p_confirm_real boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare arrivals integer;
begin
 if auth.uid() is null or coalesce(private.current_role(),'') not in('admin','employee') then raise exception 'Verified staff access required.' using errcode='42501';end if;
 if p_confirm_real is distinct from true then raise exception 'Confirm actual field counts and complete coverage of this hour. Simulations are not training data.';end if;
 if not exists(select 1 from public.terminals where id=p_terminal and status='active' and archived_at is null) then raise exception 'Choose an active registered terminal.';end if;
 if p_hour is null or p_hour<>date_trunc('hour',p_hour) or p_hour+interval '1 hour'>now() or p_hour<now()-interval '7 days' then raise exception 'Choose a completed whole hour within the last seven days.';end if;
 if p_boardings is null or p_boardings<0 or p_boardings>100000 then raise exception 'Enter the actual boarding count, including zero only when the entire hour was observed.';end if;
 select count(*) into arrivals from public.trips t join public.buses b on b.id=t.bus_id
 where t.destination_terminal_id=p_terminal and t.actual_arrival_at>=p_hour and t.actual_arrival_at<p_hour+interval '1 hour'
 and t.arrival_method is not null and not t.terminal_review_required and t.status in('arrived','completed')
 and b.plate_number !~* '^(DEMO|TEST)([[:space:]_-]|$)';
 insert into private.terminal_hour_observations(terminal_id,hour_start,boardings,verified_bus_arrivals,recorded_by)
 values(p_terminal,p_hour,p_boardings,arrivals,auth.uid())
 on conflict(terminal_id,hour_start) do update set boardings=excluded.boardings,verified_bus_arrivals=excluded.verified_bus_arrivals,recorded_by=auth.uid(),recorded_at=now(),revision=private.terminal_hour_observations.revision+1;
 return jsonb_build_object('status','recorded','boardings',p_boardings,'verified_bus_arrivals',arrivals);
end $$;

create function public.terminal_insight_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(private.current_role(),'') not in('admin','employee') then raise exception 'Verified staff access required.' using errcode='42501';end if;
 return jsonb_build_object('terminals',coalesce((select jsonb_agg(jsonb_build_object('terminal_id',t.id,'recorded_hours',(select count(*) from private.terminal_hour_observations h where h.terminal_id=t.id),'complete_days',(select count(*) from(select (h.hour_start at time zone 'Asia/Manila')::date d from private.terminal_hour_observations h where h.terminal_id=t.id group by 1 having count(*)=24)days),'latest_hour',(select max(h.hour_start) from private.terminal_hour_observations h where h.terminal_id=t.id))) from public.terminals t where t.status='active' and t.archived_at is null),'[]'::jsonb));
end $$;
revoke all on function public.record_terminal_hour(uuid,timestamptz,integer,boolean),public.terminal_insight_status() from public,anon,authenticated;
grant execute on function public.record_terminal_hour(uuid,timestamptz,integer,boolean),public.terminal_insight_status() to authenticated;
