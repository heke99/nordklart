#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
mkdir -p results
failed=0
for users in 1 10 50 100 250; do
  k6 run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" --quiet --no-usage-report --summary-export="results/k6-$users.json" -e AUDIT_USERS="$users" load.js || failed=1
done
exit "$failed"
