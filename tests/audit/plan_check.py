"""Generate PDF and test the offline checklist using an isolated Chromium profile."""
import json
import os
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

source, pdf = map(lambda x: Path(x).resolve(), sys.argv[1:3])
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
    page = browser.new_page(viewport={"width":1280, "height":920}, locale="sv-SE")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    url = "http://127.0.0.1/nordklart-plan/"
    page.route("**/*", lambda route: route.fulfill(body=source.read_text(), content_type="text/html; charset=utf-8")
               if route.request.url == url else route.abort())
    page.goto(url)
    page.set_default_timeout(5000)
    assert not errors, errors
    assert page.locator("a[href^='https:']").count() >= 60
    assert page.locator(".card li").count() == 317
    assert page.locator(".card").count() == 50
    assert all(x for x in page.locator(".chapter a").evaluate_all(
        'ls=>ls.map(l=>l.href.startsWith("https:") || !!document.getElementById(l.hash.slice(1)))'))
    # The PDF has a printed appendix in place of the interactive register.
    page.evaluate("""document.querySelectorAll('a[data-source]').forEach(a=>a.href='#papper')""")
    page.pdf(path=str(pdf), format="A4", prefer_css_page_size=True, print_background=True, outline=True,
             display_header_footer=True, tagged=True,
             header_template="""<div style="width:100%;margin:0 16mm;font:9px sans-serif;letter-spacing:1.3px;color:#245964">NORDKLART &nbsp; / &nbsp; ÅTGÄRDSPLAN</div>""",
             footer_template="""<div style="display:flex;justify-content:space-between;width:100%;margin:0 16mm;color:#426070;font:9px sans-serif"><span>29 december 2026 &nbsp; • &nbsp; Granskad produkt 1b1bee5</span><span><span class="pageNumber"></span> &nbsp; / &nbsp; <span class="totalPages"></span></span></div>""")
    page.evaluate("""document.querySelectorAll('a[data-source]').forEach(a=>a.href='#fynd')""")
    print("PDF", pdf, "External references",page.locator("a[href^='https:']").count(), flush=True)
    loc = page.locator
    loc("#plan input").first.check()
    loc("nav a").last.click()
    items = loc("#items .item")
    expect(items).to_have_count(317)
    for field, counts in [("prio", {"P0":78,"P1":188,"P2":49,"Utred":2}),
                          ("stage", dict(zip("123456",[57,117,20,43,24,56]))),
                          ("role", {"Lön":30})]:
        for value, n in counts.items():
            loc("#"+field).select_option(value)
            expect(items).to_have_count(n)
        loc("#"+field).select_option("")
    loc("#q").fill("F193")
    loc("#item-F193 summary").click()
    nt, st = loc("#item-F193 textarea"), loc("#item-F193 select")
    st.select_option("Verifierad")
    expect(st).to_have_value("Pågår")
    nt.fill("Syntetiskt omprov · granskare A")
    st.select_option("Verifierad")
    page.reload()
    expect(loc("#plan input").first).to_be_checked()
    loc("#state").select_option("Verifierad")
    expect(items).to_have_count(1)
    items.first.locator("summary").click()
    expect(nt).to_have_value("Syntetiskt omprov · granskare A")
    loc("#create summary").click()
    loc("#newTitle").fill("Ny observation")
    loc("#newDetails").fill("Syntetiskt exempel")
    loc("#new button").click()
    expect(items).to_have_count(1)
    expect(items.first).to_contain_text("Ny observation")
    loc("#clear").click()
    expect(items).to_have_count(319)
    loc("#origin").select_option("new")
    expect(items).to_have_count(2)
    with page.expect_download() as save:
        loc("#backup").click()
    backup = Path(tmp)/"copy.json"
    save.value.save_as(backup)
    assert len(json.loads(backup.read_text())["added"])==2
    page.evaluate("localStorage.clear()")
    page.reload()
    page.on("dialog", lambda d: d.accept())
    loc("#upload").set_input_files(backup)
    expect(loc("#plan input").first).to_be_checked()
    loc("#clear").click()
    expect(items).to_have_count(319)
    page.set_viewport_size({"width":360, "height":780})
    for a in loc("nav a").all():
        a.click()
        expect(loc(a.get_attribute("href"))).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),a.get_attribute("href")
    loc("#item-B1 summary").click()
    expect(loc("#item-B1 textarea")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    loc("nav a").first.click()
    loc("#plan [data-source]").first.click()
    expect(items).to_have_count(317)
    assert not errors, errors
    print("Offline checklist passed. Search, roles, steps, status, new ID, reload, backup and mobile.")
    browser.close()
