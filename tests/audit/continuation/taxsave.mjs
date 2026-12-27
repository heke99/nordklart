// Confirm a single form field against the synthetic schema and a control write.
import { suite, sql } from './suite.mjs'
import { makeK2 } from './k2lab.mjs'
const { actor, where } = await makeK2('labownerui', '556097')
const path = '/api/settings'
const contact = () => sql("select coalesce(tax_contact_name,'') from company_settings where " + where)
const supports = () =>
  sql(
    "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_settings' and column_name='preliminary_tax_monthly')",
  ) === 't'
await suite(
  'taxsave',
  async ({ compare, check }) => {
    compare('SQL har kolumn för månatlig preliminärskatt', supports(), true)
    const simple = { tax_contact_name: 'Provkontakt' }
    await check(
      'Spara enbart kontakt',
      path,
      'PUT',
      simple,
      (r) => [r.http, r.json?.data?.tax_contact_name === simple.tax_contact_name],
      [200, true],
    )
    compare('SQL rätt kontakt i kontrollprovet', contact() === simple.tax_contact_name, true)
    for (const amount of [1234, null, 0]) {
      const name = 'Provalternativ ' + String(amount)
      await check(
        'Spara kontakt och preliminärskatt ' + String(amount),
        path,
        'PUT',
        { tax_contact_name: name, preliminary_tax_monthly: amount },
        (r) => [
          r.http,
          r.json?.error?.includes('preliminary_tax_monthly') ?? false,
          r.json?.data?.preliminary_tax_monthly === amount,
        ],
        [200, false, true],
      )
      compare('SQL ny kontakt med preliminärskatt ' + String(amount), contact() === name, true)
    }
    await check(
      'Återhämtning med enbart namn',
      path,
      'PUT',
      { tax_contact_name: 'Efter avbrott' },
      (r) => r.http,
      200,
    )
    compare('SQL kontakt efter omtag', contact() === 'Efter avbrott', true)
  },
  actor,
)
