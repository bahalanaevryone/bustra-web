# BUSTRA arrival and terminal AI features

## What is implemented

| Feature | Where | Behaviour with no real training data |
| --- | --- | --- |
| Delay prediction | Every destination-arrival card, including the floating assistant | Routing estimates are compared with scheduled arrival and labelled **Routing schedule comparison**. **AI delay forecast** requires approved trained ETA inference. More than five minutes after schedule is labelled likely late. Missing/stale GPS or missing schedules cannot produce a delay claim. |
| Arrival range | The arrival card | No invented range. A trained quantile model must pass separate chronological range evaluation, and the point prediction must actually use the approved AI model. |
| Passenger demand forecast | Admin / Employee → **Terminal insights** | Shows **Not trained yet**, count unavailable, observed hours and remaining complete days. Predicts observed boardings per hour, not unmet demand or seat availability. |
| Terminal congestion outlook | The same Terminal insights page | Forecasts verified bus arrivals per hour after evaluation. Arrival load is a congestion indicator; it does not measure queues, terminal capacity or road traffic. |
| Natural-language floating assistant | Public Home, Map, Terminals, Schedules and About | A local trained intent classifier recognizes English/Tagalog travel questions. Answers use actual public terminal/schedule records and the existing ETA endpoint; ambiguous terminals require selection, and unrelated questions receive a supported-topic prompt. |

The assistant uses Multinomial Naive Bayes with unigram/bigram counts. It is a constrained travel-question classifier, not a general-purpose generative chatbot. It has **84 hand-authored training phrases and 24 separate hand-authored test phrases**; the measured authored-test classification accuracy is **23/24 (95.83%)**. This is language-test evidence only, not field accuracy, ETA accuracy or a calibrated confidence claim. Inference abstains for insufficient known words, low scores or a narrow top-two margin. Questions stay in component memory on the device and are not sent to a language provider or stored in the database. No paid AI service or new API key is required.

## Actual production data result — 4 December 2026

The read-only production audit found **0 verified ETA samples, 0 completed trips with verified arrival, and 0 terminal-hour observations**. Both actual-data exports and both training commands were run. Both reported **insufficient data**, with no production accuracy fabricated. The bundled ETA and terminal forecast artifacts remain untrained. Software fixtures and authored language examples never become historical travel observations.

## Collect actual observations

1. Keep the existing registered-terminal, assigned-driver GPS and verified-arrival workflow. Precise GPS must remain active on the authorized operator's device. Passengers do not need to keep a website open. DEMO/TEST buses are excluded from real historical exports.
2. An Employee or Admin opens **Terminal insights**, selects a terminal, and expands **Record actual hourly terminal counts**.
3. Select a completed whole hour in **Philippine time**, within the previous seven days, and enter the actual number of boardings across all services at that terminal. Do not substitute the bus's current onboard count for hourly boardings.
4. Confirm that these are real field observations and that the entire hour is covered. A zero is valid only for an hour actually accounted for; do not fill gaps or simulations with zeros. Closed hours can be recorded as zero only when the closure and absence of service are actually known.
5. Bus-arrival counts are computed from existing GPS-verified terminal arrivals, excluding demo/test buses. Staff cannot enter fabricated arrival totals. Later verifications are recomputed on export. Keep GPS records complete for all services before attesting full hourly coverage.
6. The unique terminal/hour key prevents duplicate samples. Corrections update the same hour and increment its revision, recording the responsible staff ID and time. No passenger names, emails, requests or individual locations are collected by this feature.

The observation table is private, has RLS, and grants no direct browser reads/writes. Narrow RPCs check a non-null Auth identity and the current verified database staff role. Public and ordinary-user calls are denied. The Edge Function verifies the real Auth user before calling the staff status RPC; it does not trust editable metadata. Migration: `20261204130650_terminal_insights_observations.sql`.

## Export and evaluate

Use a trusted project administrator environment; never upload real CSV files to the public repository. The PowerShell exporter preserves CSV column headers even for empty results. It exports no staff identities or passenger details.

```powershell
python -m venv .artifacts/eta-venv
.artifacts/eta-venv/Scripts/python.exe -m pip install -r scripts/ai/requirements.lock.txt
powershell -NoProfile -File scripts/ai/export-datasets.ps1
.artifacts/eta-venv/Scripts/python.exe scripts/ai/train.py .artifacts/training-data/eta.csv --output .artifacts/eta-model
.artifacts/eta-venv/Scripts/python.exe scripts/ai/train_terminal_insights.py .artifacts/training-data/terminal-hours.csv --output .artifacts/terminal-insights
```

Exit code **2 means insufficient data**. An empty export is an empty dataset, not a training failure to bypass. Missing columns are invalid data. All real exports and artifacts stay under ignored `.artifacts/`.

ETA retains Linear Regression, verified labels, whole-trip chronological splitting and purging, with minimum 60 observations / 30 complete real trips, at least 20 training and six later holdout trips. The point model must beat routing before activation.

The optional arrival range fits fixed 10th/90th-percentile Quantile Regressors on training trips only. The final chronological holdout evaluates coverage, interval score and width. Activation requires the point model to pass, no crossed test bounds, at least 75% observed holdout coverage for the 80% target, mean width at most 180 minutes, and a better interval score than routing plus training-residual quantiles. Individual crossed or excessively wide ranges remain unavailable. Final test observations are never used to fit or tune the range. Minimum counts are a starter experiment, not an accuracy guarantee.

Terminal forecasts use separate Linear Regression models per terminal and target, with Philippine hour and weekday cyclic features. They require **35 complete observed days**, at least **28 training days and seven strictly later test days**, all 24 hours recorded per day, and all seven weekdays represented in both splits. Partial days are excluded, not padded. The comparison baseline is the training-only mean for that weekday/hour. Models activate only if test MAE improves on that baseline. Non-improving/invalid artifacts remain inactive, unsupported forecast times are rejected, and models older than 90 days require retraining. Forecasts cover a whole hour within the next seven days. Review seasonal coverage and later independent observations before relying on them operationally.

## Activate approved artifacts

These validation commands require Deno, as does the existing ETA activation tool. They reject test-fixture provenance, missing dataset fingerprints, inadequate chronological evaluation, invalid numerical parameters and failed Python/TypeScript parity.

```powershell
deno run --allow-read scripts/ai/activate-model.ts .artifacts/eta-model/model.json
deno run --allow-read --allow-write scripts/ai/activate-model.ts .artifacts/eta-model/model.json --activate
deno run --allow-read scripts/ai/activate-insights.ts .artifacts/terminal-insights/terminal-models.json
deno run --allow-read --allow-write scripts/ai/activate-insights.ts .artifacts/terminal-insights/terminal-models.json --activate
supabase functions deploy predict-eta terminal-insights --use-api
```

Do not run activation on insufficient-data outputs. Inspect the metrics and source data first. After activation compare future field predictions with actual outcomes; keep the fallback when evaluation fails. The assistant intent classifier can independently be reproduced with `python scripts/ai/train_assistant.py`; changing its corpus requires a new untouched authored test set.

## Verification and limits

The implementation passed **54 TypeScript unit checks**, **41 isolated PostgreSQL checks**, **eight Python training checks**, and a production build. Final UI coverage passed **27 responsive checks** across desktop, tablet and mobile, covering staff counts, ordinary-user denial, no-data/error states, natural-language questions, existing floating ETA behaviour and valid/malformed range responses. These are software fixtures and do not claim real transport accuracy. Production schema/Edge deployments, guest denial, actual empty exports and real-data insufficient-data results were checked separately. Hosted RLS is enabled and the browser role has neither SELECT nor INSERT on the private observation table; missing/invalid Edge sessions receive HTTP 401.

The Supabase advisor reported no ERROR-level security issues after migration. Existing WARN notices about intentionally exposed, role-checked security-definer RPCs and plan-limited leaked-password protection remain; they are not removed by weakening access controls. See [RPC advisor guidance](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable).
