// One event, two participants, same 12% VAT. Only the distribution over receipt lines varies.
import { makeK2 } from './k2lab.mjs'
import { suite, sql, uuid } from './suite.mjs'
if (!sql('show data_directory').endsWith('/pgflow9')) throw Error('Local pgflow9 only')
const { where, actor } = await makeK2('labexpenseui', '556092')
await suite(
  'mealrows',
  async ({ check, compare, blocked }) => {
    const post = (name, path, b, expected = 200) =>
      check(name, '/api/' + path, 'POST', b, (r) => r.http, expected)
    await post(
      'Räkenskapsår i nytt bolag',
      'bookkeeping/fiscal-periods',
      { name: 'Lab 2026', period_start: '2026-01-01', period_end: '2026-12-31' },
      201,
    )
    for (const [account_number, account_type, normal_balance] of [
      ['6071', 'expense', 'debit'],
      ['2893', 'liability', 'credit'],
      ['2641', 'liability', 'debit'],
    ])
      await post('Nytt konto ' + account_number, 'bookkeeping/accounts', {
        account_number,
        account_type,
        normal_balance,
        account_name: 'Lab',
      })
    const supplier_id = uuid(
      (
        await post('Leverantör för måltider', 'suppliers', {
          name: 'Labb',
          supplier_type: 'swedish_business',
        })
      ).json.data.id,
    )
    for (const [net, vat, cost, gross, rows] of [
      [1000, 72, 1048, 1120, [[1000], [500, 500], [300, 300, 400], [700, 300]]],
      [450, 54, 450, 504, [[450], [225, 225], [150, 150, 150]]],
      [600, 72, 600, 672, [[600], [300, 300], [200, 200, 200]]],
    ]) {
      for (const amounts of rows) {
        const tag = amounts.join(' + ') + ' kr '
        const r = await check(
          tag + 'API kostnad, moms, totalt och betalt',
          '/api/supplier-invoices',
          'POST',
          {
            supplier_id,
            supplier_invoice_number: 'KR' + amounts.join('-'),
            invoice_date: '2026-03-26',
            due_date: '2026-03-26',
            currency: 'SEK',
            vat_treatment: 'reduced_12',
            reverse_charge: false,
            paid_with_private_funds: true,
            representation_persons: 2,
            items: amounts.map((amount) => ({
              description: 'Måltid',
              account_number: '6071',
              amount,
              vat_rate: 0.12,
            })),
          },
          (r) => [
            r.http,
            r.json?.data?.subtotal,
            r.json?.data?.vat_amount,
            r.json?.data?.total,
            r.json?.data?.paid_amount,
          ],
          [200, cost, vat, gross, gross],
        )
        if (!r?.json?.data?.id) {
          blocked(tag + 'SQL', 'Saknat utlägg')
          continue
        }
        const id = uuid(r.json.data.id)
        compare(
          tag + 'API varnar om begränsning',
          !!r.json?.warnings?.some((w) => w.code === 'REPRESENTATION_VAT_CAPPED'),
          net > 600,
        )
        compare(
          tag + 'SQL antal rader, kostnad och ingående moms',
          sql(
            "select count(*),sum(line_total),sum(vat_amount) from supplier_invoice_items where supplier_invoice_id='" +
              id +
              "'",
          )
            .split('|')
            .map(Number),
          [amounts.length, cost, vat],
        )
        compare(
          tag + 'SQL bokfört på 6071, 2641, 2893 samt balans',
          sql(
            "select sum(debit_amount) filter(where account_number='6071'),sum(debit_amount) filter(where account_number='2641'),sum(credit_amount) filter(where account_number='2893'),sum(debit_amount-credit_amount) from journal_entry_lines where journal_entry_id in(select id from journal_entries where " +
              where +
              " and source_id='" +
              id +
              "' and status='posted')",
          )
            .split('|')
            .map(Number),
          [cost, vat, gross, 0],
        )
      }
    }
  },
  actor,
)
