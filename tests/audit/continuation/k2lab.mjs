// Disposable local audit only. Bootstrap a new company as in extended/control.mjs.
// Every fiscal period and all accounting changes after bootstrap go through the app.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { sql, uuid } from './suite.mjs'
import { provision, login } from '../extended/local.mjs'

export async function makeK2(prefix, base) {
  if (
    !/^(labclosing|labyearapi|labassistant|labreadback|labtaxlocal|labbatchbook|labaddon|labfin|labinvitations|labannualfix|laboutbox|labjobs|labnotify|labstaff|labround|labinbox|labprovider|labslip|labregistry|laboffice|labtaxview|labroundui|labrouter|labassist|labteamnew|labownerui|labexpenseui|labpresspref|labpresssales|labpresscash|labpressasset)$/.test(
      prefix,
    ) ||
    !/^\d{6}$/.test(base)
  )
    throw Error('Local K2 fixture only')
  let index = 0
  while (
    sql("select count(*) from auth.users where email='" + prefix + (index || '') + "@audit.example.org'") !==
    '0'
  )
    index++
  const actor = prefix + (index || '')
  const owner = await provision(actor)
  const company = uuid(randomUUID())
  const admin = uuid(sql("select user_id from platform_roles where role='platform_admin' limit 1"))
  const where = "company_id='" + company + "'"
  // The company lookup used by readback needs a valid check digit in its lab fixture.
  const digits = base + String(index).padStart(3, '0')
  const sum = [...digits].reduce((n, x, i) => {
    const a = Number(x) * (i % 2 === 0 ? 2 : 1)
    return n + (a > 9 ? a - 9 : a)
  }, 0)
  const org =
    prefix === 'labreadback' ? digits + String((10 - (sum % 10)) % 10) : base + String(index).padStart(4, '0')
  async function bootstrap(actor, owner, company, org) {
    sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab bokslut','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,onboarding_complete,entity_type,address_line1,postal_code,city,org_number)
values('${company}','Lab bokslut','accrual',true,'aktiebolag','Labgatan 1','11111','Labstad','${org}') on conflict(company_id) do nothing;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${admin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1930','Bank',1,'asset','debit'),
 ('${owner}','${company}','2091','Eget kapital',2,'equity','credit'),
 ('${owner}','${company}','2099','Resultat',2,'equity','credit'),
 ('${owner}','${company}','3001','Försäljning',3,'revenue','credit'),
 ('${owner}','${company}','1510','Lab 1510',1,'asset','debit'),
 ('${owner}','${company}','8910','Lab 8910',8,'expense','debit'),
 ('${owner}','${company}','8999','Lab 8999',8,'expense','debit'),
 ('${owner}','${company}','8811','Lab 8811',8,'expense','debit'),
 ('${owner}','${company}','6110','Lab 6110',6,'expense','debit'),
 ('${owner}','${company}','2098','Lab 2098',2,'equity','credit'),
 ('${owner}','${company}','2898','Lab 2898',2,'liability','credit'),
 ('${owner}','${company}','2510','Lab 2510',2,'liability','credit'),
 ('${owner}','${company}','2512','Lab 2512',2,'liability','credit'),
 ('${owner}','${company}','2125','Lab 2125',2,'liability','credit'),
 ('${owner}','${company}','2440','Lab 2440',2,'liability','credit'),
 ('${owner}','${company}','2611','Utgående moms',2,'liability','credit')
 on conflict(company_id,account_number) do nothing;
commit;`)
    if (prefix === 'labrouter') return // Leave the two lab documents pending for the UI test.
    const ctx = await login(actor)
    try {
      const docs = await ctx.client.rpc('pending_legal_documents')
      if (docs.data?.length)
        await ctx.send('/api/legal/accept', 'POST', {
          versionIds: docs.data.map((d) => d.legal_text_version_id),
        })
    } finally {
      await ctx.close()
    }
  }
  await bootstrap(actor, owner, company, org)

  return { actor, owner, company, org, where }
}
export function evidence(amount) {
  const bytes = execFileSync('python3', [
    '-c',
    `import sys
from reportlab.pdfgen import canvas
f=canvas.Canvas(sys.stdout.buffer,invariant=1)
f.drawString(72,720,'Nordklart synthetic cash statement 2025-12-31 SEK ${amount}')
f.showPage()
f.save()`,
  ])
  const f = new FormData()
  f.set('file', new File([bytes], 'labclosing.pdf', { type: 'application/pdf' }))
  f.set('statement_balance', String(amount).replace('.', ','))
  return f
}
