import importlib.util
from pathlib import Path
from unittest import TestCase

spec = importlib.util.spec_from_file_location("native", Path(__file__).resolve().parents[1] / "supabase/ci/esperar-check-nativo.py")
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)

class NativeGate(TestCase):
    sha, target = "a"*40, "b"*20
    def run_check(self, **change):
        return dict({"id": 1, "head_sha": self.sha, "name": "Observed native check",
                     "app": {"id": 73}, "status": "completed", "conclusion": "success",
                     "details_url": "https://supabase.com/dashboard/project/"+self.target+"/deployments"}, **change)
    def decide(self, checks):
        return native.decide(checks, self.sha, 73, "Observed native check", self.target, "supabase.com")
    def test_exact_sha_and_verified_identity(self):
        self.assertEqual(self.decide([self.run_check()]), "success")
    def test_rejects_positive_check_for_other_commit_provider_or_target(self):
        for delta in (dict(head_sha="c"*40), dict(app={"id": 74}),
                      dict(details_url="https://supabase.com/dashboard/project/"+"c"*20),
                      dict(details_url="https://supabase.com.example.com/project/"+self.target),
                      dict(name="Other check")):
            with self.subTest(delta=delta):
                self.assertEqual(self.decide([self.run_check(**delta)]), "pending")
    def test_cannot_fall_back_to_older_success(self):
        older = self.run_check()
        for conclusion in ("failure", "cancelled", "neutral", "skipped"):
            self.assertEqual(self.decide([older, self.run_check(id=2, conclusion=conclusion)]), "failure")
        self.assertEqual(self.decide([older, self.run_check(id=2, status="in_progress")]), "pending")
    def test_no_evidence(self):
        self.assertEqual(self.decide([]), "pending")
