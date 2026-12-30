"""Reconcile the two historical lists of database column findings for F05."""
import csv
from pathlib import Path

root = Path(__file__).resolve().parents[2]


def pairs(name, column):
    with (root / "docs/audits/system/underlag" / name).open(encoding="utf-8-sig") as file:
        return [(r["Tabell"], r[column]) for r in csv.DictReader(file, delimiter="\t")]


references = pairs("schemaavvikelser.tsv", "Kolumn")
extended = pairs("tryck-schema.tsv", "Fält")
assert len(references) == 69 and len(set(references)) == 33
assert len(extended) == len(set(extended)) == 36
assert set(references) <= set(extended)
assert set(extended) - set(references) == {
    ("company_settings", "bank_name"),
    ("company_settings", "preliminary_tax_monthly"),
    ("invoices", "ore_rounding"),
}
print("F05 · 69 referenser till 33 fältpar samt tre tillkommande par i den utökade listan.")
