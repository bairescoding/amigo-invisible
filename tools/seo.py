"""Metadatos y artefactos SEO portables para la publicación estática."""
import argparse
import json
import os
import re
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET

SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
SOCIAL_IMAGE = "assets/story/social-card.png"
OFFICIAL_URL = "https://bairescoding.github.io/amigo-invisible/"
# Token público histórico; no se incorpora a forks ni a otros dominios.
OFFICIAL_VERIFICATION = "_kiHQMjgZ0bvlackNHwne3kEYoVw6msRtSRaOxUXEME"


def base_url(value):
    parsed = urlsplit(value)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
        or parsed.query or parsed.fragment or any(char.isspace() for char in value)
        or any(part in (".", "..") for part in unquote(parsed.path).split("/"))):
        raise ValueError("La URL pública debe ser HTTPS y no tener credenciales, consulta ni fragmento.")
    return value.rstrip("/") + "/"


def homepage_metadata(url):
    url = base_url(url)
    canonical = escape(url, quote=True)
    structured = json.dumps({
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": "Amigo Invisible",
        "url": url,
        "applicationCategory": "LifestyleApplication",
        "operatingSystem": "Web",
        "inLanguage": "es-AR",
        "description": "Organizá sorteos de amigo invisible online para Navidad, en familia o con amigos.",
    }, ensure_ascii=False).replace("<", "\\u003c")
    return (
        f'<script type="application/ld+json">{structured}</script>\n'
        f'<link rel="canonical" href="{canonical}">\n'
        f'<meta property="og:url" content="{canonical}">\n'
        f'<meta property="og:image" content="{canonical}{SOCIAL_IMAGE}">\n'
        '<meta property="og:image:width" content="1200">\n'
        '<meta property="og:image:height" content="630">\n'
        '<meta property="og:image:alt" content="Sorteo de amigo invisible online · Baires Coding">\n'
        '<meta name="twitter:card" content="summary_large_image">'
    )


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.canonical = []
        self.metadata = {}
        self.links = []
        self.h1 = 0
        self.feed(html)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "link" and attrs.get("rel") == "canonical":
            self.canonical.append(attrs.get("href"))
        elif tag in ("a", "link", "img", "script"):
            link = attrs.get("href") or attrs.get("src")
            if link:
                self.links.append(link)
        if tag == "meta":
            key = attrs.get("name") or attrs.get("property")
            if key:
                self.metadata.setdefault(key, []).append(attrs.get("content"))
        if tag == "h1":
            self.h1 += 1


def check(condition, message):
    if not condition:
        raise ValueError(message)


def verify(site, url, verification):
    url = base_url(url)
    for name, canonical in (("index.html", url), ("privacidad.html", url + "privacidad.html")):
        html = (site / name).read_text(encoding="utf-8")
        page = Page(html)
        check("<!-- seo:" not in html and "<!-- include:" not in html, f"Marcadores sin resolver en {name}")
        check(page.canonical == [canonical], f"Canonical incorrecta o duplicada: {name}")
        check(page.h1 == 1, f"Se requiere un H1 estable: {name}")
        check(len(page.metadata.get("description", [])) == 1, f"Descripción ausente o duplicada: {name}")
        check(not any("noindex" in (content or "").lower() for content in page.metadata.get("robots", [])),
              f"Página pública con noindex: {name}")
        if name == "index.html":
            check(page.metadata.get("og:url") == [url], "og:url no coincide con canonical")
            check(page.metadata.get("og:image") == [url + SOCIAL_IMAGE], "Imagen social incorrecta")
            check((site / SOCIAL_IMAGE).is_file(), "Falta la imagen social")
            check(page.metadata.get("google-site-verification", []) == ([verification] if verification else []),
                  "Verificación de Google incorrecta o duplicada")
            structured = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
            check(structured is not None and json.loads(structured[1]).get("url") == url, "JSON-LD incorrecto")
        for link in page.links:
            target = urlsplit(link)
            if target.scheme or target.netloc or not target.path:
                continue
            check(not target.path.startswith("/"), f"Ruta absoluta no portable: {link}")
            path = site / unquote(target.path)
            check(path.resolve().is_relative_to(site.resolve()), f"Ruta fuera del artefacto: {link}")
            if path.is_dir():
                path = path / "index.html"
            check(path.is_file(), f"Recurso no publicado: {link}")
    root = ET.parse(site / "sitemap.xml").getroot()
    check(root.tag == f"{{{SITEMAP_NS}}}urlset", "Sitemap XML inválido")
    check([loc.text for loc in root.findall(f"{{{SITEMAP_NS}}}url/{{{SITEMAP_NS}}}loc")] == [url],
          "Sitemap debe contener únicamente la portada canónica")
    robots = site / "robots.txt"
    if urlsplit(url).path == "/":
        check(robots.read_text(encoding="utf-8") == f"User-agent: *\nAllow: /\nSitemap: {url}sitemap.xml\n",
              "robots.txt incorrecto para la raíz del dominio")
    else:
        check(not robots.exists(), "robots.txt de un subdirectorio no tiene alcance sobre el dominio")
    print("SEO validado:", url)


def prepare(site, value, verification=""):
    url = base_url(value)
    verification = verification.strip() or (OFFICIAL_VERIFICATION if url == OFFICIAL_URL else "")
    check(not verification or re.fullmatch(r"[A-Za-z0-9_-]+", verification), "Token de verificación inválido")
    index = site / "index.html"
    html = index.read_text(encoding="utf-8")
    if verification:
        check(html.count("</head>") == 1, "Cabecera HTML inválida")
        html = html.replace("</head>", f'<meta name="google-site-verification" content="{escape(verification)}">\n</head>', 1)
    index.write_text(html, encoding="utf-8")
    privacy = site / "privacidad.html"
    html = privacy.read_text(encoding="utf-8")
    marker = "<!-- seo: privacy-url -->"
    check(html.count(marker) == 1, "La política de privacidad debe contener un marcador canónico")
    privacy.write_text(html.replace(marker, f'<link rel="canonical" href="{escape(url + "privacidad.html", quote=True)}">'), encoding="utf-8")
    (site / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<urlset xmlns="{SITEMAP_NS}">\n  <url><loc>{escape(url)}</loc></url>\n</urlset>\n',
        encoding="utf-8",
    )
    if urlsplit(url).path == "/":
        (site / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {url}sitemap.xml\n", encoding="utf-8")
    verify(site, url, verification)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sitio", type=Path)
    parser.add_argument("--url-publica", required=True)
    args = parser.parse_args()
    try:
        prepare(args.sitio, args.url_publica, os.environ.get("GOOGLE_SITE_VERIFICATION", ""))
    except (ValueError, OSError, ET.ParseError) as exc:
        parser.exit(1, f"SEO: {exc}\n")
