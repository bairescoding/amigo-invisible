"""Genera el index.html que se sirve en GitHub Pages."""

import argparse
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
    marker = b"<!-- include: views/support.html -->\n"
    if source.count(marker) != 1:
        parser.exit(1, "index.html debe incluir exactamente un marcador de Soporte.\n")

    support = (root / "views/support.html").read_bytes()
    seo_marker = b"<!-- seo: pages-url -->"
    if source.count(seo_marker) != 1:
        parser.exit(1, "index.html debe incluir exactamente un marcador para la URL pública.\n")

    metadata = b""
    if args.url_publica is not None:
        url = urlsplit(args.url_publica)
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
            parser.error("--url-publica debe ser una URL HTTPS sin credenciales, consulta ni fragmento.")
        canonical = escape(args.url_publica.rstrip("/") + "/", quote=True)
        metadata = (
            f'<link rel="canonical" href="{canonical}">\n'
            f'<meta property="og:url" content="{canonical}">\n'
            f'<meta property="og:image" content="{canonical}assets/story/app-icon-512.png">\n'
            '<meta property="og:image:alt" content="Ícono de Amigo Invisible">'
        ).encode("utf-8")
    html = source.replace(seo_marker, metadata).replace(marker, support)
    if args.destino is None:
        sys.stdout.buffer.write(html)
        return

    args.destino.parent.mkdir(parents=True, exist_ok=True)
    args.destino.write_bytes(html)


if __name__ == "__main__":
    main()
