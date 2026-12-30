#!/usr/bin/env bash
# Disposable database on a local socket only. Run from repository root.
set -euo pipefail
[[ "${PGHOST:-}" =~ ^/[A-Za-z0-9_./-]+$ && "${PGPORT:-}" =~ ^[0-9]+$ ]]
dir=$(mktemp -d)
db="audit_gap_${BASHPID}_${RANDOM}"
export PGUSER=postgres PGSSLMODE=disable
createdb -h "$PGHOST" -p "$PGPORT" "$db"
trap 'dropdb -h "$PGHOST" -p "$PGPORT" "$db"; rm -f "$dir"/*.sql; rmdir "$dir"' EXIT
export SUPABASE_DB_URL="postgresql://postgres@localhost:$PGPORT/$db?host=${PGHOST//\//%2F}"
export DATABASE_URL="$SUPABASE_DB_URL"
sql() { psql -XAtq -h "$PGHOST" -p "$PGPORT" -d "$db" -v ON_ERROR_STOP=1 -c "$1"; }
runner() { node scripts/supabase-migrate.cjs "$1" "$dir"; }
first=20260925131001_seed.sql
gap=20260925142001_update.sql
last=20260927100000_later.sql
next=20261001100000_next.sql
echo 'create table probe as select i, 3 as rev from generate_series(1,108) i;' > "$dir/$first"
echo 'update probe set rev = 4;' > "$dir/$gap"
echo 'create table later (id int);' > "$dir/$last"
PGOPTIONS='-c default_transaction_read_only=on' runner status >/dev/null
[[ $(sql "select to_regclass('public.nordklart_schema_migrations') is null") = t ]]
echo 'OK read-only status on an empty database'
runner up >/dev/null
[[ $(sql 'select count(*) from probe where rev=4') = 108 ]]
runner up >/dev/null
echo 'create table pending (id int);' > "$dir/$next"
runner status >/dev/null
runner up >/dev/null
[[ $(sql 'select count(*) from nordklart_schema_migrations') = 4 ]]
echo 'OK fresh install, replay, pending suffix'
sql "delete from nordklart_schema_migrations where version='$gap'; update probe set rev=3;"
errors=0
for cmd in status up; do
  if output=$(runner "$cmd" 2>&1) || [[ "$output" != *"gap"* || "$output" != *"$gap"* ]]; then
    echo "FAIL $cmd missed gap"; errors=1
  fi
done
untouched=$(sql 'select count(*) from probe where rev=3')
echo "Unchanged probe rows $untouched/108"
[[ "$untouched" = 108 && $(sql 'select count(*) from nordklart_schema_migrations') = 3 && $errors = 0 ]]
echo 'OK gap detected before mutation'
sql "update nordklart_schema_migrations set checksum='' where version='$last';"
for cmd in status up; do
  if output=$(runner "$cmd" 2>&1) || [[ "$output" != *"Checksum mismatch"*"$last"* ]]; then
    echo "FAIL $cmd missed changed checksum"; exit 1
  fi
done
[[ $(sql 'select count(*) from probe where rev=3') = 108 ]]
echo 'OK gap plus later checksum mismatch'
