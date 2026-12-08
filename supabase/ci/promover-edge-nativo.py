"""Publish an Edge-only package on the branch watched by the native Supabase app."""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

spec = importlib.util.spec_from_file_location("pack", Path(__file__).with_name("empaquetar-edge-nativo.py"))
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)

REF = "refs/heads/deploy/supabase-edge"
MAIN = "refs/heads/main"
SHA = re.compile(r"[0-9a-f]{40}")


def sh(root, *args, **kw):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True, **kw).strip()


def remote_sha(root, ref):
    raw = sh(root, "ls-remote", "--refs", "origin", ref).split()
    if len(raw) != 2 or raw[1] != ref or not SHA.fullmatch(raw[0]):
        raise RuntimeError(f"Missing or ambiguous ref: {ref}")
    return raw[0]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def validate(url, origin, key):
    if (not re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co", url)
            or not re.fullmatch(r"https://[a-z0-9.-]+", origin)
            or not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", key)):
        raise ValueError("Invalid target settings")


def probes(env):
    url = env["SUPABASE_URL"].rstrip("/")
    origin = env["PAGES_ORIGIN"].rstrip("/")
    key = env["SUPABASE_PUBLISHABLE_KEY"]
    validate(url, origin, key)
    opener = build_opener(NoRedirect())

    def req(slug, method, request_origin, auth=None):
        headers = {"apikey": key, "Origin": request_origin,
                   "Content-Type": "application/json"}
        if method == "OPTIONS":
            headers.update({"Access-Control-Request-Method": "POST",
                            "Access-Control-Request-Headers": "authorization,apikey,content-type"})
        if auth:
            headers["Authorization"] = auth
        request = Request(f"{url}/functions/v1/{slug}", method=method, headers=headers,
                          data=b"{}" if method == "POST" else None)
        try:
            answer = opener.open(request, timeout=5)
        except HTTPError as err:
            answer = err
        except (URLError, TimeoutError, OSError):
            return 0, None, None, b""
        with answer:
            return (answer.code, answer.headers.get("Access-Control-Allow-Origin"),
                    answer.headers.get("X-Amigo-Edge-Release"), answer.read(1024))

    def compatible(slug, jwt, sha):
        if req(slug, "OPTIONS", origin)[:3] != (204, origin, sha):
            return False
        if req(slug, "OPTIONS", "https://amigo-ci.invalid")[:2] != (403, origin):
            return False
        result = req(slug, "POST", origin)
        if jwt:
            return result[0] == 401 and req(slug, "POST", origin, "Bearer invalid-token")[0] == 401
        try:
            return result[:3] == (400, origin, sha) and json.loads(result[3]) == {"code": "invalid_input"}
        except ValueError:
            return False

    return compatible


def wait_for(expected, compatible, seconds=165):
    limit = monotonic() + seconds
    while monotonic() < limit:
        if all(compatible(slug, jwt, expected) for slug, jwt in pack.JWT.items()):
            return
        sleep(6)
    raise RuntimeError("Edge Functions no confirmaron el paquete esperado; no se publica ni se promueve otra revisión.")


def promote(root, base, sha):
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / "stage"
        pack.package(root, stage / "edge-release", sha)
        index_env = {**os.environ, "GIT_INDEX_FILE": str(Path(tmp) / "index")}
        sh(root, "--work-tree=" + str(stage), "add", "--", ".", env=index_env)
        tree = sh(root, "write-tree", env=index_env)
        nxt = sh(root, "-c", "user.name=Amigo Invisible CI", "-c",
                 "user.email=amigo-ci@users.noreply.github.com",
                 "commit-tree", tree, "-p", base, "-m", f"Edge release for {sha}")
    if remote_sha(root, MAIN) != sha or remote_sha(root, REF) != base:
        raise RuntimeError("Cambió la punta de main o de la rama de entrega.")
    sh(root, "push", "origin", f"{nxt}:{REF}")
    if remote_sha(root, REF) != nxt:
        raise RuntimeError("No se verificó la promoción.")


def orchestrate(root, sha, compatible):
    if remote_sha(root, MAIN) != sha:
        raise RuntimeError("main cambió antes de la promoción.")
    base = remote_sha(root, REF)
    sh(root, "fetch", "--no-tags", "origin", base)
    manifest = json.loads(sh(root, "show", f"{base}:edge-release/edge-source.json"))
    previous = manifest.get("source_sha", "")
    if not SHA.fullmatch(previous):
        raise RuntimeError("La rama de entrega no tiene una revisión válida.")
    # An earlier timeout leaves this branch pointing at that release. Don't
    # enqueue a concurrent deploy until the prior one is actually serving.
    wait_for(previous, compatible)
    if previous != sha:
        promote(root, base, sha)
        wait_for(sha, compatible)
    if remote_sha(root, MAIN) != sha:
        raise RuntimeError("main cambió durante la verificación; no se publica.")
    print("Las tres Edge Functions sirven el commit exacto y pasaron los controles.")


def clean_source(root, sha):
    return (sh(root, "rev-parse", "HEAD") == sha
            and not sh(root, "diff", "--name-only", "HEAD", "--", "supabase/ci", "supabase/functions")
            and not sh(root, "ls-files", "--others", "--exclude-standard", "--", "supabase/functions"))


def main():
    sha = os.environ["GITHUB_SHA"]
    if (not SHA.fullmatch(sha) or os.environ.get("GITHUB_EVENT_NAME") != "push"
            or os.environ.get("GITHUB_REF") != MAIN):
        raise ValueError("Solo se permite promover un push de main.")
    root = Path(sh(Path.cwd(), "rev-parse", "--show-toplevel"))
    if not clean_source(root, sha):
        raise RuntimeError("La copia local no coincide con el commit aprobado.")
    if len(sys.argv) > 1:
        if sys.argv[1:] != ["--check-previous"]:
            raise ValueError("Unknown promotion option")
        base = remote_sha(root, REF)
        sh(root, "fetch", "--no-tags", "origin", base)
        previous = json.loads(sh(root, "show", f"{base}:edge-release/edge-source.json")).get("source_sha", "")
        if not SHA.fullmatch(previous):
            raise RuntimeError("La rama de entrega no tiene una revisión válida.")
        wait_for(previous, probes(os.environ))
        if remote_sha(root, MAIN) != sha:
            raise RuntimeError("main cambió durante la verificación inicial.")
        return
    orchestrate(root, sha, probes(os.environ))


if __name__ == "__main__":
    main()
