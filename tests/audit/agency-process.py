"""Reconcile local, driver and worker measurements from rounds 165 and 167–172."""
import csv
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parents[2] / "docs/audits/system/underlag"


def rows(series, kind, run):
    with (root / f"{series}-{kind}-{run}.tsv").open(encoding="utf8") as file:
        return list(csv.DictReader(file, delimiter="\t"))


def requests_per_page(series, variant):
    return {
        "process": (16, 16), "kodning": (16, 16), "bolagsdata": (16, 13),
        "medlemskap": (13, 13), "bolagsval": (13, 12), "menydata": (12, 10),
        "byravy": (10, 7), "kundhistorik": (7, 6),
    }[series]["AB".index(variant)]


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
            # The other 200 reads in the mixed burst account for 800 calls.
            calls = requests_per_page(series, variant) * int(step["antal"]) + (800 if j else 0)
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


def verify_connection_limit(series, run, failed, missing):
    app, remote = [rows(series, kind, run) for kind in ("app", "styrning")]
    assert len(app) == len(remote) == 48
    for i, (local, control) in enumerate(zip(app, remote)):
        phase, offset = divmod(i, 6)
        assert int(local["fas"]) == phase and local["variant"] == "ABBAABBA"[phase]
        assert int(control["steg"]) == phase * 2 + int(offset > 0)
        assert local["lista"] == control["lista"]
        total = 50 if offset else 250
        assert int(local["antal"]) == int(control["antal"]) == total
        passed = total - missing if (phase, offset) == failed else total
        assert int(local["godkända"]) == int(control["godkända"]) == passed
    print(series, sum(int(r["godkända"]) for r in app), "av 4000")


verify_connection_limit("anslutningar", 167, (4, 0), 33)
verify_connection_limit("utanpool", 172, (2, 4), 1)


def verify_reads(series, run):
    verify(series, "ABBAABBA", True, run)
    reads = rows(series, "anrop", run)
    for index, step in enumerate(rows(series, "steg", run)):
        group = [r for r in reads if int(r["steg"]) == index]
        total = int(step["antal"])
        assert len({r["anrop"] for r in group}) == len(group)
        expected = requests_per_page(series, step["variant"])
        assert sum(int(r["antal"]) for r in group) == expected * total
        counts = {r["anrop"]: int(r["antal"]) for r in group}
        if run >= 169:
            assert counts.get("agency_company_selection", 0) == (total if expected <= 12 else 0)
            for name in ("resolve_company_access", "user_preferences"):
                assert counts.get(name, 0) == (0 if expected <= 12 else total)
        if run >= 170:
            assert counts.get("agency_navigation", 0) == (total if expected == 10 else 0)
            for name in ("agency_dashboard_summary", "company_menu_feature_access_catalog", "one_time_purchases"):
                assert counts.get(name, 0) == (0 if expected <= 10 else total)
        if run >= 172:
            assert counts.get("agency_client_snapshot", 0) == (total if expected == 6 else 0)
            for name in ("agency_active_directory_v", "agency_clients"):
                assert counts.get(name, 0) == (0 if expected == 6 else total)
        if run >= 171:
            assert counts.get("agency_client_context", 0) == (total if expected <= 7 else 0)
            for name in ("workspace", "dashboard_user_context", "companies"):
                assert counts.get(name, 0) == (0 if expected <= 7 else total)
            for key in ("till_sista_svar", "efter_sista_svar"):
                assert 0 <= int(step[key]) <= int(step["i_node"])
        assert sum(int(r["sist"]) for r in group) >= total
        for row in group:
            assert step["variant"] == row["variant"]
            assert 0 <= int(row["sist"]) <= int(row["antal"])
            assert 0 <= max(int(row[k]) for k in ("kö", "svarshuvud", "kropp")) <= int(row["totalt"])
    assert all(0 <= int(row["steg"]) < 16 for row in reads)


verify_reads("medlemskap", 168)
verify_reads("bolagsval", 169)
verify_reads("menydata", 170)


def verify_pairs():
    app, remote, stages = [rows("upprepad", kind, 170) for kind in ("app", "styrning", "steg")]
    assert len(app) == len(remote) == len(stages) == 16
    for i, (local, control, step) in enumerate(zip(app, remote, stages)):
        assert int(local["fas"]) == i // 2 and int(control["steg"]) == int(step["steg"]) == i
        assert local["variant"] == step["variant"] == "B" and int(step["processer"]) == 6
        assert int(step["antal"]) == 250 and 0 <= int(step["nya"]) <= 250
        assert int(local["sql_anrop"]) == int(local["postgrest_svar"]) == 2500
        assert abs(int(local["p95"]) - int(step["hela"])) <= 2
        for row in (local, control):
            assert row["lista"] == "Kundbolag"
            assert int(row["antal"]) == int(row["godkända"]) == 250
            assert 0 <= int(row["p50"]) <= int(row["p95"]) <= int(row["max"])
    for i in (0, 1):
        print("upprepad", i + 1, "nya", median(int(r["nya"]) for r in stages[i::2]),
              "p95", median(int(r["p95"]) for r in app[i::2]),
              "external", median(int(r["p95"]) for r in remote[i::2]))


verify_pairs()
verify_reads("byravy", 171)
verify_reads("kundhistorik", 172)
