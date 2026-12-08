import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from catalog import Catalog, current_display_rules
from contract import ApiError
from display_tasks import create_task, get_task, update_task
from storage import Database


class DisplayVersionsTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.old = {"version": "2026-11-24", "importedAt": "2026-11-24T01:00:00Z"}
        self.new = {"version": "2026-12-04", "importedAt": "2026-12-04T01:00:00Z"}
        (self.root / "display.json").write_text(json.dumps({"rules": self.new,
            "versions": {v["version"]: v for v in [self.old, self.new]}}), encoding="utf-8")
        self.catalog = Catalog(self.root)
        self.db = Database(self.root / "db")
        self.db.initialize()
        self.db.initialize_workbench()
        self.rules = Mock()
        self.request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(
            catalog=self.catalog, db=self.db, rules=self.rules)))

    def test_date_query_legacy_inference_and_invalid_dates(self):
        self.assertEqual(current_display_rules(self.request)["version"], "2026-12-04")
        self.assertEqual(current_display_rules(self.request, "2026-11-24"), self.old)
        self.assertEqual(self.catalog.select_display_rules(saved_at="2026-12-04T08:00:00+08:00"), self.old)
        self.assertEqual(self.catalog.select_display_rules(saved_at="2026-12-04T10:00:00+08:00"), self.new)
        for value in ["20261204", "2026-02-30", "2026-12-05"]:
            with self.assertRaises(ApiError):
                current_display_rules(self.request, value)

    def test_task_creation_explicit_date_and_invalid_date_does_not_write(self):
        self.rules.run.return_value = {"name": "虚构", "market": "domestic", "siStyle": "SI2.0",
                                      "ruleVersion": "2026-11-24", "state": {"tables": [], "edits": {}}}
        created = create_task(self.request, {})
        self.assertEqual(created["state"]["edits"]["ruleVersion"], "2026-11-24")
        self.rules.run.return_value = {**self.rules.run.return_value, "ruleVersion": "2026-12-05"}
        with self.assertRaises(ApiError):
            create_task(self.request, {})
        with self.db.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM display_tasks").fetchone()[0], 1)

    def test_default_view_uses_registered_version_photo_ids(self):
        canonical = {**self.new, "photos": [{"url": "/files/registered"}]}
        (self.root / "display.json").write_text(json.dumps({
            "rules": {**self.new, "photos": [{"url": "/files/import-only"}]},
            "versions": {self.new["version"]: canonical},
        }), encoding="utf-8")
        self.assertEqual(Catalog(self.root).select_display_rules()["photos"], canonical["photos"])

    def test_rename_and_old_client_state_keep_inferred_version(self):
        with self.db.connect(write=True) as db:
            db.execute("INSERT INTO display_tasks(id,name,market,siStyle,state,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)",
                       ("legacy", "旧任务", "domestic", "SI1.0", json.dumps({"tables": [], "edits": {}}),
                        "2026-11-26T00:00:00Z", "2026-11-26T00:00:00Z"))
        self.assertEqual(get_task(self.request, "legacy")["state"]["edits"]["ruleVersion"], "2026-11-24")
        self.rules.run.return_value = {"name": "改名"}
        renamed = update_task(self.request, "legacy", {}, "1")
        self.assertEqual(renamed["state"]["edits"]["ruleVersion"], "2026-11-24")
        self.rules.run.return_value = {"state": {"tables": [], "edits": {}}}
        saved = update_task(self.request, "legacy", {}, "2")
        self.assertEqual(saved["state"]["edits"]["ruleVersion"], "2026-11-24")
        self.rules.run.return_value = {"state": {"tables": [], "edits": {"ruleVersion": "2026-12-05"}}}
        with self.assertRaises(ApiError):
            update_task(self.request, "legacy", {}, "3")
        self.assertEqual(get_task(self.request, "legacy")["revision"], 3)
