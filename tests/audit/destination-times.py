"""Summarize loopback Node/Chromium traces without exposing company or user details.

Run the server with AUDIT_GATEWAY_TIMING and AUDIT_DESTINATION_TIMING set to 1.
Pass the server log and six browser logs (idle a,b,c then mixed a,b,c) in order.
"""
import json
import statistics
import sys
from pathlib import Path


def entries(path, prefix):
    for line in Path(path).read_text().splitlines():
        if line.startswith(prefix):
            yield json.loads(line.removeprefix('DESTINATION '))


def collect(server, logs):
    traces = {}
    for entry in entries(server, 'DESTINATION '):
        assert entry['id'] not in traces
        traces[entry['id']] = entry
    assert len(logs) == 6
    for index, log in enumerate(logs):
        mode = 'två' if index < 3 else 'blandad'
        series = 'abc'[index % 3]
        seen = set()
        for row in entries(log, '{"round"'):
            assert row['switchStatus'] == 200 and row['navigations'] == 1
            leg = 1 if row['returnMs'] is None else 2
            key = (leg, row['width'])
            assert key not in seen
            seen.add(key)
            stage = row['stages']['destination']
            trace = traces.pop(stage['traceId'])
            calls = trace['calls']
            assert all(c['status'] in (200, 206) and
                       0 <= c['created'] <= c['sent'] <= c['headers'] <= c['done'] <= trace['finish']
                       for c in calls)
            access = [c for c in calls if c['kind'] == 'access']
            assert len(access) == 2
            last = max(calls, key=lambda c: c['done'])
            yield (mode, series, *key, row['elapsed'], stage['headers'] - stage['received'],
                   trace['finish'], len(calls), access[-1]['done'], last['done'], last['kind'])
        assert seen == {(leg, width) for leg in (1, 2) for width in (390, 1440)}


if __name__ == '__main__':
    rows = list(collect(sys.argv[1], sys.argv[2:]))
    print('profil serie riktning bredd totalt_ms svarshuvuden_ms klart_ms anrop åtkomst2_ms sista_ms sist'.replace(' ', '\t'))
    for row in rows:
        print(*row, sep='\t')
    for mode in ('två', 'blandad'):
        sample = [r for r in rows if r[0] == mode]
        print(mode, 'under 3 s', sum(r[4] <= 3000 for r in sample), 'medianer',
              [statistics.median(r[i] for r in sample) for i in range(4, 10)], file=sys.stderr)
