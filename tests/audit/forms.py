"""Run isolated browser fixtures from the repository root with Python Playwright."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parent
suites = sorted(p for p in root.glob('forms*') if (p / 'ui.py').is_file())
if sys.argv[1:]:
    suites = [p for p in suites if p.name in sys.argv[1:]]
    if len(suites) != len(sys.argv[1:]):
        sys.exit("Unknown or duplicate suite")
with tempfile.TemporaryDirectory() as output:
    env = dict(os.environ, FORM_OUTPUT=output)
    subprocess.run(['node', root / 'forms601/css.cjs'], check=True, env=env)
    for suite in suites:
        print(suite.name, flush=True)
        subprocess.run(['node', suite / 'demo.cjs'], check=True, env=env)
        subprocess.run([sys.executable, suite / 'ui.py'], check=True, env=env)
