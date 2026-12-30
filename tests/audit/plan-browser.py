"""Run after python3 tests/audit/plan-status.py --export .."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright

report = Path(sys.argv[1] if len(sys.argv) > 1 else "../Nordklart-omprov.html").resolve()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH", "/usr/bin/chromium"))
    for width in [390, 1280]:
        page = browser.new_page(viewport=dict(width=width, height=820), offline=True)
        page.set_content(report.read_text(encoding="utf-8"))
        assert page.locator("details").count() == 317
        for field, value, count in [("priority", "P0", 78), ("state", "Blockerad", 1)]:
            page.locator("#" + field).select_option(value)
            assert page.locator("output").inner_text() == f"{count} fynd"
        page.get_by_role("button", name="Rensa").click()
        page.wait_for_function("document.querySelector('output').textContent==='317 fynd'")
        for key in ["Å1", "R5", "F06"]:
            page.locator("#query").fill(key)
            assert page.locator("output").inner_text() == "1 fynd"
            page.locator("details:visible summary").click()
            assert page.locator("details[open]:visible article").is_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_role("button", name="Senaste omgången").click()
        assert page.locator("dialog pre").inner_text().strip()
        assert page.locator("#document-name").inner_text().startswith("slutprov-omgang-")
        page.keyboard.press("Escape")
        assert not page.locator("dialog").is_visible()
        assert page.locator("#query").input_value() == "F06"
        page.get_by_role("button", name="Alla återstående slutprov").click()
        page.get_by_role("button", name="Stäng").click()
        result = page.evaluate("""() => {
          const links = [...document.querySelectorAll('.reference')]
          for (const link of links) {
            link.click()
            const dialog = document.querySelector('dialog')
            if (!dialog.open || !dialog.querySelector('pre').textContent.trim()
              || dialog.scrollWidth > dialog.clientWidth
              || (link.dataset.section && dialog.scrollTop === 0)) throw new Error(link.dataset.name)
            dialog.close()
          }
          return links.length
        }""")
        print(width, result, "hänvisningar öppnade utan nätanslutning")
        page.close()
    browser.close()
