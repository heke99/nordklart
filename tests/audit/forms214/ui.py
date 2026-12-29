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
  for label in ['Utkast','Bokförd','Vänd','Makulerad','Länk borttagen']:
   p.get_by_text(label,exact=True).wait_for()
  assert p.get_by_text('Visa verifikat').first.get_attribute('href')=='/bookkeeping/1'
  for mode in ['forbidden','unauthorized','disabled','empty']:
   p.get_by_text('Synkronisera nu',exact=True).click()
   p.get_by_text('Visar tidigare').wait_for()
   for label in ['Matcha','Skapa utkast']: assert p.get_by_text(label,exact=True).is_disabled()
   p.evaluate(f"mode='{mode}'")
   p.get_by_text('Försök igen').click()
   p.get_by_text({'forbidden':'Du saknar behörighet','unauthorized':'Kontrollera anslutningen','disabled':'inte aktiverad','empty':'Inga genomförda'}[mode]).wait_for()
   assert p.get_by_text('Syntetisk rad').count()==0
   if mode!='empty':
    p.evaluate("mode='good'")
    p.get_by_text('Försök igen').click()
    p.get_by_text('Länk borttagen').wait_for()
  print('PASS',width,flush=True)
