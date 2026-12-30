import { chromium } from 'playwright'
import { sql, fixture, origin, uuid, save } from './local.mjs'
const { company, owner } = fixture
const one = (table, where = 'true') =>
  uuid(sql(`select id from ${table} where company_id='${company}' and ${where} limit 1`))
sql(
  `insert into agent_conversations(user_id,company_id,intent_id,title) select '${owner}','${company}','general','Lab konversation' where not exists(select 1 from agent_conversations where user_id='${owner}' and title='Lab konversation')`,
)
const sale = one('invoices', "notes='Lab sale control'")
const emp = one('employees', 'id in (select employee_id from salary_run_employees)')
const run = one('salary_runs')
const routes = [
  ['/assets/[id]/dispose', one('assets'), /Lab inventarie|Avyttra|Avyttring/],
  ['/chat/[id]', one('agent_conversations'), /Lab konversation|Meddelande|Fråga/],
  ['/expenses/[id]', one('supplier_invoices'), /Audit-2026-01/, '/supplier-invoices/[id]'],
  ['/invoices/[id]/credit', sale, /Kreditfaktura|Kreditera/],
  ['/invoices/[id]/edit', one('invoices', "notes='Lab edit'"), /Lab tjänst|Kund 0001|Redigera faktura/],
  ['/invoices/[id]', sale, /Kund 0001|Betald/],
  ['/invoices/recurring/[id]', one('recurring_invoice_schedules'), /Lab uppdaterat|Kund 0001/],
  ['/salary/employees/[id]', emp, /Lab Lön|Anställningsuppgifter/],
  ['/salary/runs/[id]/employees/[employeeId]', run, /Lab Lön/],
  ['/salary/runs/[id]', run, /Lab Lön/],
  ['/invoice-action/[token]', 'lab-invalid', /ogiltig|inte giltig|hittades inte|utgången/i],
  ['/invite/[token]', 'lab-invalid', /ogiltig|inte giltig|hittades inte|utgången/i],
  ['/settings/[[...section]]', 'modal', /Inställningar|Profil|Konto/],
]
const rows = []
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const ctx = await browser.newContext({
  locale: 'sv-SE',
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 940 },
})
await ctx.route('**/*', (r) =>
  [origin, 'http://127.0.0.1:58431'].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort(),
)
const clean = (s) => s.replace(/[0-9a-f-]{36}/g, '[id]').replace('lab-invalid', '[token]')
function record(row) {
  rows.push(row)
  save('pages', rows)
  console.log(row.path, row.status, row.target, row.errors)
}
try {
  for (const [section, slug] of [
    ['cookbook', 'quickstart'],
    ['reference', 'companies'],
  ]) {
    const path = '/docs/api/' + section + '/'
    const r = await ctx.request.get(origin + path + slug, { maxRedirects: 0 })
    const target = new URL(r.headers().location ?? '/', origin)
    record({
      path: path + '[slug]',
      target: target.host + target.pathname,
      http: r.status(),
      status: target.host === 'docs.nordklart.se' && [307, 308].includes(r.status()) ? 'REDIRECT' : 'BLOCKED',
    })
  }
  const login = await ctx.newPage()
  await login.goto(origin + '/login')
  await login.locator('[name=email]').fill('owner@audit.example.org')
  await login.locator('[name=password]').fill(process.env.NKPW)
  await login.locator('form button[type=submit]').last().click()
  await login.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'commit' })
  for (const [template, id, expected, redirect] of routes) {
    const page = await ctx.newPage()
    const errors = new Set()
    page.on('pageerror', () => errors.add('JS'))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.add(r.status() + ' ' + clean(new URL(r.url()).pathname))
    })
    page.setDefaultTimeout(7500)
    const modal = id === 'modal'
    const path = modal
      ? '/app'
      : template.replace('[id]', id).replace('[token]', id).replace('[employeeId]', emp)
    const row = { path: template }
    const start = performance.now()
    try {
      const r = await page.goto(origin + path, { waitUntil: 'domcontentloaded', timeout: 35000 })
      row.http = r?.status()
      await page.waitForTimeout(1750)
      if (modal) {
        await page.keyboard.press('Control+Comma')
        await page.getByRole('dialog').last().waitFor()
      }
      const area = page
        .locator(modal ? '[role=dialog]' : (await page.locator('main').count()) ? 'main' : 'body')
        .last()
      await area
        .getByText(expected)
        .first()
        .waitFor({ timeout: 3000 })
        .catch(() => {})
      const body = await area.innerText()
      const target = new URL(page.url()).pathname
      const dest = modal
        ? target.startsWith('/settings')
        : target === (redirect ? redirect.replace('[id]', id) : path)
      const check = expected.test(body) && !/Application error|Internt serverfel|Något gick fel/i.test(body)
      row.status =
        dest && check && row.http === 200 && !errors.has('JS')
          ? redirect
            ? 'REDIRECT_OK'
            : template.includes('[token]')
              ? 'INVALID_OK'
              : 'PASS'
          : 'FAIL'
    } catch (e) {
      row.status = 'BLOCKED'
      row.reason = e.name
    }
    row.target = clean(new URL(page.url()).pathname)
    row.ms = Math.round(performance.now() - start)
    row.errors = [...errors]
    record(row)
    await page.close()
  }
} finally {
  await browser.close()
}
if (rows.some((r) => ['FAIL', 'BLOCKED'].includes(r.status))) process.exitCode = 1
