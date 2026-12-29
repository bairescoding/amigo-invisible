"""Comprueba el artefacto que se publica en Pages y su portabilidad."""
import importlib.util
import shutil
import subprocess
import tempfile
from pathlib import Path
from unittest import TestCase

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("seo", ROOT / "tools/seo.py")
seo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seo)


class Seo(TestCase):
    def build(self, url, token=""):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        site = Path(directory.name)
        for name in ("assets", "scripts", "styles"):
            shutil.copytree(ROOT / name, site / name)
        for name in ("privacidad.html", "manifest.webmanifest"):
            shutil.copy(ROOT / name, site / name)
        subprocess.run(["python3", str(ROOT / "tools/ensamblar-sitio.py"), str(site / "index.html"),
                        "--url-publica", url], check=True)
        seo.prepare(site, url, token)
        return site

    def test_official(self):
        site = self.build(seo.OFFICIAL_URL)
        page = seo.Page((site / "index.html").read_text())
        self.assertEqual(page.metadata["google-site-verification"], [seo.OFFICIAL_VERIFICATION])
        self.assertFalse((site / "robots.txt").exists())
        self.assertIn('href="./privacidad.html"', (site / "index.html").read_text())

    def test_fork(self):
        url = "https://fork.example.org/regalos/"
        site = self.build(url)
        html = (site / "index.html").read_text()
        self.assertNotIn(seo.OFFICIAL_URL, html)
        self.assertNotIn(seo.OFFICIAL_VERIFICATION, html)
        self.assertFalse((site / "robots.txt").exists())

    def test_root_domain_with_own_verification(self):
        url = "https://regalos.example.org/"
        site = self.build(url, "token_del_fork")
        self.assertIn(f"Sitemap: {url}sitemap.xml", (site / "robots.txt").read_text())
        self.assertIn("token_del_fork", (site / "index.html").read_text())
        self.assertNotIn(seo.OFFICIAL_VERIFICATION, (site / "index.html").read_text())

    def test_bad_canonical_and_missing_asset_fail(self):
        url = "https://fork.example.org/app/"
        site = self.build(url)
        (site / seo.SOCIAL_IMAGE).unlink()
        with self.assertRaisesRegex(ValueError, "Falta la imagen"):
            seo.verify(site, url, "")
        shutil.copy(ROOT / seo.SOCIAL_IMAGE, site / seo.SOCIAL_IMAGE)
        index = site / "index.html"
        index.write_text(index.read_text().replace(f'href="{url}"', 'href="https://incorrecto.example/"'))
        with self.assertRaisesRegex(ValueError, "Canonical incorrecta"):
            seo.verify(site, url, "")

    def test_url_validation(self):
        for url in ("http://example.org", "https://example.org?a=b", "https://user@example.org/",
                    "https://example.org/#x", "https://example.org/../x"):
            with self.assertRaises(ValueError):
                seo.base_url(url)
