"""Genera el index.html que se sirve en GitHub Pages."""

import argparse
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destino", type=Path, nargs="?")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    source = (root / "index.html").read_bytes()
    marker = b"<!-- include: views/support.html -->\n"
    if source.count(marker) != 1:
        parser.exit(1, "index.html debe incluir exactamente un marcador de Soporte.\n")

    support = (root / "views/support.html").read_bytes()
    html = source.replace(marker, support)
    if args.destino is None:
        sys.stdout.buffer.write(html)
        return

    args.destino.parent.mkdir(parents=True, exist_ok=True)
    args.destino.write_bytes(html)


if __name__ == "__main__":
    main()
