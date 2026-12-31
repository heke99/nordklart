"""Reconcile local, driver and worker measurements from rounds 165, 167, 168 and 169."""
import csv
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parents[2] / "docs/audits/system/underlag"


def rows(series, kind, run):
    with (root / f"{series}-{kind}-{run}.tsv").open(encoding="utf8") as file:
        return list(csv.DictReader(file, delimiter="\t"))


def verify(series, modes, mixed, run=165):
    app, remote, stages = [rows(series, kind, run) for kind in ("app", "styrning", "steg")]
    assert len(app) == len(remote) == len(modes) * (6 if mixed else 1)
    assert len(stages) == len(modes) * (2 if mixed else 1)
    expected = ["Kundbolag"]
    if mixed:
        expected += ["Kundfakturor", "Leverantörsfakturor", "Kontoplan", "Verifikationer", "Kundbolag"]
    for phase, variant in enumerate(modes):
        for j, label in enumerate(expected):
            pos = phase * len(expected) + j
            leg = phase * (2 if mixed else 1) + int(j > 0)
            local, control, step = app[pos], remote[pos], stages[leg]
            assert local["variant"] == step["variant"] == variant and int(local["fas"]) == phase
            assert int(step["steg"]) == int(control["steg"]) == leg
            assert int(step["processer"]) == (1 if series == "process" and variant == "A" else 6)
            assert int(step["antal"]) == (50 if j else 250)
            assert 0 < int(step["nya"]) <= int(step["antal"])
            assert 0 < float(step["aktiv_procent"]) <= 100 and int(step["cpu_ms"]) > 0
            summary = series in ("medlemskap", "bolagsval") or (series == "bolagsdata" and variant == "B")
            calls = (1450 if j else 3250) if summary else (1600 if j else 4000)
            if series == "bolagsval" and variant == "B":
                calls -= int(step["antal"])
            assert int(local["sql_anrop"]) == int(local["postgrest_svar"]) == calls
            for record in [local, control]:
                assert record["lista"] == label
                assert record["antal"] == record["godkända"] == step["antal"]
                assert 0 <= int(record["p50"]) <= int(record["p95"]) <= int(record["max"])
            if label == "Kundbolag":
                assert abs(int(local["p95"]) - int(step["hela"])) <= 2
    print(series, sum(int(r["godkända"]) for r in app))
    for variant in "AB":
        for size in (["250", "50"] if mixed else ["250"]):
            select = [i for i, row in enumerate(app) if row["variant"] == variant and
                      row["antal"] == size and row["lista"] == "Kundbolag"]
            traces = [stages[int(remote[i]["steg"])] for i in select]
            print(variant, size, "p95", [app[i]["p95"] for i in select],
                  "median", median(int(app[i]["p95"]) for i in select),
                  "external", median(int(remote[i]["p95"]) for i in select),
                  {key: median(float(t[key]) for t in traces) for key in
                   ["aktiv_procent", "cpu_ms", "anslutning", "hanterare", "i_node"]})


verify("process", "ABBAABBA", True)
verify("kodning", "ABBA", False)
verify("bolagsdata", "ABBAABBA", True, 167)


def verify_connection_limit():
    app, remote = [rows("anslutningar", kind, 167) for kind in ("app", "styrning")]
    assert len(app) == len(remote) == 48
    for i, (local, control) in enumerate(zip(app, remote)):
        phase, offset = divmod(i, 6)
        assert int(local["fas"]) == phase and local["variant"] == "ABBAABBA"[phase]
        assert int(control["steg"]) == phase * 2 + int(offset > 0)
        assert local["lista"] == control["lista"]
        total = 50 if offset else 250
        assert int(local["antal"]) == int(control["antal"]) == total
        passed = 217 if (phase, offset) == (4, 0) else total
        assert int(local["godkända"]) == int(control["godkända"]) == passed
    print("anslutningar", sum(int(r["godkända"]) for r in app), "av 4000")


verify_connection_limit()


def verify_reads(series, run):
    verify(series, "ABBAABBA", True, run)
    reads = rows(series, "anrop", run)
    for index, step in enumerate(rows(series, "steg", run)):
        group = [r for r in reads if int(r["steg"]) == index]
        total = int(step["antal"])
        assert len({r["anrop"] for r in group}) == len(group)
        combined = series == "bolagsval" and step["variant"] == "B"
        assert sum(int(r["antal"]) for r in group) == (12 if combined else 13) * total
        if series == "bolagsval":
            counts = {r["anrop"]: int(r["antal"]) for r in group}
            assert counts.get("agency_company_selection", 0) == (total if combined else 0)
            for name in ("resolve_company_access", "user_preferences"):
                assert counts.get(name, 0) == (0 if combined else total)
        assert sum(int(r["sist"]) for r in group) >= total
        for row in group:
            assert step["variant"] == row["variant"]
            assert 0 <= int(row["sist"]) <= int(row["antal"])
            assert 0 <= max(int(row[k]) for k in ("kö", "svarshuvud", "kropp")) <= int(row["totalt"])
    assert all(0 <= int(row["steg"]) < 16 for row in reads)


verify_reads("medlemskap", 168)
verify_reads("bolagsval", 169)
