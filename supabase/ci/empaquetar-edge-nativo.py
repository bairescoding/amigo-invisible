"""Construct a native Supabase working directory containing Edge Functions only."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess

JWT = {"registrar-usuario": False, "compactar-base": True, "restablecer-contrasena": True}


def package(source, destination, sha):
    if not re.fullmatch(r"[a-f0-9]{40}", sha):
        raise ValueError("Invalid source SHA")
    target = destination / "supabase"
    if target.exists() or destination.is_symlink():
        raise ValueError("Use an empty destination")
    functions = source / "supabase" / "functions"
    if functions.is_symlink() or not functions.is_dir():
        raise ValueError("Missing source functions")
    allowed_roots = set(JWT) | {"_shared"}
    if any(p.name not in allowed_roots or not p.is_dir() for p in functions.iterdir()):
        raise ValueError("Unexpected function directory")
    for slug in JWT:
        if not (functions / slug / "index.ts").is_file():
            raise ValueError(f"Missing entrypoint: {slug}")
    for path in functions.rglob("*"):
        if path.is_symlink() or (path.is_file() and (path.suffix not in {".ts", ".json", ".jsonc", ".lock"}
                 or path.name.startswith("."))):
            raise ValueError(f"Unexpected package file: {path.name}")
    destination.mkdir(parents=True, exist_ok=True)
    shutil.copytree(functions, target / "functions")
    lines = ['project_id = "amigo-invisible-edge"', '', '[db.seed]', 'enabled = false', '']
    for slug, enabled in JWT.items():
        lines += [f"[functions.{slug}]", f"verify_jwt = {str(enabled).lower()}", ""]
    (target / "config.toml").write_text("\n".join(lines), encoding="utf-8")
    stamp = '"X-Amigo-Edge-Release": "' + sha + '",'
    for slug in JWT:
        entry = target / "functions" / slug / "index.ts"
        code = entry.read_text(encoding="utf-8")
        anchor = '"Cache-Control":"no-store",'
        # Stamp each deployed handler, not a separate health endpoint.
        if code.count(anchor) != 1 or "X-Amigo-Edge-Release" in code:
            raise ValueError(f"Can't unambiguously stamp the response headers of {slug}")
        entry.write_text(code.replace(anchor, anchor + "\n  " + stamp), encoding="utf-8")
    (destination / "edge-source.json").write_text(json.dumps({"source_sha": sha}) + "\n", encoding="utf-8")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("destination", type=Path)
    args = ap.parse_args()
    source = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip())
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=source, text=True).strip()
    if subprocess.check_output(["git", "status", "--porcelain", "--", "supabase/functions"], cwd=source, text=True):
        ap.error("Commit the Edge Functions before packaging")
    package(source, args.destination, sha)
