import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [390,1280]:
  p=b.new_page(viewport={'width':width,'height':750})
  p.set_default_timeout(30000)
  p.on('pageerror',lambda err: print(err,flush=True))
  p.set_content('<!doctype html><html lang="sv"><body><div id="root"></div></body></html>')
  p.add_style_tag(path=os.environ['FORM_OUTPUT']+'/style.css')
  p.add_script_tag(path=os.environ['FORM_OUTPUT']+'/ui.js')
  p.get_by_role('alert').get_by_text('740 kr för mycket').wait_for() if False else p.get_by_text('740 kr för mycket').wait_for()
  assert p.get_by_role('checkbox').count()==0
  assert p.evaluate("window.sent")==None
  p.get_by_text('Läs in igen').click()
  p.get_by_text('Preliminärt underlag').wait_for()
  assert not p.get_by_role('checkbox').is_checked()
  p.get_by_role('checkbox').click()
  p.get_by_role('button',name='dispositioner').click()
  assert p.evaluate("window.sent")=={'items':[{'kind':'sarskild_loneskatt'}],'expectedAmounts':{'sarskild_loneskatt':4260}}
  p.close()
  p=b.new_page(viewport={'width':width,'height':750})
  p.set_content('<!doctype html><html lang="sv"><body><div id="root"></div></body></html>')
  p.evaluate("window.funds=true")
  p.add_style_tag(path=os.environ['FORM_OUTPUT']+'/style.css')
  p.add_script_tag(path=os.environ['FORM_OUTPUT']+'/ui.js')
  p.locator('#amount-periodiseringsfond_avsattning').fill('25000')
  p.get_by_role('button',name='Spara valda dispositioner').click()
  p.get_by_text('Kontrollera omräknade belopp').wait_for()
  assert '17510' in ''.join(p.get_by_role('alert').inner_text().split())
  assert p.evaluate("window.saves||0")==0
  p.get_by_role('button',name='Bekräfta omräknade belopp').click()
  p.wait_for_function('window.saves===1')
  assert p.evaluate("window.sent.expectedAmounts")=={'periodiseringsfond_avsattning':25000,'bolagsskatt':17510}
  p.close()
  print('PASS',width,flush=True)
