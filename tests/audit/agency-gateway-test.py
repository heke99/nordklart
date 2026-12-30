"""Offline regression checks for local switch timing."""
from pathlib import Path
import runpy
import unittest

read_trace = runpy.run_path(str(Path(__file__).with_name('agency-gateway.py')))['read_trace']


def span(kind, start, sent, end):
    return dict(kind=kind, created=start, sent=sent, headers=end, done=end)


def trace(*reads):
    calls = [span('auth', 0, 1, 5), *reads, span('auth', 35, 36, 40),
             span('access', 40, 41, 45), span('save', 45, 46, 50)]
    return read_trace(dict(
        navigations=1, switchStatus=200, width=390, returnMs=None, elapsed=100,
        stages=dict(selection=dict(gateway=calls, dispatched=0, received=5, headers=55),
                    destination=dict(received=60, headers=90)),
    ))


class GatewayTests(unittest.TestCase):
    def test_overlap(self):
        for first, second in [('preferences', 'access'), ('access', 'preferences')]:
            with self.subTest(first=first):
                # Reads cover [5, 35), with [15, 35) in flight. One request
                # waits to send until 20 while the other is already in flight.
                row = trace(span(first, 5, 15, 25), span(second, 10, 20, 35))
                expected = [20, 25] if first == 'preferences' else [25, 20]
                self.assertEqual(row[4:10], [5, *expected, 5, 5, 5])
                self.assertEqual(row[10:13], [14, 36, 0])

    def test_nested_and_sequential(self):
        self.assertEqual(trace(span('access', 5, 15, 30), span('preferences', 5, 10, 13))[10:13],
                         [11, 34, 5])
        self.assertEqual(trace(span('preferences', 5, 7, 10), span('access', 11, 14, 20))[10:13],
                         [9, 25, 16])

    def test_reject_other_overlaps_and_incomplete_reads(self):
        for other in [span('access', 4, 6, 8), span('access', 20, 22, 36),
                      span('access', 10, 9, 11), span('preferences', 10, 10, 11)]:
            with self.subTest(other=other), self.assertRaises(AssertionError):
                trace(span('preferences', 5, 6, 15), other)


if __name__ == '__main__':
    unittest.main()
