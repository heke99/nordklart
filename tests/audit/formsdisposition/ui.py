import os
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'))
    for width in [390, 1280]:
        page = browser.new_page(viewport={'width': width, 'height': 750})
        page.set_content('<!doctype html><html lang="sv"><body><div id="root"></div></body></html>')
        page.add_style_tag(path=os.environ['FORM_OUTPUT'] + '/style.css')
        page.add_script_tag(path=os.environ['FORM_OUTPUT'] + '/ui.js')
        text = page.get_by_label('Resultatdisposition')
        expect(text).to_have_value('Sparad text')
        text.fill('Egen text')
        page.locator('summary').click()
        expect(text).to_have_value('Egen text')
        button = page.get_by_role('button', name='Ersätt texten i utkastet')
        toggle = page.get_by_role('button', name='Växla lås')
        toggle.click()
        expect(button).to_be_disabled()
        expect(text).to_be_disabled()
        toggle.click()
        assert page.evaluate('document.body.scrollWidth') <= width
        button.focus()
        page.keyboard.press('Enter')
        expect(button).to_have_count(0)
        value = ' '.join(text.input_value().split())
        assert '5 000 kr delas ut' in value and '20 000 kr balanseras' in value
        assert not page.evaluate('window.submitted')
        print(width, 'preview, lock, keyboard, amounts and no automatic save OK')
        page.close()
    browser.close()
