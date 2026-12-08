import importlib.util
import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("promote", Path(__file__).resolve().parents[1] / "supabase/ci/promover-edge-nativo.py")
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)

class Promotion(TestCase):
    def test_clean_source_ignores_artifacts_outside_edge_source(self):
        a = "a"*40
        with patch.object(ci, "sh", side_effect=[a, "", ""]) as git:
            self.assertTrue(ci.clean_source(Path("."), a))
            self.assertEqual(git.call_args_list[1].args[2:], ("--name-only", "HEAD", "--", "supabase/ci", "supabase/functions"))
        with patch.object(ci, "sh", side_effect=[a, "supabase/functions/edited.ts"]):
            self.assertFalse(ci.clean_source(Path("."), a))
        with patch.object(ci, "sh", side_effect=[a, "", "supabase/functions/untracked.ts"]):
            self.assertFalse(ci.clean_source(Path("."), a))

    def test_no_push_if_previous_did_not_finish(self):
        a, b = "a"*40, "b"*40
        with patch.object(ci, "remote_sha", side_effect=[a,b]), patch.object(ci, "sh", side_effect=["",json.dumps({"source_sha":b})]), patch.object(ci, "wait_for", side_effect=RuntimeError), patch.object(ci, "promote") as promote:
            with self.assertRaises(RuntimeError):
                ci.orchestrate(Path("."),a,None)
            promote.assert_not_called()

    def test_success_waits_for_previous_and_new(self):
        a, b = "a"*40, "b"*40
        with patch.object(ci, "remote_sha", side_effect=[a,b,a]), patch.object(ci, "sh", side_effect=["",json.dumps({"source_sha":b})]), patch.object(ci, "wait_for") as wait, patch.object(ci, "promote") as promote:
            ci.orchestrate(Path("."),a,None)
            self.assertEqual([c.args[0] for c in wait.call_args_list], [b,a])
            promote.assert_called_once_with(Path("."),b,a)
