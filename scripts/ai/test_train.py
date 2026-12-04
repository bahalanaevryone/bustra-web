"""Synthetic fixtures test plumbing only; they are not production model evaluation evidence."""
import csv
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from train import FEATURES, chronological_split, load_rows, train

FIELDS = ["bus_id", "origin_terminal_id", "destination_terminal_id", "trip_id", "remaining_road_distance_m", "routing_minutes", "speed_kmh", "observed_at", "actual_arrival_at", "actual_remaining_minutes"]


class TrainingTests(unittest.TestCase):
    def write(self, directory, rows):
        path = directory / "fixture.csv"
        with path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=FIELDS)
            writer.writeheader()
            writer.writerows({"bus_id":"SYNTHETIC-BUS", "origin_terminal_id":"SYNTHETIC-ORIGIN", "destination_terminal_id":"SYNTHETIC-DESTINATION", **r} for r in rows)
        return path

    def test_empty_data_produces_no_claims_or_trained_artifact(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            result = train(self.write(root, []), root / "output")
            self.assertEqual(result["status"], "insufficient_data")
            self.assertNotIn("model_mae_minutes", result)
            self.assertFalse((root / "output/model.joblib").exists())

    def test_split_purges_whole_trips_with_future_labels(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        rows = [dict(trip=str(i), observed=start+timedelta(days=i), arrived=start+timedelta(days=i, minutes=10)) for i in range(10)]
        rows[0]["arrived"] = start+timedelta(days=9)
        training, test = chronological_split(rows)
        self.assertNotIn("0", [r["trip"] for r in training])
        self.assertTrue(max(r["arrived"] for r in training) < min(r["observed"] for r in test))

    def test_invalid_csv_schema_does_not_leave_an_eligible_artifact(self):
        import json
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            output=root/"output"
            output.mkdir()
            (output/"model.json").write_text('{"eligible":true}')
            (output/"model.joblib").write_bytes(b"STALE TEST ARTIFACT")
            bad=root/"bad.csv"
            bad.write_text("trip_id,actual_minutes\nfixture,4\n")
            result=train(bad,root/"output")
            self.assertEqual(result["status"],"invalid_dataset")
            self.assertIn("required CSV columns",result["reason"])
            self.assertFalse(json.loads((root/"output/model.json").read_text())["eligible"])
            self.assertNotIn("model_mae_minutes",result)
            self.assertFalse((output/"model.joblib").exists())

    def test_duplicate_and_future_arrivals_are_excluded_with_reasons(self):
        observed=datetime(2026,1,1,tzinfo=timezone.utc)
        valid=dict(trip_id="SYNTHETIC-TEST-ONLY",remaining_road_distance_m=1500,routing_minutes=4,speed_kmh=30,observed_at=observed.isoformat(),actual_arrival_at=(observed+timedelta(minutes=5)).isoformat(),actual_remaining_minutes=5)
        with tempfile.TemporaryDirectory() as temp:
            diagnostics={}
            rows,ignored=load_rows(self.write(Path(temp),[valid,{**valid,"remaining_road_distance_m":1510},{**valid,"observed_at":"2100-01-01T00:00:00Z","actual_arrival_at":"2100-01-01T00:05:00Z"}]),diagnostics)
            self.assertEqual((len(rows),ignored),(1,2))
            self.assertEqual(diagnostics,{"duplicate_observation":1,"future_timestamp":1})

    def test_training_and_export_on_explicit_test_fixture(self):
        import json
        import joblib
        import numpy as np
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        rows = []
        for trip in range(30):
            for step in range(4):
                observed = start+timedelta(days=trip, minutes=step)
                actual = 6-step
                rows.append(dict(trip_id=f"SYNTHETIC-TEST-{trip}", remaining_road_distance_m=3000-step*500, routing_minutes=10-step, speed_kmh=0 if step==3 else 30, observed_at=observed.isoformat(), actual_arrival_at=(observed+timedelta(minutes=actual)).isoformat(), actual_remaining_minutes=actual))
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            csv_path = self.write(root, rows)
            metrics = train(csv_path, root / "output", random_forest=True)
            self.assertEqual(metrics["training_trips"], 24)
            self.assertEqual(metrics["holdout_trips"], 6)
            artifact = json.loads((root / "output/model.json").read_text())
            self.assertEqual(artifact["features"], FEATURES)
            self.assertEqual(artifact["data_kind"], "test_fixture")
            self.assertFalse(artifact["eligible"])
            with (root/"output/holdout-predictions.csv").open(newline="") as handle:
                predictions=list(csv.DictReader(handle))
            for row in predictions:
                if float(row["actual_minutes"]) == 3:
                    self.assertEqual(row["ai_supported"], "False")
                    self.assertEqual(row["served_minutes"], row["routing_minutes"])
            loaded, _ = load_rows(csv_path)
            x = np.array([loaded[0]["x"]])
            prediction = artifact["intercept"] + sum((v-m)/s*c for v, m, s, c in zip(x[0], artifact["mean"], artifact["scale"], artifact["coefficients"]))
            self.assertAlmostEqual(prediction, joblib.load(root / "output/model.joblib").predict(x)[0])
            rows[0]["actual_remaining_minutes"] = 999
            invalid, ignored = load_rows(self.write(root, rows))
            self.assertEqual((ignored, len(invalid)), (1, 119))


if __name__ == "__main__":
    unittest.main()
