# Floating arrivals, schedule history and account security

This update extends the existing BUSTRA application. It adds no packages and does not change terminal/bus registries or role assignments.

The latest email workflow uses a separate verification step after login details. See [email verification and actual delivery results](email-delivery.md) for the current behavior and sender configuration.

## Floating arrival assistant

The circular robot button appears on Home, Live Map, Terminals, Bus Schedules and About. Open it, select a registered terminal, then choose an active bus whose assigned destination is that terminal. The panel reuses `useData`, `useEta` and `EtaPanel`; it submits only the trip ID to the existing prediction service. It shows destination, remaining minutes, expected Philippine arrival time and GPS freshness. There is no general chat, invented service data or generated prediction.

Minimize, Close and Escape close the panel and restore button focus. The panel scrolls within the mobile viewport and hides while navigation or a modal is open. The label remains `Approximate Arrival` for routing and `AI-Predicted Arrival` only for a validated inference response with model metadata. Missing/stale GPS produces `Arrival Estimate Unavailable`. This UI update does not train or activate an ML model.

## Why schedule removal failed and how it works now

The schedule table offered editing but had no cancellation action. Registry deletion supports terminal/bus records, while trips are referenced by GPS, training samples and legacy archives. Reusing registry deletion for trips would fail authorization/dependencies and risk history. The former operations control also allowed cancelling an already active trip without a confirmation.

Employee Schedule Management now provides **Upcoming Schedules**, **Active Trips** and **History**. The creating or assigned Employee can select **Cancel schedule**, review the confirmation, then confirm. `cancel_schedule` locks and checks the existing trip, calls the guarded schedule writer and changes that same record to `cancelled`. No trip, bus, route, terminal or dependent record is deleted. Active, arrived, completed, archived and previously cancelled trips are rejected; the underlying `manage_trip` also rejects cancellation of active/arrived trips, preventing a crafted-RPC bypass. Admin remains read only.

Cancellation refreshes both staff and public data, opens History and displays a success/error message. History reads existing Supabase trips rather than copying rows to another table. It includes arrived/completed/cancelled trips and unstarted past schedules, keeping their actual recorded statuses. Search resolves bus/route/terminal names. Departure-date filtering uses Philippine time. Details show scheduled and actual arrivals separately, without inventing missing historical times. Refreshing preserves records; no duplicate history rows are created.

## Registration, confirmation and passwords

Registration keeps the five original fields and always creates a User. Email is trimmed and validated; syntax does not prove mailbox ownership. Supabase Auth already had email confirmation and custom SMTP enabled. The hosted password minimum was only 6 characters and had no character requirements; this update configures **12 characters plus uppercase, lowercase, a digit and a symbol** on the Auth server. Registration and password reset apply the same 12–128 character rules, matching confirmation and a basic common-pattern check. Spaces/passphrases are supported. The strength meter reports rule compliance, not a scientific cracking-time estimate. Passwords are never logged or stored in application tables.

New signup directs the user to enter login details. It signs out any signup session and does not enter a dashboard automatically. Existing-email responses remain generic. Login moves an unconfirmed account into a separate verification step without adding another email form to Login. Protected access still requires server-verified email.

New confirmation links target `/bustra-web/auth/confirm?flow=login`. The page verifies the resulting user with Supabase Auth, requires `email_confirmed_at`, reads the current database role and finishes login at the correct destination. Legacy links without the flow parameter return to Login. Invalid/expired links show an explanation and a link back to the login/verification flow. Verification requests have a 60-second cooldown surviving refresh; Supabase also enforces server request/email limits. This browser cooldown is not the server abuse boundary.

The migration restricts profile reads/name updates and staff-role helpers to non-banned, non-deleted accounts with verified email. This also rejects an old unconfirmed cached session. Role promotion does not alter an Auth ID, email, password or personal details. Existing credentials are not reset by the stronger new-password policy.

## Supabase configuration

- Confirm Email: enabled (`mailer_autoconfirm=false`).
- Minimum password length: 12; lower/uppercase letters, digits and symbols required.
- Site URL: `https://bahalanaevryone.github.io/bustra-web/`.
- Redirect allowlist preserves production/local Login and password-recovery URLs and adds production/local `/auth/confirm`.
- Existing custom SMTP is retained. Email frequency remains 60 seconds; configured limits remain 30 emails/hour, 30 verification requests, 150 token refresh requests and 30 OTP requests in their respective server windows.
- CAPTCHA is not enabled: it requires separately supplied provider keys. Existing server limits remain in force.
- Enabling Have I Been Pwned leaked-password protection was rejected by the current plan: Supabase requires Pro or higher. No paid upgrade was performed. The local common-pattern check does not claim to replace a server leaked-password database. See [Supabase password security](https://supabase.com/docs/guides/auth/password-security).

Hosted settings were patched selectively through the authenticated Management API; unrelated provider/SMTP settings were preserved. `supabase/config.toml` records the corresponding local Auth settings. Do not blindly push a minimal local configuration over hosted SMTP/provider settings.

## Changed files

- Floating UI: `src/features/eta/FloatingArrival.tsx`, `EtaPanel.tsx`, `src/layouts/PublicLayout.tsx`, `src/styles/index.css`.
- Schedules: `src/pages/Dashboard.tsx`, `supabase/migrations/20261204082256_schedule_cancellation_and_verified_accounts.sql`.
- Accounts: `src/features/auth/security.ts`, `EmailConfirmation.tsx`, `AuthProvider.tsx`, `Protected.tsx`, `src/pages/AuthPage.tsx`, `src/App.tsx`, `src/lib/utils.ts`, `supabase/config.toml`.
- Verification: `scripts/check-connection.mjs`, `scripts/test-terminal-system.mjs`, `src/features/auth/security.test.ts`, `src/lib/utils.test.ts`, `tests/enhancements.spec.ts`, `tests/fixtures/terminalSystem.ts`, `tests/operations.spec.ts`.
- Documentation: this guide and README.

## Validation and limits

TypeScript, the production build, 47 unit tests, 38 PostgreSQL checks and **96 browser tests** passed. The browser total covers 32 scenarios at desktop, tablet and mobile sizes, including floating arrival data/labels, confirmed cancellation/history persistence, protected active trips, role restrictions, signup validation, resend cooldown, expired links and verified confirmation sessions. The production migration was applied after review and a protected snapshot. Every original application/archive row and field remained unchanged across 11 tables (75 records in the snapshot). Guest access to cancellation and staff APIs was denied; public feed/direct route queries and the Auth confirmation-setting check passed. The security advisor reported no error-level issues.

Browser tests use isolated service fixtures and write no hosted trip/training records. Production publication and the controlled real-email test are verified separately before the final release report. Real mailbox receipt and the user's confirmation click must not be inferred from a mocked test or an accepted email request.
