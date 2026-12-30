// Disposable GoTrue only. Receive the documented signup template and one synthetic message in RAM.
import { createServer } from 'node:net'
import { createServer as http } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { chromium, firefox } from 'playwright'
import { read } from '../inventory.mjs'
import { save, origin, sql } from './local.mjs'
if (
  process.env.GOTRUE_SMTP_HOST !== '127.0.0.1' ||
  process.env.GOTRUE_SMTP_PORT !== '58436' ||
  process.env.GOTRUE_MAILER_AUTOCONFIRM !== 'false' ||
  process.env.GOTRUE_MAILER_TEMPLATES_CONFIRMATION !== 'http://127.0.0.1:58437/signup'
)
  throw Error('Local mailbox required')
const template = read('docs/supabase-auth-email-templates.md')
  .split('## Confirm signup')[1]
  .split('```html')[1]
  .split('```')[0]
const email = 'labsignup' + randomUUID().slice(0, 8) + '@audit.example.org'
const password = randomUUID() + '!Aa3'
const server = http((req, res) => {
  if (req.url !== '/signup') {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'content-type': 'text/html' }).end(template)
})
let message = ''
const smtp = createServer((socket) => {
  socket.on('error', () => socket.destroy())
  socket.setTimeout(30000, () => socket.destroy())
  socket.setEncoding('utf8')
  socket.write('220 localhost\r\n')
  let partial = '',
    inBody = false,
    recipient = false
  socket.on('data', (chunk) => {
    partial += chunk
    const lines = partial.split('\r\n')
    partial = lines.pop()
    for (const line of lines) {
      if (inBody && line !== '.') {
        if (message.length > 80000) {
          socket.destroy()
          return
        }
        message += line + '\r\n'
        continue
      }
      if (inBody) {
        inBody = false
        socket.write('250 ok\r\n')
        continue
      }
      if (line.startsWith('QUIT')) {
        socket.end('221 bye\r\n')
        return
      }
      if (line.startsWith('RCPT TO:')) recipient = line.includes('<' + email + '>')
      if (line === 'DATA') {
        if (!recipient) {
          socket.end('550 test recipient only\r\n')
          return
        }
        inBody = true
        socket.write('354 send\r\n')
      } else socket.write('250 localhost\r\n')
    }
  })
})
const rows = []
function check(id, actual, expected, extra = {}) {
  const row = { id, actual, expected, status: actual === expected ? 'PASS' : 'FAIL', ...extra }
  rows.push(row)
  save(output, rows)
  console.log(id, row.status, actual)
  return row.status === 'PASS'
}
const other = process.env.BROWSER === 'firefox'
const browser = other
  ? await firefox.launch({ timeout: 45000 })
  : await chromium.launch({ executablePath: process.env.CHROMIUM })
const output = (other ? 'signup-firefox' : 'signup') + (process.env.SIGNUP_RETEST === '1' ? '-retest' : '')
async function exercise() {
  for (const [s, port] of [
    [server, 58437],
    [smtp, 58436],
  ]) {
    s.listen(port, '127.0.0.1')
    await once(s, 'listening')
  }
  const ctx = await browser.newContext({ locale: 'sv-SE', serviceWorkers: 'block' })
  await ctx.route('**/*', (r) =>
    [origin, 'http://127.0.0.1:58431'].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort(),
  )
  const page = await ctx.newPage()
  page.setDefaultTimeout(90000)
  await page.goto(origin + '/register')
  await page.getByText('Enskild firma', { exact: true }).first().click()
  for (const [label, value] of [
    ['Förnamn', 'Lab'],
    ['Efternamn', 'Registrering'],
    ['E-post för inloggning', email],
    ['Företagsnamn', 'Lab enskild'],
    ['Kontakt-e-post för verksamheten', email],
  ]) {
    await page.getByLabel(label, { exact: true }).fill(value)
  }
  await page.locator('form input[type=checkbox]').check()
  async function submit(id, path) {
    const [r] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'POST'),
      page.locator('form button[type=submit]').last().click(),
    ])
    return check(id, r.status(), 200, { http: r.status(), path, method: 'POST' })
  }
  if (!(await submit('signup.draft', '/api/auth/signup-draft'))) return
  await page
    .getByText(/Vi har skickat en bekräftelselänk/)
    .first()
    .waitFor()
  const html = message.replace(/=\r\n/g, '').replace(/=3D/gi, '=').replaceAll('&amp;', '&')
  const href = html.match(/href="([^"]+)"/i)?.[1]
  if (!check('signup.mail', !!href, true)) return
  const target = new URL(href)
  if (!check('signup.local', target.origin === origin && target.pathname === '/auth/callback', true)) return
  const steps = []
  page.on('response', (r) => {
    if (r.request().isNavigationRequest()) steps.push([new URL(r.url()).pathname, r.status()])
  })
  const [callback] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/auth/callback'),
    page.goto(href),
  ])
  check(
    'signup.confirmed.sql',
    sql("select count(*) from auth.users where email='" + email + "' and email_confirmed_at is not null"),
    '1',
  )
  check('signup.callback', new URL(callback.headers().location, origin).pathname, '/account/set-password', {
    path: '/auth/callback',
    method: 'GET',
    http: callback.status(),
  })
  if (!check('signup.form', new URL(page.url()).pathname, '/account/set-password', { steps })) return
  await page.locator('#password').fill(password)
  await page.locator('#confirm_password').fill(password)
  if (!(await submit('signup.password', '/api/account/password'))) return
  await page.getByText('Kontot är aktiverat').waitFor()
  await page.getByText('Till inloggning').click()
  await page.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(password)
  await page.locator('form button[type=submit]').last().click()
  await page.waitForURL((u) => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
  await page.waitForURL(u => u.pathname === '/onboarding/workspace')
  check('signup.login', new URL(page.url()).pathname.startsWith('/onboarding'), true, {
    target: new URL(page.url()).pathname,
  })
  await page.reload()
  const checkWorkspace = (label) => {
    check(label+'.provisioned',sql(`
      SELECT count(*) FROM public.signup_drafts d
      JOIN auth.users u ON u.id=d.claimed_by_user_id
      JOIN public.companies c ON c.id=d.provisioned_company_id AND c.created_by=u.id
      JOIN public.company_members cm ON cm.company_id=c.id AND cm.user_id=u.id
      WHERE d.login_email='${email}' AND u.email=d.login_email AND d.status='provisioned'
      AND d.email_verified_at IS NOT NULL AND d.password_set_at IS NOT NULL
      AND c.entity_type='enskild_firma' AND cm.role='owner' AND cm.status='active'`),'1')
    check(label+'.companyCount',sql(`SELECT count(*) FROM public.companies c
      JOIN auth.users u ON c.created_by=u.id WHERE u.email='${email}'`),'1')
  }
  checkWorkspace('signup.reload')
  await ctx.close()
  const second=await browser.newContext({locale:'sv-SE',serviceWorkers:'block'})
  await second.route('**/*',r=>[origin,'http://127.0.0.1:58431'].includes(new URL(r.request().url()).origin)?r.continue():r.abort())
  const again=await second.newPage()
  again.setDefaultTimeout(90000)
  await again.goto(origin+'/login')
  await again.locator('[name=email]').fill(email)
  await again.locator('[name=password]').fill(password)
  await again.locator('form button[type=submit]').last().click()
  await again.waitForURL(u=>u.pathname.startsWith('/onboarding') || u.pathname==='/dashboard')
  checkWorkspace('signup.return')
  await second.close()
}
try {
  await exercise()
} catch (e) {
  console.log(e.name)
  rows.push({ id: 'signup.step.' + rows.length, status: 'BLOCKED', reason: e.name })
  save(output, rows)
} finally {
  await browser.close()
  smtp.close()
  server.close()
}
if (rows.some((r) => r.status !== 'PASS')) process.exitCode = 1
