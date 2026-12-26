#!/usr/bin/env bash
# Use a clean checkout and a fresh lab. Keep non-zero status while gathering independent evidence.
set -euo pipefail
cd "$(dirname "$0")"
[[ "$PGHOST" == 127.0.0.1 && "$PGPORT" == 58433 && "$NEXT_PUBLIC_SUPABASE_URL" == http://127.0.0.1:58431 ]]
unset PGHOSTADDR PGSERVICE PGSERVICEFILE FILTER EXTRA DYNAMIC SKIP_AXE ACTOR BROWSER VIEW
if [[ -f results/fixture.json ]]; then
  echo 'Use a clean checkout to keep evidence from different runs separate.' >&2
  exit 2
fi
command -v k6 >/dev/null
failed=0
attempt(){
  "$@" || { echo "Check failed: $*" >&2; failed=1; }
}
node inventory.mjs
attempt node contracts.mjs
node seed.mjs
node volume.mjs
attempt node journeys.mjs
attempt bash restore.sh
attempt node agency.mjs
attempt node search.mjs
for engine in chromium firefox webkit; do
  for size in desktop tablet mobile; do
    attempt env BROWSER="$engine" VIEW="$size" node browser.mjs
  done
done
for role in admin new viewer owner; do
  attempt env ACTOR="$role" DYNAMIC=1 node browser.mjs
done
attempt bash run-load.sh
attempt node agency.mjs
attempt node journeys.mjs reports
attempt node journeys.mjs correction
attempt node journeys.mjs purchase
views='^/(app|agency/clients|bookkeeping|invoices/new|invoices|receipts|reports|settings/api|transactions|salary|expenses|import|year-end|customers|suppliers|articles)$'
attempt env ACTOR=owner VIEW=mobile FILTER="$views" EXTRA=1 node browser.mjs
exit "$failed"
