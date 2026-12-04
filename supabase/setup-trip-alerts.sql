-- Run once after applying migrations, deploying trip-alerts and configuring its secrets.
-- Provision Vault secrets trip_alert_project_url and trip_alert_worker_token first.
-- The token must match the Edge secret TRIP_ALERT_WORKER_TOKEN. Never use an anon key.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
revoke all on net.http_request_queue from public,anon,authenticated;
create or replace function private.invoke_trip_alert_worker() returns bigint
language plpgsql security definer set search_path='' as $$
declare endpoint text; worker_token text; request_id bigint;
begin
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='trip_alert_project_url';
 select decrypted_secret into worker_token from vault.decrypted_secrets where name='trip_alert_worker_token';
 if endpoint is null or length(coalesce(worker_token,''))<32 then raise exception 'Trip alert Vault secrets are not configured.';end if;
 select net.http_post(url:=endpoint||'/functions/v1/trip-alerts',headers:=jsonb_build_object('Content-Type','application/json','x-bustra-worker-key',worker_token),body:='{}'::jsonb,timeout_milliseconds:=120000) into request_id;
 return request_id;
end $$;
revoke all on function private.invoke_trip_alert_worker() from public,anon,authenticated;
select cron.schedule('bustra-trip-alerts','* * * * *','select private.invoke_trip_alert_worker()');
