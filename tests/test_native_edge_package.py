import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

spec = importlib.util.spec_from_file_location("edge_only", Path(__file__).resolve().parents[1] / "supabase/ci/empaquetar-edge-nativo.py")
edge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edge)


class Package(TestCase):
    def test_package_has_no_migrations_seed_or_secrets(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            src, out = root / "source", root / "target"
            for slug in edge.JWT:
                f = src / "supabase" / "functions" / slug / "index.ts"
                f.parent.mkdir(parents=True)
                f.write_text('const headers = {"Cache-Control":"no-store",};')
            loose = src / "supabase"
            (loose / "seed.sql").write_text("Never include")
            (loose / "migrations").mkdir()
            (loose / ".env").write_text("Never include")
            edge.package(src, out, "a"*40)
            self.assertEqual({p.name for p in (out / "supabase").iterdir()}, {"functions", "config.toml"})
            self.assertIn("enabled = false", (out / "supabase" / "config.toml").read_text())
            self.assertIn("source_sha", (out / "edge-source.json").read_text())
            with self.assertRaises(ValueError):
                edge.package(src, out, "a"*40)
            (loose / "functions" / ".env").write_text("Never include")
            with self.assertRaises(ValueError):
                edge.package(src, root / "unsafe", "a"*40)
