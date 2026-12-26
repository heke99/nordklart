import { run, sql, fixture, uuid, provision } from './local.mjs'
const company = fixture.other
const user = await provision('labef')
sql(`begin;
insert into company_members(company_id,user_id,role) values('${company}','${user}','owner') on conflict do nothing;
insert into user_preferences(user_id,active_company_id) values('${user}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
update company_settings set vat_registered=true,tax_contact_name='Lab EF',tax_contact_email='labef@audit.example.org',tax_contact_phone='0000000000',org_number='5560000002' where company_id='${company}';
insert into fiscal_periods(company_id,user_id,name,period_start,period_end) select '${company}','${user}','2026','2026-01-01','2026-12-31' where not exists(select 1 from fiscal_periods where company_id='${company}' and period_start='2026-01-01');
insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${user}','${company}','1930','Bank',1,'asset','debit'),('${user}','${company}','3001','Försäljning',3,'revenue','credit'),('${user}','${company}','2611','Utgående moms',2,'liability','credit')
 on conflict(company_id,account_number) do nothing;
commit;`)
const period = uuid(
  sql("select id from fiscal_periods where company_id='" + company + "' and period_start='2026-01-01'"),
)
await run(
  'sole',
  async ({ ctx, check, record }) => {
    const { data: pending } = await ctx.client.rpc('pending_legal_documents')
    if (pending?.length)
      await check(
        'ef.accept',
        '/api/legal/accept',
        'POST',
        { versionIds: pending.map((t) => t.legal_text_version_id) },
        (r) => r.http,
        200,
      )
    const current = await check(
      'ef.company',
      '/api/company/current',
      'GET',
      undefined,
      (r) => r.json?.companyId === company,
      true,
    )
    if (current.json?.companyId !== company) return
    await check(
      'ef.k3',
      '/api/company/current',
      'PATCH',
      { accounting_framework: 'k3' },
      (r) => r.http >= 400 && r.http < 500,
      true,
    )
    const posting = {
      fiscal_period_id: period,
      entry_date: '2026-03-01',
      description: 'Lab EF sale',
      lines: [
        { account_number: '1930', debit_amount: 125 },
        { account_number: '3001', credit_amount: 100 },
        { account_number: '2611', credit_amount: 25 },
      ],
    }
    if (
      !sql("select id from journal_entries where company_id='" + company + "' and description='Lab EF sale'")
    )
      await check(
        'ef.post',
        '/api/bookkeeping/journal-entries',
        'POST',
        posting,
        (r) => r.json?.data?.status,
        'posted',
      )
    const report = '/api/reports/ne-bilaga?period_id=' + period
    const parts = (r) => [
      r.json?.data?.rutor?.R1,
      r.json?.data?.rutor?.R11,
      r.json?.data?.taxAnalysis?.blockerCount > 0,
    ]
    await check(
      'ef.preview',
      '/api/bookkeeping/fiscal-periods/' + period + '/ef-declaration',
      'GET',
      undefined,
      parts,
      [100, 100, true],
    )
    await check('ef.ne', report, 'GET', undefined, parts, [100, 100, true])
    await check('ef.ne.incomplete', report + '&format=sru', 'GET', undefined, (r) => r.http, 409)
    await check(
      'ef.ne.draft',
      report + '&format=sru&allow_draft=1',
      'GET',
      undefined,
      (r) => r.bytes.subarray(0, 2).toString(),
      'PK',
    )
    await check(
      'ef.ps',
      '/api/reports/periodisk-sammanstallning/csv?year=2026&period=1&periodType=quarterly',
      'GET',
      undefined,
      (r) => r.bytes.includes('SKV574008;'),
      true,
    )
    const actual = Number(
      sql("select count(*) from journal_entries where company_id='" + company + "' and status='posted'"),
    )
    record({ id: 'ef.sql', actual, expected: 1, status: actual === 1 ? 'PASS' : 'FAIL' })
  },
  'labef',
)
