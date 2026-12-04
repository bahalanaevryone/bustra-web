# Terminal-system release — 4 December 2026

This revision changes the existing BUSTRA application to terminal schedules, assigned-employee GPS tracking and destination-terminal arrival estimates. It does not create a separate application or add dependencies.

## What changed

- Public visitors can read Terminals, Bus Schedules and the Live Map without signing in. Scheduled arrival and estimated arrival are separate fields.
- Admin alone manages terminals, buses, accounts and roles. Employee alone creates and updates schedules; Admin monitors them. Protected routes, guarded database functions and RLS enforce these permissions beyond navigation visibility.
- Promoting an existing User updates their profile role and preserves their Auth identity, email and password. New registration remains User-only. Last-active-Admin and unfinished-driver protections remain enforced.
- Terminal registration uses address search where configured, map clicks and a draggable marker. Every new bus requires a registered Home Terminal. Legacy buses remain flagged for explicit review rather than receiving invented assignments.
- Employee schedules use registered terminals, validate arrival after departure and reject overlapping bus/driver assignments. Only the assigned Employee can publish GPS for an active trip. Finished records are retained.
- Pickup controls, pages and APIs are retired. Existing pickup records, sample diagnostics and legacy pickup-point JSON are preserved in restricted private archives.
- `predict-eta` accepts a trip ID and derives both terminal locations from the database. It validates route proximity, direction and GPS freshness. The interface uses `Approximate Arrival` for routing, `AI-Predicted Arrival` only for approved trained-model inference and `Arrival Estimate Unavailable` when an estimate cannot be supported.
- Accurate continuous terminal dwell verifies arrivals; a reasoned assigned-employee confirmation supports missing-speed devices using the same dwell evidence. GPS gaps/jumps and incomplete observations receive diagnostic reasons. Collection follows assigned GPS publication and does not depend on a passenger browser.

## Actual verification

The isolated release candidate passed **45 unit tests, 35 PostgreSQL integration tests, 5 Python training tests and 72 responsive browser tests**. TypeScript checking, the production build and Deno checks for the Edge Function/model activation also passed. The browser total is 24 scenarios across desktop, tablet and mobile. All generated observations and model fixtures remained local software-test data.

Migration `20261203102609_terminal_arrival_system.sql` was applied to the linked production project after a fresh protected backup and a byte comparison with the tested candidate. Post-migration comparison verified every original row and field in the preserved records: **12 profiles, 2 buses, 4 routes, 2 trips, 2 latest GPS records, 7 archived pickup requests and 31 archived pickup diagnostic samples**. Existing role-audit records and route pickup-point JSON were preserved as well. All seven public application tables have RLS; browser observation writes and the retired pickup API are denied.

Destination-terminal `predict-eta` version **5** is active. Live public-feed and terminal-context probes passed. Guest attempts to mutate registries/schedules/roles, read staff status or collect samples were denied. Public prediction returned the expected 404 for a nonexistent trip, private status returned 401 and client-supplied destination coordinates returned 400. The security advisor reported no error-level issues. Authenticated live UI was not exercised using another person's session; authorization and role flows were tested in isolated database/browser fixtures.

## Real AI status and remaining setup

The fresh production export on 4 December 2026 contains **0 usable terminal observations from 0 completed terminal trips**. Running the actual Python training script against that export returned `insufficient_data`. There is no fitted production model and **no MAE result** to report. The checked-in [evaluation status](../scripts/ai/evaluation-status.json) records this result. Existing simulated DEMO GPS and old pickup diagnostics are not production terminal-training data.

Admin must first register the actual terminal coordinates, assign Home Terminals to the **2 existing buses**, and review legacy route/trip associations. There are currently **0 registered terminals**; this is deliberate preservation of unknown real locations, not example data. Employee then creates a valid terminal schedule, starts the assigned trip and shares device GPS during an actual trip. The operator uses controls while safely parked. GPS reporting stops if the browser closes or updates are suspended.

Collect at least **60 verified observations across 30 completed real trips**, with at least **20 training trips and 6 later holdout trips** remaining after chronological purging. Complete trips after verified terminal arrival. Review route/time coverage and rejected observations. Run the export and training instructions in [ETA integration](eta-integration.md). Activate only a validated destination-terminal artifact that improves on the routing baseline and passes the existing activation checks. Do not activate software fixtures. A real moving-bus field journey and real-model accuracy remain unverified until those trips occur.

## Documentation

- [Setup and role-specific operation](setup.md)
- [System Overview](system-overview.md)
- [Architecture and ERD](architecture.md)
- [Data Dictionary](data-dictionary.md)
- [Training, evaluation and activation](eta-integration.md)
- [Verification commands and practical limits](verification.md)

Protected backup files, environment values and private historical records are excluded from the repository. GitHub Pages publication is verified separately against the released commit and live asset.

## Route read-permission correction — 4 December 2026

An authenticated dashboard query reported `permission denied for table routes`. The older route migration granted SELECT column by column. The terminal revision added `origin_terminal_id` and `destination_terminal_id` without extending that allowlist, causing the dashboard's `SELECT *` to fail. Public-feed checks initially missed it because the feed uses a separate database function.

Migration `20261204074312_restore_terminal_route_read_access.sql` grants read access only to those two already-public terminal-ID columns for `anon` and `authenticated`. RLS and RPC-only editing permissions remain unchanged. No records, account roles or credentials are modified. The error was reproduced by a new direct-dashboard-query regression test before applying the fix; all **36 database checks** then passed. The production migration was applied, the new REST route-column probe passed and the security advisor again reported no error-level issues. This probe is now included in deployment checks so a working public feed cannot hide a broken direct route query.
