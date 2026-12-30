"""Cross-check only synthetic report totals, keep private raw files outside Git."""
import json
import re
from pathlib import Path
from subprocess import check_output
from xml.etree import ElementTree
from zipfile import ZipFile

folder = Path(__file__).resolve().parents[1] / "results" / "extended"
files = folder / "formats"
rows = []


def check(key, actual, expected):
    rows.append(dict(id=key, actual=actual, expected=expected,
                     status="PASS" if actual == expected else "FAIL"))


def report(key):
    return json.loads((files / ("reports." + key + ".json")).read_text())["data"]


def values(name, fields, expected):
    item = report(name)
    check(name, [item.get(field) for field in fields], expected)


values("journal-register", ["total_entries", "total_debit", "total_credit"], [127, 15875, 15875])
values("income-statement", ["total_revenue", "total_expenses", "net_result"], [12300, 100, 12200])
values("resultatrapport", ["net_result_current"], [12200])
values("balance-sheet", ["total_assets", "total_equity_liabilities"], [12515250, 12515250])
values("trial-balance", ["isBalanced"], [True])
values("balansrapport", ["total_assets_ub", "is_balanced"], [12515250, True])
values("kassaflodesanalys", ["total_cash_flow"], [15250])
trial = report("trial-balance")
check("trial.movement", [sum(row[key] for row in trial["rows"])
                         for key in ["period_debit", "period_credit"]], [15875, 15875])
vat = report("vat-declaration")
check("vat.rutor", [vat["rutor"][key] for key in ("ruta05", "ruta10", "ruta48", "ruta49")],
      [12300, 3075, 25, 3050])
check("vat.gl", vat["reconciliation"]["rutor_match_gl"], True)
continuity = report("continuity-check")
check("continuity.coverage", continuity["checked_accounts"] > 0, True)
pdf = {"balansrapport": 12515250, "income-statement": 12200, "kassaflodesanalys": 12515250, "resultatrapport": 12200}
for name, amount in pdf.items():
    text = check_output(["pdftotext", "-layout", str(files / f"reports.{name}.pdf.bin"), "-"]).decode()
    check(name + ".pdf", str(amount) in re.sub(r"\s", "", text), True)
totals = {"balance-sheet": [12515250, 2515250], "balansrapport": [12515250, -2503050],
          "income-statement": [12300, 100, 12200], "resultatrapport": [12200],
          "kpi": [12515250, 12200], "vat-declaration": [12300, 3075, 25, 3050]}
for file in sorted(files.glob("*.xlsx.bin")):
    with ZipFile(file) as workbook:
        name = file.name.split(".")[1]
        cells = []
        pages = [p for p in workbook.namelist() if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", p)]
        for page in pages:
            tree = ElementTree.fromstring(workbook.read(page))
            cells.extend(c.findtext("{*}v") for c in tree.findall(".//{*}c")
                         if c.get("t", "n") == "n")
        check(name + ".xlsx.structure", bool(pages and workbook.testzip() is None), True)
        if name in totals:
            check(name + ".xlsx.matches-json", all(str(v) in cells for v in totals[name]), True)

(folder / "formats.json").write_text(json.dumps(rows, indent=2) + "\n")
print(len(rows), [r["id"] for r in rows if r["status"] == "FAIL"])
