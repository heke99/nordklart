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
print("Omgång 173 före registrering – 15 testpriser utan momsuppbörd")

registered = table("stripe-tax-175.tsv")
previews = table("stripe-preview-175.tsv")
assert len(registered) == 15 and len(previews) == 20
for price in prices:
    row, = [r for r in registered if r["lookup_key"] == price["lookup_key"]]
    old, = [r for r in calculation if r["lookup_key"] == price["lookup_key"]]
    for field in ("amount_ore", "tax_behavior", "tax_code", "country"):
        assert row[field] == old[field]
    assert row["taxability_reason"] == "standard_rated"
    net, tax = int(row["amount_ore"]), int(row["tax_ore"])
    assert net == tax * 4
    cases = [r for r in previews if r["lookup_key"] == price["lookup_key"]]
    days = {"subscription": [0, 14], "addon": [0], "one_time": []}[price["kind"]]
    assert sorted(int(c["trial_days"]) for c in cases) == days
    for case in cases:
        assert case["currency"] == "sek" and case["automatic_tax"] == "complete"
        amounts = [int(case[key]) for key in ("net_ore", "tax_ore", "due_ore")]
        if int(case["trial_days"]) == 0:
            assert amounts == [net, tax, net + tax]
            assert case["reason"] == "standard_rated"
        else:
            assert amounts == [0, 0, 0]
assert sum(int(r["tax_ore"]) for r in registered) == 351525
print("Omgång 175 – 15 belopp med 25 procent moms, 14 månadspriser och 6 provstarter verifierade")
