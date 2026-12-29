import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [390,1280]:
  p=b.new_page(viewport={'width':width,'height':750})
  p.set_default_timeout(30000)
  p.on('pageerror',lambda err: print(err,flush=True))
  p.route('**/*',lambda route:route.fulfill(content_type='text/html',body='<!doctype html><html lang="sv"><body><div id="root"></div></body></html>') if route.request.resource_type=='document' else route.abort())
  def load(path):
   p.goto('http://localhost'+path)
   p.add_style_tag(path=os.environ['FORM_OUTPUT']+'/style.css')
   p.add_script_tag(path=os.environ['FORM_OUTPUT']+'/ui.js')
  load('/agent')
  assert p.input_value('#agent-display-name')=='Sim'
  assert p.get_by_role('button',name='Välj avatar Anders').get_attribute('aria-pressed')=='true'
  p.get_by_role('button',name='Välj avatar Linn').click()
  p.get_by_role('button',name='Nästa').click()
  note=p.locator('#seed-memory')
  note.fill('x'*2001)
  save=p.get_by_role('button',name='Spara profil')
  save.click()
  p.get_by_role('alert').wait_for()
  assert p.evaluate('saved.length')==0
  note.fill('x'*2000)
  save.click()
  p.get_by_text('lost response').wait_for()
  assert len(note.input_value())==2000
  save.click()
  p.get_by_text('verify interrupted').wait_for()
  save.click()
  p.wait_for_function('window.destination==="/app"')
  ids=p.evaluate('saved.filter(x=>x.url.endsWith("/memory")).map(x=>x.body.request_id)')
  assert len(ids)==2 and len(set(ids))==1 and ids[0]
  assert p.evaluate('saved[0].body')=={'avatar_id':'notionists-1','company_id':'a'}
  print('profile retry PASS',width,flush=True)
  load('/pending?total=54')
  p.get_by_text('Testförslag 50',exact=True).wait_for()
  p.get_by_role('button',name='Nästa').click()
  p.get_by_text('Testförslag 54',exact=True).wait_for()
  assert p.get_by_text('Testförslag ',exact=False).count()==4
  p.get_by_role('button',name='Filter').click()
  p.get_by_text('tab_high_risk',exact=True).click()
  p.get_by_text('Testförslag 1',exact=True).wait_for()
  assert p.get_by_text('Testförslag ',exact=False).count()==2
  load('/pending?total=54&operation=54')
  p.get_by_text('Testförslag 54',exact=True).wait_for()
  assert p.get_by_text('Testförslag ',exact=False).count()==1
  print('pending PASS',width,flush=True)
  p.close()
 b.close()
