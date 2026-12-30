"""Check register coverage, not whether the findings have been resolved."""
import argparse
from collections import Counter
import csv
import html
from pathlib import Path
import re
import subprocess

docs = Path(__file__).resolve().parents[2] / "docs/audits/system"
plan = (docs / "plan-fynd.md").read_text(encoding="utf-8")
log = (docs / "plan-status.md").read_text(encoding="utf-8")
groups = plan.split("\n## ")[1:]
priorities = Counter()
expected = set()
covered = set()
assert len(groups) == 50
for group in groups:
    entries = re.findall(r"^- \[.\] \*\*([A-ZÅÄÖ]+-?\d+) · (\w+)\*\*", group, re.M)
    assert entries, group.splitlines()[0]
    for key, priority in entries:
        assert key not in expected, key
        expected.add(key)
        priorities[priority] += 1
assert priorities == {"P0": 78, "P1": 188, "P2": 49, "Utred": 2}, priorities

for line in log.splitlines():
    if not line.startswith("| ") or line.startswith("| ID |"):
        continue
    ids, evidence, remaining = [cell.strip() for cell in line.strip("|").split("|")]
    assert evidence and remaining, line
    ranges = re.findall(r"([A-ZÅÄÖ]+-?)(\d+)(?:–(\d+))?", ids)
    assert ranges, line
    for prefix, first, last in ranges:
        stop = int(last or first)
        assert int(first) <= stop, ids
        covered.update(prefix + str(n).zfill(len(first)) for n in range(int(first), stop + 1))

assert expected == covered, {"missing": expected - covered, "unknown": covered - expected}
print(f"{len(covered)} fynd i {len(groups)} arbeten har underlag och nästa kontroll.")

# A grouped summary alone is insufficient. Every original id must have one
# individual row, under the correct work number, with its own references.

items = {}
for group in groups:
    work = group.splitlines()[0]
    for key, priority, title in re.findall(
        r"^- \[.\] \*\*([A-ZÅÄÖ]+-?\d+) · (\w+)\*\* (.*?) · \[", group, re.M
    ):
        items[key] = (priority, work, title)
assert items.keys() == expected
# Require durable evidence in the repository. Short filenames must have
# exactly one matching tracked path, so a new namesake cannot silently
# invalidate a previous reference.
root = docs.parents[2]
files = {name for name in subprocess.check_output(
    ["git", "ls-files", "-z"], cwd=root, text=True
).split("\0") if name and (root / name).is_file()}
suffixes = Counter()
for filename in files:
    parts = filename.split("/")
    for index in range(1, len(parts)):
        suffixes["/".join(parts[index:])] += 1


def check_references(key, text):
    refs = re.findall(r"`([^`]+\.(?:mjs|cjs|js|tsx?|sql|py|sh|md|json|tsv|ya?ml))(?::\d+)?`", text)
    assert refs, f"{key} saknar filhänvisning"
    for ref in refs:
        assert ref in files or suffixes[ref] == 1, (key, ref)


proof = {}
states = ("Lokalt verifierad", "Delvis", "Blockerad", "Avskriven")
for path in sorted(docs.glob("bevis-*.md")):
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.startswith("|") or line.startswith(("| ID |", "| ---", "|---")):
            continue
        key, work, state, fix, test, todo = [cell.strip() for cell in line.strip("|").split("|")]
        assert key not in proof, f"{key} finns i flera bevisrader"
        assert work == items[key][1].split()[0], (key, work)
        assert state in states, (key, state)
        assert all((fix, test, todo)) and "`" in fix and "`" in test, key
        check_references(key, fix)
        check_references(key, test)
        proof[key] = (state, fix, test, todo)
assert proof.keys() == expected, expected - proof.keys()
totals = Counter(row[0] for row in proof.values())
for state in states:
    print(state, totals[state])


def export(folder):
    folder.mkdir(exist_ok=True, parents=True)
    records = [[key, *item, *proof[key]] for key, item in items.items()]
    outstanding = sorted(
        (record for record in records if record[4] in ("Delvis", "Blockerad")),
        key=lambda record: (record[1], record[2]),
    )
    for filename, rows in (("Nordklart-omprov.csv", records), ("Nordklart-kvar.csv", outstanding)):
        with (folder / filename).open("w", encoding="utf-8-sig", newline="") as out:
            writer = csv.writer(out, delimiter=";")
            writer.writerow(["ID", "Prioritet", "Arbete", "Observation", "Status", "Åtgärd", "Omprov", "Återstår"])
            for record in rows:
                writer.writerow([cell.replace("`", "") for cell in record])

    # Embed each cited report once, including sources for the outstanding
    # checks. Keep source text inert even when it contains markup or scripts.
    sources = {}

    def reference(match):
        label, name, section = match.groups()
        path = (docs / name).resolve()
        assert path.is_relative_to(docs) and path.is_file(), name
        if name not in sources:
            ident = f"source-{len(sources)}"
            content = html.escape(path.read_text(encoding="utf-8-sig"))
            sources[name] = (ident, f'<template id="{ident}">{content}</template>')
        ident = sources[name][0]
        anchor = html.escape(section or "")
        return (f'<button type="button" class="reference" data-source="{ident}" '
                f'data-section="{anchor}" data-name="{html.escape(name)}">{label}</button>')

    def display(text):
        value = re.sub(r"`([^`]+)`", r"<code>\1</code>", html.escape(text))
        return re.sub(r"\[([^\]]+)\]\(([\w./-]+\.(?:md|tsv))(?:#([\w-]+))?\)", reference, value)

    overview = display("[Alla återstående slutprov](slutprov.md) · [Senaste omgången](slutprov-omgang-104.md)")
    blocks = []
    for key, priority, work, title, state, fix, test, todo in records:
        blocks.append(f"""
<details id="{key}" data-priority="{priority}" data-state="{state}">
  <summary><b>{key} · {priority}</b> {display(title)} <span>{state}</span></summary>
  <article>
    <small>{display(work)}</small>
    <h3>Åtgärd</h3><p>{display(fix)}</p>
    <h3>Omprov</h3><p>{display(test)}</p>
    <h3>Återstår</h3><p>{display(todo)}</p>
  </article>
</details>""")
    template = Path(__file__).with_name("plan-status.html").read_text(encoding="utf-8")
    options = "".join(f'<option value="{s}">{s} ({totals[s]})</option>' for s in states if totals[s])
    summary = " · ".join(f"{s} ({totals[s]})" for s in states if totals[s])
    template = template.replace("<!--totals-->", f"<strong>{summary}</strong>.")
    report = template.replace("<!--status-->", options).replace("<!--rows-->", "".join(blocks))
    report = report.replace("<!--overview-->", overview)
    report = report.replace("<!--sources-->", "".join(item[1] for item in sources.values()))
    (folder / "Nordklart-omprov.html").write_text(report, encoding="utf-8")


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--export", type=Path, help="Skapa ett fristående HTML-register och CSV-filer för alla respektive kvarstående fynd.")
args = parser.parse_args()
if args.export:
    export(args.export)
