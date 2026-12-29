"""Summarize local PostgreSQL tests by source file, without saving values or logs."""
from collections import Counter
import csv
import json
from pathlib import Path
import sys

repo = Path(__file__).resolve().parents[3]
results = Path(sys.argv[1]).resolve()
dest = repo/'docs/audits/system/underlag'
schema = (results/'schema.tsv').read_bytes()
assert schema == (results/'schema-upgrade.tsv').read_bytes()
assert len(schema.splitlines()) == 10

def suites(name):
    report = json.loads((results/(name+'.json')).read_text())
    rows = {}
    for entry in report['testResults']:
        relative = Path(entry['name']).relative_to(results.parents[2]).as_posix()
        assert (repo/relative).read_bytes() == Path(entry['name']).read_bytes()
        assert relative not in rows
        rows[relative] = entry['assertionResults']
    return rows

first, second = suites('pg'), suites('pg-utc')
assert len(first) == 127 and first.keys() == second.keys()
assert sum(map(len,first.values())) == 903
with (dest/'hel-postgres.tsv').open('w',encoding='utf8',newline='') as fp:
    writer = csv.writer(fp,delimiter='\t',lineterminator='\n')
    writer.writerow(['Källfil','Antal prov','Sverige godkända','Sverige fel','UTC godkända','UTC fel'])
    for file in sorted(first):
        a,b = first[file],second[file]
        assert Counter(x['fullName'] for x in a) == Counter(x['fullName'] for x in b)
        p,q = (Counter(x['status'] for x in tests) for tests in [a,b])
        assert set(p)|set(q) <= {'passed','failed'}
        writer.writerow([file,len(a),p['passed'],p['failed'],q['passed'],q['failed']])
