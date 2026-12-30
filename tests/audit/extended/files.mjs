import { sql, run, fixture, uuid } from './local.mjs'
const { company } = fixture
function upload(name, contents) {
  const form = new FormData()
  form.set('file', new Blob([contents], { type: 'text/plain' }), name)
  return form
}
const bankText =
  'Datum,Transaktion,Kategori,Belopp,Saldo\n2026-03-15,LAB LEV,,"-75,00","0,00"\n2026-03-10,LAB LEV,,"-50,00","75,00"'
const bankFile = () => {
  const form = upload('Lab.csv', bankText)
  form.set('format', 'nordea')
  return form
}
const sieText = `#FLAGGA 0
#FORMAT PC8
#SIETYP 4
#PROGRAM "Lab" "1.0"
#GEN 20260101
#ORGNR 5560000001
#FNAMN "Testbolag A"
#RAR 0 20240101 20241231
#KONTO 1930 "Bank"
#KONTO 3001 "Sales"
#KONTO 2611 "VAT"
#VER "A" 1 20240524 "Lab import"
{
#TRANS 1930 {} 125.00
#TRANS 3001 {} -100.00
#TRANS 2611 {} -25.00
}
#UB 0 1930 125.00
#UB 0 2611 -25.00
#RES 0 3001 -100.00
`
await run('files', async ({ check, record }) => {
  const base = '/api/import/'
  const bank = base + 'bank-file/'
  const preview = await check(
    'bank.parse',
    bank + 'parse',
    'POST',
    bankFile(),
    (r) => r.json?.data?.parse_result?.transactions?.length,
    2,
  )
  const hash = preview.json?.data?.file_hash
  if (hash) {
    const payload = {
      file_hash: hash,
      auto_categorize: false,
      skip_duplicates: true,
      settlement_account: '1930',
    }
    await check(
      'bank.import',
      bank + 'execute',
      'POST',
      payload,
      (r) => [r.json?.data?.status, r.json?.data?.imported],
      ['completed', 2],
    )
    await check('bank.repeat', bank + 'execute', 'POST', payload)
    await check('bank.reupload', bank + 'parse', 'POST', bankFile(), (r) => r.code, 'BANK_FILE_DUPLICATE')
    const actual = sql(
      `select count(*),sum(amount) from transactions where company_id='${company}' and description='LAB LEV'`,
    )
      .split('|')
      .map(Number)
    record({
      id: 'bank.sql',
      actual,
      expected: [2, -125],
      status: JSON.stringify(actual) === '[2,-125]' ? 'PASS' : 'FAIL',
    })
  }
  const sie = base + 'sie/'
  await check('sie.empty', sie + 'parse', 'POST', upload('empty.se', ''), (r) => r.code, 'SIE_PARSE_EMPTY')
  const parsed = await check(
    'sie.preview',
    sie + 'parse',
    'POST',
    upload('lab.se', sieText),
    (r) => [r.json?.companyIdentity?.status, r.json?.parsed?.accounts?.length],
    ['match', 3],
  )
  const session = parsed.json?.parseSessionId
  if (session) {
    const data = new FormData()
    data.set('parseSessionId', uuid(session))
    data.set('options', JSON.stringify({ createFiscalPeriod: true, onExistingPeriod: 'block' }))
    data.set(
      'mappings',
      JSON.stringify(
        ['1930', '3001', '2611'].map((account) => ({ sourceAccount: account, targetAccount: account })),
      ),
    )
    const imported = await check('sie.import', sie + 'execute', 'POST', data, (r) => r.json?.success, true)
    const period = sql(
      `select id from fiscal_periods where company_id='${company}' and period_start='2024-01-01'`,
    )
    if (imported.json?.success && period) {
      uuid(period)
      await check(
        'sie.repeat',
        sie + 'parse',
        'POST',
        upload('lab.se', sieText),
        (r) => r.code,
        'SIE_DUPLICATE_FILE',
      )
      await check(
        'sie.profit',
        '/api/reports/resultatrapport?period_id=' + period,
        'GET',
        undefined,
        (r) => r.json?.data?.net_result_current,
        100,
      )
      await check(
        'sie.export',
        '/api/reports/sie-export?period_id=' + period,
        'GET',
        undefined,
        (r) => [...r.bytes.toString('latin1').matchAll(/^#VER /gm)].length,
        1,
      )
      await check('sie.close-check', '/api/bookkeeping/fiscal-periods/' + period + '/bokslut-readiness')
    }
  }
})
