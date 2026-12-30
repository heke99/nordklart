from pathlib import Path
from runpy import run_path

summarize = run_path(str(Path(__file__).with_name('health-stalls.py')))['summarize']
rows = list(summarize("""PROBE 1 800 2 3 200
0-0-50
STALL 2 910 90
STALL 2 990 85
PROBE 1 1198 0 202 error
AUDIT 1200 /api/health 50 200 503
AUDIT 1199 / 1 34 200
STALL 1 1300 120
STALL 1 1600 150
1-1-1
AUDIT 2200 /api/health 5 100 200
PROBE 2 2190 -1 60 error""".splitlines()))
assert rows == [('0-0-50', 1, 1, 2, 120, 1, '0/202/error'),
                ('1-1-1', 1, 0, 0, '-', 1, '-1/60/error')]
print('Two series with overlapping timers, unsubmitted probe and failed health response passed')
