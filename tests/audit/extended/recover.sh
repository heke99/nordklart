#!/usr/bin/env bash
# Start the previous disposable build on a restored cluster after the original stack stops.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
source_tree=$(realpath "${1:?Supply the lab source directory}")
copy=$(realpath "${2:?Supply the restored pg directory}")
[[ "$copy" =~ ^/tmp/nk-restore\.[a-zA-Z0-9]+/pg$ && -O "$copy" && -O "$source_tree" ]]
[[ "$PGHOST" == 127.0.0.1 && "$PGPORT" == 58433 && "$NEXT_PUBLIC_SUPABASE_URL" == http://127.0.0.1:58431 ]]
[[ "$PGDATABASE" == postgres && "$PGUSER" == postgres && "$GOTRUE_API_HOST" == 127.0.0.1 && "$GOTRUE_SMTP_HOST" == 127.0.0.1 ]]
[[ -f "$source_tree/.next/BUILD_ID" && -f "$copy/PG_VERSION" && -f "$here/../results/extended/restored.tsv" ]]
unset PGHOSTADDR PGSERVICE PGSERVICEFILE
node -e 'for(const port of [3420,58431,58433,58434,58435]) require("node:net").createServer().listen(port,"127.0.0.1",function(){this.close()})'
dir=$(dirname "$copy")
pg_ctl -D "$copy" -o "-h 127.0.0.1 -p 58433 -k $dir -c shared_preload_libraries=pg_cron -c cron.launch_active_jobs=off -c wal_level=logical -c jit=off" -l "$dir/recovery.log" start
processes=()
cleanup(){
  for pid in "${processes[@]}"; do kill "$pid" 2>/dev/null || true; done
  pg_ctl -D "$copy" -m fast stop
}
trap cleanup EXIT
export GOTRUE_DB_MIGRATIONS_PATH="${AUTH_MIGRATIONS:?Specify GoTrue migrations}"
export GOTRUE_DB_DATABASE_URL="postgresql://postgres:$PGPASS@127.0.0.1:58433/postgres?search_path=auth"
export PGRST_DB_URI="postgresql://postgres:$PGPASS@127.0.0.1:58433/postgres"
cd "$source_tree"
auth > "$dir/auth.log" 2>&1 &
processes+=("$!")
postgrest > "$dir/rest.log" 2>&1 &
processes+=("$!")
node "$here/../gateway.mjs" > "$dir/gateway.log" 2>&1 &
processes+=("$!")
node node_modules/next/dist/bin/next start -p 3420 -H 127.0.0.1 > "$dir/app.log" 2>&1 &
processes+=("$!")
for url in http://127.0.0.1:58431/auth/v1/health http://127.0.0.1:58435/ http://127.0.0.1:3420/login; do
  curl -fs --retry-connrefused --retry 8 --retry-delay 1 --max-time 10 "$url" -o /dev/null
done
node "$here/recovery.mjs"
