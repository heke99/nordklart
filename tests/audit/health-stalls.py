"""Loopback only. Correlate Node scheduling and HEAD requests by run.
Run health-workers.cjs with AUDIT_HEALTH_STALLS=1 and use the same directory
as health-series.py. A dash means no observation, never zero latency.
"""
from pathlib import Path
import re
import sys


def summarize(lines):
    runs = {}
    current = None
    for line in lines:
        if re.fullmatch(r'\d+-[01]-\d+', line):
            assert line not in runs, line
            current = runs[line] = []
        elif current is not None and line.startswith(('AUDIT ', 'STALL ', 'PROBE ')):
            current.append(line.split())
    assert runs
    for label, rows in runs.items():
        health = [r for r in rows if r[0] == 'AUDIT' and r[2] == '/api/health']
        assert health, label
        begin = min(int(r[1]) - float(r[4]) - int(r[3]) for r in health)
        end = max(int(r[1]) for r in health)
        stalls = [int(r[3]) for r in rows if r[0] == 'STALL'
                  and begin <= int(r[2]) <= end + int(r[3])]
        probes = [r for r in rows if r[0] == 'PROBE']
        assert all(len(r) == 6 and -1 <= int(r[3]) <= int(r[4]) for r in probes)
        yield (label, len(health), sum(r[-1] != '200' for r in health),
               len(stalls), max(stalls, default='-'), len(probes),
               ','.join('/'.join(r[3:]) for r in probes) or '-')


if __name__ == '__main__':
    print('serie', 'hälsa', 'fel', 'fördröjningar_min_50_ms', 'max_ms', 'HEAD',
          'till_sändning_ms/till_svar_eller_fel_ms/status', sep='\t')
    for row in summarize((Path(sys.argv[1]) / 'next').read_text().splitlines()):
        print(*row, sep='\t')
