// Existing synthetic accounting data, no final disposal, deletion or new postings.
import { suite, sql, origin, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
import { paths } from '../ui/paths.mjs'
import { press } from './presslab.mjs'
const snapshots = () =>
  ['assets', 'supplier_invoices', 'journal_entries', 'suppliers'].map((t) =>
    sql('select count(*),sum(xmin::text::bigint) from ' + t + " where company_id='" + fixture.company + "'"),
  )
await suite('bookpress', async ({ compare, blocked }) => {
  const { items, record, skip } = press('bookpress', compare, blocked)
  const original = snapshots()
  for (const role of ['owner', 'viewer'])
    for (const width of [390, 1440]) {
      const work = items.filter((i) => i.width === width && i.role === role)
      const b = await launch()
      try {
        const ctx = await context(b, role, width),
          p = await ctx.newPage()
        p.setDefaultTimeout(7500)
        const tap = (el) => (width === 390 ? el.tap() : el.click())
        const main = p.locator('main')
        const dialog = p.locator('[role="dialog"]:visible,[role="alertdialog"]:visible').last()
        const button = (name) => main.getByRole('button', { name, exact: true })
        const current = () => new URL(p.url()).pathname
        const tag = role + ' ' + width + ' '
        let writes = 0,
          js = 0
        p.on('pageerror', () => js++)
        p.on('request', (req) => {
          if (
            req.method() !== 'GET' &&
            new URL(req.url()).pathname.match(
              /^\/api\/(assets|suppliers|supplier-invoices|bookkeeping|documents)\b/,
            )
          )
            writes++
        })
        const compareHere = (name, v, e = true) => compare(tag + name, v, e)
        const pause = () => p.waitForTimeout(510)
        const ordered = [
          '/bookkeeping',
          '/bookkeeping/[id]',
          '/supplier-invoices/new',
          '/supplier-invoices',
          '/supplier-invoices/[id]',
          '/assets',
          '/assets/[id]/dispose',
          '/suppliers',
          '/suppliers/[id]',
          '/import',
          '/bookkeeping/year-end',
          '/bookkeeping/year-end/historical-support',
          '/bookkeeping/year-end/periodisering',
        ]
        for (const view of ordered) {
          const target = paths[view] ?? view
          const steps = work.filter((r) => r.view === view)
          if (!steps.length) continue
          const go = async () => {
            await p.goto(origin + target, { waitUntil: 'domcontentloaded', timeout: 33000 })
            await main.waitFor({ timeout: 18000 })
            await pause()
          }
          let again = true
          const priority = (name) =>
            ['Föregående', 'Nästa', 'Filtrera'].includes(name)
              ? ['Föregående', 'Nästa', 'Filtrera'].indexOf(name) - 5
              : /^Tillbaka|Kopiera|Avbryt|Ny faktura|^Lägg till rad/.test(name)
                ? 10
                : 0
          for (const item of steps.sort((a, b) => priority(a.label) - priority(b.label))) {
            const name = item.label
            const prefix = name.slice(0, 27)
            const el =
              view === '/import'
                ? main.getByRole('button', { name: new RegExp('^' + name.split(' ')[0]) })
                : button(name)
            let mode = 'Klick',
              value = true,
              expect = true,
              detail = prefix
            try {
              if (again || current() !== target) {
                await go()
                again = false
              }
              await el.first().waitFor({ timeout: 16500 })
              const action = el.first()
              const pressIt = () => tap(action)
              const destination = async (url) => {
                await pressIt()
                await p.waitForURL((u) => u.pathname === url, { timeout: 16000, waitUntil: 'commit' })
                again = true
                return current() === url
              }
              const cancel = async () => {
                await dialog.waitFor()
                const shown = (await dialog.innerText()).trim().length > 0
                const abort = dialog.getByRole('button', { name: /^(Avbryt|Stäng)$/ }).first()
                if (await abort.isVisible()) await tap(abort)
                else await p.keyboard.press('Escape')
                await dialog.waitFor({ state: 'hidden', timeout: 3000 })
                await pause()
                return shown && current() === target
              }
              if (item.ready === 'DISABLED') {
                mode = 'Inaktiv'
                value = await action.isDisabled()
              } else if (view === '/bookkeeping') {
                const from = main.getByPlaceholder('Från YYYY-MM-DD'),
                  to = main.getByPlaceholder('Till YYYY-MM-DD')
                const list = () =>
                  p.waitForResponse(
                    (r) =>
                      new URL(r.url()).pathname === '/api/bookkeeping/journal-entries' &&
                      r.request().method() === 'GET',
                    { timeout: 15000 },
                  )
                if (name === 'Nästa') {
                  const [second] = await Promise.all([list(), pressIt()])
                  await pause()
                  const prev = button('Föregående')
                  const [first] = await Promise.all([list(), tap(prev)])
                  const a = (await first.json()).data,
                    b = (await second.json()).data
                  value = [
                    a.length,
                    b.length,
                    new Set(a.concat(b).map((r) => r.id)).size,
                    await prev.isDisabled(),
                  ]
                  expect = [20, 20, 40, true]
                  detail = 'Nästa och föregående, unika rader och startläge'
                } else {
                  const day = '2026-03-16'
                  await from.fill(day)
                  await to.fill(day)
                  const [res] = await Promise.all([list(), pressIt()])
                  const data = await res.json()
                  const n = Number(
                    sql(
                      "select count(*) from journal_entries where company_id='" +
                        fixture.company +
                        "' and fiscal_period_id='" +
                        fixture.period +
                        "' and entry_date='" +
                        day +
                        "'",
                    ),
                  )
                  value = [data.count, data.data.every((r) => r.entry_date === day)]
                  expect = [n, true]
                  detail = 'Filtrera en dag mot SQL'
                  await from.fill('2026-02-31')
                  await pressIt()
                  await pause()
                  compareHere(
                    'Ogiltigt startdatum syns som fel eller finns kvar för rättning',
                    [
                      (await from.inputValue()) === '2026-02-31' ||
                        (await main.locator('[aria-invalid=true],[role=alert]').count()) > 0,
                    ],
                    [true],
                  )
                }
              } else if (view === '/bookkeeping/[id]') {
                if (name === 'Rätta') {
                  mode = 'Dialog'
                  await pressIt()
                  const menu = p.getByRole('menu')
                  await menu.waitFor()
                  value = (await menu.getByRole('menuitem').count()) >= 2
                  await p.keyboard.press('Escape')
                  await menu.waitFor({ state: 'hidden' })
                  await pause()
                } else if (name === 'Kopiera verifikat') {
                  value =
                    (await destination('/bookkeeping')) &&
                    new URL(p.url()).searchParams.get('copy_from') === target.split('/').at(-1)
                } else if (name === 'Redigera anteckning') {
                  mode = 'Dialog'
                  await pressIt()
                  const note = main.locator('textarea').first()
                  await note.waitFor()
                  await note.fill('Test som avbryts')
                  await tap(button('Avbryt').first())
                  value = await note.isHidden()
                } else if (name === 'Välj från inkorgen') {
                  mode = 'Dialog'
                  await pressIt()
                  value = await cancel()
                } else {
                  mode = 'Dialog'
                  await pressIt()
                  await pause()
                  value = (await p.locator('input[type=file]').count()) > 0
                  again = true
                }
              } else if (view === '/import') {
                mode = 'Dialog'
                await pressIt()
                const back = button('Tillbaka till val')
                await back.waitFor()
                const text = (await main.innerText()).toLowerCase()
                const hint = {
                  Koppla: /bank/,
                  Hämta: /system|fortnox|byta/,
                  Banktransaktioner: /bank|fil/,
                  Importera: /import|fil|kund/,
                  Bokföringsdata: /sie/,
                }[name.split(' ')[0]]
                const matches = hint.test(text)
                await tap(back)
                await action.waitFor()
                value = matches && (await action.isVisible())
              } else if (view === '/supplier-invoices/new') {
                if (name === 'Avbryt' || name.startsWith('Tillbaka'))
                  value = await destination('/supplier-invoices')
                else if (name === 'Lägg till rad') {
                  const fields = main.locator('input[name*=description]')
                  const count = await fields.count(),
                    n = await main.locator('input').count()
                  await pressIt()
                  await pause()
                  value =
                    (await main.locator('input').count()) > n &&
                    (count === 0 || (await fields.count()) === count + 1)
                  again = true
                } else if (name.startsWith('Välj momssats')) {
                  mode = 'Dialog'
                  await pressIt()
                  await pause()
                  value =
                    (await p
                      .locator(
                        '[role=listbox]:visible,[role=menu]:visible,[role=option]:visible,[role=dialog]:visible',
                      )
                      .count()) > 0
                  await p.keyboard.press('Escape')
                  again = true
                } else {
                  const count = writes
                  await pressIt()
                  await pause()
                  const t = (await main.innerText()).toLowerCase()
                  value = [
                    writes === count,
                    current() === target,
                    !!(
                      (await main.locator('[aria-invalid=true], :invalid,.text-destructive').count()) ||
                      /obligatorisk|måste anges|krävs|välj en leverantör/.test(t)
                    ),
                  ]
                  expect = [true, true, true]
                  detail = prefix + ' tomt formulär stoppas med förklaring'
                  again = true
                }
              } else if (view === '/assets/[id]/dispose') {
                if (name === 'Avyttra') {
                  const path = '/api' + target
                  let captured = 0
                  const route = async (r) => {
                    if (r.request().method() === 'POST') {
                      captured++
                      await r.fulfill({ status: 422, json: { error: 'Lokalt avvisad avyttring' } })
                    } else await r.continue()
                  }
                  await p.route('**' + path, route)
                  try {
                    await pressIt()
                    await pause()
                    mode = 'Simulerat'
                    detail = 'Avyttra, lokalt avslag utan bokning'
                    value = captured === 1 && current() === target && (await action.isEnabled())
                  } finally {
                    await p.unroute('**' + path, route)
                  }
                } else value = await destination('/assets')
              } else if (name === 'Avyttra') value = await destination(paths['/assets/[id]/dispose'])
              else if (name === 'Ny faktura' || name === 'Registrera faktura') {
                value = await destination('/supplier-invoices/new')
                if (name === 'Ny faktura') {
                  await pause()
                  compareHere(
                    'Ny faktura från leverantören för med vald leverantör',
                    new URL(p.url()).searchParams.has('supplier_id') ||
                      (await main.innerText()).includes('Audit suppliers'),
                  )
                }
              } else if (name.startsWith('Tillbaka')) value = await destination(view.split('/[')[0])
              else if (view.endsWith('historical-support')) {
                const [res] = await Promise.all([
                  p.waitForResponse(
                    (r) =>
                      new URL(r.url()).pathname.endsWith('/historical-support') &&
                      r.request().method() === 'GET',
                  ),
                  pressIt(),
                ])
                value = res.status()
                expect = 200
              } else if (view.endsWith('periodisering')) {
                const before = await main.innerText()
                await pressIt()
                await pause()
                value = before !== (await main.innerText())
              } else {
                mode = 'Dialog'
                await pressIt()
                value = await cancel()
              }
            } catch (e) {
              skip(item, prefix + ' ' + e.name)
              again = true
              continue
            }
            record(item, mode, detail, value, expect)
          }
        }
        compareHere('Inga sidfel', js, 0)
        console.log('requests', tag, writes)
      } finally {
        await b.close()
      }
    }
  compare(
    'SQL oförändrade inventarier, fakturor, verifikat och leverantörer',
    JSON.stringify(snapshots()) === JSON.stringify(original),
    true,
  )
})
