"""Read-only candidate gate for a native Supabase deployment. Not wired into production."""
import json
import os
import re
import sys
from time import monotonic, sleep
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen


def decide(checks, sha, app_id, name, target, details_host):
    if not isinstance(checks, list):
        raise ValueError("GitHub no devolvió una lista de checks")
    hits = []
    for c in checks:
        if c.get("head_sha") != sha or c.get("name") != name or c.get("app", {}).get("id") != app_id:
            continue
        url = urlsplit(c.get("details_url") or "")
        # Known, verified target in the authenticated provider's evidence URL.
        if (url.scheme, url.netloc) != ("https", details_host) or target not in url.path.split("/"):
            continue
        hits.append(c)
    if not hits:
        return "pending"
    newest = max(hits, key=lambda c: c["id"])
    if newest.get("status") != "completed":
        return "pending"
    return "success" if newest.get("conclusion") == "success" else "failure"


def main(env):
    sha, repo = env["GITHUB_SHA"], env["GITHUB_REPOSITORY"]
    if not re.fullmatch(r"[a-f0-9]{40}", sha) or not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
        raise ValueError("Identificadores de GitHub inválidos")
    if env.get("GITHUB_REF") != "refs/heads/main":
        raise ValueError("Solo se verifica la rama main")
    target, host = env["SUPABASE_TARGET_REF"], env["SUPABASE_CHECK_HOST"]
    app_id, name = int(env["SUPABASE_CHECK_APP_ID"]), env["SUPABASE_CHECK_NAME"].strip()
    if (not re.fullmatch(r"[a-z0-9]{20}", target) or host != "supabase.com"
            or not name or app_id <= 0):
        raise ValueError("No se configuró una identidad y un destino de prueba verificados")
    token = env["GITHUB_TOKEN"]

    def github(path):
        req = Request("https://api.github.com/repos/" + repo + path, headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        })
        with urlopen(req, timeout=20) as r:
            return json.load(r)

    limit = monotonic() + 300
    while monotonic() < limit:
        if github("/git/ref/heads/main")["object"]["sha"] != sha:
            raise ValueError("main avanzó; no se publica el commit anterior")
        data = github("/commits/" + sha + "/check-runs?filter=latest&per_page=100&check_name=" + quote(name))
        if data.get("total_count", 0) > 100:
            raise ValueError("No se pudo evaluar la lista completa de checks")
        verdict = decide(data["check_runs"], sha, app_id, name, target, host)
        if verdict == "failure":
            raise ValueError("El proveedor reportó que falló el despliegue del commit")
        if verdict == "success":
            if github("/git/ref/heads/main")["object"]["sha"] != sha:
                raise ValueError("main avanzó durante la verificación")
            print("Check exacto, app y destino verificados; faltan las pruebas vivas del candidato.")
            return
        sleep(10)
    raise ValueError("No apareció el check del despliegue esperado; Pages debe permanecer bloqueado")


if __name__ == "__main__":
    try:
        main(os.environ)
    except Exception as error:
        print(f"Verificación detenida ({type(error).__name__}).", file=sys.stderr)
        sys.exit(1)
