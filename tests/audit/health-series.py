"""Summarize loopback k6 runs with matching Next and PostgREST timings.
Usage: python3 tests/audit/health-series.py DIRECTORY
Use local-http-timing.cjs for Next. Before each run append its JSON stem
(index-healthOnly-users) to both logs, with both services in append mode.
The DB gateway logs one 'db duration_ms status' per fiscal-period probe.
"""
from pathlib import Path
import json
import math
import sys

root = Path(sys.argv[1])


def intervals(path):
    runs = {}
    active = None
    for line in path.read_text().splitlines():
        parts = line.split()
        if len(parts) == 1 and len(parts[0].split('-')) == 3 and all(
            item.isdigit() for item in parts[0].split('-')
        ):
            active = parts[0]
            assert active not in runs
            runs[active] = []
        elif active and parts and parts[0] in ('AUDIT', 'db'):
            runs[active].append(parts)
    return runs


def p95(times):
    return sorted(times)[math.ceil(len(times) * .95) - 1]


server, gateway = intervals(root / 'next'), intervals(root / 'db')
assert server and server.keys() == gateway.keys() == {p.stem for p in root.glob('*.json')}
print('serie\tprofil\tanvändare\tsvar\tfel\thttp_fel\thälsa_ms_p95\tföre_node_ms_p95\ti_node_ms_p95\tpostgrest_ms\tpris_ms_p95')
for label, samples in server.items():
    index, isolated, users = map(int, label.split('-'))
    metrics = json.loads((root / (label + '.json')).read_text())['metrics']
    total = max(25, users) * (1 if isolated else 4)
    assert metrics['http_reqs']['count'] == total == len(samples), label
    # A failed run is evidence too. Keep HTTP errors and failed content
    # checks separate, and never silently accept missing server observations.
    errors = sum(row[-1] != '200' for row in samples)
    assert metrics['http_req_failed']['passes'] == errors, label
    health = [row for row in samples if row[2] == '/api/health']
    assert len(health) == max(users, 25), label
    print(index, 'hälsa' if isolated else 'blandad', users, total, metrics['checks']['fails'], errors,
          round(metrics['health']['p(95)'], 2), p95([int(row[3]) for row in health]),
          p95([float(row[4]) for row in health]), ','.join(row[1] if row[2] == '200' else '/'.join(row[1:]) for row in gateway[label]) or '-',
          '-' if isolated else round(metrics['pricing']['p(95)'], 2), sep='\t')
