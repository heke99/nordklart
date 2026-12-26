// Isolated SIE4 cycle. New company only. No accounting fixture data, all imports through the application.
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { suite, sql, uuid, origin } from './suite.mjs'
import { provision, login } from '../extended/local.mjs'

let index = 0
while (
  sql("select count(*) from auth.users where email='labsiecycle" + (index || '') + "@audit.example.org'") !==
  '0'
)
  index++
const actor = 'labsiecycle' + (index || '')
const owner = await provision(actor)
const company = uuid(randomUUID())
const admin = uuid(sql("select user_id from platform_roles where role='platform_admin' limit 1"))
const where = "company_id='" + company + "'"
const org = '556062' + String(index).padStart(4, '0')
async function bootstrap(actor, owner, company, org) {
  sql(`begin;
insert into companies(id,name,entity_type,org_number,created_by) values('${company}','Lab SIE','aktiebolag','${org}','${owner}');
insert into company_members(company_id,user_id,role) values('${company}','${owner}','owner');
insert into company_settings(company_id,company_name,accounting_method,onboarding_complete,entity_type)
values('${company}','Lab SIE','accrual',true,'aktiebolag') on conflict(company_id) do nothing;
insert into user_preferences(user_id,active_company_id) values('${owner}','${company}') on conflict(user_id) do update set active_company_id=excluded.active_company_id;
select set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','${admin}',true);
select set_config('request.jwt.claim.role','authenticated',true);
select platform_grant_complimentary_full_access('${company}');
commit;`)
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

const root = '/api/import/sie',
  parse = root + '/parse',
  execute = root + '/execute',
  accounts = root + '/create-accounts'
const route = (id) => root + '/' + uuid(id)
const count = (t, x = 'true') => Number(sql(`select count(*) from ${t} where ${where} and (${x})`))
const period = (y) => uuid(sql(`select id from fiscal_periods where ${where} and period_start='${y}-01-01'`))
const nums = (q) => sql(q).split('|').map(Number)
const state = (id, status) => count('sie_imports', `id='${uuid(id)}' and status='${status}'`)
const balance = (year) =>
  nums(
    `select count(distinct j.id),coalesce(sum(l.debit_amount-l.credit_amount),0),coalesce(sum(l.debit_amount-l.credit_amount) filter(where account_number='1930'),0),coalesce(sum(l.debit_amount-l.credit_amount) filter(where account_number='2091'),0) from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.fiscal_period_id='${period(year)}' and j.status in('posted','reversed')`,
  )
const reversals = (id) =>
  nums(
    `select count(distinct r.original_entry_id), count(distinct r.reversal_entry_id),count(distinct j.id) filter(where j.status='reversed' and j.reversed_by_id=r.reversal_entry_id and k.source_type='storno' and k.reverses_id=j.id and k.status='posted'),count(*) filter(where x.account_number=y.account_number and x.debit_amount=y.credit_amount and x.credit_amount=y.debit_amount) from sie_import_entry_reversals r join journal_entries j on r.original_entry_id=j.id join journal_entries k on r.reversal_entry_id=k.id join journal_entry_lines x on x.journal_entry_id=j.id join journal_entry_lines y on y.journal_entry_id=k.id and y.account_number=x.account_number where r.company_id='${company}' and r.sie_import_id='${uuid(id)}' and j.company_id=r.company_id and k.company_id=r.company_id`,
  )
const pointer = (id) =>
  count(
    'fiscal_periods',
    `id='${period(2025)}' and previous_period_id='${period(2024)}' and opening_balances_set and continuity_verified and opening_balance_entry_id in(select id from journal_entries where ${where} and status='posted' and sie_import_id='${uuid(id)}')`,
  )
const file = (amount, year = 2024) => ({
  name: 'lab' + amount + '.se',
  mimeType: 'text/plain',
  buffer: Buffer.from(`#FLAGGA 0
#FORMAT PC8
#SIETYP 4
#PROGRAM "Lab" "1.0"
#GEN 20260101
#ORGNR ${org}
#FNAMN "Lab SIE"
#RAR 0 ${year}0101 ${year}1231
#KONTO 1930 "Bank"
#KONTO 2091 "Kapital"
#VER "A" 1 ${year}0524 "Lab SIE"
{
#TRANS 1930 {} ${amount}
#TRANS 2091 {} -${amount}
}
#UB 0 1930 ${amount}
#UB 0 2091 -${amount}
`),
})
const input = (amount, id, y) => {
  const f = file(amount, y),
    body = new FormData()
  body.set('file', new Blob([f.buffer], { type: f.mimeType }), f.name)
  if (id) body.set('replaceImportId', uuid(id))
  return body
}
const run = (sid, id) => {
  const body = new FormData()
  body.set('parseSessionId', uuid(sid))
  body.set(
    'options',
    JSON.stringify({
      createFiscalPeriod: true,
      onExistingPeriod: id ? 'replace' : 'block',
      replaceImportId: id || null,
    }),
  )
  body.set(
    'mappings',
    JSON.stringify(['1930', '2091'].map((account) => ({ sourceAccount: account, targetAccount: account }))),
  )
  return body
}
const result = (r) => [
  r.http,
  r.json?.success,
  r.json?.result?.journalEntriesCreated,
  Boolean(r.json?.result?.nextPeriodIBResync),
]
const error = (r) => [r.http, r.json?.error?.code]
const parsed = (r) => [
  r.http,
  r.json?.companyIdentity?.status,
  r.json?.parsed?.accounts?.length,
  r.json?.parsed?.stats?.totalVouchers,
]
const details = (r) => [r.http, r.json?.data?.status, r.json?.data?.posted_vouchers]
const first = 125.25,
  second = 238.75
await suite(
  'siecycle',
  async ({ check, compare, blocked }) => {
    const post = (name, url, body, extract, expected) => check(name, url, 'POST', body, extract, expected)
    const get = (name, url, extract, expected) => check(name, url, 'GET', undefined, extract, expected)
    const del = (name, url, extract, expected) => check(name, url, 'DELETE', undefined, extract, expected)
    const refuseDelete = (id, desc) =>
      del('Direktradering av ' + desc + ' nekas', route(id), error, [409, 'SIE_DELETE_POSTED_FORBIDDEN'])
    function verify(label, num, amount) {
      for (const year of [2024, 2025])
        compare(
          'SQL ' + label + ' för ' + year + ', antal, differens, bank och eget kapital',
          balance(year),
          [num, 0, amount, -amount || 0],
        )
    }
    async function exported(label, amount) {
      await get(
        'SIE-export av utgående bank och eget kapital ' + label,
        '/api/reports/sie-export?period_id=' + period(2024),
        (r) => {
          if (r.http !== 200) return r.http
          const txt = r.bytes.toString('latin1')
          return [
            r.http,
            ...['1930', '2091'].map((n) =>
              Number(txt.match(new RegExp('^#UB 0 ' + n + ' ([-.0-9]+)', 'm'))?.[1] ?? 0),
            ),
          ]
        },
        [200, amount, -amount || 0],
      )
    }
    compare(
      'Nytt bolag saknar tidigare importer och verifikationer',
      [count('sie_imports'), count('journal_entries')],
      [0, 0],
    )
    await get('Tom importlista', root, (r) => [r.http, r.json?.count], [200, 0])
    await post(
      'Skapa nästa öppna år före importen',
      '/api/bookkeeping/fiscal-periods',
      { name: '2025', period_start: '2025-01-01', period_end: '2025-12-31' },
      (r) => r.http,
      201,
    )
    if (!count('fiscal_periods', "period_start='2025-01-01'"))
      return blocked('Överföringsprov', 'Perioden saknas')
    const p1 = await post('Analysera SIE4-fil med två konton', parse, input(first), parsed, [
      200,
      'match',
      2,
      1,
    ])
    if (!p1?.json?.parseSessionId) return blocked('Import', 'Ingen analys')
    const sid = uuid(p1.json.parseSessionId)
    compare(
      'SQL arkiverad förhandsvisning utan bokning',
      [
        count('sie_parse_sessions', `id='${sid}' and status='staged' and archived_at is not null`),
        count('journal_entries'),
      ],
      [1, 0],
    )
    await post(
      'Tomt kontourval ger valideringsfel',
      accounts,
      { accounts: [] },
      (r) => r.http >= 400 && r.http < 500,
      true,
    )
    const accs = [
      ...p1.json.parsed.accounts,
      { number: '8310', name: 'Ranteintakter' },
      { number: '8410', name: 'Rantekostnader' },
    ]
    await post(
      'Skapa saknade balanskonton samt ränteintäkt och räntekostnad',
      accounts,
      { accounts: accs },
      (r) => [r.http, r.json?.created],
      [200, 4],
    )
    await post(
      'Andra försöket skapar inga dubbletter',
      accounts,
      { accounts: accs },
      (r) => [r.http, r.json?.created],
      [200, 0],
    )
    for (const [nr, type, normal] of [
      ['1930', 'asset', 'debit'],
      ['2091', 'equity', 'credit'],
      ['8310', 'revenue', 'credit'],
      ['8410', 'expense', 'debit'],
    ]) {
      compare(
        'SQL ' + nr + ' har rätt kontotyp och normalsida',
        sql(
          `select account_type||'/'||normal_balance from chart_of_accounts where ${where} and account_number='${nr}' and is_active`,
        ),
        type + '/' + normal,
      )
    }
    const res = await post('Bokför analysen inklusive nästa års ingående balans', execute, run(sid), result, [
      200,
      true,
      2,
      true,
    ])
    if (!res?.json?.success) return blocked('Ersättning och återtag', 'Första filen kunde inte bokföras')
    const id = uuid(res.json.result.importId)
    if (!count('sie_imports', `id='${id}'`)) throw Error('Missing isolated import')
    verify('efter första filen', 1, first)
    compare('SQL kommande år länkat med verifierad IB', pointer(id), 1)
    await get('Läs originalets historik', route(id), details, [200, 'completed', 1])
    await exported('före ersättning', first)
    await post('Samma fil varnar om dubblett', parse, input(first), error, [409, 'SIE_DUPLICATE_FILE'])
    await post('Direkt ersättning utan korrigerad fil blockeras', route(id) + '/replace', {}, error, [
      409,
      'SIE_REPLACE_FILE_REQUIRED',
    ])
    await refuseDelete(id, 'bokförd import')
    compare('SQL spärrarna bevarar originalet', [state(id, 'completed'), count('journal_entries')], [1, 2])
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    let replaced,
      undone,
      ui = false,
      dialog,
      p
    const button = (name) => p.getByRole('button', { name, exact: true }).first()
    const undoResult = (r) => [r.http, r.json?.success, r.json?.reversedEntries]
    const uiCall = (name, url, method, act, extract, expected) =>
      check(name, url, method, undefined, extract, expected, async () => {
        const start = performance.now()
        const [resp] = await Promise.all([
          p.waitForResponse((r) => new URL(r.url()).pathname === url && r.request().method() === method, {
            timeout: 16000,
          }),
          act(),
        ])
        return { http: resp.status(), ms: Math.round(performance.now() - start), json: await resp.json() }
      })
    try {
      try {
        const ctx = await browser.newContext({
          locale: 'sv-SE',
          timezoneId: 'Europe/Stockholm',
          serviceWorkers: 'block',
          viewport: { width: 1440, height: 910 },
          proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
        })
        p = await ctx.newPage()
        p.setDefaultTimeout(7500)
        await p.goto(origin + '/login?next=/import', { waitUntil: 'domcontentloaded' })
        await p.locator('[name=email]').fill(actor + '@audit.example.org')
        await p.locator('[name=password]').fill(process.env.NKPW)
        await p.locator('form button[type=submit]').last().click()
        await p.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit', timeout: 18000 })
        if (new URL(p.url()).pathname !== '/import')
          await p.goto(origin + '/import', { waitUntil: 'domcontentloaded' })
        const option = p.locator('main [role=button]').filter({ hasText: 'SIE4' }).first()
        const advertised = (await option.innerText()).includes('.si')
        await option.click()
        const picker = p.locator('#file-input')
        compare(
          'SIE-väljaren accepterar marknadsförd filändelse .si',
          [advertised, (await picker.getAttribute('accept')).split(',').includes('.si')],
          [true, true],
        )
        const twice = await uiCall(
          'Korrigerad fil i UI upptäcker överlappande år',
          parse,
          'POST',
          () => picker.setInputFiles(file(second)),
          (r) => [...error(r), r.json?.error?.details?.importId === id],
          [409, 'SIE_DUPLICATE_PERIOD', true],
        )
        if (twice?.json?.error?.details?.importId !== id) throw Error('No matching import')
        const again = await uiCall(
          'Ersätt befintlig import öppnar ny analys',
          parse,
          'POST',
          () => button('Ersätt befintlig import').click(),
          parsed,
          [200, 'match', 2, 1],
        )
        if (!again?.json?.parseSessionId) throw Error('No matching session')
        compare(
          'SQL ersättningssession pekar på originalet och inga belopp har ändrats',
          [
            count(
              'sie_parse_sessions',
              `id='${uuid(again.json.parseSessionId)}' and replace_import_id='${id}' and status='staged'`,
            ),
            balance(2024),
          ],
          [1, [1, 0, first, -first]],
        )
        await button('Fortsätt').click()
        await button('Starta import').waitFor()
        compare(
          'Granskningen beskriver möjligheten att ångra genom storno',
          await p.getByText(/Importen kan inte ångras automatiskt/).isVisible(),
          false,
        )
        await button('Tillbaka').click()
        await button('Fortsätt').click()
        replaced = await uiCall(
          'Starta import bokför korrigerad fil via gränssnittet',
          execute,
          'POST',
          () => button('Starta import').click(),
          result,
          [200, true, 2, true],
        )
        ui = Boolean(replaced?.json?.success)
      } catch (e) {
        blocked('Ersättning med klick', e.name)
      }
      if (!ui && state(id, 'completed') && count('journal_entries') === 2) {
        const reparse = await post('Analysera rättelse via API', parse, input(second, id), parsed, [
          200,
          'match',
          2,
          1,
        ])
        if (reparse?.json?.parseSessionId)
          replaced = await post(
            'Bokför rättelse via API',
            execute,
            run(reparse.json.parseSessionId, id),
            result,
            [200, true, 2, true],
          )
      }
      let newest = id
      if (replaced?.json?.success) {
        newest = uuid(replaced.json.result.importId)
        if (!count('sie_imports', `id='${newest}'`)) throw Error('No isolated replacement')
        compare(
          'Ersättning bekräftar två storneringar och exakt original',
          [
            replaced.json.result.replacedPriorImport?.reversedEntries,
            replaced.json.result.replacedPriorImport?.importId === id,
          ],
          [2, true],
        )
        compare(
          'SQL en aktiv rättelse med koppling till ersatt original',
          [
            state(id, 'replaced'),
            count('sie_imports', `id='${newest}' and status='completed' and replaces_import_id='${id}'`),
            pointer(newest),
          ],
          [1, 1, 1],
        )
        compare(
          'SQL original, storno, dubbelriktade referenser och motsatta rader',
          reversals(id),
          [2, 2, 2, 4],
        )
        verify('efter korrigering', 3, second)
        await exported('efter korrigering', second)
        await get('Historiserat original kan läsas', route(id), details, [200, 'replaced', 1])
        await get('Bokförd ersättningsfil kan läsas', route(newest), details, [200, 'completed', 1])
        await refuseDelete(id, 'ersatt import')
        await del('Ersatt original kan inte ångras igen', route(id) + '/undo', error, [
          400,
          'SIE_UNDO_FAILED',
        ])
        await get(
          'Filtrering visar endast aktiv import',
          root + '?status=completed',
          (r) => [r.http, r.json?.count, r.json?.data?.[0]?.id === newest],
          [200, 1, true],
        )
        if (ui) {
          try {
            dialog = p.getByRole('dialog').last()
            await button('Ångra import').click()
            compare(
              'Bekräftelsen beskriver storno utan att påstå radering',
              /raderar/i.test(await dialog.innerText()),
              false,
            )
            await dialog.getByRole('button', { name: 'Avbryt' }).click()
            compare(
              'Avbryt bevarar alla bokförda rader',
              [state(newest, 'completed'), count('journal_entries')],
              [1, 6],
            )
            await button('Ångra import').click()
            undone = await uiCall(
              'Ångra import med bekräftelse',
              route(newest) + '/undo',
              'DELETE',
              () => dialog.getByRole('button', { name: 'Ångra import' }).click(),
              undoResult,
              [200, true, 2],
            )
            if (undone?.json?.success)
              compare(
                'Guiden återgår till uppladdning efter ångring',
                await p
                  .locator('#file-input')
                  .waitFor({ state: 'attached' })
                  .then(
                    () => true,
                    () => false,
                  ),
                true,
              )
          } catch (e) {
            blocked('Ångra via guidens dialog', e.name)
          }
        }
      } else {
        compare(
          'SQL misslyckad ersättning lämnar originalet intakt',
          [state(id, 'completed'), pointer(id), count('journal_entries')],
          [1, 1, 2],
        )
      }
      if (!undone?.json?.success && state(newest, 'completed'))
        undone = await del('Ångra senaste importen via API', route(newest) + '/undo', undoResult, [
          200,
          true,
          2,
        ])
      if (!undone?.json?.success) return blocked('Slutkontroll', 'Ångring saknas')
      compare(
        'SQL ångrad import med båda original och båda spegelverifikationerna',
        [state(newest, 'undone'), reversals(newest)],
        [1, [2, 2, 2, 4]],
      )
      verify('efter ångring', newest === id ? 2 : 4, 0)
      compare(
        'SQL inga kvarstående IB-hänvisningar eller markering om satt IB',
        count('fiscal_periods', 'opening_balance_entry_id is not null or opening_balances_set'),
        0,
      )
      compare(
        'SQL ingen verifierad överföring efter återtagen IB',
        count('fiscal_periods', 'continuity_verified is true'),
        0,
      )
      await exported('efter ångring', 0)
      await refuseDelete(newest, 'ångrad import')
      await del('Upprepad ångring blockeras', route(newest) + '/undo', error, [400, 'SIE_UNDO_FAILED'])
      await get('Ångrad import syns i historiken', route(newest), details, [200, 'undone', 1])
      await get(
        'Ingen aktiv import återstår',
        root + '?status=completed',
        (r) => [r.http, r.json?.count],
        [200, 0],
      )
      compare(
        'SQL efter upprepade försök är varje storno och original bevarat',
        [count('journal_entries'), count('sie_import_entry_reversals')],
        newest === id ? [4, 2] : [8, 4],
      )
      const broken = await post('Ny analys med tidigare ångrad fil', parse, input(second), parsed, [
        200,
        'match',
        2,
        1,
      ])
      if (broken?.json?.parseSessionId) {
        const partial = run(broken.json.parseSessionId)
        partial.set('mappings', JSON.stringify([{ sourceAccount: '1930', targetAccount: '1930' }]))
        await post(
          'Ofullständig kontomappning stoppas innan någon ny verifikation skapas',
          execute,
          partial,
          (r) => r.http >= 400 && r.http < 500,
          true,
        )
        compare(
          'SQL misslyckad import påverkar inte saldon eller antal verifikationer',
          [count('journal_entries'), balance(2024)[2], balance(2025)[2]],
          [newest === id ? 4 : 8, 0, 0],
        )
        const failed = sql(
          `select id from sie_imports where ${where} and status='failed' and parse_session_id='${uuid(broken.json.parseSessionId)}'`,
        )
        if (failed && count('journal_entries', `sie_import_id='${uuid(failed)}'`) === 0) {
          await del(
            'Radera endast egen obokförd misslyckad provimport',
            route(failed),
            (r) => [r.http, r.json?.success],
            [200, true],
          )
          compare('SQL borttagen obokförd provimport saknas', count('sie_imports', `id='${uuid(failed)}'`), 0)
          await get('Detaljvyn saknar raderad metadata', route(failed), error, [404, 'SIE_IMPORT_NOT_FOUND'])
        }
      }
      const retry = await post('Försök på nytt efter avvisad mappning', parse, input(second), parsed, [
        200,
        'match',
        2,
        1,
      ])
      if (retry?.json?.parseSessionId) {
        const uploaded = await post(
          'Återimportera samma fil efter ångring med kompletta mappningar',
          execute,
          run(retry.json.parseSessionId),
          result,
          [200, true, 2, true],
        )
        if (uploaded?.json?.success) {
          const latest = uuid(uploaded.json.result.importId)
          if (!state(latest, 'completed')) throw Error('Missing local retry')
          verify('efter återimport', newest === id ? 3 : 5, second)
          await del('Ångra återimporten utan att påverka historiken', route(latest) + '/undo', undoResult, [
            200,
            true,
            2,
          ])
          verify('efter sista återtag', newest === id ? 4 : 6, 0)
          compare(
            'SQL alla återtagna verifikationer och deras storno har kvar sina länkar',
            reversals(latest),
            [2, 2, 2, 4],
          )
        }
      }
    } finally {
      await browser.close()
    }
  },
  actor,
)
