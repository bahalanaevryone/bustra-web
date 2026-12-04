-- Run once after applying migrations, deploying trip-alerts and configuring its secrets.
-- Provision Vault secrets trip_alert_project_url and trip_alert_worker_token first.
-- The token must match the Edge secret TRIP_ALERT_WORKER_TOKEN. Never use an anon key.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create or replace function private.invoke_trip_alert_worker() returns bigint
language plpgsql security definer set search_path='' as $$
declare endpoint text; worker_token text; request_id bigint; payload text; signature text;
begin
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='trip_alert_project_url';
 select decrypted_secret into worker_token from vault.decrypted_secrets where name='trip_alert_worker_token';
 if endpoint is null or length(coalesce(worker_token,''))<32 then raise exception 'Trip alert Vault secrets are not configured.';end if;
 -- Sign the exact canonical jsonb text serialized by net.http_post. The queue
 -- contains a one-use signature, never the reusable Vault token.
 payload:=jsonb_build_object('timestamp',floor(extract(epoch from clock_timestamp()))::bigint,'nonce',gen_random_uuid())::text;
 signature:=encode(extensions.hmac(convert_to(payload,'UTF8'),convert_to(worker_token,'UTF8'),'sha256'),'hex');
 select net.http_post(url:=endpoint||'/functions/v1/trip-alerts',headers:=jsonb_build_object('Content-Type','application/json','x-bustra-signature',signature),body:=payload::jsonb,timeout_milliseconds:=120000) into request_id;
 return request_id;
end $$;
revoke all on function private.invoke_trip_alert_worker() from public,anon,authenticated;
select cron.schedule('bustra-trip-alerts','* * * * *','select private.invoke_trip_alert_worker()');
