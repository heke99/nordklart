#!/usr/bin/env bash
# Local synthetic data only. Run after journeys and before correction or purchase.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ "$PGHOST" == 127.0.0.1 && "$PGPORT" == 58433 && "$PGDATABASE" == postgres && "$PGUSER" == postgres && -n "$PGPASS" ]]
unset PGSERVICE PGSERVICEFILE PGHOSTADDR
[[ "$(psql -XAtq -c "select count(*) from companies where name='Testbolag A'")" == 1 ]]
[[ "$(psql -XAtq -c "select count(*) from journal_entries")" == 100121 ]]
lab=$(mktemp -d /tmp/nk-restore.XXXXXXXX)
echo "Temporary local copy in $lab"
fingerprint(){
  node ../../scripts/schema-fingerprint.mjs summary | psql -XAtq -v ON_ERROR_STOP=1
}
fingerprint > results/schema-web.tsv
psql -XAtq -f database.sql > results/quality.tsv
pg_dump -Fc -Z1 -f "$lab/fixture.dump"
export PGPORT=28742
initdb -U postgres -D "$lab/pg" --auth-host=scram-sha-256 --auth-local=trust --pwfile=<(echo "$PGPASS") -E UTF8 --locale=C.UTF-8
pg_ctl -D "$lab/pg" -o "-h 127.0.0.1 -p 28742 -k $lab -c shared_preload_libraries=pg_cron -c cron.launch_active_jobs=off -c wal_level=logical -c jit=off" -l "$lab/pg.log" start
trap 'pg_ctl -D "$lab/pg" -m fast stop' EXIT
psql -X -v ON_ERROR_STOP=1 -c 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE supabase_admin BYPASSRLS;'
pg_restore -d postgres --exit-on-error "$lab/fixture.dump"
psql -XAtq -f database.sql > results/restored.tsv
fingerprint > results/schema-restored.tsv
(echo 'SET search_path = "$user", public, extensions;'; node ../../scripts/schema-fingerprint.mjs summary) | psql -XAtq -v ON_ERROR_STOP=1 > results/schema-restored-path.tsv
diff -u results/quality.tsv results/restored.tsv
diff -u results/schema-web.tsv results/schema-restored-path.tsv
