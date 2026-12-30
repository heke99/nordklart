"""Regression cases for the k6 per-vu-iterations audit profiles."""
from pathlib import Path
import json
import subprocess
import sys
import tempfile

def run(root, routes):
    name = '0-0-10'
    rows = [f'AUDIT 42 {route} 1 4.00 200' for route in routes]
    (root / 'next').write_text('\n'.join([name, *rows]))
    (root / 'db').write_text(name + '\ndb 2 200\n')
    metrics = dict(http_reqs={'count': len(rows)}, http_req_failed={'passes': 0},
                   checks={'fails': 0}, health={'p(95)': 5}, pricing={'p(95)': 10})
    (root / (name + '.json')).write_text(json.dumps({'metrics': metrics}))
    return subprocess.run([sys.executable, Path(__file__).with_name('health-series.py'), root],
                          text=True, capture_output=True)

with tempfile.TemporaryDirectory() as tmp:
    routes = ['/', '/login', '/priser', '/api/health'] * 30
    result = run(Path(tmp), routes)
    assert result.returncode == 0 and 'blandad\t10\t120\t' in result.stdout, result.stderr
    routes[0] = '/login'
    assert run(Path(tmp), routes).returncode != 0
    assert run(Path(tmp), routes[4:]).returncode != 0
print('10 users, 120 responses, duplicate and missing route checks passed')
