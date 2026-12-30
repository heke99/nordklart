// Disposable, synthetic lab. No year-end execution, changes to the chart or
// direct ledger writes. A period with existing staging is never overwritten.
import { randomUUID } from 'node:crypto'
import { fixture, origin, sql, suite, uuid } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
const stamp = 'ANL' + randomUUID().replaceAll('-', '').slice(0, 12)
const { company, owner } = fixture
const scope = `company_id='${company}'`
const periods = '/api/bookkeeping/fiscal-periods/'
const assets = '/api/assets'
const period = (year) =>
  uuid(
    sql(
      `select id from fiscal_periods where ${scope} and period_start='${year}-01-01' and period_end='${year}-12-31' and not is_closed and locked_at is null and not ledger_locked`,
    ),
  )
const count = (table, where) => Number(sql(`select count(*) from ${table} where ${scope} and (${where})`))
const myAsset = (id, where = 'true') =>
  count('assets', `id='${uuid(id)}' and user_id='${owner}' and name like '${stamp}%' and ${where}`)
const verifications = (name, where = 'true') =>
  count('journal_entries', `status='posted' and description='${name}' and ${where}`)
const net = (id, acct) =>
  Number(
    sql(
      `select coalesce(sum(l.debit_amount-l.credit_amount),0) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.id='${uuid(id)}' and j.status='posted' and l.account_number='${acct}'`,
    ),
  )
const route = (id) => assets + '/' + uuid(id)
const status = (r) => r.http
const bad = (r) => r.http >= 400 && r.http < 500
const ownId = (r) => {
  const id = uuid(r?.json?.data?.id)
  if (!myAsset(id)) throw Error('Missing local asset')
  return id
}
const base = (suffix, acquisition_date, acquisition_cost) => ({
  name: stamp + suffix,
  category: 'equipment',
  acquisition_date,
  acquisition_cost,
  useful_life_months: 60,
  depreciation_method: 'linear',
})
const inventoryYear = 2024
const inventoryId = period(inventoryYear)
const inventory = periods + inventoryId + '/inventory'
const noStock = () =>
  count(
    'journal_entries',
    `fiscal_period_id='${inventoryId}' and source_type='year_end_inventory' and status in ('posted','draft')`,
  ) === 0
const unchanged = () =>
  sql(
    `select coalesce(sum(l.debit_amount-l.credit_amount),0)=0 from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.status='posted' and j.entry_date<='${inventoryYear}-12-31' and l.account_number='1460'`,
  ) === 't' && noStock()
const rec = { account: '1460', cost: 1200, net_realizable_value: 950, method: 'lowest_value' }
const current = period(2026)
await suite('assets', async ({ check, compare, blocked }) => {
  const get = (name, path, test, expected) => check(name, path, 'GET', undefined, test, expected)
  const post = (name, path, data, test = status, expected = 200) =>
    check(name, path, 'POST', data, test, expected)
  const patch = (name, id, data, test = status, expected = 200) =>
    check(name, route(id), 'PATCH', data, test, expected)
  async function step(label, fn) {
    try {
      await fn()
    } catch (e) {
      blocked(label, e.name === 'TimeoutError' ? 'Kontroll eller svar uteblev' : e.name)
    }
  }
  async function purchase(input) {
    const pid = period(Number(input.acquisition_date.slice(0, 4)))
    const name = 'Inköp ' + input.name
    const cost = input.acquisition_cost
    const r = await post(
      'Bokför inköp av inventarie för ' + cost + ' kr',
      '/api/bookkeeping/journal-entries',
      {
        entry_date: input.acquisition_date,
        fiscal_period_id: pid,
        description: name,
        lines: [
          { account_number: '1220', debit_amount: cost },
          { account_number: '1930', credit_amount: cost },
        ],
      },
      (r) => [r.http, r.json?.data?.status === 'posted'],
      [200, true],
    )
    const id = uuid(r?.json?.data?.id)
    compare(
      'SQL inköp för ' + cost + ' kr leder till exakt en balanserad verifikation',
      [verifications(name), net(id, '1220'), net(id, '1930')],
      [1, cost, -cost],
    )
  }
  await step('Lagerinventering via API', async () => {
    await get(
      'Inventeringsdag, lagerkonton och bokfört värde mot SQL',
      inventory,
      (r) => {
        const a = r.json?.data?.accounts
        const x = a?.find((i) => i.account === '1460')
        return [
          r.http,
          r.json?.data?.balance_date === '2024-12-31',
          a?.length,
          x?.change_account === '4960',
          x?.booked_balance,
        ]
      },
      [200, true, 6, true, 0],
    )
    if (!unchanged()) return blocked('Lagerprov', 'Testperioden har redan en lagerpost')
    for (const [title, counts] of [
      ['Tom inventering', []],
      ['Dubbelräknat lagerkonto', [rec, rec]],
      ['Negativt inköpsvärde', [{ ...rec, cost: -1 }]],
      ['Negativt nettoförsäljningsvärde', [{ ...rec, net_realizable_value: -2 }]],
      ['Ej lagerkonto', [{ ...rec, account: '6110' }]],
    ])
      await post(title + ' stoppas', inventory, { counts }, status, 400)
    compare('SQL ingen lagerverifikation efter avvisade värden', unchanged(), true)
    for (const [title, cost, nrv, method] of [
      ['Lägsta värdet', 1200, 0, 'lowest_value'],
      ['97 procent', 0, null, 'alternative_97'],
    ]) {
      const counts = [{ account: '1460', cost, net_realizable_value: nrv, method }]
      await post(
        title + ' ger noll utan lagerbokning',
        inventory,
        { counts },
        (r) => {
          const d = r.json?.data
          return [
            r.http,
            d?.valuations?.[0]?.value,
            d?.valuations?.[0]?.taxFloor,
            d?.journal_entry === null,
            unchanged(),
          ]
        },
        [200, 0, 0, true, true],
      )
    }
    const available = count('chart_of_accounts', "account_number in ('1460','4960') and is_active")
    if (available < 2) {
      await post(
        'Saknade lagerkonton ger ett hanterbart valideringsfel',
        inventory,
        { counts: [rec] },
        (r) => [r.http, r.json?.error?.code === 'ACCOUNTS_NOT_IN_CHART'],
        [400, true],
      )
      compare('SQL ingen lagerförändring när kontona saknas', unchanged(), true)
      blocked('Bokför positiv lagerförändring och återläs', 'Kontoparet 1460 och 4960 saknas i labbet')
    } else {
      const r = await post(
        'Inventering till lägsta värdet',
        inventory,
        { counts: [rec] },
        (r) => [r.http, r.json?.data?.valuations?.[0]?.value],
        [201, 950],
      )
      const id = uuid(r?.json?.data?.journal_entry?.id)
      compare('SQL lagerökning', [net(id, '1460'), net(id, '4960')], [950, -950])
      await post(
        'Samma inventering skapar inte en andra bokning',
        inventory,
        { counts: [rec] },
        (r) => [r.http, r.json?.data?.journal_entry === null],
        [200, true],
      )
    }
  })
  await step('Kontroll av tillgångsfält', async () => {
    const item = base('Validering', '2026-06-01', 61000)
    for (const [label, body] of [
      ['Anskaffningsvärde noll', { acquisition_cost: 0 }],
      ['Anskaffningsvärde lägre än restvärde', { salvage_value: 61001 }],
      [
        'Konton för anskaffning och avskrivning identiska',
        { bas_asset_account: '1220', bas_accumulated_account: '1220' },
      ],
      ['Inventarie med fel kontoklass', { bas_asset_account: '1930' }],
      ['Restvärdesmetod utan mål', { depreciation_method: 'restvardesavskrivning_25' }],
      [
        'Restvärde lika med inköpspris',
        { depreciation_method: 'restvardesavskrivning_25', restvarde_target: 61000 },
      ],
      [
        'Mer än hundra procents sammanlagd användning',
        { business_use_percentage: 95, private_use_percentage: 25 },
      ],
      ['Ogiltigt kalenderdatum', { acquisition_date: '2026-02-31' }],
    ])
      await post(label + ' avvisas', assets, { ...item, ...body }, bad, true)
    await post(
      'K2 tillåter inte K3-komponenter',
      assets,
      {
        ...item,
        k3_components: [
          { name: 'Del A', cost: 32000, useful_life_months: 48 },
          { name: 'Del B', cost: 29000, useful_life_months: 60 },
        ],
      },
      (r) => [r.http, r.json?.error?.code === 'K3_REQUIRED_FOR_COMPONENTS'],
      [422, true],
    )
    compare(
      'SQL ingen inventarie med restvärde över inköpspris',
      count('assets', `name='${item.name}' and salvage_value>acquisition_cost`),
      0,
    )
  })
  await step('Avskrivningsplan och lagring', async () => {
    const year = 2025
    const input = base('Plan', '2025-01-01', 60000)
    const id = ownId(await post('Skapa linjär inventarie med fem års livslängd', assets, input))
    await purchase(input)
    const preview = async (title, yr, amount, value, prorated = false) =>
      get(
        title,
        periods + period(yr) + '/depreciation',
        (r) => {
          const item = r.json?.data?.items?.find((i) => i.asset.id === id)
          return [r.http, item?.amount ?? 0, item?.netBookValueAfter ?? null, item?.proRated ?? false]
        },
        [200, amount, value, prorated],
      )
    await preview('Avskrivning 2025, helår linjärt', year, 12000, 48000)
    await preview('Linjär avskrivning före inköpsåret uteblir', 2024, 0, null)
    await patch('Justera till restvärde på 10 000 kr', id, { salvage_value: 10000 })
    await preview('Linjär plan räknar bort restvärdet', year, 10000, 50000)
    await patch('Återställ restvärde och spara anteckning', id, { salvage_value: 0, notes: stamp })
    await get(
      'Återläs sparade fält, konton och nyttjandetid',
      route(id),
      (r) => {
        const a = r.json?.data
        return [
          r.http,
          a?.notes === stamp,
          a?.useful_life_months,
          a?.salvage_value,
          a?.bas_asset_account === '1220',
          a?.bas_accumulated_account === '1229',
          a?.bas_expense_account === '7832',
        ]
      },
      [200, true, 60, 0, true, true, true],
    )
    for (const [label, method, value, target] of [
      ['30 procent', 'declining_balance_30', 18000, null],
      ['20 procent', 'declining_balance_20', 12000, null],
      ['25 procent med mål 12 000', 'restvardesavskrivning_25', 12000, 12000],
    ]) {
      await patch(
        'Byt metod till ' + label,
        id,
        { depreciation_method: method, restvarde_target: target },
        (r) => [r.http, r.json?.data?.depreciation_method === method],
        [200, true],
      )
      await preview('Beräkna årets avskrivning med ' + label, year, value, 60000 - value)
      await preview('Ingen avskrivning före anskaffning med ' + label, 2024, 0, null)
    }
    await patch('Återställ linjär metod och töm metodens mål', id, {
      depreciation_method: 'linear',
      restvarde_target: null,
    })
    await patch(
      'Motstridig kontoändring avvisas med klientfel',
      id,
      { bas_accumulated_account: '1220' },
      bad,
      true,
    )
    compare(
      'SQL plan före förberedelse av bokslut',
      myAsset(
        id,
        "acquisition_cost=60000 and useful_life_months=60 and depreciation_method='linear' and restvarde_target is null and bas_accumulated_account='1229'",
      ),
      1,
    )
    // Staging supersedes the whole group. Never touch another run's rows.
    const open = [2025, 2024].find((yr) => {
      const w = "fiscal_period_id='" + period(yr) + "'"
      return (
        !count('year_end_staged_adjustments', w + " and adjustment_group='depreciation'") &&
        !count('year_end_previews', w + " and status='active'")
      )
    })
    if (!open) return blocked('Lagra årsavskrivning', 'Ingen tom period för en egen avskrivning')
    const pid = period(open)
    let stagingId = id
    if (open !== year) {
      const separate = base('Separat', open + '-01-01', 60000)
      stagingId = ownId(await post('Separat inventarie för avskrivningsförslag ' + open, assets, separate))
      await purchase(separate)
    }
    const group = `fiscal_period_id='${pid}' and adjustment_group='depreciation'`
    const own = `${group} and stable_key='asset:${stagingId}'`
    const safe = () =>
      !count('year_end_staged_adjustments', group + ` and stable_key<>'asset:${stagingId}'`) &&
      !count('year_end_previews', `fiscal_period_id='${pid}' and status='active'`)
    const url = periods + pid + '/depreciation'
    for (const title of ['Spara eget avskrivningsförslag', 'Spara exakt samma avskrivningsförslag igen']) {
      if (!safe())
        return blocked(title, 'Perioden innehåller redan andra justeringar eller förhandsgranskningar')
      await post(
        title,
        url,
        { asset_ids: [stagingId] },
        (r) => [r.http, r.json?.data?.staged?.count],
        [200, 1],
      )
      compare(
        'SQL efter ' + title.toLowerCase(),
        [
          count(
            'year_end_staged_adjustments',
            own +
              " and status='approved' and journal_lines->0->>'account_number'='7832' and (journal_lines->0->>'debit_amount')::numeric=12000 and journal_lines->1->>'account_number'='1229' and (journal_lines->1->>'credit_amount')::numeric=12000",
          ),
          count('depreciation_schedules', `asset_id='${stagingId}' and journal_entry_id is not null`),
        ],
        [1, 0],
      )
    }
    await get(
      'Eget avskrivningsförslag finns kvar en gång',
      url,
      (r) => [r.http, r.json?.data?.stagedAssetIds?.filter((a) => a === stagingId).length],
      [200, 1],
    )
  })
  await step('Avyttring tidigare än inköp', async () => {
    const input = base('Datum', '2026-09-01', 49300)
    const id = ownId(await post('Skapa separat inventarie för datumkontroll', assets, input))
    await purchase(input)
    const body = {
      disposed_at: '2026-08-31',
      disposed_proceeds: 49300,
      proceeds_account: '1930',
      fiscal_period_id: current,
    }
    await post('Sälj inte tillgången dagen innan den anskaffas', route(id) + '/dispose', body, bad, true)
    compare(
      'SQL datumfel lämnar aktiv inventarie och ingen försäljningsverifikation',
      [
        myAsset(id, 'disposed_at is null'),
        verifications('Avyttring av tillgång: ' + input.name, "entry_date='2026-08-31'"),
        myAsset(id, 'disposed_at<acquisition_date'),
      ],
      [1, 0, 0],
    )
  })
  const browser = await launch()
  try {
    const ctx = await context(browser, 'owner', 1440)
    const p = await ctx.newPage(),
      main = p.locator('main'),
      dialog = p.getByRole('dialog').last()
    const choose = async (id, name) => {
      await p.locator('#' + id).click()
      await p.getByRole('option', { name }).first().click()
    }
    const visible = (loc, n = 4500) =>
      loc.waitFor({ timeout: n }).then(
        () => true,
        () => false,
      )
    const button = (name, root = main) => root.getByRole('button', { name, exact: true }).first()
    async function press(title, url, action, test, expected) {
      return check(title, url, 'POST', undefined, test, expected, async () => {
        const start = performance.now()
        const [response] = await Promise.all([
          p.waitForResponse((r) => new URL(r.url()).pathname === url && r.request().method() === 'POST', {
            timeout: 14000,
          }),
          action.click(),
        ])
        return {
          http: response.status(),
          ms: Math.round(performance.now() - start),
          json: await response.json().catch(() => null),
        }
      })
    }
    const sale = base('Webb', '2026-07-01', 54000)
    let id
    await step('Skapa och återläs via tillgångsregistret', async () => {
      await p.goto(origin + '/assets', { waitUntil: 'domcontentloaded' })
      const create = button('Ny tillgång'),
        save = button('Spara', dialog)
      await create.click()
      await dialog.locator('#asset-name').fill(stamp + ' avbryt')
      await button('Avbryt', dialog).click()
      await dialog.waitFor({ state: 'hidden' })
      compare('Klicka avbryt lämnar registret utan ny post', count('assets', `name='${stamp} avbryt'`), 0)
      await create.click()
      await p.locator('#asset-name').fill('')
      await save.click()
      compare(
        'Tomt formulär visar svenska krav på namn och pris',
        await visible(dialog.getByText(/Fyll i namn/)),
        true,
      )
      await p.locator('#asset-name').fill(sale.name)
      await p.locator('#asset-cost').fill('54000')
      await p.locator('#asset-date').fill(sale.acquisition_date)
      const life = p.locator('#asset-life')
      await choose('asset-category', /Dator/)
      const computerLife = Number(await life.inputValue())
      await choose('asset-category', /Byggnad/)
      const propertyLife = Number(await life.inputValue())
      compare(
        'Kategori väljer tre år för dator och tjugofem för byggnad',
        [computerLife, propertyLife],
        [3, 25],
      )
      const split = dialog.locator('input[id*=land],input[id*=building]')
      compare('Byggnad har fält för fördelning av mark och byggnad', (await split.count()) > 0, true)
      await press('Spara byggnad med endast de fält formuläret erbjuder', assets, save, status, 200)
      if (!(await dialog.isVisible())) await create.click()
      await choose('asset-category', /^Inventarier$/)
      await p.locator('#asset-name').fill(sale.name)
      await p.locator('#asset-cost').fill('54000')
      await p.locator('#asset-date').fill(sale.acquisition_date)
      compare('Byt tillbaka till inventarier och fem år', Number(await life.inputValue()), 5)
      await choose('asset-method', /Restvärde/)
      const residual = p.locator('#asset-restvarde')
      await residual.fill('54000')
      await save.click()
      compare(
        'Mål motsvarande hela inköpspriset stoppas i dialogen',
        await visible(
          dialog.getByText('Restvärdet måste vara lägre än anskaffningsvärdet.', { exact: true }),
        ),
        true,
      )
      await choose('asset-method', /^Linjär$/)
      compare('Återgång till linjär metod döljer målfält', await residual.isHidden(), true)
      const response = await press(
        'Klicka Spara för inventarie på 54 000 kronor',
        assets,
        save,
        (r) => [r.http, r.json?.data?.acquisition_cost, r.json?.data?.useful_life_months],
        [200, 54000, 60],
      )
      id = ownId(response)
      const row = main.getByRole('row').filter({ hasText: sale.name })
      await row.waitFor()
      await p.reload({ waitUntil: 'domcontentloaded' })
      await row.waitFor()
      compare(
        'Återläs listans värde, livslängd och aktiva status',
        [
          (await row.innerText()).replace(/\s/g, '').includes('54000'),
          await row.getByText('5 år (60 mån)').isVisible(),
          await row.getByText('Aktiv').isVisible(),
        ],
        [true, true, true],
      )
    })
    if (!id) id = ownId(await post('Ny inventarie för separat avyttringskontroll', assets, sale))
    const url = route(id) + '/dispose'
    const body = {
      disposed_at: '2026-09-30',
      disposed_proceeds: 67500,
      proceeds_account: '1930',
      proceeds_vat: 13500,
      vat_treatment: 'standard_25',
      fiscal_period_id: current,
    }
    await purchase(sale)
    await get(
      'Linjära avskrivningar för 184 av 365 dagar',
      periods + current + '/depreciation',
      (r) => {
        const proposal = r.json?.data?.items?.find((i) => i.asset.id === id)
        return [r.http, proposal?.amount, proposal?.proRated, proposal?.netBookValueAfter]
      },
      [200, 5444, true, 48556],
    )
    await post('Fel moms avvisas innan försäljning', url, { ...body, proceeds_vat: 10 }, status, 400)
    const saleLabel = 'Avyttring av tillgång: ' + sale.name
    compare(
      'SQL saknar avyttring efter fel moms',
      [myAsset(id, 'disposed_at is null'), verifications(saleLabel)],
      [1, 0],
    )
    let sold
    await step('Avyttring via formulär', async () => {
      await p.goto(origin + '/assets', { waitUntil: 'domcontentloaded' })
      const open = main.locator('a[href="/assets/' + id + '/dispose"]')
      const date = main.locator('#disposalDate')
      const proceeds = main.locator('#proceeds')
      const vat = main.locator('#vatAmount')
      const submit = button('Avyttra')
      await open.click()
      await date.fill('2025-11-17')
      await main.locator('#period').filter({ hasText: '2025' }).waitFor()
      await date.fill(body.disposed_at)
      await main.locator('#period').filter({ hasText: '2026' }).waitFor()
      compare(
        'Datumbyte väljer rätt period och visar mottagarkonto',
        (await main.locator('#proceedsAccount').inputValue()) === '1930',
        true,
      )
      await proceeds.fill('67500,00')
      await p.waitForTimeout(300)
      compare('Svenskt decimalkomma ger 13 500 i utgående moms', Number(await vat.inputValue()), 13500)
      compare(
        'Pris 67500,00 ska inte visas som noll när försäljningsknappen är aktiv',
        [
          Number(
            (await main.getByText('Brutto', { exact: true }).locator('..').innerText())
              .replace(/[^0-9,]/g, '')
              .replace(',', '.'),
          ),
          await submit.isEnabled(),
        ],
        [67500, true],
      )
      await proceeds.fill('67500.00')
      await p.waitForTimeout(300)
      compare('Samma pris med punkt ger 13 500 i utgående moms', Number(await vat.inputValue()), 13500)
      await choose('vatTreatment', /^Momsfri$/)
      await p.waitForTimeout(250)
      compare(
        'Momsfri försäljning nollställer och spärrar momsfältet',
        [Number(await vat.inputValue()), await vat.isDisabled()],
        [0, true],
      )
      await choose('vatTreatment', /Standard 25/)
      await p.waitForTimeout(250)
      const adjust = main.locator('#jamkningEnabled')
      if ((await adjust.getAttribute('aria-checked')) === 'true') {
        await adjust.click()
        await p.waitForTimeout(350)
        compare(
          'Stäng av jämkning och behåll manuellt val',
          (await adjust.getAttribute('aria-checked')) === 'false',
          true,
        )
      }
      await button('Avbryt').click()
      await open.waitFor()
      compare(
        'Avbryt försäljning lämnar tillgången aktiv',
        [myAsset(id, 'disposed_at is null'), verifications(saleLabel)],
        [1, 0],
      )
      await open.click()
      await date.fill(body.disposed_at)
      await proceeds.fill('67500')
      await p.waitForFunction(() => Number(document.querySelector('#vatAmount')?.value) === 13500)
      await main.locator('#period').filter({ hasText: '2026' }).waitFor()
      sold = await press(
        'Avyttra inventarie till bokfört värde med 25 procent moms',
        url,
        submit,
        (r) => [r.http, r.json?.data?.gain_or_loss, r.json?.data?.asset?.disposed_proceeds_vat],
        [200, 0, 13500],
      )
      if (sold?.http === 200) {
        const row = main.getByRole('row').filter({ hasText: sale.name })
        await row.waitFor()
        compare(
          'Efter försäljning visas Avyttrad utan ny försäljningsknapp',
          [await row.getByText('Avyttrad', { exact: true }).isVisible(), await open.count()],
          [true, 0],
        )
      }
    })
    if (!sold && myAsset(id, 'disposed_at is null') && verifications(saleLabel) === 0)
      sold = await post('Fristående avyttring till bokfört värde', url, body)
    if (sold?.http === 200) {
      const voucher = uuid(sold.json.data.disposal_entry.id)
      compare(
        'SQL exakt en försäljning, nettovärde noll och korrekt momskonto',
        [
          verifications(saleLabel),
          net(voucher, '1220'),
          net(voucher, '1930'),
          net(voucher, '2611'),
          myAsset(id, "disposed_at='2026-09-30' and disposed_proceeds=67500 and disposed_proceeds_vat=13500"),
        ],
        [1, -54000, 67500, -13500, 1],
      )
      await get(
        'Endast aktiva filtrerar bort såld inventarie',
        assets + '?active=true',
        (r) => [r.http, r.json?.data?.some((a) => a.id === id)],
        [200, false],
      )
      await post('Andra avyttringen ger ett hanterbart konfliktsvar', url, body, bad, true)
      compare('SQL ingen extra verifikation efter nytt försök', verifications(saleLabel), 1)
    }
    await step('Inventeringskort i bokslutsguiden', async () => {
      const readiness = await get(
        'Hämta förkontroll före lagerinventering',
        periods + inventoryId + '/bokslut-readiness',
        status,
        200,
      )
      await p.goto(origin + '/bookkeeping/year-end?period=' + inventoryId, { waitUntil: 'domcontentloaded' })
      const next = button('Fortsätt')
      await next.waitFor({ timeout: 30000 })
      compare(
        'Guidens knapp följer förkontrollens status',
        await next.isEnabled(),
        readiness?.json?.data?.ready,
      )
      if (await next.isDisabled())
        return blocked('Fysisk inventering i gränssnittet', 'Fortsätt är spärrad av bokslutets förkontroll')
      await next.click()
      const value = main.locator('#cost-1460')
      await value.fill('1200')
      await main.locator('#nrv-1460').fill('950')
      await main.locator('#alt-1460').click()
      compare('Välj 97 procent för handelsvaror', await main.locator('#alt-1460').isChecked(), true)
    })
  } finally {
    await browser.close()
  }
})
