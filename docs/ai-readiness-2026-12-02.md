> Historical documentation. The current terminal-based system is described in [System Overview](system-overview.md), [Setup](setup.md) and [Destination ETA](eta-integration.md). Retired pickup/free-text schedule instructions are not active.

# Real AI readiness audit — 2 December 2026

## Hosted findings

- **Zero road-feature observations, zero verified arrivals and zero completed trips with usable samples.** There are **31 rejected checks**, all `bus_off_route`. Rejections are diagnostics, not training history.
- `DEMO 002` uses simulated/development GPS, confirmed by the operator, and is excluded from production training. Its latest hosted GPS is **30 November 2026 at 12:43:09 PM Asia/Manila**, stale at this audit.
- Assigned endpoints and GPS use latitude/longitude correctly. This trip has **no saved road geometry**. A fresh OSRM suggestion places the reported bus about **155 m** from the road, and the two confirmed pickup pins about **55 m** and **33 m** from it. The **150 m corridor remains enforced**. Router map changes can affect these measurements.
- Reported speed is zero; travel toward either passenger cannot be established. The latest collector check attempted two targets, recorded zero and rejected two. Collection is running but this context cannot become verified history.
- A fresh verified, completed, non-demo export returned **0 rows**. Linear Regression training returned `insufficient_data` (exit 2). **No production model MAE or routing baseline MAE exists. No trained model was activated.**

The software cannot establish actual service roads from a simulated marker. Open **Admin → Route diagnostics** or **Employee → Route diagnostics** to inspect the route, GPS accuracy circle and pickup together. Review the actual roads with the operator and save road waypoints using **Review assigned road path**. Correct the device if GPS is wrong. Do not widen the corridor or move markers to manufacture an ETA.

## Changes

Existing secure driver collection, two-fix arrival verification, diagnostics and schema are retained. **No new migration or table is needed.** The existing diagnostics/collection migration is already applied live.

- `_shared/model-status.ts`: one approval gate for activation, live inference and monitoring. It requires real-data provenance, dataset fingerprint, minimum sample/trip counts, chronological evaluation dates, finite parameters/bounds, raw and served MAE better than routing, supported holdout coverage and matching Python/TypeScript predictions. An `eligible` flag alone cannot enable inference.
- `predict-eta/index.ts` and `_shared/eta.ts`: approved artifacts only, with sources `ai`, `approximate`, `unavailable`. GPS/route failures and near-pickup results without a numeric prediction are unavailable.
- `scripts/ai/train.py`: CSV schema checks, invalid/future timestamp rejection, duplicate removal and reason counts; stale generated artifacts are removed before reruns. Exports source-trip counts and chronological evaluation dates. Evaluation matches the live routing fallback for known speeds below 2 km/h. The scaler and Linear Regression still fit training trips only.
- `scripts/ai/evaluation-status.json`: actual new zero-row training attempt with timestamp, counts and no invented metrics.
- `useEta.ts` / `EtaPanel.tsx`: response/source validation, correct labels, explicit source, reported GPS, last GPS update, road distance and arrival estimate. AI responses require a model version. Existing selected-bus and Request Pickup controls remain.
- `AiStatus.tsx`: trained/untrained, training/test trip counts, training date, version, model/routing MAE and prediction availability from the deployed artifact, alongside live observation counts and collection reasons.
- `About.tsx` / the dashboard footer: remove fixed future-training claims that would become incorrect after activation; use the actual AI Status monitor for current readiness.
- Unit, Python and browser tests cover model approval, unavailable responses, malformed datasets, duplicate records, stale output removal and monitor rendering. Fixtures are isolated software tests.

## Real collection and activation

1. Register a real service vehicle and use a device on the bus without simulated GPS. Create/start the assigned schedule with correct endpoints and reviewed road geometry.
2. Keep the assigned driver's location-sharing page active. Confirm pickup requests ahead on the route. The passenger may close their page. Acceptance never verifies arrival.
3. Continue precise GPS through the pickup: arrival needs two consecutive fixes with accuracy ≤25 m, within 50 m of the target, at least five seconds apart. Gaps over 90 seconds invalidate pending samples. Complete the trip normally.
4. Collect **60 verified observations across 30 completed real trips**, with **20 training trips and six later holdout trips** surviving chronological overlap purging. Include representative roads, times and traffic; these minimums do not guarantee accuracy.
5. Run `scripts/ai/export-samples.sql` in a trusted SQL session and download CSV. Use only verified, completed, non-demo data. Keep exports and generated binaries outside the public repository.

```powershell
.artifacts/eta-venv/Scripts/python.exe scripts/ai/train.py PATH_TO_REAL_VERIFIED_EXPORT.csv --output .artifacts/eta-real-model
```

Exit 2 means insufficient data; exit 3 means invalid dataset. Neither produces an approved model. Review `metrics.json` and `holdout-predictions.csv`: counts, purged chronological split, per-trip errors, raw-model and serving-rule MAE, routing MAE and supported-feature coverage. Do not tune against the final holdout. Underperforming models retain routing fallback.

After successful real-data evaluation and review of field coverage:

```powershell
npx.cmd deno run --config supabase/functions/deno.json --allow-read scripts/ai/activate-model.ts .artifacts/eta-real-model/model.json
npx.cmd deno run --config supabase/functions/deno.json --allow-read --allow-write scripts/ai/activate-model.ts .artifacts/eta-real-model/model.json --activate
supabase functions deploy predict-eta --project-ref gfpremoiypartyvchwzm --use-api
```

Sign in as Admin and check **AI Status**, then test an actual approaching bus/pickup. Only approved, supported inference displays **AI-Predicted Arrival**. Valid road routing displays **Approximate ETA – Based on road routing**; invalid GPS/roads display **ETA unavailable** with a reason. Compare with later real arrivals. No automatic training/deployment is scheduled.

## Verification scope

Database tests exercise schedule creation, assigned trip start, pickup creation, driver GPS, acceptance without arrival, two-fix verification without a passenger session, completion and export. Browser tests mock service responses, including a clearly identified test-only trained-model display. Python fixtures test training/export parity and cannot be activated. These tests are not field accuracy evidence.

The physical moving-bus workflow and real trained-model evaluation remain incomplete because hosted data is insufficient and the active device is simulated. See [the integration guide](eta-integration.md) for schema, retention and collection details and [the earlier audit](ai-completion.md) for the original fixes.

Verified release results: **46 unit tests, 105 PostgreSQL checks, five Python tests and 86 desktop/mobile browser tests passed**. The browser suite ran against the compiled publication candidate with one worker after development-server runs encountered loading timeouts. TypeScript, production build and Deno checks passed. The untrained real-export artifact was rejected by the activation command. Hosted checks confirmed guest/browser write restrictions; Supabase's error-level security advisor found no issues. The updated `predict-eta` is deployed as **version 4, ACTIVE, with JWT verification enabled**; live preflight returned 200 and unauthenticated invocation returned 401. Authenticated UI rendering was checked with isolated fixtures and actual aggregate SQL; no live account session or physical moving-bus journey was impersonated.
