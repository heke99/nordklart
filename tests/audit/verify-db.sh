#!/usr/bin/env bash
# Requires clean shell and npm ci for product in an isolated checkout.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../.."
mkdir -p "$here/results"
lab=$(mktemp -d /tmp/nk-pgreal.XXXXXXXX)
echo "Local test logs in $lab"
node "$here/local-env.cjs" > "$lab/vars"
source "$lab/vars"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE
export PGHOST=127.0.0.1 PGUSER=postgres PGDATABASE=postgres PGPASSWORD="$PGPASS" PGSSLMODE=disable
fail=0
for mode in direct upgrade; do
  if [[ "$mode" == direct ]]; then export PGPORT=58432 TZ=Europe/Stockholm; else export PGPORT=28741 TZ=UTC; fi
  export DATABASE_URL="postgresql://postgres:$PGPASS@127.0.0.1:$PGPORT/postgres"
  initdb -U postgres -D "$lab/$mode" --auth-host=scram-sha-256 --auth-local=trust --pwfile=<(echo "$PGPASS") -E UTF8 --locale=C.UTF-8
  pg_ctl -D "$lab/$mode" -o "-h 127.0.0.1 -p $PGPORT -k $lab -c shared_preload_libraries=pg_cron -c cron.launch_active_jobs=off -c wal_level=logical -c jit=off -c max_connections=175" -l "$lab/$mode.log" start
  trap 'pg_ctl -D "$lab/$mode" -m fast stop' EXIT
  if [[ "$mode" == direct ]]; then
    npm run test:pg:bootstrap > "$lab/bootstrap.log" 2>&1
    schema=schema
    suite=pg
  else
    psql -X -v ON_ERROR_STOP=1 -f tests/pg/bootstrap-plain-postgres.sql
    psql -X -v ON_ERROR_STOP=1 -f tests/pg/bootstrap.sql
    mkdir "$lab/before"
    files=(supabase/migrations/*.sql)
    cp "${files[@]:0:490}" "$lab/before/"
    node scripts/supabase-migrate.cjs up "$lab/before" > "$lab/before.log" 2>&1
    npm run db:migrate
    npm run check:migrations:db
    npm run db:migrate:status
    schema=schema-upgrade
    suite=pg-utc
  fi
  node scripts/schema-fingerprint.mjs summary | psql -XAtq -v ON_ERROR_STOP=1 > "$here/results/$schema.tsv"
  npm run test:pg -- --maxWorkers=1 --reporter=default --reporter=json --outputFile.json="$here/results/$suite.json" || fail=1
  pg_ctl -D "$lab/$mode" -m fast stop
  trap - EXIT
done
diff -u "$here/results/schema.tsv" "$here/results/schema-upgrade.tsv"
exit "$fail"
