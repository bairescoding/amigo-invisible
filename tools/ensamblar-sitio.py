"""Genera el index.html que se sirve en GitHub Pages."""

import argparse
import json
import re
import sys
from html import escape
from pathlib import Path
from urllib.parse import urlsplit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destino", type=Path, nargs="?")
    parser.add_argument("--url-publica", help="URL base de la instalación de GitHub Pages")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    source = (root / "index.html").read_bytes()
    marker_pattern = re.compile(rb"<!-- include: (views/[a-zA-Z0-9_-]+\.html) -->\n")
    markers = list(marker_pattern.finditer(source))
    if source.count(b"<!-- include:") != len(markers):
        parser.exit(1, "index.html contiene un marcador de vista inválido.\n")
    names = [match.group(1) for match in markers]
    if len(names) != len(set(names)) or not {b"views/support.html", b"views/admin.html"}.issubset(names):
        parser.exit(1, "index.html debe incluir Soporte y Administración exactamente una vez, sin vistas duplicadas.\n")

    views = {}
    for name in names:
        path = root / name.decode("ascii")
        if not path.is_file() or path.resolve().parent != (root / "views").resolve():
            parser.exit(1, f"Vista inexistente o inválida: {path.name}\n")
        views[name] = path.read_bytes()
        if b"<!-- include:" in views[name]:
            parser.exit(1, f"No se admiten inclusiones anidadas: {path.name}\n")

    seo_marker = b"<!-- seo: pages-url -->"
    if source.count(seo_marker) != 1:
        parser.exit(1, "index.html debe incluir exactamente un marcador para la URL pública.\n")

    metadata = b""
    if args.url_publica is not None:
        url = urlsplit(args.url_publica)
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
            parser.error("--url-publica debe ser una URL HTTPS sin credenciales, consulta ni fragmento.")
        canonical = escape(args.url_publica.rstrip("/") + "/", quote=True)
        structured = json.dumps({
            "@context": "https://schema.org",
            "@type": "WebApplication",
            "name": "Amigo Invisible",
            "url": args.url_publica.rstrip("/") + "/",
            "applicationCategory": "LifestyleApplication",
            "operatingSystem": "Web",
            "inLanguage": "es-AR",
            "description": "Organizá sorteos de amigo invisible online para Navidad, en familia o con amigos.",
        }, ensure_ascii=False).replace("<", "\\u003c")
        metadata = (
            f'<script type="application/ld+json">{structured}</script>\n'
            f'<link rel="canonical" href="{canonical}">\n'
            f'<meta property="og:url" content="{canonical}">\n'
            f'<meta property="og:image" content="{canonical}assets/story/app-icon-512.png">\n'
            '<meta property="og:image:alt" content="Ícono de Amigo Invisible">'
        ).encode("utf-8")
    html = marker_pattern.sub(lambda match: views[match.group(1)], source.replace(seo_marker, metadata))
    if args.destino is None:
        sys.stdout.buffer.write(html)
        return

    args.destino.parent.mkdir(parents=True, exist_ok=True)
    args.destino.write_bytes(html)


if __name__ == "__main__":
    main()
