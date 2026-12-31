"""Verify two-host results against the exact reader, writer and export schedules."""
import json
from pathlib import Path
from collections import Counter

source = Path(__file__).resolve().parents[2] / "docs/audits/system/underlag"
app, remote = [json.loads((source / f"byra-{key}-161.json").read_text()) for key in ("app", "client")]
labels = ["Kundfakturor", "Leverantörsfakturor", "Kontoplan", "Verifikationer", "Kundbolag"]
assert sorted(app) == sorted(remote) == list("ABCDEFPQRSTU")
number = total = 0
for key in sorted(app):
    run = app[key]
    assert run["passed"]
    peak = key in "PQR"
    n = 250 if peak else 42 if key in "ABC" else 242
    pairs = "PQR".index(key) + 1 if peak else 1
    assert len(remote[key]) == pairs * 2
    remaining = iter(run["lists"])
    for index, leg in enumerate(remote[key]):
        assert leg["leg"] == index
        only = peak and index < pairs
        names = ["Kundbolag"] if only else labels
        counts = Counter(names[i % len(names)] for i in range(n))
        assert len(leg["groups"]) == len(names)
        for name, group in zip(names, leg["groups"]):
            row = next(remaining)
            assert row["profile"] == (("byrå" if only else "blandad") if peak else ("kundbyte" if not index else "återbyte"))
            assert name == group[0] == row["label"] and row["n"] == n
            assert row["total"] == row["pass"] == counts[name] == group[1] == group[2]
            assert row["outcomes"] == {"ok": counts[name]}
            assert 0 < row["p50"] <= row["p95"] <= row["max"]
            assert 0 < group[3] <= group[4] <= group[5]
            total += counts[name]
    assert next(remaining, None) is None
    if peak:
        continue
    assert len(run["health"]) == 3
    assert all(len(h) == 10 and min(h) >= 0 for h in run["health"])
    assert sorted(r["width"] for r in run["switches"]) == [390,390,1440,1440]
    for row in run["switches"]:
        assert row["switchStatus"] == 200 and row["navigations"] == 1
        assert abs(sum(row[k] for k in ("beforeNavigationMs","headersMs","domMs","visibleMs")) - row["elapsed"]) <= 2
    checks = run["checks"]
    assert len(run["exports"]) == 2
    for index, export in enumerate(run["exports"]):
        number += 1
        write, = [r for r in checks if r.get("committed") and r["leg"] == index]
        assert len(write["writesMs"]) == 5 and min(write["writesMs"]) > 0
        conflict, = [r for r in checks if r.get("overlap") and r["leg"] == index + 1]
        assert conflict["number"] == number and conflict["code"] == "SIE_EXPORT_CHANGED" and conflict["status"] == 409
        width = [390,1440][index]
        clicks = [r for r in checks if r.get("width") == width and "files" in r]
        assert [(r["retry"], r["http"], r["files"]) for r in clicks] == [(False,409,0),(True,200,1)]
        file, = [r for r in checks if r.get("width") == width and "downloadBytes" in r]
        assert file["downloadBytes"] == export[6] > 0 and export[1] == index + 1
        assert export[2] == clicks[1]["ms"] and export[7:] == [121 + number, 363 + number * 2]
assert total == 6156 and number == 18
print(total, "reads,", number, "interrupted exports with verified retry")

destinations = json.loads((source / "byra-destination-161.json").read_text())
assert sorted(s["trace"] for key in "DEF" for s in app[key]["switches"]) == list(range(1, 13))
assert sorted(d["id"] for d in destinations) == list(range(1, 13))
assert all(0 < d["busy"] <= d["finish"] and d["count"] in (29, 32) for d in destinations)
assert sum(d["journalPartial206"] for d in destinations) == 6
memory = (source / "byra-minne-161.tsv").read_text().splitlines()[1:]
assert len(memory) == 16
for i, line in enumerate(memory):
    run, size, query, duration, read, written, hits, shared = line.split("\t")
    assert int(run) == i // 2 and int(size) == [4,16,16,4][i // 2 % 4]
    assert query == ["previous","opening"][i % 2] and float(duration) > 0
    assert all(int(n) >= 0 for n in (read, written, hits, shared))
    assert (int(written) == 0) == (query == "opening" and size == "16")
