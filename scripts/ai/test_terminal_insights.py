"""Software-only count fixtures; never exported to production."""
import csv
import json
import tempfile
import unittest
from datetime import datetime,timedelta,timezone
from pathlib import Path
from train_terminal_insights import train

class TerminalTrainingTests(unittest.TestCase):
    def write(self,root,rows):
        path=root/"fixture.csv"
        with path.open("w",newline="",encoding="utf-8") as handle:
            writer=csv.DictWriter(handle,fieldnames=["terminal_id","hour_start","boardings","verified_bus_arrivals","data_kind"])
            writer.writeheader();writer.writerows(rows)
        return path

    def rows(self,days=35):
        start=datetime(2026,1,1,tzinfo=timezone(timedelta(hours=8)))
        return [dict(terminal_id="00000000-0000-4000-8000-000000000010",hour_start=(start+timedelta(hours=h)).isoformat(),boardings=h%24,verified_bus_arrivals=(h%24)//4,data_kind="test_fixture") for h in range(days*24)]

    def test_empty_and_partial_days_do_not_fabricate_zeros(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            result=train(self.write(root,[]),root/"out")
            self.assertEqual(result["status"],"untrained")
            self.assertEqual(result["models"],[])
            result=train(self.write(root,self.rows()[:34*24+23]),root/"out")
            self.assertEqual(result["report"]["terminals"]["00000000-0000-4000-8000-000000000010"]["complete_days"],34)
            self.assertFalse(result["models"])

    def test_fixtures_are_evaluated_but_never_eligible(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            result=train(self.write(root,self.rows()),root/"out")
            self.assertEqual(len(result["models"]),2)
            for model in result["models"]:
                self.assertFalse(model["eligible"])
                self.assertEqual(model["metrics"]["training_days"],28)
                self.assertEqual(model["metrics"]["holdout_days"],7)
                self.assertLessEqual(model["metrics"]["training_end"],model["metrics"]["holdout_start"])
                for case in model["validation_cases"]:
                    predicted=max(0,min(100000,model["intercept"]+sum(c*x for c,x in zip(model["coefficients"],case["features"]))))
                    self.assertAlmostEqual(predicted,case["expected"])
            result=train(self.write(root,[]),root/"out")
            self.assertEqual(json.loads((root/"out/terminal-models.json").read_text())["models"],[])

    def test_future_and_unverified_hours_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            rows=self.rows(1)
            rows[0]["data_kind"]="simulated"
            rows[1]["hour_start"]="2100-01-01T00:00:00+00:00"
            result=train(self.write(root,rows),root/"out")
            self.assertEqual(result["report"]["rejected"],{"unverified_source":1,"invalid_hour":1})
            self.assertFalse(result["models"])

if __name__=="__main__":unittest.main()
