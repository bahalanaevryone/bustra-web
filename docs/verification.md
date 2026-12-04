# Verification and practical limits

```powershell
npm.cmd run check
npx.cmd playwright test
npx.cmd deno check --config supabase/functions/deno.json supabase/functions/predict-eta/index.ts scripts/ai/activate-model.ts
.venv/Scripts/python.exe -m unittest discover -s scripts/ai -p test_train.py -v
node --env-file=.env.local scripts/check-connection.mjs
```

The SQL suite replays every migration in an isolated PGlite database. It verifies preservation of legacy records, RLS, User registration, same-credential role changes, last-Admin protection, Admin-only registries, Employee-only scheduling, resource conflicts, registered terminal targets, assigned GPS publication, rejected inaccurate/gapped GPS, dwell/manual arrival evidence, completion and export. Browser fixtures cover public access, exact role navigation, safe role refresh, terminal map fallback, schedule forms, GPS permissions, arrival labels and responsive layouts. Python fixtures test only the training pipeline and cannot be activated.

No fixture is written to the hosted database. Automated UI/model plumbing is not proof of real moving-bus accuracy. Authenticated live screens require an existing authorized session; live aggregate SQL and public/denied API probes are checked separately, without impersonating a field operator.

Before a physical field run, Admin must register the actual terminal locations, review legacy home-terminal and route assignments, and assign the proper Employee. An authorized operator uses controls while parked and keeps the GPS browser active during the trip. Passengers only read the terminal board. Complete actual terminal trips before counting their samples for training.

The public map marks locations older than 90 seconds as outdated. Browser closure, suspended GPS or lost connectivity stops reporting; the system does not claim background tracking. Provider routing outages produce an unavailable estimate rather than fabricated travel times. A generated driving route still needs operator review if it does not match actual service roads.

Release test totals, hosted preservation checks and actual model status are recorded in the [4 December terminal release notes](terminal-release-2026-12-04.md). GitHub Pages publication is also verified against the released commit and live asset.
