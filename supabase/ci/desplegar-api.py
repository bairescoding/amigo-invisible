"""Apply the verified release artifact using the Supabase Management API."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.parse import urlsplit
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


CI_DIRECTORY = Path(__file__).resolve().parent

FUNCTIONS = {
    "registrar-usuario": False,
    "compactar-base": True,
    "restablecer-contrasena": True,
}


def api(method, resource="", body=None):
    path = f"/{resource}" if resource else ""

    data = json.dumps(body).encode() if body is not None else None
    request = Request(f"https://api.supabase.com/v1/projects/{project}{path}",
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
    query = (CI_DIRECTORY / "estado-linea-base.sql").read_text(encoding="utf-8")
    return read_database(query)


def read_database(query, parameters=None, *, read_only=True):
    body = {"query": query, "read_only": read_only}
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


def admin_matches():
    state = read_database(
        "select coalesce((select email = $1::text from amigo.global_admin_config where singleton), false) as matches,"
        " exists(select 1 from amigo.global_admin_config where singleton) as configured",
        [email],
    )
    if state.get("configured") is True and state.get("matches") is not True:
        raise SystemExit("GLOBAL_ADMIN_EMAIL difiere de la configuración existente. Revisá el destino y el correo.")
    return state.get("matches") is True


def initialize_admin():
    if not admin_matches():
        # El correo queda reservado. Auth y amigo_is_admin deciden si la sesión puede usar el rol.
        api("POST", "database/query", {
            "query": (CI_DIRECTORY / "inicializar-administrador.sql").read_text(encoding="utf-8"),
            "parameters": [email],
            "read_only": False,
        })
    if not admin_matches():
        raise SystemExit("No se pudo confirmar el administrador global.")


def request_site(path, *, method="GET", origin=None, body=None, authorization=None):
    headers = {"apikey": key}
    if origin:
        headers["Origin"] = origin
    if method == "OPTIONS":
        headers.update({"Access-Control-Request-Method": "POST",
                        "Access-Control-Request-Headers": "apikey, authorization, content-type"})
    if body is not None:
        headers["Content-Type"] = "application/json"
    if authorization:
        headers["Authorization"] = authorization
    request = Request(url + path, method=method, headers=headers, data=body)
    try:
        try:
            response = urlopen(request, timeout=15)
        except HTTPError as error:
            response = error
        with response:
            payload = response.read()
            return response.code, response.headers.get("Access-Control-Allow-Origin"), json.loads(payload) if payload else {}
    except (URLError, TimeoutError, ValueError):
        return 0, None, {}


def preflight():
    target = api("GET")
    if target.get("ref") != project or target.get("status") != "ACTIVE_HEALTHY":
        raise SystemExit("Supabase no confirmó que el proyecto de destino esté activo.")
    status, _, settings = request_site("/auth/v1/settings")
    if status != 200 or settings.get("mailer_autoconfirm") is not False:
        raise SystemExit("Verificá la clave publicable del proyecto y habilitá la confirmación de correo en Auth.")
    if not settings.get("external", {}).get("email"):
        raise SystemExit("Habilitá el proveedor Email para el acceso con usuario y contraseña.")
    # El endpoint de escritura comprueba el permiso de Database Query con un SELECT.
    database = read_database("select not current_setting('transaction_read_only')::boolean as writable",
                             read_only=False)
    if database.get("writable") is not True:
        raise SystemExit("El acceso de Management API a PostgreSQL es de solo lectura.")
    api("GET", "functions")
    secrets = api("GET", "secrets")
    if not isinstance(secrets, list):
        raise SystemExit("No se pudo verificar la configuración de Edge Functions.")
    existing = [item.get("value") for item in secrets if item.get("name") == "AMIGO_SITE_ORIGIN"]
    digest = hashlib.sha256(origin.encode()).hexdigest()
    if existing and existing not in ([digest], [origin], [origin + "/"],
                                       [hashlib.sha256((origin + "/").encode()).hexdigest()]):
        raise SystemExit("AMIGO_SITE_ORIGIN difiere del origen de Pages. Revisá el destino y la configuración.")
    return not existing


def apply_migrations():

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
    if state.get("admin_config") is True:
        admin_matches()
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

    print("Migraciones verificadas.")


def deploy_functions(set_origin):
    if set_origin:
        api("POST", "secrets", [{"name": "AMIGO_SITE_ORIGIN", "value": origin}])
    for slug, verify_jwt in FUNCTIONS.items():
        command = ["supabase", "functions", "deploy", slug, f"--remote={project}", "--use-api", "--yes"]
        if not verify_jwt:
            command.append("--no-verify-jwt")
        result = subprocess.run(command, cwd=Path.cwd(), stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=180)
        if result.returncode:
            raise SystemExit(f"Falló el despliegue de {slug}. Revisá los permisos de Edge Functions y la compilación.")


def verify_permissions():
    checks = read_database("""
        select not has_table_privilege('anon', 'amigo.global_admin_config', 'SELECT, INSERT, UPDATE, DELETE')
           and not has_table_privilege('authenticated', 'amigo.global_admin_config', 'SELECT, INSERT, UPDATE, DELETE')
           and not has_function_privilege('anon', 'public.amigo_is_admin()', 'EXECUTE')
           and has_function_privilege('authenticated', 'public.amigo_is_admin()', 'EXECUTE')
           and not has_function_privilege('anon', 'public.amigo_signup_budget()', 'EXECUTE')
           and not has_function_privilege('authenticated', 'public.amigo_signup_budget()', 'EXECUTE')
           and has_function_privilege('service_role', 'public.amigo_signup_budget()', 'EXECUTE') as safe
    """)
    if checks.get("safe") is not True:
        raise SystemExit("Los permisos del administrador o del registro no coinciden con los esperados.")


def verify_public_api():
    def eventually(check, label):
        for attempt in range(5):
            if check():
                return
            if attempt < 4:
                time.sleep(3)
        raise SystemExit(f"No se pudo verificar {label}.")

    def policy():
        status, _, data = request_site("/rest/v1/rpc/amigo_password_policy")
        return status == 200 and type(data.get("min_length")) is int and type(data.get("complex")) is bool

    eventually(policy, "la política de contraseñas en Data API")
    for slug, verify_jwt in FUNCTIONS.items():
        path = f"/functions/v1/{slug}"
        eventually(lambda: request_site(path, method="OPTIONS", origin=origin)[:2] == (204, origin),
                   f"el preflight CORS de {slug}")
        if verify_jwt:
            eventually(lambda: request_site(path, method="POST", origin=origin, body=b"{}")[0] == 401,
                       f"el rechazo de solicitudes sin sesión en {slug}")
            eventually(lambda: request_site(path, method="POST", origin=origin, body=b"{}",
                                            authorization="Bearer invalid-token")[0] == 401,
                       f"el rechazo de JWT inválidos en {slug}")
        else:
            eventually(lambda: request_site(path, method="POST", origin=origin, body=b"{}")
                       == (400, origin, {"code": "invalid_input"}), f"la validación de {slug}")
        eventually(lambda: request_site(path, method="OPTIONS", origin="https://amigo-ci.invalid")
                   == (403, origin, {"code": "forbidden"}), f"el rechazo de otro origen en {slug}")
        print(f"Verificada: {slug}")


def verify_api():
    verify_permissions()
    for slug, verify_jwt in FUNCTIONS.items():
        info = api("GET", f"functions/{slug}")
        if info.get("slug") != slug or info.get("status") != "ACTIVE" or info.get("verify_jwt") is not verify_jwt:
            raise SystemExit(f"{slug} falta, está inactiva o tiene una configuración JWT inesperada.")
    verify_public_api()


def deploy_with_manual_edges(env):
    """Migrate only an initialized target; Edge deployment is an operator step."""
    sha = env.get("GITHUB_SHA", "")
    event = env.get("GITHUB_EVENT_NAME")
    attested = event == "workflow_dispatch" or (
        event == "push" and env.get("EDGE_AUTOMATIC_VERIFIED_SHA") == sha
    )
    if (not attested or env.get("GITHUB_REF") != "refs/heads/main"
            or not re.fullmatch(r"[0-9a-f]{40}", sha)
            or env.get("EDGE_VERIFIED_SHA", "").strip() != sha):
        raise SystemExit("Confirmá primero las Edge Functions del commit exacto de main.")
    state = read_state()
    if state.get("existing") is not True or state.get("admin_config") is not True or not admin_matches():
        raise SystemExit("El modo manual exige que el proyecto ya tenga esquema y administrador configurados.")
    status, _, settings = request_site("/auth/v1/settings")
    if (status != 200 or settings.get("mailer_autoconfirm") is not False
            or not settings.get("external", {}).get("email")):
        raise SystemExit("Verificá la clave publicable y la configuración de Auth del destino.")
    # Before any migration, verify the independently deployed functions without mutating data.
    verify_public_api()
    apply_migrations()
    verify_permissions()
    verify_public_api()


def apply_native_migrations(env):
    if env.get("GITHUB_EVENT_NAME") != "push" or env.get("GITHUB_REF") != "refs/heads/main":
        raise SystemExit("La promoción nativa exige un push a main.")
    state = read_state()
    if state.get("existing") is not True or state.get("admin_config") is not True or not admin_matches():
        raise SystemExit("La promoción nativa requiere un destino inicializado y verificado.")
    status, _, settings = request_site("/auth/v1/settings")
    if (status != 200 or settings.get("mailer_autoconfirm") is not False
            or not settings.get("external", {}).get("email")):
        raise SystemExit("No se confirmó la configuración de Auth del destino.")
    apply_migrations()
    verify_permissions()


def configure(env):
    global project, token, email, key, url, origin
    token = env.get("SUPABASE_ACCESS_TOKEN", "").strip()
    url = env.get("SUPABASE_URL", "").strip()
    target = re.fullmatch(r"https://([a-z0-9]+)\.supabase\.co", url)
    if not token or not target:
        raise SystemExit("Configurá SUPABASE_ACCESS_TOKEN y SUPABASE_URL para el proyecto.")
    project = target[1]
    email = env.get("GLOBAL_ADMIN_EMAIL", "").strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or email.endswith(".invalid"):
        raise SystemExit("Configurá GLOBAL_ADMIN_EMAIL con el correo del administrador.")
    key = env.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", key) or key == "sb_publishable_REEMPLAZAR":
        raise SystemExit("Configurá SUPABASE_PUBLISHABLE_KEY con la clave publicable del proyecto.")
    site = urlsplit(env.get("PAGES_ORIGIN", ""))
    if (site.scheme != "https" or not re.fullmatch(r"[a-zA-Z0-9.-]+", site.netloc)
            or site.path not in ("", "/") or site.query or site.fragment):
        raise SystemExit("GitHub Pages debe estar configurado con un origen HTTPS.")
    origin = f"https://{site.netloc.lower()}"


def deploy():
    set_origin = preflight()
    apply_migrations()
    initialize_admin()
    deploy_functions(set_origin)
    verify_api()


if __name__ == "__main__":
    configure(os.environ)
    mode = os.environ.get("SUPABASE_DEPLOY_MODE", "automated")
    if mode == "manual_edges":
        deploy_with_manual_edges(os.environ)
    elif mode == "native_migrations":
        apply_native_migrations(os.environ)
    elif mode == "automated":
        deploy()
    else:
        raise SystemExit("Modo de despliegue de Supabase inválido.")
