# Destination-terminal ETA and verified model training

## Prediction contract

Call `predict-eta` with `{ "trip_id": "<selected trip UUID>" }`. The function derives both terminal coordinates from the trusted trip/terminal relationships. Client destination coordinates and retired passenger fields are rejected. Guests may read predictions without registering. Staff-only `status`, `diagnose` and `collect` actions require a valid user session and database authorization.

The response distinguishes `source: ai | approximate | unavailable`, remaining minutes, road distance, GPS timestamp and `expected_arrival_at`. The expected clock time is anchored to the GPS observation. Scheduled arrival remains a separate field. UI labels are **AI-Predicted Arrival**, **Approximate Arrival**, and **Arrival Estimate Unavailable**.

The original 150 m road corridor, road-path consistency and direction checks remain. Missing, stale (>90 s), implausible or inaccurate GPS cannot produce a reliable prediction. A stopped bus retains the road-routing travel-time message because waiting time is unknown. No straight-line formula is labelled as AI.

## Data collection and actual arrival

After successful assigned-driver GPS writes, the existing collector runs at most once a minute without overlapping calls. It has one target: the registered destination terminal. No passenger, draft pin, confirmed request or open passenger page is required. The operator's browser must remain active.

Observations need current accurate GPS (≤25 m), valid road features, a target more than 100 m away, and an active reviewed trip. Demo/test buses are excluded. Rejected/incomplete checks retain useful reasons, without passenger IDs, coordinates or GPS trails.

Arrival needs consecutive accurate fixes within **50 m** of the destination, spanning at least **30 seconds**, with reliable continuity and a stopped bus. A passing bus does not qualify. Known GPS speed ≤2 km/h permits automatic dwell verification; missing speed can require assigned-Employee confirmation, with the same GPS dwell evidence and a 5–500 character audit reason. A button click alone is insufficient. Gaps over 90 seconds or implausible jumps invalidate pending observations.

Verified arrival supplies the actual remaining-time label from trusted timestamps. Only completed, verified, non-demo terminal observations enter `scripts/ai/export-samples.sql`. Legacy pickup-target samples remain archived and cannot be mixed into this model.

## Train and evaluate

Collect at least **60 verified observations from 30 completed real terminal trips**, with **20 training trips and six later holdout trips** surviving chronological purging. Use representative roads, service times and conditions; these minimums do not guarantee accuracy.

Run `scripts/ai/export-samples.sql` through a trusted SQL session and download CSV. The required context includes trip, bus and origin/destination terminal IDs. Keep the export outside the public repository.

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r scripts/ai/requirements.txt
.venv/Scripts/python.exe scripts/ai/train.py PATH_TO_REAL_TERMINAL_EXPORT.csv --output .artifacts/terminal-model
```

The existing scikit-learn `StandardScaler` + `LinearRegression` pipeline fits training trips only. The latest 20% of distinct trips form a chronological holdout; whole training trips with labels overlapping that holdout are purged. The script rejects invalid/duplicate/future observations and records reason counts. It reports raw-model, routing and actual serving-rule MAE, coverage and per-trip errors. The stopped-bus and unsupported-feature routing fallbacks match live inference.

Exit 2 means insufficient data; exit 3 means invalid CSV. Neither creates an approved model or fabricated MAE. Stale generated artifacts are removed before reruns. Software-fixture IDs mark output as ineligible. Review metrics, holdout predictions and service coverage before activation; do not tune against the final holdout.

## Validate and activate

```powershell
npx.cmd deno run --config supabase/functions/deno.json --allow-read scripts/ai/activate-model.ts .artifacts/terminal-model/model.json
npx.cmd deno run --config supabase/functions/deno.json --allow-read --allow-write scripts/ai/activate-model.ts .artifacts/terminal-model/model.json --activate
supabase.cmd functions deploy predict-eta --project-ref gfpremoiypartyvchwzm --use-api --no-verify-jwt
```

The same approval gate protects activation, live inference and model monitoring. It requires `prediction_target: destination_terminal`, verified-data provenance, dataset fingerprint, required chronological counts/dates, finite preprocessing/coefficients, model MAE better than routing and Python/TypeScript inference parity. Old pickup artifacts, test fixtures and an `eligible` flag alone cannot enable live AI. Unsupported or underperforming models retain approximate routing.

No automatic training schedule is installed. Actual field journeys and model evaluation remain necessary. The checked-in evaluation-status JSON records the actual latest export attempt; it must never contain fixture accuracy presented as production results.
