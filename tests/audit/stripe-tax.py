"""Reconcile the saved sandbox calculation with the test catalogue in integer öre."""
import csv
from pathlib import Path

root = Path(__file__).resolve().parents[2] / "docs/audits/system/underlag"


def table(name):
    with (root / name).open(encoding="utf-8") as file:
        return list(csv.DictReader(file, delimiter="\t"))


prices = [row for row in table("stripe-test-133.tsv") if row["trial_days"] == "0"]
examples = table("moms-159.tsv")
calculation = table("stripe-tax-173.tsv")
assert len(prices) == len(examples) == len(calculation) == 15
assert len({p["plan"] for p in prices}) == len({p["lookup_key"] for p in prices}) == 15
for price in prices:
    row, = [r for r in calculation if r["lookup_key"] == price["lookup_key"]]
    example, = [r for r in examples if r["plan"] == price["plan"]]
    assert price["currency"] == "SEK" and row["country"] == "SE"
    assert row["tax_behavior"] == "exclusive" and row["tax_code"] == "txcd_10103001"
    net = int(row["amount_ore"])
    assert net == int(price["price_minor"]) == int(example["netto_ore"])
    assert net == 4 * int(example["moms_25_ore"])
    assert net + int(example["moms_25_ore"]) == int(example["brutto_ore"])
    assert row["taxability_reason"] == "not_collecting" and int(row["tax_ore"]) == 0
assert sum(int(r["amount_ore"]) for r in calculation) == 1406100
print("15 testpriser stämmer, 15 utan momsuppbörd i testkontot")
