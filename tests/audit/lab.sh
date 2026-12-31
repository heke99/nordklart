#!/usr/bin/env bash
# Run in a clean shell without real service credentials. This creates a new, private lab only.
set -euo pipefail
umask 077
# The peak run shares this temporary cluster between Auth and PostgREST.
case ${AUDIT_PEAK_LAB:-0} in
  0) connections=175 ;;
  1) connections=320 ;;
  *) echo 'AUDIT_PEAK_LAB must be 0 or 1' >&2; exit 2 ;;
esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
for program in git node npm psql initdb pg_ctl curl postgrest auth; do command -v "$program" >/dev/null; done
: "${AUTH_MIGRATIONS:?Absolute path to GoTrue v2.177.0 migrations required}"
test -f "$AUTH_MIGRATIONS/20220224000811_update_auth_functions.up.sql"
lab=$(mktemp -d /tmp/nordklart.XXXXXXXX)
echo "Lab $lab"
mkdir "$lab/source"
git -C "$repo" archive HEAD | tar -xf - -C "$lab/source"
cd "$lab/source"
node "$here/local-env.cjs" > "$lab/vars"
cat >> "$lab/vars" <<'ENV'
unset PGSERVICE PGSERVICEFILE PGHOSTADDR
export PGUSER=postgres PGDATABASE=postgres PGHOST=127.0.0.1 PGPORT=58433 PGPASSWORD="$PGPASS" PGSSLMODE=disable
export DATABASE_URL="postgresql://postgres:$PGPASS@127.0.0.1:58433/postgres"
export GOTRUE_DB_DRIVER=postgres GOTRUE_DB_DATABASE_URL="$DATABASE_URL?search_path=auth" GOTRUE_DB_NAMESPACE=auth
export GOTRUE_API_HOST=127.0.0.1 GOTRUE_API_PORT=58434 API_EXTERNAL_URL="$NEXT_PUBLIC_SUPABASE_URL" GOTRUE_SITE_URL="$NEXT_PUBLIC_APP_URL"
export GOTRUE_JWT_SECRET="$LOCAL_SECRET" GOTRUE_JWT_EXP=7200 GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
export GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=false GOTRUE_DISABLE_SIGNUP=false GOTRUE_LOG_LEVEL=warn
export GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=58436 GOTRUE_SMTP_ADMIN_EMAIL=local@audit.example.org
# Leave room for PostgREST and the audit driver during 250 concurrent reads.
# GoTrue 2.177 otherwise allows an unlimited number of database connections.
export GOTRUE_DB_MAX_POOL_SIZE=32 GOTRUE_DB_MAX_IDLE_POOL_SIZE=16
export GOTRUE_MAILER_TEMPLATES_CONFIRMATION=http://127.0.0.1:58437/signup AUDIT_SIE_ARCHIVE=1
export PGRST_DB_URI="$DATABASE_URL" PGRST_JWT_SECRET="$LOCAL_SECRET" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=58435 PGRST_DB_MAX_ROWS=1000 PGRST_DB_POOL=24
ENV
source "$lab/vars"
export GOTRUE_DB_MIGRATIONS_PATH="$AUTH_MIGRATIONS"
# Refuse to attach to an existing lab.
node -e 'for(const port of [3420,58431,58433,58434,58435,58436,58437]) require("node:net").createServer().listen(port,"127.0.0.1",function(){this.close()})'
initdb -U postgres -D "$lab/pg" --auth-host=scram-sha-256 --auth-local=trust --pwfile=<(echo "$PGPASS") -E UTF8 --locale=C.UTF-8
pg_ctl -D "$lab/pg" -o "-h 127.0.0.1 -p 58433 -k $lab -c shared_preload_libraries=pg_cron -c cron.launch_active_jobs=off -c wal_level=logical -c jit=off -c max_connections=$connections" -l "$lab/pg.log" start
processes=()
cleanup(){
  for pid in "${processes[@]}"; do kill "$pid" 2>/dev/null || true; done
  pg_ctl -D "$lab/pg" -m fast stop
}
trap cleanup EXIT
wait_for(){
  for i in {1..100}; do if curl --max-time 3 -fs "$1" -o /dev/null; then return 0; fi; sleep 1; done
  echo "Did not start $1" >&2
  return 1
}
psql -X -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA auth'
auth > "$lab/auth.log" 2>&1 &
processes+=("$!")
wait_for http://127.0.0.1:58434/health
for file in tests/pg/bootstrap-plain-postgres.sql tests/pg/bootstrap.sql supabase/migrations/*.sql; do
  psql -Xq -v ON_ERROR_STOP=1 -f "$file" >> "$lab/migrations.log" 2>&1
done
# The plain Postgres fixture supplies stubs. The browser stack needs the original Auth functions.
sed 's/{{ index .Options "Namespace" }}/auth/g' "$AUTH_MIGRATIONS/20220224000811_update_auth_functions.up.sql" | psql -Xq -v ON_ERROR_STOP=1
postgrest > "$lab/rest.log" 2>&1 &
processes+=("$!")
node "$here/gateway.mjs" > "$lab/gateway.log" 2>&1 &
processes+=("$!")
wait_for http://127.0.0.1:58431/auth/v1/health
if [[ "${1:-}" == "--check-database" ]]; then
  wait_for http://127.0.0.1:58435/
  node scripts/schema-fingerprint.mjs summary | psql -XAtq -v ON_ERROR_STOP=1 > "$lab/schema.tsv"
  if [[ -f "$repo/docs/audits/system/underlag/schema-web.txt" ]]; then
    diff -u "$repo/docs/audits/system/underlag/schema-web.txt" "$lab/schema.tsv"
  fi
  echo "Database and gateway ready"
  exit 0
fi
npm ci --no-fund --no-audit > "$lab/install.log" 2>&1
npm run setup:extensions >> "$lab/install.log" 2>&1
VERCEL=1 npm run build > "$lab/build.log" 2>&1
node node_modules/next/dist/bin/next start -p 3420 -H 127.0.0.1 > "$lab/server.log" 2>&1 &
processes+=("$!")
wait_for http://127.0.0.1:3420/login
echo "Ready. In a separate shell run source $lab/vars"
wait "${processes[-1]}"
