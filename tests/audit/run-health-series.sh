#!/usr/bin/env bash
# Run from the repository root with a prewarmed local Next server on port
# 3420 using local-http-timing.cjs. Both Next and the local HEAD gateway
# must append (>>) to the fresh next and db logs in the same directory.
set -euo pipefail
dir=${1:?Supply the local timing log directory}
test -f "$dir/next" && test -f "$dir/db" || exit 1
if compgen -G "$dir/*.json" >/dev/null; then
  echo 'Use a fresh log directory for each series.' >&2
  exit 1
fi
failed=0
n=0
for pair in 1-1 0-1 0-10 1-50 0-50 0-50 1-50 0-50 1-50; do
  sleep 6
  label=$n-$pair
  echo "$label" >>"$dir/next"
  echo "$label" >>"$dir/db"
  taskset -c 0 k6 run --summary-trend-stats="med,p(95),max" --quiet --no-usage-report \
    --summary-export="$dir/$label.json" -e AUDIT_USERS="${pair#*-}" \
    -e AUDIT_HEALTH_ONLY="${pair%-*}" tests/audit/load.js >"$dir/$label.log" 2>&1 || failed=1
  n=$((n+1))
done
python3 tests/audit/health-series.py "$dir"
exit "$failed"
