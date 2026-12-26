import { randomUUID } from 'node:crypto'
import { run, sql, provision, uuid } from './local.mjs'
const name = 'labbalanced'
const owner = await provision(name)
const admin = uuid(sql("select user_id from platform_roles where role='platform_admin' limit 1"))
const company = sql("select id from companies where created_by='" + owner + "' limit 1") || randomUUID()
uuid(company)
if (!sql("select id from companies where id='" + company + "'"))
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab D','aktiebolag','5560000004','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method) values('${company}','Lab D','accrual') on conflict(company_id) do nothing;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
insert into fiscal_periods(company_id,user_id,name,period_start,period_end) values('${company}','${owner}','2025','2025-01-01','2025-12-31');
select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${admin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1930','Bank',1,'asset','debit'),('${owner}','${company}','2091','Eget kapital',2,'equity','credit'),('${owner}','${company}','3001','Försäljning',3,'revenue','credit'),('${owner}','${company}','2611','Utgående moms',2,'liability','credit')
 on conflict(company_id,account_number) do nothing;
commit;`)
const text = `#FLAGGA 0
#FORMAT PC8
#SIETYP 4
#PROGRAM "Lab" "1.0"
#GEN 20250101
#ORGNR 5560000004
#FNAMN "Lab D"
#RAR 0 20240101 20241231
#KONTO 1930 "Bank"
#KONTO 2091 "Equity"
#VER "A" 1 20240524 "Lab import"
{
#TRANS 1930 {} 125.00
#TRANS 2091 {} -125.00
}
#UB 0 1930 125.00
#UB 0 2091 -125.00
`
function upload() {
  const form = new FormData()
  form.set('file', new Blob([text], { type: 'text/plain' }), 'balanced.se')
  return form
}
const where = "company_id='" + company + "'"
await run(
  'control',
  async ({ check, record, ctx }) => {
    const docs = await ctx.client.rpc('pending_legal_documents')
    if (docs.data?.length)
      await check('accept', '/api/legal/accept', 'POST', {
        versionIds: docs.data.map((d) => d.legal_text_version_id),
      })
    const sie = '/api/import/sie/'
    const parsed = await check(
      'sie.balanced.preview',
      sie + 'parse',
      'POST',
      upload(),
      (r) => [r.json?.companyIdentity?.status, r.json?.parsed?.accounts?.length],
      ['match', 2],
    )
    if (!parsed.json?.parseSessionId) return
    const body = new FormData()
    body.set('parseSessionId', uuid(parsed.json.parseSessionId))
    body.set('options', JSON.stringify({ createFiscalPeriod: true, onExistingPeriod: 'block' }))
    body.set(
      'mappings',
      JSON.stringify(['1930', '2091'].map((account) => ({ sourceAccount: account, targetAccount: account }))),
    )
    const imported = await check(
      'sie.balanced.execute',
      sie + 'execute',
      'POST',
      body,
      (r) => r.json?.success,
      true,
    )
    if (!imported.json?.success) return
    const prev = uuid(sql('select id from fiscal_periods where ' + where + " and period_start='2024-01-01'"))
    const next = uuid(sql('select id from fiscal_periods where ' + where + " and period_start='2025-01-01'"))
    await check('sie.balanced.repeat', sie + 'parse', 'POST', upload(), (r) => r.code, 'SIE_DUPLICATE_FILE')
    await check(
      'sie.balanced.export',
      '/api/reports/sie-export?period_id=' + prev,
      'GET',
      undefined,
      (r) => [...r.bytes.toString('latin1').matchAll(/^#VER /gm)].length,
      1,
    )
    await check('sie.close-check', '/api/bookkeeping/fiscal-periods/' + prev + '/bokslut-readiness')
    const actual = sql(
      `select previous_period_id='${prev}',opening_balances_set,continuity_verified from fiscal_periods where ${where} and id='${next}'`,
    )
    record({ id: 'sie.link', actual, expected: 't|t|t', status: actual === 't|t|t' ? 'PASS' : 'FAIL' })
    const posting = {
      fiscal_period_id: next,
      entry_date: '2025-02-01',
      description: 'Lab sale',
      lines: [
        { account_number: '1930', debit_amount: 125 },
        { account_number: '3001', credit_amount: 100 },
        { account_number: '2611', credit_amount: 25 },
      ],
    }
    await check(
      'next.post',
      '/api/bookkeeping/journal-entries',
      'POST',
      posting,
      (r) => r.json?.data?.status,
      'posted',
    )
    for (const [id, path, fn, expected] of [
      ['continuity', 'continuity-check', (d) => [d.valid, d.checked_accounts], [true, 2]],
      ['balance', 'balance-sheet', (d) => [d.total_assets, d.total_equity_liabilities], [250, 250]],
      ['trial', 'trial-balance', (d) => d.isBalanced, true],
      ['result', 'resultatrapport', (d) => d.net_result_current, 100],
    ]) {
      await check(
        'next.' + id,
        '/api/reports/' + path + '?period_id=' + next,
        'GET',
        undefined,
        (r) => fn(r.json.data),
        expected,
      )
    }
    await check(
      'next.pdf',
      '/api/reports/balance-sheet/pdf?period_id=' + next,
      'GET',
      undefined,
      (r) => r.bytes.subarray(0, 5).toString(),
      '%PDF-',
    )
  },
  name,
)
