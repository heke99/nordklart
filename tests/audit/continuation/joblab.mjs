import { origin, sql } from './suite.mjs'
if (
  process.env.AUDIT_JOB_COPY !== 'pgjobs8' ||
  !process.env.CRON_SECRET ||
  !sql('show data_directory').endsWith('/pgjobs8') ||
  !(await fetch('http://127.0.0.1:58438/counts/labready')).ok
)
  throw Error('Use the dedicated disposable scheduler copy and mailbox')
export const jobs =
  (check) =>
  async (name, stem, method = 'GET', extract = (r) => [r.http, r.json?.success], expected = [200, true]) =>
    check(name, '/api/' + stem + '/cron', method, undefined, extract, expected, async (path, verb) => {
      const start = performance.now()
      const res = await fetch(origin + path, {
        method: verb,
        headers: { authorization: 'Bearer ' + process.env.CRON_SECRET },
        redirect: 'manual',
        signal: AbortSignal.timeout(210000),
      })
      const json = await res.json().catch(() => null)
      return { http: res.status, json, ms: Math.round(performance.now() - start) }
    })
