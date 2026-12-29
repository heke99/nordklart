import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),args=['--no-sandbox'])
 for width in [360,390,430,1280]:
  p=b.new_page(viewport={'width':width,'height':750})
  p.set_default_timeout(30000)
  p.on('pageerror',lambda err: print(err,flush=True))
  p.set_content('<!doctype html><html lang="sv"><body><div id="root"></div></body></html>')
  p.add_style_tag(path=os.environ['FORM_OUTPUT']+'/style.css')
  p.add_script_tag(path=os.environ['FORM_OUTPUT']+'/ui.js')
  p.fill('#company-invite-email','synthetic@example.invalid')
  assert p.locator('#company-invite-email').bounding_box()['width']>180
  assert p.get_by_role('combobox',name='members_invite_role').count()==1
  assert p.get_by_role('button',name='members_remove_label').count()==1
  assert p.get_by_role('button',name='members_revoke_label').count()==1
  assert p.get_by_text('invitations_expired_on').count()==1
  p.get_by_text('Läs igen').click()
  p.get_by_text('Inga registeruppgifter',exact=False).wait_for()
  assert p.input_value('#vat_number')=='SE556012579001'
  p.click('#number')
  assert p.input_value('#vat_number')=='SE556855488401'
  org=p.locator('input[inputmode=numeric]').first
  name=p.locator('input[autocomplete=organization]')
  city=p.locator('input[autocomplete=address-level2]')
  street=p.locator('input[autocomplete=street-address]')
  org.fill('5560125790')
  p.wait_for_function('document.querySelector("[autocomplete=organization]").value==="Första AB"')
  assert street.input_value()=='Gatan 1'
  city.fill('Manuell')
  org.fill('5568554884')
  assert name.input_value()=='' and city.input_value()=='Manuell' and street.input_value()==''
  org.fill('5560125790')
  p.wait_for_timeout(545)
  org.fill('')
  p.wait_for_timeout(310)
  assert name.input_value()=='' and city.input_value()=='Manuell'
  p.get_by_role('button',name='customize',exact=True).click()
  assert p.get_by_role('switch').count()==7
  p.get_by_role('button',name='def_cashPosition_label').click()
  account=p.locator('#accounts-cashPosition')
  account.press_sequentially('1930')
  assert account.input_value()=='1930'
  save=p.get_by_role('button',name='save',exact=True)
  save.click()
  p.get_by_role('alert').wait_for()
  assert account.input_value()=='1930'
  save.click()
  p.get_by_role('dialog').wait_for(state='hidden')
  assert p.evaluate('saved.at(-1).accountOverrides.cashPosition')==['1930']
  print('PASS',width,flush=True)
  p.close()
 b.close()
