"""Reconcile simultaneous company switches, lists and year-spanning SIE exports."""
from collections import Counter
import json
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parents[2] / "docs/audits/system/underlag"


def verify(run_id, names, remote_delays, rollbacks):
    half = len(names)
    app, remote = [json.loads((root / f"byra-ar-{key}-{run_id}.json").read_text()) for key in ("app", "client")]
    labels = ["Kundfakturor", "Leverantörsfakturor", "Kontoplan", "Verifikationer", "Kundbolag"]
    counts = Counter(labels[i % 5] for i in range(242))
    assert sorted(app) == sorted(remote) == list(names)
    switches, durations, conflicts, health, articles, control, writes = [], [], [], [], [], [], []
    for k, name in enumerate(names):
        run = app[name]
        assert run["passed"] and len(run["lists"]) == 10 and len(remote[name]) == 2
        assert len(run["health"]) == 3 and all(len(h) == 10 and min(h) >= 0 for h in run["health"])
        health.extend(n for h in run["health"] for n in h)
        assert sorted(r["width"] for r in run["switches"]) == [390, 390, 1440, 1440]
        for row in run["switches"]:
            assert row["switchStatus"] == 200 and row["navigations"] == 1
            assert abs(sum(row[key] for key in ("beforeNavigationMs", "headersMs", "domMs", "visibleMs")) - row["elapsed"]) <= 2
            switches.append(row["elapsed"])
        assert len(run["exports"]) == 2 and len(run["checks"]) == 10
        for leg, export in enumerate(run["exports"]):
            sequence = k * 2 + leg + 1
            current = min(sequence, half)
            checks = run["checks"]
            saved, = [r for r in checks if r.get("committed") and r["leg"] == leg]
            assert len(saved["writesMs"]) == 5 and min(saved["writesMs"]) > 0
            writes.extend(saved["writesMs"])
            change, = [r for r in checks if r.get("overlap") and r["leg"] == leg + 1]
            assert change["prior"] == (sequence > half) and change["number"] == (sequence - 1) % half + 1
            assert change["status"] == 409 and change["code"] == "SIE_EXPORT_CHANGED"
            width = [390, 1440][leg]
            clicks = [r for r in checks if r.get("width") == width and "files" in r]
            assert [(r["retry"], r["http"], r["files"]) for r in clicks] == [(False, 409, 0), (True, 200, 1)]
            file, = [r for r in checks if r.get("width") == width and "downloadBytes" in r]
            assert file["downloadBytes"] == export[5] > 0 and export[0] == leg + 1
            assert clicks[0]["ms"] == change["ms"] and clicks[1]["ms"] == export[1]
            assert export[6:] == [121 + current, 363 + 2 * current]
            durations.append(export[1])
            conflicts.append(change["ms"])
            group = remote[name][leg]
            assert group["leg"] == leg and len(group["groups"]) == 5
            for i, (label, sample) in enumerate(zip(labels, group["groups"])):
                row = run["lists"][5 * leg + i]
                assert row["profile"] == ["kundbyte", "återbyte"][leg]
                assert row["label"] == sample[0] == label and row["n"] == 242
                assert row["total"] == row["pass"] == sample[1] == sample[2] == counts[label]
                assert row["outcomes"] == {"ok": counts[label]}
                assert 0 < row["p50"] <= row["p95"] <= row["max"] and 0 < sample[3] <= sample[4] <= sample[5]
                articles.append(row["p95"])
                control.append(sample[4])
        print(name, "p95", min(articles[-10:]), max(articles[-10:]), "switches", switches[-4:], "retry", durations[-2:])
    for label, values in [("lists", articles), ("remote", control), ("switches", switches), ("saves", writes),
                          ("conflicts", conflicts), ("retry", durations), ("health", health)]:
        print(label, len(values), min(values), median(values), max(values), "above 2s", sum(t > 2000 for t in values))

    # These limits describe the recorded local acceptance test. Report the
    # remote coordinator independently because its responses contain no pages.
    assert len(articles) == 10 * half and max(articles) <= 2000
    assert len(switches) == 4 * half and max(switches) <= 3000
    assert len(writes) == 10 * half and len(durations) == len(conflicts) == 2 * half
    assert sum(s > 2000 for s in control) == remote_delays
    for run in app.values():
        for first in (0, 5):
            counters = run["lists"][first]["databaseDelta"]
            assert counters[0] > 0 and counters[1] == rollbacks[first // 5] and counters[2] >= 0
            assert all(r["databaseDelta"] == counters for r in run["lists"][first:first+5])
        for file in (r for r in run["checks"] if "downloadBytes" in r):
            if file["copy"]:
                assert file["identical"] and file["protocolBytes"] == file["downloadBytes"]


verify(166, "ABCDEF", 6, [0, 0])
verify(172, "AB", 0, [1, 0])
