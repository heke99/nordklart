"""Check register coverage, not whether the findings have been resolved."""
from collections import Counter
from pathlib import Path
import re

docs = Path(__file__).resolve().parents[2] / "docs/audits/system"
plan = (docs / "plan-fynd.md").read_text(encoding="utf-8")
log = (docs / "plan-status.md").read_text(encoding="utf-8")
groups = plan.split("\n## ")[1:]
priorities = Counter()
expected = set()
covered = set()
assert len(groups) == 50
for group in groups:
    entries = re.findall(r"^- \[.\] \*\*([A-ZÅÄÖ]+-?\d+) · (\w+)\*\*", group, re.M)
    assert entries, group.splitlines()[0]
    for key, priority in entries:
        assert key not in expected, key
        expected.add(key)
        priorities[priority] += 1
assert priorities == {"P0": 78, "P1": 188, "P2": 49, "Utred": 2}, priorities

for line in log.splitlines():
    if not line.startswith("| ") or line.startswith("| ID |"):
        continue
    ids, evidence, remaining = [cell.strip() for cell in line.strip("|").split("|")]
    assert evidence and remaining, line
    ranges = re.findall(r"([A-ZÅÄÖ]+-?)(\d+)(?:–(\d+))?", ids)
    assert ranges, line
    for prefix, first, last in ranges:
        stop = int(last or first)
        assert int(first) <= stop, ids
        covered.update(prefix + str(n).zfill(len(first)) for n in range(int(first), stop + 1))

assert expected == covered, {"missing": expected - covered, "unknown": covered - expected}
print(f"{len(covered)} fynd i {len(groups)} arbeten har underlag och nästa kontroll.")
