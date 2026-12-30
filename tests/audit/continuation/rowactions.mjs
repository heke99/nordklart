// Existing synthetic bank inbox in the local copy. No save, delete or financial decision.
import { suite, sql, origin, uuid, fixture } from './suite.mjs'
import { launch, context } from '../ui/lab.mjs'
const width = 390
const scope = "company_id='" + fixture.company + "'"
await suite('rowactions', async ({ compare, blocked }) => {
  const browser = await launch()
  try {
    const ctx = await context(browser, 'viewer', width)
    const page = await ctx.newPage()
    page.setDefaultTimeout(7500)
    let js = 0,
      mutations = 0,
      suggestions = 0
    page.on('pageerror', () => js++)
    page.on('request', (req) => {
      const u = new URL(req.url())
      if (
        u.origin === origin &&
        /^\/api\/(transactions|invoices|supplier-invoices|bookkeeping|documents)\b/.test(u.pathname) &&
        !['GET', 'HEAD'].includes(req.method())
      ) {
        if (req.method() === 'POST' && u.pathname === '/api/transactions/suggest-categories') suggestions++
        else mutations++
      }
    })
    await page.goto(origin + '/transactions', { waitUntil: 'domcontentloaded' })
    const rows = page.locator('main [data-tx-id]')
    await rows.first().waitFor({ timeout: 20000 })
    await page.waitForTimeout(600)
    const ids = await rows.evaluateAll((rr) => rr.map((r) => r.dataset.txId))
    compare('Mobilens inkorg har 19 olika rader', [ids.length, new Set(ids).size], [19, 19])
    const where = scope + ' and id in (' + ids.map((id) => "'" + uuid(id) + "'").join(',') + ')'
    const snapshot = () =>
      sql(
        'select count(*),sum(xmin::text::bigint),count(journal_entry_id),sum(amount) from transactions where ' +
          where,
      )
    const original = snapshot()
    const desc = JSON.parse(
      sql('select json_object_agg(id,json_build_array(description,amount)) from transactions where ' + where),
    )
    const count = [0, 0, 0, 0]
    const dialog = page.getByRole('dialog').last()
    const menu = page.getByRole('menu').last()
    const dismiss = async (target) => {
      await page.keyboard.press('Escape')
      await target.waitFor({ state: 'hidden', timeout: 3300 })
      await page.waitForTimeout(105)
    }
    const inspect = async (button, prefix, target, title, description) => {
      try {
        await button.evaluate((b) =>
          b.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
        )
        const within = await button.evaluate((b) => {
          const r = b.getBoundingClientRect()
          return r.left >= 0 && r.right <= innerWidth
        })
        await button.tap()
        await target.waitFor()
        const t = await target.innerText()
        const matched =
          target === menu ? (await target.getByRole('menuitem').count()) >= 2 : t.includes(title)
        const correct = description ? t.includes(description) : true
        await dismiss(target)
        compare(
          prefix + ' synlig knapp, rätt innehåll, rätt bankrad och stängning',
          [within, matched, correct, await target.isHidden()],
          [true, true, true, true],
        )
        return true
      } catch (e) {
        blocked(prefix, e.name)
        if (await target.isVisible()) await dismiss(target)
        return false
      }
    }
    for (const [i, id] of ids.entries()) {
      const r = page.locator('[data-tx-id="' + uuid(id) + '"]')
      const [text, amount] = desc[id]
      const label = 'Rad ' + (i + 1) + ' '
      const btn = (name) => r.getByRole('button', { name, exact: true })
      if (await inspect(btn('Bokför'), label + 'Bokför', dialog, 'Bokför transaktion', text)) count[0]++
      const invoice = amount > 0 ? 'kundfaktura' : 'leverantörsfaktura'
      if (
        await inspect(
          btn('Matcha mot ' + invoice),
          label + 'Matcha ' + invoice,
          dialog,
          amount > 0 ? 'Matcha med faktura' : 'Matcha med leverantörsfaktura',
          text,
        )
      )
        count[1]++
      if (await inspect(btn('Fler åtgärder'), label + 'Fler åtgärder', menu)) count[2]++
      const attachment = btn('Öppna bifogat underlag')
      if (await attachment.count()) {
        const pending = page
          .waitForResponse((resp) => new URL(resp.url()).pathname.startsWith('/api/documents/'), {
            timeout: 8000,
          })
          .catch(() => null)
        await attachment.tap()
        const resp = await pending
        compare(label + 'bilagans knapp hämtar metadata', !!resp, true)
        if (resp) count[3]++
        blocked(label + 'hämta tidigare bilaga', 'Endast metadata i den ursprungliga testdatabasen')
      }
      if (i === 0 || i === ids.findIndex((k) => desc[k][1] > 0)) {
        for (const action of ['Matcha mot befintlig verifikation', 'Dela', 'Ändra titel']) {
          try {
            await btn('Fler åtgärder').tap()
            await menu.getByRole('menuitem', { name: new RegExp('^' + action) }).tap()
            await dialog.waitFor()
            const open = await dialog.isVisible()
            const body = await dialog.innerText()
            const valid =
              action === 'Ändra titel'
                ? (await dialog.getByRole('textbox').first().inputValue()) === text
                : body.includes(text)
            await dismiss(dialog)
            compare(
              label + action + ' öppnar rätt rad, avbrutet utan beslut',
              [open, valid, await dialog.isHidden()],
              [true, true, true],
            )
          } catch (e) {
            blocked(label + action, e.name)
            await page.keyboard.press('Escape')
          }
        }
      }
    }
    compare('Antal utförda tryck i de återkommande knappgrupperna', count, [19, 19, 19, 2])
    compare('Efter alla dialoger är samtliga bankrader oförändrade i SQL', snapshot() === original, true)
    compare('Kategoriförslag hämtades via separat läsanrop', suggestions > 0, true)
    compare('Inga fel i webbläsaren eller skrivande ekonomianrop', [js, mutations], [0, 0])
    await ctx.close()
    const admin = await context(browser, 'admin', width)
    const p = await admin.newPage()
    await p.goto(origin + '/platform/access')
    const controls = p.getByRole('button', { name: 'Återkalla', exact: true })
    await controls.first().waitFor()
    const n = await controls.count()
    compare('Plattformsidan visar minst en upprepad knapp för återkallelse', n >= 2, true)
    let ready = 0
    for (let idx = 0; idx < n; idx++) {
      const control = controls.nth(idx)
      await control.evaluate((b) =>
        b.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }),
      )
      const interactive = await control.tap({ trial: true, timeout: 6500 }).then(
        () => true,
        () => false,
      )
      const check = await control.evaluate((b) => {
        const r = b.getBoundingClientRect()
        const reason = b.form?.querySelector('input[name=note]')
        return [r.left >= 0 && r.right <= innerWidth, !!reason?.required, reason?.validity.valueMissing]
      })
      compare(
        'Rollrad ' + (idx + 1) + ' nåbar och tom orsak stoppas före sändning',
        [interactive, ...check],
        [true, true, true, true],
      )
      if (interactive) ready++
    }
    compare('Alla kontrollerade rollrader gick att nå utan att aktivera återkallelse', ready, n)
    await admin.close()
  } finally {
    await browser.close()
  }
})
