#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_DB_URL:?Configurá el secreto SUPABASE_DB_URL}"
: "${SUPABASE_URL:?Configurá la variable SUPABASE_URL}"
: "${GLOBAL_ADMIN_EMAIL:?Configurá el secreto GLOBAL_ADMIN_EMAIL}"

# Comprueba el destino sin escribir la URI privada en el log.
python3 - <<'PY'
import os, re
from urllib.parse import urlsplit, parse_qs, unquote

project = re.fullmatch(r"https://([a-z0-9]+)\.supabase\.co", os.environ["SUPABASE_URL"])
database = urlsplit(os.environ["SUPABASE_DB_URL"])
ref = project[1] if project else ""
direct = database.hostname == f"db.{ref}.supabase.co"
pooler = (database.hostname or "").endswith(".pooler.supabase.com") and unquote(database.username or "").endswith("." + ref)
sslmode = parse_qs(database.query).get("sslmode", ["require"])
if not ref or database.scheme not in ("postgres", "postgresql") or not database.password or \
        database.port not in (None, 5432) or not (direct or pooler) or \
        sslmode not in (["require"], ["verify-ca"], ["verify-full"]):
    raise SystemExit("SUPABASE_DB_URL debe apuntar al PostgreSQL directo o Session pooler del mismo proyecto, con SSL.")
email = os.environ["GLOBAL_ADMIN_EMAIL"].strip()
if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or email.lower().endswith(".invalid"):
    raise SystemExit("Configurá GLOBAL_ADMIN_EMAIL con el correo real del administrador.")
PY
export PGSSLMODE=require
export PGCONNECT_TIMEOUT=10
baseline=20261206220000
sql() {
  psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"
}

migration_table=$(sql -Atc "select to_regclass('supabase_migrations.schema_migrations') is not null")
history=0
baseline_recorded=0
if [[ "$migration_table" == "t" ]]; then
  read -r history baseline_recorded < <(sql -At -F ' ' -c \
    "select count(*),count(*) filter (where version='$baseline') from supabase_migrations.schema_migrations")
fi
existing=$(sql -Atc "select to_regnamespace('amigo') is not null or to_regclass('public.amigo_profiles') is not null")
if [[ "$baseline_recorded" == "0" && "$existing" == "t" ]]; then
  if [[ "${ADOPT_BASELINE:-false}" != "true" || "$history" != "0" ]]; then
    echo 'La base existente requiere verificar y registrar la línea base de v1.18.10 antes del primer despliegue.' >&2
    exit 1
  fi
  sql -f "$GITHUB_WORKSPACE/supabase/ci/verificar-linea-base.sql"
  supabase migration repair "$baseline" --status applied --remote="$SUPABASE_DB_URL" --yes
elif [[ "${ADOPT_BASELINE:-false}" == "true" && "$existing" != "t" ]]; then
  echo 'La adopción de línea base se usa únicamente en bases existentes.' >&2
  exit 1
fi

supabase db push --remote="$SUPABASE_DB_URL" --dry-run --skip-vault
supabase db push --remote="$SUPABASE_DB_URL" --yes --skip-vault
if [[ $(sql -Atc "select count(*) from supabase_migrations.schema_migrations where version='$baseline'") != "1" ]]; then
  echo 'Supabase no registró la línea base de la aplicación.' >&2
  exit 1
fi
sql -v admin_email="$GLOBAL_ADMIN_EMAIL" <<'SQL'
begin;
insert into amigo.global_admin_config(singleton,email)
values(true,lower(btrim(:'admin_email')))
on conflict(singleton) do update set email=excluded.email
where amigo.global_admin_config.email is distinct from excluded.email;
commit;
SQL
