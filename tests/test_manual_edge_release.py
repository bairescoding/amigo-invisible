from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

spec = spec_from_file_location("amigo_ci_manual", Path(__file__).resolve().parents[1] / "supabase/ci/desplegar-api.py")
ci = module_from_spec(spec)
spec.loader.exec_module(ci)

class TestManualEdges(TestCase):
    def setUp(self):
        self.env = {"GITHUB_SHA": "a"*40, "EDGE_VERIFIED_SHA": "a"*40,
                    "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch"}

    def test_requires_explicit_attestation_for_this_commit_and_main(self):
        for key, value in (("GITHUB_REF", "refs/heads/test"), ("GITHUB_EVENT_NAME", "push"),
                           ("EDGE_VERIFIED_SHA", "b"*40), ("EDGE_VERIFIED_SHA", "")):
            with self.subTest(key=key, value=value), patch.object(ci, "read_state") as state:
                with self.assertRaises(SystemExit):
                    ci.deploy_with_manual_edges(dict(self.env, **{key: value}))
                state.assert_not_called()

    def test_push_reaches_read_only_preflight_only_on_matching_attestation(self):
        env = dict(self.env, GITHUB_EVENT_NAME="push", EDGE_AUTOMATIC_VERIFIED_SHA=self.env["GITHUB_SHA"])
        with patch.object(ci, "read_state", return_value={"existing": False}) as state:
            with self.assertRaisesRegex(SystemExit, "ya tenga esquema"):
                ci.deploy_with_manual_edges(env)
            state.assert_called_once()

    def test_blocks_uninitialized_target_before_migrations(self):
        with patch.object(ci, "read_state", return_value={"existing": False}), patch.object(ci, "apply_migrations") as migrate:
            with self.assertRaises(SystemExit):
                ci.deploy_with_manual_edges(self.env)
            migrate.assert_not_called()

    def test_checks_restrictive_auth_and_edges_before_migrations_and_rechecks_after(self):
        for phase in ("auth", "before", "after", "ok"):
            with (
                self.subTest(phase=phase),
                patch.object(ci, "read_state", return_value={"existing": True, "admin_config": True}),
                patch.object(ci, "admin_matches", return_value=True),
                patch.object(ci, "request_site", return_value=(200, None, {
                    "mailer_autoconfirm": phase == "auth", "external": {"email": True}
                })),
                patch.object(ci, "apply_migrations") as migrate,
                patch.object(ci, "verify_permissions") as permissions,
                patch.object(ci, "verify_public_api") as edge,
                patch.object(ci, "api") as management,
            ):
                if phase == "before":
                    edge.side_effect = SystemExit
                elif phase == "after":
                    edge.side_effect = [None, SystemExit]
                if phase == "ok":
                    ci.deploy_with_manual_edges(self.env)
                else:
                    with self.assertRaises(SystemExit):
                        ci.deploy_with_manual_edges(self.env)
                if phase in ("before", "auth"):
                    migrate.assert_not_called()
                    permissions.assert_not_called()
                else:
                    migrate.assert_called_once()
                    permissions.assert_called_once()
                    self.assertEqual(edge.call_count, 2)
                management.assert_not_called()
