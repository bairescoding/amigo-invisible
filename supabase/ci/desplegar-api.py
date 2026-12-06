"""Apply the verified release artifact using the Supabase Management API."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def api(method, resource, body=None):
    data = json.dumps(body).encode() if body is not None else None
    request = Request(f"https://api.supabase.com/v1/projects/{project}/{resource}",
                      data=data, method=method, headers={
                          "Authorization": f"Bearer {token}",
                          "Content-Type": "application/json",
                      })
    try:
        with urlopen(request, timeout=150) as response:
            content = response.read()
            return json.loads(content) if content else None
    except HTTPError as error:
        raise SystemExit(f"Supabase rechazó {method} {resource} (HTTP {error.code}).") from None
    except (URLError, TimeoutError, ValueError):
        raise SystemExit(f"No se pudo confirmar {method} {resource}. Revisá el historial antes de repetir.") from None


def history():
    rows = api("GET", "database/migrations")
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise SystemExit("Supabase devolvió un historial de migraciones inesperado.")
    return [row.get("name") for row in rows]


def read_state():
    query = (Path(os.environ["GITHUB_WORKSPACE"]) / "supabase/ci/estado-linea-base.sql").read_text()
    return read_database(query)


def read_database(query, parameters=None):
    body = {"query": query, "read_only": True}
    if parameters is not None:
        body["parameters"] = parameters
    rows = api("POST", "database/query", body)
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
        raise SystemExit("No se pudo verificar el estado del esquema.")
    return rows[0]


def record_migration(method, name, sql):
    print(f"{'Aplicar' if method == 'POST' else 'Registrar'}: {name}", flush=True)
    api(method, "database/migrations", {"name": name, "query": sql})
    if history().count(name) != 1:
        raise SystemExit("La migración no aparece una única vez con el nombre esperado en Supabase.")


def deploy():
    package = Path("supabase/migrations")
    migrations = []
    for file in sorted(package.glob("*.sql")):
        source = file.read_bytes()
        digest = hashlib.sha256(source).hexdigest()[:16]
        migrations.append((f"{file.stem}_{digest}", source.decode("utf-8")))
    if not migrations or not migrations[0][0].startswith("20261206220000_linea_base_"):
        raise SystemExit("El artefacto no contiene la línea base esperada.")

    applied = history()
    expected = [name for name, _ in migrations]
    if len(applied) != len(set(applied)) or set(applied) != set(expected[:len(applied)]):
        raise SystemExit("El historial remoto difiere del artefacto. Verificá las migraciones antes de continuar.")

    state = read_state()
    adopt = os.environ.get("ADOPT_BASELINE") == "true"
    if not applied and state.get("existing") is True:
        if not adopt or state.get("verified") is not True:
            raise SystemExit("Verificá la instalación manual v1.18.10 y ejecutá el workflow con adopt_baseline.")
        name, sql = migrations[0]
        record_migration("PUT", name, sql)
        applied.append(name)
    elif adopt and state.get("existing") is not True:
        raise SystemExit("La adopción de línea base se usa únicamente en bases existentes.")

    for name, sql in migrations[len(applied):]:
        record_migration("POST", name, sql)

    admin = read_database(
        "select exists(select 1 from amigo.global_admin_config where singleton and email=lower(btrim($1::text))) as matches",
        [email],
    )
    if admin.get("matches") is not True:
        raise SystemExit("Configurá en Supabase el administrador global indicado en GLOBAL_ADMIN_EMAIL.")
    print("Migraciones registradas y administrador global verificado.")


if __name__ == "__main__":
    token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
    url = re.fullmatch(r"https://([a-z0-9]+)\.supabase\.co", os.environ.get("SUPABASE_URL", ""))
    if not token or not url:
        sys.exit("Configurá SUPABASE_ACCESS_TOKEN y SUPABASE_URL para el proyecto.")
    email = os.environ.get("GLOBAL_ADMIN_EMAIL", "").strip()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or email.lower().endswith(".invalid"):
        sys.exit("Configurá GLOBAL_ADMIN_EMAIL con el correo del administrador.")
    project = url[1]
    deploy()
