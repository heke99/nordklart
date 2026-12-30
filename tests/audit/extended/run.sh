#!/usr/bin/env bash
# Run once after run-web.sh, in the same disposable lab.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ "$PGHOST" == 127.0.0.1 && "$PGPORT" == 58433 && "$NEXT_PUBLIC_SUPABASE_URL" == http://127.0.0.1:58431 ]]
[[ "$GOTRUE_SMTP_HOST" == 127.0.0.1 && "$AUDIT_SIE_ARCHIVE" == 1 && -n "$PERSONNUMMER_ENCRYPTION_KEY" ]]
[[ -f ../results/purchase.json && ! -d ../results/extended ]]
unset PGSERVICE PGSERVICEFILE PGHOSTADDR BROWSER
command -v pdftotext >/dev/null
command -v python3 >/dev/null
failed=0
attempt(){
  "$@" || { echo "Check failed: $*" >&2; failed=1; }
}
attempt node consultants.mjs
attempt node exports.mjs
attempt python3 formats.py
for name in followup systems files payroll retest sales totals control sole pages signup closing; do
  attempt node "$name.mjs"
done
attempt bash ../restore.sh --extended
exit "$failed"
