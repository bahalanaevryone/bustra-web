# BUSTRA chat and trip email updates

Open the floating assistant on Home, Map, Schedules or Terminals. Questions now appear as a conversation with separate user and BUSTRA bubbles. The existing local trained intent classifier answers from published records; it does not provide general-purpose generative chat. History is kept in component memory (up to 40 messages), can be cleared and is not uploaded or saved as training data. Routing and trained ETA labels keep their existing validation.

Select a destination and an upcoming or active bus. Sign in with a verified account and select **Turn on email updates**. The server uses that account's current verified Auth email; clients cannot choose another recipient. Guests can still read schedules, use chat and view ETA without signing in. Turn alerts off in the trip card, or use the confirmation page linked from any update email.

Events, each queued once per subscription:

- Near arrival: a valid route/GPS estimate is at most 10 minutes, with a current GPS fix (90 seconds maximum, accuracy at most 25 m). This is an estimate, not proof of arrival.
- Arrived: the existing server arrival verification records actual arrival and method. The email feature does not bypass dwell/GPS verification.
- Delayed: a valid current estimate exceeds the scheduled arrival by over 5 minutes. If a published status changes to delayed, the database trigger also handles it; the existing operations UI has no manual delay action. The message distinguishes these reasons and routing versus evaluated model inference.
- Cancelled: an authorized operation changes the trip to cancelled.

## Server deployment

1. Apply `20261204152619_chat_trip_email_alerts.sql` through the normal Supabase migration workflow.
2. Configure Edge secrets `TRIP_SMTP_HOST`, `TRIP_SMTP_PORT` (587), `TRIP_SMTP_USER`, `TRIP_SMTP_PASS`, `TRIP_SMTP_FROM` and a random `TRIP_ALERT_WORKER_TOKEN` of at least 32 characters. Use an approved transactional sender. Keep all values server-side. SMTP requires TLS and valid certificates. Reuse the project's configured transactional provider only with the owner's authorization.
3. Deploy `trip-alerts` with the committed `verify_jwt=false` configuration. The worker independently checks its private token; public unsubscribe uses an unguessable per-subscription token. A publishable key cannot start mail processing.
4. Apply the follow-up `20261204154513_restrict_trip_alert_worker_queue.sql` migration. In Vault, create `trip_alert_project_url` and `trip_alert_worker_token` (the same worker token). Run `supabase/setup-trip-alerts.sql`. It enables pg_cron and pg_net and schedules the worker every minute. Each queued request uses HMAC-SHA256 over its exact JSON body, with a random nonce and a timestamp valid for 90 seconds (at most 5 seconds in the future). A service-only atomic nonce claim rejects replay. The reusable Vault token never enters pg_net's queue; its platform-owned queue ACLs can permit other database roles to read queued requests. The Vault values are deployment configuration, not committed migration contents.
5. Call `POST /functions/v1/trip-alerts?action=verify-smtp` with `x-bustra-worker-key` to check TLS/SMTP authentication **without sending mail**. Invoke the normal worker with the same header; its response contains counts only. Inspect `cron.job_run_details`, pg_net responses and private outbox state when investigating delivery. Never publish SMTP credentials, user emails or unsubscribe URLs in logs.
6. Publish the client after the database and worker are ready.

For a separately authorized delivery test, temporarily configure `TRIP_ALERT_TEST_RECIPIENT` with a controlled recipient and call the worker's `?action=send-test` route using the worker header. Its clearly labelled test email creates no trip, arrival, notification queue or ML training row. Remove that optional secret after testing. The recipient must confirm receipt; provider acceptance alone does not prove Inbox placement.

The worker stores only its SMTP health result in a private singleton. Public clients receive a readiness boolean; new opt-ins are blocked until a real successful check within 15 minutes. Existing subscribers can always turn updates off. The worker refreshes this health check each run. The Supabase Auth configuration API may return protected representations of secrets; enter the actual SMTP key directly in Edge Secrets instead of copying a returned password blindly. Auth email configuration is independent and is not changed by this feature.

## Reliability and limits

Collection and delivery run on the server even when the passenger page is closed. Operator browser GPS still requires the assigned driver's active browser and location permission. There is no prediction email for an invalid route or stale GPS. Published cancellation/delay and verified arrival are queued by database triggers, so short transitions are not missed between worker polls.

Up to 10 active followed trips per account; subscriptions expire two days after scheduled arrival (at least one day from enabling). The worker checks up to 30 active trips per invocation, rotating the oldest checked subscriptions, and claims at most 10 messages. Larger installations must monitor queue age and increase capacity/provider quotas. Normal polling adds about a minute; network, workload and retries add delay. No delivery time or Gmail Primary placement is guaranteed.

Delivery uses an atomic queue lease, unique subscription/event key, five attempts and exponential backoff. Obsolete near-arrival alerts are dropped after five minutes; other unsent alerts after 24 hours. Revoked, expired, unverified, banned or deleted accounts do not receive pending notifications. Successful mail is marked **Accepted by email provider**, not proof it reached Inbox. SMTP acceptance and the database acknowledgement are separate operations: a crash between them can cause a duplicate despite a stable Message-ID. Unsubscribe cannot recall a message already handed to the mail server.

Private subscriptions and delivery rows are removed 30 days after subscription expiry. No additional passenger coordinates, names or email copies are stored, and none of these notification records becomes ML training data. A user's Auth deletion cascades to their subscriptions. RLS and explicit RPC grants protect private tables. The narrow subscription RPCs recheck verified identity and ownership on every call; mail queue RPCs are service-only. A link GET never unsubscribes automatically because mail security scanners may open it; the user confirms with POST. The confirmation screen is served by BUSTRA because the default Supabase function domain serves HTML as plain text. New links keep the token in the URL fragment, clear it from the address bar after reading it, and send it only in the POST body to the public token-checked handler. No account sign-in is required to unsubscribe.

## Verification

`npm run check` runs TypeScript, unit, isolated PostgreSQL security/lifecycle tests and production build. `tests/chat-alerts.spec.ts` covers multi-message chat and explicit account-owned opt-in, saved state, unsubscribe and server failure. These tests use isolated software fixtures, not production trips or fabricated arrival/training data. After deployment, check real event delivery on an authorized field trip and have the recipient confirm receipt; SMTP verification alone cannot prove Inbox placement.
