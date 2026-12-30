// Fixed local origin only. Four GETs per iteration, one pause between steps.
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Trend } from 'k6/metrics'
const users = Number(__ENV.AUDIT_USERS)
if (![1, 10, 50, 100, 250].includes(users)) throw Error('Use an audit profile')
export const options = {
  scenarios: {
    read: {
      executor: 'per-vu-iterations',
      vus: users,
      iterations: Math.max(1, Math.ceil(25 / users)),
      maxDuration: '3m',
    },
  },
  maxRedirects: 0,
  discardResponseBodies: false,
  thresholds: { checks: ['rate==1'], http_req_failed: ['rate<0.001'], health: ['p(95)<500'] },
}
// k6 duration excludes connection setup. Retain the original SLO metric and
// measure elapsed time separately, including the wait for a connection.
const healthElapsed = new Trend('health_elapsed', true)
const healthBlocked = new Trend('health_blocked', true)
const timings = {
  health: new Trend('health', true),
  pricing: new Trend('pricing', true),
  login: new Trend('login', true),
  home: new Trend('home', true),
}
const cases = __ENV.AUDIT_HEALTH_ONLY === '1' ? [['health', '/api/health', '"healthy"']] : [
  ['home', '/', 'Nordklart'],
  ['pricing', '/priser', 'Nordklart'],
  ['login', '/login', 'password'],
  ['health', '/api/health', '"healthy"'],
]
export default function readPublicPages() {
  for (let n = 0; n < cases.length; n++) {
    const [label, path, content] = cases[(__VU + n) % cases.length]
    const start = Date.now()
    const r = http.get('http://127.0.0.1:3420' + path, {
      timeout: '30s',
      headers: { 'X-Audit-Start': String(start) },
    })
    if (label === 'health') {
      healthElapsed.add(Date.now() - start)
      healthBlocked.add(r.timings.blocked)
    }
    timings[label].add(r.timings.duration)
    check(r, { 'HTTP 200 with expected content': (res) => res.status === 200 && res.body.includes(content) })
    sleep(0.35)
  }
}
