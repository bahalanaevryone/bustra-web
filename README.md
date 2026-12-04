# BUSTRA

**A Web-Based Bus Tracking, Terminal Scheduling, and AI-Based Arrival Time Prediction System**

BUSTRA helps passengers answer: **“When will my bus arrive at the terminal?”**

The existing React, TypeScript, Supabase Auth/PostgreSQL/Realtime and Leaflet application now focuses on registered terminals, published schedules, current bus GPS and destination-terminal arrival estimates. No passenger pickup request is required or available.

## Roles

| Role         | Navigation and responsibilities                                                                                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guest / User | Home, Live Map, Terminals, Bus Schedules, About; Profile/Logout after login. Public arrivals need no account.                                                                                            |
| Employee     | Dashboard, Live Map, Bus Schedules, Create Schedule, Active Trips, Profile, Logout. Employees update their created/assigned schedules; only assigned Employees publish GPS.                  |
| Admin        | Dashboard, Terminal Management, Bus Management, User Management, Schedule Monitoring, Create Schedule, Live Map, Profile, Logout. Admins create schedules and edit/cancel their own unstarted records; assigned Employees operate trips. User Management includes role history. |

Registration has First Name, Last Name, Email, Password and Confirm Password; new accounts default to User. Registering an existing email again does not change its password—use Forgot password to recover access. Promotion changes the existing profile role; it never creates a replacement Auth account or changes its email/password. Every person retains their own credentials. Permissions refresh from the database and the last active Admin is protected.

Login has no separate confirmation form. Unverified accounts continue to a dedicated email-verification step after submitting login details; protected access waits for verified email. Verified accounts sign in normally. Successful confirmation keeps the verified session and opens the account or dashboard allowed by the current database role, including older confirmation links without `flow=login`. The waiting verification tab in the same browser also proceeds automatically.

## Run and verify

See [floating arrival assistant, schedule cancellation/history and account security](docs/ui-schedules-security-2026-12-04.md) for the latest UI behavior, Auth configuration and verification limits.

The floating assistant now uses a chat conversation with message bubbles, suggested questions and a fixed composer. Verified users can opt into server-processed near-arrival, verified arrival, delay and cancellation emails for a selected trip once SMTP delivery passes its health check. See [chat and trip email updates](docs/chat-email-alerts.md) for setup, privacy, queue behavior and delivery limits.

For missing confirmation or reset emails, see [email delivery diagnostics and password recovery](docs/email-delivery.md).

```powershell
npm.cmd ci
Copy-Item .env.example .env.local
# Configure the public Supabase URL/key and optional routing/geocoding provider URLs.
npm.cmd run dev
npm.cmd run check
npx.cmd playwright test
```

Browser tests build the production app and check desktop, tablet and mobile. SQL tests run in isolated PGlite with fixture Auth users; they never connect to hosted training data. Python training tests also use explicitly labelled fixtures.

## Existing-project upgrade

Read [setup and migration](docs/setup.md) before applying `supabase/migrations/20261203102609_terminal_arrival_system.sql`. It preserves existing users, buses, trips, routes and GPS. Retired passenger records, old target-specific samples and legacy route-stop JSON move to restricted private archives. Their public APIs are removed. No records are used as fabricated terminal history.

No terminal coordinates or home-terminal assignments are guessed. After deployment:

1. Admin registers actual terminal locations using address search or the map and confirms the marker.
2. Admin edits each legacy bus to select its actual registered Home Terminal and name.
3. Under Terminal Management, expand **Review legacy terminal assignments and road paths** to review old routes. Saving a reviewed road path still requires actual operator review.
4. Employees review unfinished legacy schedules, select registered origin/destination terminals and enter the real planned arrival. Finished history remains intact with unknown historical fields left unknown.
5. Employees create schedules; assigned operators start trips and share precise GPS while the browser stays active. Use controls while safely parked.

Inactive buses/terminals, equal terminals, inverted timestamps and overlapping bus/driver schedules are rejected by the database. The bus's Home Terminal does not restrict travel to other registered terminals.

## Arrival prediction

- **Approximate Arrival** means actual road routing; scheduled arrival is shown separately.
- **AI-Predicted Arrival** requires an approved model trained and evaluated on verified destination-terminal observations.
- **Arrival Estimate Unavailable** explains missing/stale GPS, route mismatches or missing terminal review.

`predict-eta` receives a trip ID and derives its destination from trusted registered terminal records. It never accepts an authoritative client destination or passenger pin. Public predictions need no login; staff collection/status actions authenticate the user and enforce database roles.

**The model remains untrained until sufficient real terminal journeys exist.** Minimum experiment requirements remain 60 verified observations from 30 completed real trips, with at least 20 training and six later chronological holdout trips after purging. No production accuracy is invented. See [training, evaluation and activation](docs/eta-integration.md).

## Documentation

- [System Overview](docs/system-overview.md)
- [ERD and security architecture](docs/architecture.md)
- [Data Dictionary](docs/data-dictionary.md)
- [Setup and safe migration](docs/setup.md)
- [Destination ETA and real AI training](docs/eta-integration.md)
- [Delay, arrival ranges, terminal forecasts and travel assistant](docs/ai-features.md)
- [Admin schedule creation and permissions](docs/admin-schedules.md)
- [Verification and limitations](docs/verification.md)

No service-role key belongs in browser environment variables or public repository files.
