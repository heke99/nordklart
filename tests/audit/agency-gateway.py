"""Validate and summarize local switch traces. No browser identifiers are exported."""
import csv
import json
from pathlib import Path
import statistics
import sys


def read_trace(event):
    assert event['navigations'] == 1 and event['switchStatus'] == 200
    selection = event['stages']['selection']
    destination = event['stages']['destination']
    spans = selection['gateway']
    kinds = [s['kind'] for s in spans]
    assert kinds[:1] == ['auth'] and sorted(kinds[1:3]) == ['access', 'preferences']
    assert kinds[3:] == ['auth', 'access', 'save']
    duration = selection['headers'] - selection['received']
    for span in spans:
        assert 'error' not in span
        assert 0 <= span['created'] <= span['sent'] <= span['headers'] <= span['done'] <= duration
    # Only the middleware's two reads may overlap. Preserve the column order
    # independently of which read was created or finished first.
    reads = spans[1:3]
    assert spans[0]['done'] <= min(s['created'] for s in reads)
    assert max(s['done'] for s in reads) <= spans[3]['created']
    assert spans[3]['done'] <= spans[4]['created'] and spans[4]['done'] <= spans[5]['created']
    ordered = [spans[0], *sorted(reads, key=lambda s: s['kind'] != 'preferences'), *spans[3:]]
    per_call = [s['done'] - s['created'] for s in ordered]

    def overlap(start):
        return max(0, min(s['done'] for s in reads) - max(s[start] for s in reads))

    # Per-call durations are inclusive. For wall time count a millisecond as
    # sent if any call is in flight, queued only if every active call is waiting.
    covered = sum(per_call) - overlap('created')
    wire = sum(s['done'] - s['sent'] for s in spans) - overlap('sent')
    queue = covered - wire
    gap = duration - covered
    assert min(queue, wire, gap) >= 0
    return [
        event['width'], 'retur' if event['returnMs'] is not None else 'första',
        selection['received'] - selection['dispatched'], duration, *per_call, queue, wire, gap,
        destination['headers'] - destination['received'], event['elapsed'],
    ]


def summarize(directory, tags, output):
    rows = []
    failures = []
    for tag in tags:
        events = [json.loads(line) for line in (directory / (tag+'.log')).read_text().splitlines()
                  if line.startswith('{"round":0,')]
        failed = [json.loads(line) for line in (directory / (tag+'.log')).read_text().splitlines()
                  if line.startswith('{"failedSwitch":true,')]
        for failure in failed:
            # Only a final return failure leaves both outbound measurements intact.
            # Do not silently drop skipped or ambiguous selections.
            assert failure['name'] == 'Testbolag A' and failure['posts'] == 1
            assert failure['navigations'] == 0 and not failure['saved'] and failure['retryEnabled']
            failures.append([tag, failure['width'], 'retur', failure['switchStatus'], 1, 0, 0, 1])
        pairs = [(e['width'], e['returnMs'] is None) for e in events]
        assert sorted(pairs + [(e['width'], False) for e in failed]) == [
            (390, False), (390, True), (1440, False), (1440, True)]
        rows.extend([[tag, *read_trace(event)] for event in events])
    with output.open('w') as stream:
        writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
        writer.writerow(('serie bredd riktning före_node_ms post_node_ms session_ms preferens_ms '
                         'tidigare_åtkomst_ms ny_session_ms målåtkomst_ms spara_ms '
                         'varav_före_sändning_ms varav_sänt_till_klart_ms övrigt_node_ms '
                         'startsida_node_ms totalt_ms').split())
        writer.writerows(rows)
    with output.with_suffix('.failures.tsv').open('w') as stream:
        writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
        writer.writerow('serie bredd riktning http post navigeringar sparat nytt_försök_möjligt'.split())
        writer.writerows(failures)
    print('Failed returns:', len(failures))
    for direction in ('första', 'retur'):
        subset = [row for row in rows if row[2] == direction]
        print(direction, len(subset), 'within 3s:', sum(row[-1] <= 3000 for row in subset),
              'medians:', [statistics.median(column) for column in list(zip(*subset))[3:]])


if __name__ == '__main__':
    summarize(Path(sys.argv[1]), sys.argv[3:], Path(sys.argv[2]))
