-- pg_net queue ACLs are platform-owned on hosted Supabase. Never queue a reusable
-- worker credential; scheduled requests are signed, short-lived and single-use.
create table private.trip_alert_worker_nonces (
 nonce uuid primary key,
 accepted_at timestamptz not null default now()
);
alter table private.trip_alert_worker_nonces enable row level security;
revoke all on private.trip_alert_worker_nonces from public,anon,authenticated;
create function public.claim_trip_alert_invocation(p_nonce uuid,p_at timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
declare claimed uuid;
begin
 if p_nonce is null or p_at is null or p_at<now()-interval '90 seconds' or p_at>now()+interval '5 seconds' then return false;end if;
 delete from private.trip_alert_worker_nonces where accepted_at<now()-interval '1 day';
 insert into private.trip_alert_worker_nonces(nonce) values(p_nonce) on conflict do nothing returning nonce into claimed;
 return claimed is not null;
end $$;
revoke all on function public.claim_trip_alert_invocation(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.claim_trip_alert_invocation(uuid,timestamptz) to service_role;
