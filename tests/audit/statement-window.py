"""R5. python3 tests/audit/statement-window.py before.json after.json > window.tsv

Use snapshots from statement-window.sql. Includes inactive queries (calls=0).
DB counters are global. Never add nested execution time to top-level time.
A snapshot sees the previous snapshot's execution, not its own. Categories
are query-shape heuristics, not a tracing mechanism. No SQL text is emitted.
"""
import csv
from datetime import datetime
import json
from pathlib import Path
import sys


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def index(snapshot):
    result = {}
    for entry in snapshot['statements']:
        key = (entry['id'], entry['role_key'], entry['top'])
        require(entry['id'] is not None and key not in result, 'Missing or duplicate statement key')
        result[key] = entry
    return result


def compare(before, after):
    for key in ('database_oid', 'port', 'block_size', 'db_reset', 'statement_reset', 'evictions'):
        require(before[key] == after[key], f'Incomparable snapshots: {key} changed')
    start = datetime.fromisoformat(before['ts'])
    end = datetime.fromisoformat(after['ts'])
    require(end > start, 'Snapshots must be in chronological order')
    initial = index(before)
    final = index(after)
    require(initial.keys() <= final.keys(), 'Statements disappeared between snapshots')

    counters = ('calls', 'ms', 'rows', 'reads', 'writes')
    groups = {}
    for key, row in final.items():
        prev = initial.get(key, {})
        if prev:
            require(prev['stats_since'] == row['stats_since'], 'Statement counters reset')
            require(prev['category'] == row['category'], 'Statement classification changed')
        else:
            require(datetime.fromisoformat(row['stats_since']) >= start, 'Missing baseline')
        # Combine role-specific counters only after checking each separately.
        group = (row['category'], row['id'], 'top' if row['top'] else 'nested')
        totals = groups.setdefault(group, {field: 0 for field in counters})
        for field in counters:
            delta = row[field] - prev.get(field, 0)
            require(delta >= 0, f'Statement counter decreased: {field}')
            totals[field] += delta

    files = after['db_temp_files'] - before['db_temp_files']
    size = after['db_temp_bytes'] - before['db_temp_bytes']
    require(min(files, size) >= 0, 'Database counter decreased')
    out = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
    out.writerow(['category', 'queryid', 'level', 'calls', 'total_exec_ms', 'mean_exec_ms',
                  'rows', 'temp_blks_read', 'temp_blks_written', 'db_temp_files',
                  'db_temp_bytes', 'block_bytes', 'start', 'end', 'evictions_delta'])
    out.writerow(['database', '', '', '', '', '', '', '', '', files, size,
                  after['block_size'], before['ts'], after['ts'], 0])
    for key, values in sorted(groups.items()):
        n = values['calls']
        mean = round(values['ms'] / n, 6) if n else ''
        out.writerow([*key, n, round(values['ms'], 6), mean, values['rows'],
                      values['reads'], values['writes'], '', '', '', '', '', ''])


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('Usage: statement-window.py before.json after.json')
    compare(*(json.loads(Path(path).read_text()) for path in sys.argv[1:]))
