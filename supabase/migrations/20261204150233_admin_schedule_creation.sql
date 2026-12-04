begin;
-- Allow verified Admins to schedule services without widening Employee-only trip/GPS operations.
create function private.require_scheduler() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(private.current_role(),'') not in ('employee','admin') then
  raise exception 'Verified Employee or Admin access required.' using errcode='42501';
 end if;
end $$;
revoke all on function private.require_scheduler() from public,anon,authenticated;

-- Preserve the Employee-only operator boundary with an accurate error message.
create or replace function private.require_employee() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.active_employee(auth.uid()) then
  raise exception 'Employee access required for trip operations.' using errcode='42501';
 end if;
end $$;

create or replace function public.manage_trip(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare t public.trips;saved uuid;r uuid;next_status text;origin_id uuid;destination_id uuid;
begin
 perform private.require_scheduler();
 perform pg_advisory_xact_lock(hashtextextended('bustra-terminal-schedules',0));
 if p_id is not null then
  select * into t from public.trips where id=p_id for update;
  if not found then raise exception 'Schedule not found.';end if;
  if t.created_by<>auth.uid() and t.driver_id is distinct from auth.uid() then raise exception 'Only the creating or assigned staff member can update this schedule.' using errcode='42501';end if;
  if t.status in ('completed','cancelled') or t.archived_at is not null then raise exception 'Finished schedules remain in history and cannot be changed.';end if;
 end if;
 next_status:=coalesce(p_data->>'status',case when p_id is null then 'scheduled' else t.status end);
 if next_status not in('scheduled','active','arrived','completed','cancelled') then raise exception 'Choose a supported terminal-trip status.';end if;
 if p_id is null and next_status<>'scheduled' then raise exception 'Create a scheduled trip before starting it.';end if;
 if next_status='cancelled' and p_id is not null and t.status not in ('scheduled','delayed') then raise exception 'Only upcoming schedules can be cancelled. Active and arrived trips are protected.';end if;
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

create or replace function public.cancel_schedule(p_trip uuid) returns void language plpgsql security definer set search_path='' as $$
declare t public.trips;
begin
 perform private.require_scheduler();
 perform pg_advisory_xact_lock(hashtextextended('bustra-terminal-schedules',0));
 select * into t from public.trips where id=p_trip for update;
 if not found then raise exception 'Schedule not found.';end if;
 if t.created_by is distinct from auth.uid() and t.driver_id is distinct from auth.uid() then
  raise exception 'Only the creating or assigned staff member can cancel this schedule.' using errcode='42501';end if;
 if t.status not in ('scheduled','delayed') or t.archived_at is not null then
  raise exception 'Only upcoming schedules can be cancelled. Active and finished trips are protected.';end if;
 perform public.manage_trip(p_trip,jsonb_build_object('status','cancelled'));
end $$;

revoke all on function public.manage_trip(uuid,jsonb),public.cancel_schedule(uuid) from public,anon,authenticated;
grant execute on function public.manage_trip(uuid,jsonb),public.cancel_schedule(uuid) to authenticated;
commit;
