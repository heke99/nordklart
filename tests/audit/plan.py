"""Build the action plan from an archived register without touching customer data."""
import argparse
import csv
import html
import json
import re
import subprocess
from collections import Counter
from pathlib import Path

here = Path(__file__).resolve().parent
docs = here.parents[1] / "docs/audits/system"
chapters = {"plan": "Arbetsordning", "plan-bokslut": "Bokslut", "plan-arsredovisning": "Årsredovisning",
            "plan-lon-moms": "Lön och moms", "plan-regler": "Gemensamma regler"}
stages = ["Grunddata och bokföring", "Lön, betalningar och fakturor", "Engångsköp och abonnemang",
          "Bokslut och skatt", "Årsredovisning och beslut", "Kundflöden och kvalitet"]
links = {"B": "plan-bokslut", "Å": "plan-arsredovisning", "M": "plan-lon-moms", "L": "plan-lon-moms",
         **{f"G{n}": "plan-regler" for n in range(1, 8)}}
esc = html.escape


def load_register(path):
    raw = path.read_text().split("const data=", 1)[1]
    rows = json.JSONDecoder().raw_decode(raw)[0]["rows"]
    keys = "id prio area title phase proof related file text".split()
    with path.with_suffix(".tsv").open(encoding="utf-8-sig", newline="") as src:
        assert [[row[k] for k in keys] for row in rows] == list(csv.reader(src, delimiter="\t"))[1:]
    by_id = {row["id"]: row for row in rows}
    assert len(by_id) == len(rows) == 317
    assert Counter(row["prio"] for row in rows) == {"P0": 78, "P1": 188, "P2": 49, "Utred": 2}
    for r in rows:
        for location in r["file"].split(" + "):
            name, number = location.split(":")
            assert (docs / name).read_text().splitlines()[int(number)-1].strip()
        assert set(r["related"].split()) <= by_id.keys()
        if r["prio"] == "P0":
            assert r["check"] and r["fix"]
    return by_id


def load_groups(rows):
    groups, used = {}, set()
    for line in (docs / "underlag/plan-grupper.txt").read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        code, role, title, raw, law, fix, checks = line.split("|")
        ids = ["F"+x.zfill(2) if x.isdecimal() else x for x in raw.split()]
        assert code not in groups and len(ids) == len(set(ids)) and not used.intersection(ids), code
        assert set(law.split()) <= links.keys() and all((role, title, ids, fix, checks))
        used.update(ids)
        groups[code] = dict(code=code, role=role, title=title, ids=sorted(ids, key=lambda x: rows[x]["prio"]),
                            law=law, fix=fix, checks=checks)
        for key in ids:
            rows[key]["job"] = code
    assert used == rows.keys() and len(groups) == 50
    for i, expected in enumerate([(57, 13), (117, 38), (20, 4), (43, 19), (24, 4), (56, 0)], 1):
        ps = [r["prio"] for r in rows.values() if r["job"].startswith(str(i)+".")]
        assert (len(ps), ps.count("P0")) == expected
    return groups


def checklist(rows, groups):
    md = ["# Checklista för 317 granskade poster", "",
          "[Arbetsordning och instruktioner för nya fel](plan.md). Bekräfta varje ID med angivet omprov och tillhörande källprov. Anteckna ansvarig person, version, bevis och oberoende granskare före avslut. Två utredningar kräver ett dokumenterat ställningstagande.", ""]
    cards = []
    for c, g in groups.items():
        heading = c + " · " + g["title"]
        law = " · ".join(f"[{x}]({links[x]}.md)" for x in g["law"].split())
        md.extend([f"## {heading}", "", f"**{g['role']}** · {law}", "", g["fix"], "",
                   "**Godkännandekrav**", "", g["checks"], ""])
        lis = []
        for key in g["ids"]:
            r = rows[key]
            name = f"{key} · {r['prio']}"
            refs = " + ".join(f"[{f} rad {n}]({f}#L{n})" for f,n in
                              (ref.split(":") for ref in r["file"].split(" + ")))
            md.append(f"- [ ] **{name}** {r['title']} · {refs}")
            lis.append(f'<li><b>{esc(name)}</b> {esc(r["title"])}</li>')
        md.append("")
        cards.append(f"""<div class="card"><small>{esc(g['role'])} &nbsp; / &nbsp; {g['law']}</small>
<h3>{esc(heading)}</h3><p>{esc(g['fix'])}</p><p><strong>Omprov</strong> · {esc(g['checks'])}</p>
<ul>{''.join(lis)}</ul></div>""")
    return "\n".join(md), "\n".join(cards)


def chapter(name, label, index):
    contents = (docs / f"{name}.md").read_text()
    raw = subprocess.check_output(["pandoc", "-f", "gfm-raw_html", "-t", "html", "--wrap=none"],
                                  input=contents, text=True)
    raw = re.sub(r' id="[^"]+"', "", raw)
    # Archived observations are embedded in the offline register. Route local citations to those observations.
    def local(match):
        file, text = match.groups()
        if file in chapters:
            return f'<a href="#{file}">{text}</a>'
        assert (docs / f"{file}.md").exists()
        return f'<a href="#fynd" data-source="{file if file not in ("helhet","plan-fynd") else ""}">{text}</a>'
    raw = re.sub(r'<a href="([\w-]+)\.md">(.*?)</a>', local, raw)
    assert 'href="' not in re.sub(r'href="(?:https?://|#)[^"]+"', "", raw), name
    assert not re.search(r'\]\[\w+\]', raw), name
    return f'<article id="{name}" class="chapter"><div class="eyebrow">0{index} &nbsp; / &nbsp; {label}</div>{raw}</article>'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("register", type=Path, help="Nordklart-system.html or Nordklart-fynd.html with matching TSV")
    parser.add_argument("output", type=Path)
    parser.add_argument("--update-checklist", action="store_true")
    args = parser.parse_args()
    rows = load_register(args.register)
    groups = load_groups(rows)
    md, print_cards = checklist(rows, groups)
    path = docs / "plan-fynd.md"
    if args.update_checklist:
        path.write_text(md)
    assert path.read_text() == md, "Regenerate plan-fynd.md with --update-checklist"
    articles = "".join(chapter(k, v, i) for i, (k, v) in enumerate(chapters.items(), 1))
    nav = "".join(f'<a href="#{k}">{v}</a>' for k, v in chapters.items())
    payload = json.dumps(dict(rows=rows, groups=groups, stages=stages, links=links),
                         ensure_ascii=False).replace("<", "\\u003c")
    page = (here / "plan.html").read_text().replace("<!--NAV-->", nav).replace("<!--ARTICLES-->", articles)
    page = page.replace("<!--CARDS-->", print_cards).replace("/*DATA*/", payload)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(page)
    print("317 unique observations, 50 tasks, 6 stages. All source rows agree.", args.output)


if __name__ == "__main__":
    main()
