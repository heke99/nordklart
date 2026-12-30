"""Join disposable HTTP timings using the per-process gateway counter only."""
import csv
import json
from pathlib import Path
import sys


def joined(gateway, runs):
    received = {}
    for line in gateway.read_text().splitlines():
        if line.startswith('{"gatewaySave":'):
            record = json.loads(line)
            number = record['gatewaySave']
            assert number not in received
            received[number] = record
    used = set()
    for run in runs:
        for line in run.read_text().splitlines():
            if not line.startswith(('{"round":0,', '{"failedSwitch":true,')):
                continue
            event = json.loads(line)
            label = 'retur' if event['name'] == 'Testbolag A' else 'första'
            selection = event['stages']['selection'] or {}
            spans = [s for s in selection.get('gateway', []) if s['kind'] == 'save']
            assert len(spans) <= 1
            span = spans[0] if spans else {}
            sample = span.get('gatewaySave')
            row = received.get(sample, {})
            if sample:
                assert sample not in used and row['status'] == span['status']
                used.add(sample)
            ok = event['switchStatus'] == 200
            if ok:
                assert sample and 200 <= row['upstreamStatus'] < 300
                assert row['socket'] <= row['sent'] <= row['headers'] <= row['done'] <= row['finish']
            elapsed = span.get('done', span.get('error'))
            yield [run.stem, event['width'], label, event['switchStatus'], span.get('status'),
                   row.get('upstreamStatus'), row.get('code', span.get('code')),
                   elapsed - span['created'] if elapsed is not None else None,
                   row.get('socket'), row.get('sent'), row.get('headers'), row.get('done'),
                   row.get('finish'), row.get('reused')]


if __name__ == '__main__':
    rows = list(joined(Path(sys.argv[1]), [Path(path) for path in sys.argv[2:]]))
    writer = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
    writer.writerow(('serie bredd riktning app_http gateway_http postgrest_http fel '
                     'spara_ms socket_ms sänt_ms svarshuvud_ms mottaget_ms avslutat_ms återanvänd').split())
    writer.writerows(['-' if cell is None else cell for cell in row] for row in rows)
