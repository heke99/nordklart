import { run, sql, fixture, uuid } from './local.mjs'
const { owner, company } = fixture
const customer = uuid(sql("select id from customers where name='Kund 0001' and company_id='" + company + "'"))
const where = "company_id='" + company + "'"
function seed(note) {
  const existing = sql('select id from invoices where ' + where + " and notes='" + note + "'")
  if (existing) return uuid(existing)
  return uuid(
    sql(`with draft as (
 insert into invoices(user_id,company_id,customer_id,invoice_date,due_date,status,subtotal,subtotal_sek,vat_amount,vat_amount_sek,total,total_sek,remaining_amount,vat_treatment,vat_rate,currency,notes)
 values('${owner}','${company}','${customer}','2026-08-01','2026-08-31','draft',100,100,25,25,125,125,125,'standard_25',25,'SEK','${note}') returning id)
 insert into invoice_items(invoice_id,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account)
 select id,'Lab tjänst',1,'st',100,100,25,25,'3001' from draft returning invoice_id`),
  )
}
sql(`insert into chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
 values ('${owner}','${company}','1510','Kundfordringar',1,'asset','debit')
 on conflict(company_id,account_number) do nothing;`)
const id = seed('Lab sale control')
seed('Lab edit')
async function payment(id, byLines) {
  await run(byLines ? 'sales-lines' : 'sales', async ({ check, record }) => {
    const prefix = '/api/invoices/' + id

    const issued = await check(
      'draft.manual',
      prefix + '/mark-sent',
      'POST',
      {},
      (r) => [r.json?.status, Boolean(r.json?.journal_entry_id)],
      ['sent', true],
    )
    if (issued.http !== 200) return
    await check(
      'draft.pdf',
      prefix + '/pdf',
      'GET',
      undefined,
      (r) => r.bytes.subarray(0, 5).toString(),
      '%PDF-',
    )
    await check('draft.repeat', prefix + '/mark-sent', 'POST', {}, (r) => [400, 409].includes(r.http), true)
    for (const [amount, paid, remaining, status] of [
      [50, 50, 75, 'partially_paid'],
      [75, 125, 0, 'paid'],
    ]) {
      await check(
        'pay.' + amount,
        prefix + '/mark-paid',
        'POST',
        {
          ...(byLines
            ? {
                lines: [
                  { account_number: '1930', debit_amount: amount },
                  { account_number: '1510', credit_amount: amount },
                ],
              }
            : { amount }),
          payment_date: amount === 50 ? '2026-08-12' : '2026-08-14',
        },
        (r) => [r.json?.status, r.json?.paid_amount, r.json?.remaining_amount],
        [status, paid, remaining],
      )
      const booked = Number(
        sql(
          `select coalesce(sum(l.debit_amount),0) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.company_id='${company}' and e.source_id='${id}' and e.source_type='invoice_paid' and e.status='posted' and l.account_number='1930'`,
        ),
      )
      record({
        id: 'bank.sql.' + amount,
        actual: booked,
        expected: paid,
        status: booked === paid ? 'PASS' : 'FAIL',
      })
    }
    await check(
      'pay.repeat',
      prefix + '/mark-paid',
      'POST',
      { amount: 75, payment_date: '2026-08-14' },
      (r) => r.http >= 400 && r.http < 500,
      true,
    )
    const actual = sql(
      `select status,paid_amount::int,remaining_amount::int,invoice_number is not null,journal_entry_id is not null from invoices where ${where} and id='${id}'`,
    )
    record({
      id: 'pay.sql',
      actual,
      expected: 'paid|125|0|t|t',
      status: actual === 'paid|125|0|t|t' ? 'PASS' : 'FAIL',
    })
  })
}
await payment(id, false)
await payment(seed('Lab lines'), true)
