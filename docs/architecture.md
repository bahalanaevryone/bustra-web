# ERD and security architecture

Browser → existing React Router pages → Supabase JS → Auth / guarded RPCs / Realtime → PostgreSQL constraints and RLS. The Edge Function obtains road features and uses an approved artifact when available.

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : identity
  TERMINALS ||--o{ BUSES : home_terminal
  BUSES ||--o{ TRIPS : scheduled_bus
  TERMINALS ||--o{ ROUTES : origin
  TERMINALS ||--o{ ROUTES : destination
  ROUTES ||--o{ TRIPS : road_path
  TERMINALS ||--o{ TRIPS : origin
  TERMINALS ||--o{ TRIPS : destination
  PROFILES ||--o{ TRIPS : creates
  PROFILES ||--o{ TRIPS : assigned_driver
  TRIPS ||--o| BUS_LOCATION : latest_GPS
  TRIPS ||--o{ ETA_TRAINING_SAMPLES : verified_observations
```

## Permission boundaries

| Resource/action                              | Guest / User | Employee                                     | Admin                              |
| -------------------------------------------- | ------------ | -------------------------------------------- | ---------------------------------- |
| Safe public terminal/schedule/GPS projection | Read         | Read                                         | Read                               |
| Terminal / bus registry mutation             | Denied       | Denied                                       | Guarded RPC                        |
| Account / role management                    | Denied       | Denied                                       | Guarded RPC; last-Admin protection |
| Schedule creation                            | Denied       | Allowed                                      | Allowed |
| Schedule update                              | Denied       | Creating/assigned Employee; lifecycle checks | Own unstarted schedules only       |
| GPS publication / passenger count / arrival  | Denied       | Assigned Employee on eligible trip           | Denied                             |
| AI status                                    | Denied       | Denied                                       | Read                               |
| Training-feature/label writes                | Denied       | Denied                                       | Denied in browser                  |

Only the Edge Function's server-side service credential calls the observation writer. Arrival triggers run internally after trusted GPS publication. All seven exposed application tables have RLS; browser table grants do not permit registry, schedule, GPS or sample writes. Mutation RPCs inspect the current database role and Auth-account status, rather than trusting editable JWT metadata. Security-definer routines have fixed search paths and qualified names. Obsolete private writers and pickup APIs are removed.

Public reads use `public_feed()` and `terminal_eta_context(uuid)` with explicit safe fields. Driver identities, account emails, role audits, legacy passenger locations and service keys are absent. `predict-eta` permits anonymous prediction reads (`verify_jwt=false`) and separately calls `auth.getUser()` plus guarded database checks for every staff-only action. An anonymous status/collection request is still rejected.

The six core tables are profiles, terminals, buses, routes, trips and bus_location. `eta_training_samples` is the only additional public table. Private role/arrival audit tables provide essential accountability. Three private legacy archives preserve retired requests, target-specific observations and route-stop JSON. They are not exposed to browser roles or used for new model training.

Legacy NULL terminal fields are explicitly flagged for review; new rows cannot use that exception. No random terminal is assigned during migration. Timestamp columns use `timestamptz`; input/display conversions explicitly use Asia/Manila.
