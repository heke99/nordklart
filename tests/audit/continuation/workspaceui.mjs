// Start paths are chosen in the regular API before opening the corresponding introductory view.
import { makeK2 } from './k2lab.mjs'
import { suite, sql, origin } from './suite.mjs'
import { launch } from '../ui/lab.mjs'
import { fresh } from './visitlab.mjs'
const { actor, where } = await makeK2('labroundui', '556098')
const base = '/onboarding/workspace'
const target = [
  ['bookkeeping_direct', 'Öppna översikten', '/app'],
  ['bank_automation', 'Fortsätt till bankautomation', '/bank-automation'],
  ['year_end_one_time', 'Öppna bokslut', '/year-end'],
  ['bankgiro_autogiro', 'Öppna Bankgiro', '/payments/bankgiro'],
  ['agency_setup', 'Öppna byråöversikten', '/agency'],
]
const completed = () =>
  Number(
    sql(
      'select count(*) from onboarding_sessions where ' +
        where +
        " and status='completed' and progress_percent=100",
    ),
  )
const pathHeld = (path) =>
  Number(
    sql(
      'select count(*) from onboarding_sessions where ' +
        where +
        " and status in('draft','in_progress') and path='" +
        path +
        "'",
    ),
  )
await suite(
  'workspaceui',
  async ({ check, compare, blocked }) => {
    const b = await launch()
    try {
      for (const width of [1440, 390]) {
        const { p, at, ctx, tap, call, start, measure, errors } = await fresh(b, width)
        const c = (n, a, e) => compare(width + ' ' + n, a, e)
        try {
          await start(actor)
          for (const [path, label, goal] of target) {
            let step = 'Öppna'
            const before = completed()
            try {
              await check(
                width + ' Välj ' + path,
                '/api/onboarding/select-path',
                'POST',
                { path },
                (r) => [r.http, r.json?.data?.path],
                [200, path],
              )
              c('SQL pågående valt spår ' + path, pathHeld(path), 1)
              await p.goto(origin + base, { waitUntil: 'domcontentloaded' })
              const action = p.getByRole('button', { name: label, exact: true })
              await action.waitFor({ timeout: 13500 })
              c('Bredd på ' + path, await measure(), 0)
              step = 'Ändra senare'
              await p.waitForTimeout(500)
              await tap(p.getByRole('link', { name: 'Välj annat senare' }))
              await p.waitForURL((u) => u.pathname !== base, { waitUntil: 'commit', timeout: 16000 })
              c(
                'Välj annat senare bevarar pågående ' + path,
                [at() === '/onboarding', completed() - before, pathHeld(path)],
                [true, 0, 1],
              )
              step = 'Primär åtgärd'
              await p.goto(origin + base, { waitUntil: 'domcontentloaded' })
              await action.waitFor()
              await p.waitForTimeout(450)
              await call(
                check,
                width + ' Klick på ' + label,
                '/api/onboarding/complete-core',
                () => tap(action),
                200,
              )
              await p
                .waitForURL((u) => u.pathname !== base, { waitUntil: 'commit', timeout: 16000 })
                .catch(() => {})
              await p.waitForTimeout(540)
              c('Destination för ' + label, [at() === goal, at() === '/app'], [true, goal === '/app'])
              c('SQL slutförd bara en gång ' + path, [completed() - before, pathHeld(path)], [1, 0])
            } catch (e) {
              blocked(width + ' ' + step + ' ' + path, e.name)
            }
          }
          c('Webbläsare utan fel', errors.length, 0)
        } catch (e) {
          blocked(width + ' öppna förberett provbolag', e.name)
        } finally {
          await ctx.close()
        }
      }
    } finally {
      await b.close()
    }
  },
  actor,
)
