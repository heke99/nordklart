"""Replay the two independent-machine public load series. No network required."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
data = here.parents[1] / "docs/audits/system/underlag"
profiles = "1-1 0-1 0-10 1-50 0-50 0-50 1-50 0-50 1-50".split()
labels = [f"{index}-{pair}" for index, pair in enumerate(profiles)]


def replay(folder, series):
    records = json.loads((data / f"health-{series}-160.json").read_text())
    assert sorted(records) == labels
    for key in labels:
        record = records[key]
        metrics = record["metrics"]
        assert metrics["checks"]["passes"] == metrics["http_reqs"]["count"]
        assert metrics["checks"]["fails"] == metrics["http_req_failed"]["passes"] == 0
        for field in ("health", "health_elapsed"):
            assert 0 < metrics[field]["p(95)"] < 500
        (folder / f"{key}.json").write_text(json.dumps(record))

    for kind, name in (("next", series), ("db", "db")):
        # The first run has no timestamped gateway log. Never assign
        # measurements from the seeded run to its empty control.
        lines = [] if kind == "db" and series == "first" else (
            data / f"health-{name}-160.tsv").read_text().splitlines()
        assert len(lines) == (995 if kind == "next" else 16 if series == "actual" else 0)
        groups = {key: [] for key in labels}
        for line in lines:
            fields = line.split()
            timestamp = int(fields[1 if kind == "next" else 0])
            # Each series begins after a six-second idle interval. Split
            # halfway through it to allow clock differences across hosts.
            label = max(k for k in labels if records[k]["start"] - 3000 <= timestamp)
            if kind == "db":
                assert fields[1] == "db" and fields[3] == "200" and float(fields[2]) >= 0
                line = " ".join(fields[1:])
            groups[label].append(line)
        if lines:
            assert all(groups.values())
        (folder / kind).write_text("\n".join(row for k in labels for row in [k, *groups[k]]) + "\n")

    report = subprocess.check_output([sys.executable, here / "health-series.py", folder], text=True)
    assert report == (data / f"health-summary-{series}-160.tsv").read_text()
    print(series, "995 responses, 9 profiles passed")


for trial in ("first", "actual"):
    with tempfile.TemporaryDirectory() as temp:
        replay(Path(temp), trial)
