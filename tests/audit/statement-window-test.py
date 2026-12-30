"""Offline regression checks for the R5 counter comparison."""
from contextlib import redirect_stdout
from copy import deepcopy
import csv
from io import StringIO
from pathlib import Path
import runpy
import unittest

compare = runpy.run_path(str(Path(__file__).with_name('statement-window.py')))['compare']


class StatementWindowTests(unittest.TestCase):
    def setUp(self):
        row = dict(id='123', role_key='1', top=True, category='invoices',
                   stats_since='2026-01-01T00:00:00Z', calls=3, rows=10,
                   ms=8, reads=0, writes=0)
        self.start = dict(ts='2026-12-30T12:00:00+00:00', port='58433',
                          database_oid=1, db_reset=None, statement_reset='2026-01-01',
                          evictions=4, block_size=8192, db_temp_files=0, db_temp_bytes=0,
                          statements=[row, dict(row, role_key='2'), dict(row, top=False)])
        self.end = deepcopy(self.start)
        self.end['ts'] = '2026-12-30T12:01:00+00:00'
        self.end['statements'][0].update(calls=5, ms=12)
        self.end['statements'][1].update(calls=4, ms=10)

    def test_weighted_mean_and_zero_spill(self):
        result = StringIO()
        with redirect_stdout(result):
            compare(self.start, self.end)
        database, nested, top = csv.DictReader(result.getvalue().splitlines(), delimiter='\t')
        self.assertEqual(database['db_temp_bytes'], '0')
        self.assertEqual(nested['calls'], '0')
        self.assertEqual((top['calls'], float(top['mean_exec_ms']), top['temp_blks_written']), ('3', 2, '0'))

    def test_invalid_windows(self):
        for field in ('database_oid', 'port', 'block_size', 'db_reset', 'statement_reset', 'evictions'):
            with self.subTest(field=field), self.assertRaises(ValueError):
                compare(self.start, dict(self.end, **{field: 'changed'}))
        with self.assertRaises(ValueError):
            compare(self.end, self.start)
        with self.assertRaises(ValueError):
            compare(self.start, dict(self.end, statements=self.end['statements'][1:]))
        for field, value in [('stats_since', '2026-12-30'), ('calls', 1), ('category', 'other')]:
            after = deepcopy(self.end)
            after['statements'][0][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                compare(self.start, after)


if __name__ == '__main__':
    unittest.main()
