#!/usr/bin/env bash
# Run once after extended/run.sh, while the same disposable lab is running.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ "$PGHOST" == 127.0.0.1 && "$PGPORT" == 58433 && "$NEXT_PUBLIC_SUPABASE_URL" == http://127.0.0.1:58431 ]]
[[ "$GOTRUE_SMTP_HOST" == 127.0.0.1 && "$AUDIT_SIE_ARCHIVE" == 1 && -n "$PERSONNUMMER_ENCRYPTION_KEY" ]]
[[ -f ../results/extended/closing.json && ! -d ../results/ui ]]
unset PGSERVICE PGSERVICEFILE PGHOSTADDR BROWSER VIEWS GROUP NAV_ONLY NAV_RESUME UI_RESUME UI_RECHECK
command -v python3 >/dev/null
command -v psql >/dev/null
node --input-type=module -e "import './lab.mjs'"
failed=0
attempt(){
  "$@" || { echo "Check failed: $*" >&2; failed=1; }
}
for name in source balance compare navigation register ekonomi journeys agency invoice assistant choices; do
  attempt node "$name.mjs"
done
for width in 1440 390; do
  attempt node controls.mjs "$width"
  attempt env UI_RECHECK=1 node controls.mjs "$width"
done
attempt node mobile.mjs
node ../report.mjs --ui
node ../check-report.mjs
exit "$failed"
