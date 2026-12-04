"""Evaluate terminal boarding/arrival forecasts using complete, staff-attested real hours."""
import argparse
import csv
import hashlib
import json
import math
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

MANILA = timezone(timedelta(hours=8))
FEATURES = ["hour_sin", "hour_cos", "weekday_sin", "weekday_cos"]
TARGETS = ["boardings", "verified_bus_arrivals"]

def features(stamp):
    local = stamp.astimezone(MANILA)
    return [math.sin(local.hour*math.pi/12),math.cos(local.hour*math.pi/12),
            math.sin(local.weekday()*2*math.pi/7),math.cos(local.weekday()*2*math.pi/7)]

def train(source, output):
    output.mkdir(parents=True,exist_ok=True)
    artifact = dict(schema_version=1,status="untrained",models=[],reason="No evaluated models yet.")
    path = output/"terminal-models.json"
    path.write_text(json.dumps(artifact)+"\n",encoding="utf-8")
    rows, rejected, seen = defaultdict(list),Counter(),set()
    with source.open(newline="",encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        if not {"terminal_id","hour_start","data_kind",*TARGETS} <= set(reader.fieldnames or []):
            raise ValueError("Export terminal_id,hour_start,boardings,verified_bus_arrivals,data_kind.")
        for row in reader:
            try:
                stamp = datetime.fromisoformat(row["hour_start"].replace("Z","+00:00"))
                if stamp.tzinfo is None or stamp.minute or stamp.second or stamp.microsecond or stamp+timedelta(hours=1)>datetime.now(timezone.utc):
                    raise ValueError("invalid_hour")
                terminal = row["terminal_id"].strip()
                if not terminal or row["data_kind"] not in ("attested_real_terminal_counts","test_fixture"):
                    raise ValueError("unverified_source")
                key = terminal,stamp
                if key in seen:
                    raise ValueError("duplicate_terminal_hour")
                counts = {target:int(row[target]) for target in TARGETS}
                if any(v<0 or v>100000 for v in counts.values()):
                    raise ValueError("invalid_count")
                seen.add(key)
                rows[terminal].append(dict(stamp=stamp,day=stamp.astimezone(MANILA).date(),kind=row["data_kind"],**counts))
            except (ValueError,KeyError,TypeError) as error:
                rejected[str(error)] += 1
    fingerprint = hashlib.sha256(source.read_bytes()).hexdigest()
    report = dict(status="insufficient_data",rejected=dict(rejected),terminals={})
    for terminal, samples in rows.items():
        days = Counter(r["day"] for r in samples)
        complete = sorted(day for day,count in days.items() if count==24)
        report["terminals"][terminal] = dict(recorded_hours=len(samples),complete_days=len(complete))
        if len(complete)<35:
            continue
        cutoff = complete[max(28,int(len(complete)*0.8))]
        training = sorted((r for r in samples if r["day"] in complete and r["day"]<cutoff),key=lambda r:r["stamp"])
        test = sorted((r for r in samples if r["day"] in complete and r["day"]>=cutoff),key=lambda r:r["stamp"])
        if len({r["day"] for r in test})<7:
            continue
        training_weekdays=sorted({r["day"].weekday() for r in training})
        holdout_weekdays=sorted({r["day"].weekday() for r in test})
        if len(training_weekdays)!=7 or len(holdout_weekdays)!=7:
            report["terminals"][terminal]["reason"]="Both training and test days must cover all seven weekdays."
            continue
        import numpy as np
        from sklearn.linear_model import LinearRegression
        from sklearn.metrics import mean_absolute_error
        x = np.array([features(r["stamp"]) for r in training])
        xt = np.array([features(r["stamp"]) for r in test])
        kind = "test_fixture" if any(r["kind"]=="test_fixture" for r in samples) else "attested_real_terminal_counts"
        for target in TARGETS:
            y, actual = np.array([r[target] for r in training]),np.array([r[target] for r in test])
            model = LinearRegression().fit(x,y)
            predicted = np.clip(model.predict(xt),0,100000)
            def bucket(r):
                local=r["stamp"].astimezone(MANILA)
                return local.weekday(),local.hour
            reference = defaultdict(list)
            for r in training:
                reference[bucket(r)].append(r[target])
            baseline = np.array([np.mean(reference[bucket(r)]) if reference[bucket(r)] else y.mean() for r in test])
            mae, base_mae = float(mean_absolute_error(actual,predicted)),float(mean_absolute_error(actual,baseline))
            metrics = dict(model_mae=mae,baseline_mae=base_mae,training_days=len({r["day"] for r in training}),holdout_days=len({r["day"] for r in test}),training_weekdays=training_weekdays,holdout_weekdays=holdout_weekdays,training_rows=len(training),holdout_rows=len(test),training_end=(training[-1]["stamp"]+timedelta(hours=1)).isoformat(),holdout_start=test[0]["stamp"].isoformat(),holdout_end=(test[-1]["stamp"]+timedelta(hours=1)).isoformat())
            artifact["models"].append(dict(schema_version=1,terminal_id=terminal,target=target,algorithm="LinearRegression",features=FEATURES,timezone="Asia/Manila",data_kind=kind,dataset_sha256=fingerprint,trained_at=datetime.now(timezone.utc).isoformat(),status="evaluated",eligible=bool(kind!="test_fixture" and mae<base_mae),version="terminal-"+fingerprint[:12],coefficients=model.coef_.tolist(),intercept=float(model.intercept_),metrics=metrics,validation_cases=[dict(features=f.tolist(),expected=float(p)) for f,p in zip(xt[:3],predicted[:3])]))
    if artifact["models"]:
        artifact["status"]="evaluated"
        artifact["reason"]="Only models that beat the chronological seasonal baseline may be activated."
        report["status"]="evaluated"
    else:
        artifact["reason"]="Each terminal needs at least 35 complete observed days: 28 training and 7 later test days. Missing hours are not zeros."
    artifact["report"]=report
    path.write_text(json.dumps(artifact,indent=2,allow_nan=False)+"\n",encoding="utf-8")
    return artifact

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_file",type=Path)
    parser.add_argument("--output",type=Path,default=Path(".artifacts/terminal-insights"))
    args=parser.parse_args()
    result=train(args.csv_file,args.output)
    print(json.dumps(result["report"],indent=2))
    raise SystemExit(2 if result["status"]=="untrained" else 0)
