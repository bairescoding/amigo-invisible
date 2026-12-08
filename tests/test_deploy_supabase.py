import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("deployment", ROOT / "supabase/ci/desplegar-api.py")
DEPLOY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DEPLOY)
ENV = {
    "SUPABASE_ACCESS_TOKEN": "test-token",
    "SUPABASE_URL": "https://testproject.supabase.co",
    "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_test",
    "GLOBAL_ADMIN_EMAIL": " Admin@example.test ",
    "PAGES_ORIGIN": "https://example.test",
}


class DeploymentTest(unittest.TestCase):
    def setUp(self):
        DEPLOY.configure(ENV)

    def test_missing_configuration(self):
        for name in ENV:
            with self.subTest(name=name), self.assertRaises(SystemExit):
                DEPLOY.configure({**ENV, name: ""})

    def test_admin_initialization_and_retry(self):
        absent = {"matches": False, "configured": False}
        matches = {"matches": True, "configured": True}
        with patch.object(DEPLOY, "read_database", side_effect=[absent, matches, matches, matches]):
            with patch.object(DEPLOY, "api") as api:
                DEPLOY.initialize_admin()
                DEPLOY.initialize_admin()
                api.assert_called_once()
                method, path, body = api.call_args.args
                self.assertEqual((method, path), ("POST", "database/query"))
                self.assertEqual(body["parameters"], ["admin@example.test"])
                self.assertIn("on conflict (singleton) do nothing", body["query"])

    def test_mismatched_admin_aborts_without_writing(self):
        with patch.object(DEPLOY, "read_database", return_value={"configured": True, "matches": False}):
            with patch.object(DEPLOY, "api") as api, self.assertRaisesRegex(SystemExit, "difiere"):
                DEPLOY.initialize_admin()
            api.assert_not_called()

    def test_baseline_empty_existing_and_mismatch(self):
        with tempfile.TemporaryDirectory() as directory:
            package = Path(directory)
            file = package / "20261206220000_linea_base.sql"
            sql = "select 1;"
            file.write_text(sql)
            name = file.stem + "_" + hashlib.sha256(sql.encode()).hexdigest()[:16]
            for applied, existing, adoption, expected in (
                ([], False, False, "POST"),
                ([], True, True, "PUT"),
                ([name], True, False, None),
            ):
                with self.subTest(applied=applied, existing=existing):
                    with patch.object(DEPLOY, "Path", return_value=package):
                        with patch.object(DEPLOY, "history", return_value=applied.copy()):
                            with patch.object(DEPLOY, "read_state", return_value={
                                "existing": existing, "verified": existing, "admin_config": existing,
                            }):
                                with patch.object(DEPLOY, "admin_matches") as admin:
                                    with patch.object(DEPLOY, "record_migration") as record:
                                        with patch.dict(DEPLOY.os.environ, {"ADOPT_BASELINE": str(adoption).lower()}):
                                            DEPLOY.apply_migrations()
                                        self.assertEqual(admin.call_count, int(existing))
                                        if expected:
                                            record.assert_called_once_with(expected, name, sql)
                                        else:
                                            record.assert_not_called()
                                        if existing:
                                            record.reset_mock()
                                            admin.side_effect = SystemExit("GLOBAL_ADMIN_EMAIL difiere")
                                            with self.assertRaisesRegex(SystemExit, "difiere"):
                                                DEPLOY.apply_migrations()
                                            record.assert_not_called()

    def test_preflight_permission_error_blocks_mutations(self):
        target = {"ref": "testproject", "status": "ACTIVE_HEALTHY"}
        settings = (200, None, {"mailer_autoconfirm": False, "external": {"email": True}})
        with patch.object(DEPLOY, "api", side_effect=[target, SystemExit("HTTP 403")]):
            with patch.object(DEPLOY, "request_site", return_value=settings):
                with patch.object(DEPLOY, "apply_migrations") as apply:
                    with self.assertRaisesRegex(SystemExit, "403"):
                        DEPLOY.deploy()
                    apply.assert_not_called()

    def test_protected_api_permissions(self):
        with patch.object(DEPLOY, "read_database", return_value={"safe": False}):
            with self.assertRaisesRegex(SystemExit, "permisos"):
                DEPLOY.verify_permissions()

    def test_edge_deployment_error_stops_verification(self):
        with patch.object(DEPLOY, "preflight", return_value=False):
            with patch.object(DEPLOY, "apply_migrations"), patch.object(DEPLOY, "initialize_admin"):
                with patch.object(DEPLOY.subprocess, "run", return_value=DEPLOY.subprocess.CompletedProcess([], 1)):
                    with patch.object(DEPLOY, "verify_api") as verify:
                        with self.assertRaisesRegex(SystemExit, "registrar-usuario"):
                            DEPLOY.deploy()
                        verify.assert_not_called()

    def test_missing_or_misconfigured_edge_fails(self):
        for response in ({}, {"slug": "registrar-usuario", "status": "ACTIVE", "verify_jwt": True}):
            with self.subTest(response=response), patch.object(DEPLOY, "verify_permissions"):
                with patch.object(DEPLOY, "api", return_value=response):
                    with self.assertRaisesRegex(SystemExit, "registrar-usuario"):
                        DEPLOY.verify_api()

    def test_edge_runtime_error_blocks_release(self):
        def metadata(_method, path):
            slug = path.split("/")[-1]
            return {"slug": slug, "status": "ACTIVE", "verify_jwt": DEPLOY.FUNCTIONS[slug]}

        with patch.object(DEPLOY, "verify_permissions"), patch.object(DEPLOY, "api", side_effect=metadata):
            with patch.object(DEPLOY, "request_site", side_effect=[
                (200, None, {"min_length": 8, "complex": True}),
                *[(503, None, {})] * 5,
            ]), patch.object(DEPLOY.time, "sleep"):
                with self.assertRaisesRegex(SystemExit, "preflight CORS"):
                    DEPLOY.verify_api()

    def test_preflight_preserves_existing_origin(self):
        target = {"ref": "testproject", "status": "ACTIVE_HEALTHY"}
        settings = (200, None, {"mailer_autoconfirm": False, "external": {"email": True}})
        digest = hashlib.sha256(ENV["PAGES_ORIGIN"].encode()).hexdigest()
        for secrets, needs_origin in (([], True), ([{"name": "AMIGO_SITE_ORIGIN", "value": digest}], False)):
            with patch.object(DEPLOY, "api", side_effect=[target, [], secrets]):
                with patch.object(DEPLOY, "read_database", return_value={"writable": True}):
                    with patch.object(DEPLOY, "request_site", return_value=settings):
                        self.assertIs(DEPLOY.preflight(), needs_origin)

    def test_pages_depends_on_supabase_job(self):
        workflow = (ROOT / ".github/workflows/pages.yml").read_text()
        _, supabase = workflow.split("\n  supabase:\n")
        supabase, pages = supabase.split("\n  pages:\n")
        self.assertNotIn("continue-on-error:", supabase)
        self.assertNotIn("SUPABASE_DEPLOY_EDGE_FUNCTIONS", supabase)
        self.assertIn("run: python3", supabase)
        self.assertIn("needs: [package, supabase, native_edge]", pages)
        self.assertIn("needs.supabase.result == 'success'", pages)
        self.assertIn("needs.native_edge.result == 'success'", pages)
        self.assertIn("Confirmar que terminó la promoción Edge anterior", supabase)
        self.assertIn("Confirmar que main sigue en el mismo commit", pages)
        self.assertNotIn("always()", pages)


if __name__ == "__main__":
    unittest.main()
