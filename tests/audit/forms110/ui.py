import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [390,1280]:
  p=b.new_page(viewport={'width':width,'height':900})
  p.set_default_timeout(30000)
  p.on('pageerror',lambda err: print(err,flush=True))
  p.set_content('<!doctype html><html lang="sv"><body><div id="root"></div></body></html>')
  p.add_script_tag(path=os.environ['FORM_OUTPUT']+'/ui.js')
  p.fill('#min-auto','')
  p.locator('#min-auto').press_sequentially('89')
  p.fill('#max-amount','0')
  save=p.get_by_role('button',name='Spara inställningar')
  save.click()
  assert p.evaluate('saved.length')==0
  assert p.input_value('#max-amount')=='0'
  p.fill('#max-amount','1')
  save.click()
  assert p.evaluate('saved.at(-1).min_auto_confidence')==0.89
  assert p.evaluate('saved.at(-1).max_auto_book_amount')==1
  p.click('#reload')
  p.wait_for_function("document.querySelector('#min-auto')?.value==='89'")
  p.fill('#max-amount','')
  save.click()
  assert p.evaluate('saved.at(-1).max_auto_book_amount') is None
  p.click('#add')
  p.get_by_placeholder('T.ex. 1935').fill('8999')
  p.get_by_placeholder('T.ex. MP1').fill('MP1')
  p.get_by_placeholder('T.ex. 7201').fill('7201')
  p.get_by_placeholder('Kort beskrivning av kontots användning').fill('kasserad')
  p.get_by_role('button',name='Avbryt').click()
  p.click('#add')
  p.get_by_placeholder('T.ex. 1935').fill('1937')
  p.get_by_placeholder('T.ex. Sparkonto företag').fill('Nytt')
  p.get_by_role('button',name='Skapa konto').click()
  account=p.evaluate('saved.at(-1)')
  assert account['account_number']=='1937' and all(account[k] is None for k in ['description','sru_code','default_vat_code'])
  p.fill('input[maxlength="1"]','Z')
  p.evaluate('window.finish()')
  p.wait_for_timeout(120)
  assert p.input_value('input[maxlength="1"]')=='Z'
  p.get_by_role('button',name='save_draft',exact=True).click()
  assert p.evaluate('saved.at(-1).voucher_series')=='Z'
  print('F60/F88/F201 OK',width,flush=True)
  p.close()
 b.close()
