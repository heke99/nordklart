"""Verify matched client-list measurements. No network or database needed."""
import csv
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parents[2] / "docs/audits/system/underlag"


def rows(kind):
    with (root / f"byra-roll-{kind}-162.tsv").open(encoding="utf8") as file:
        return list(csv.DictReader(file, delimiter="\t"))


sql = rows("sql")
assert len(sql) == 72
for query in ["history", "count", "directory"]:
    for variant in ["före", "efter"]:
        series = [r for r in sql if r["fråga"] == query and r["variant"] == variant]
        assert [int(r["par"]) for r in series] == list(range(1, 13))
        expected = 0 if variant == "före" else (2 if query == "directory" else 1)
        assert all(r["rader"] == "100" and int(r["rollkontroller"]) == expected for r in series)
        print(query, variant, "median ms", median(float(r["ms"]) for r in series))


def check_bursts(app, remote, calls_per_page):
    assert len(app) == len(remote) == 48
    names = ["Kundfakturor", "Leverantörsfakturor", "Kontoplan", "Verifikationer", "Kundbolag"]
    for i, variant in enumerate("ABBAABBA"):
        for j, label in enumerate(["Kundbolag", *names]):
            row, control = app[i * 6 + j], remote[i * 6 + j]
            assert int(row["fas"]) == i and row["variant"] == variant
            assert int(control["steg"]) == 2 * i + int(j > 0)
            assert row["lista"] == control["lista"] == label
            for source in [row, control]:
                assert int(source["antal"]) == int(source["godkända"]) == (50 if j else 250)
                assert 0 <= int(source["p50"]) <= int(source["p95"]) <= int(source["max"])
            assert int(row["sql_anrop"]) == (50 if j else 250) * calls_per_page
            if j:
                for column in ["sql_anrop", "blockträffar", "sql_ms", "transaktioner", "återrullade", "temp_byte"]:
                    assert row[column] == app[i * 6 + 1][column]
    assert sum(int(r["antal"]) for r in app) == 4000
    for label, pos in [("byrå", 0), ("blandad kundlista", 5)]:
        for variant in "AB":
            selected = [i for i, v in enumerate("ABBAABBA") if v == variant]
            for column in ["p50", "p95", "blockträffar", "sql_ms"]:
                print(label, variant, column, median(int(app[6*i + pos][column]) for i in selected))
            print(label, variant, "styrning p95", median(int(remote[6*i + pos]["p95"]) for i in selected))


check_bursts(rows("app"), rows("styrning"), 2)

with (root / "meny-163.tsv").open(encoding="utf8") as file:
    menu = list(csv.DictReader(file, delimiter="\t"))
assert len(menu) == 40
for variant, count in [("före", "33"), ("efter", "8")]:
    series = [r for r in menu if r["variant"] == variant]
    assert [int(r["par"]) for r in series] == list(range(1, 21))
    assert all(r["rader"] == count for r in series)
    print("meny", variant, "median ms", median(float(r["ms"]) for r in series))

with (root / "meny-app-163.tsv").open(encoding="utf8") as file:
    app = list(csv.DictReader(file, delimiter="\t"))
with (root / "meny-styrning-163.tsv").open(encoding="utf8") as file:
    remote = list(csv.DictReader(file, delimiter="\t"))
assert all(row["sql_anrop"] == row["postgrest_svar"] for row in app)
check_bursts(app, remote, 1)
