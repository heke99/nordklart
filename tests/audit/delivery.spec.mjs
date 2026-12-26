import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mailbox, respond } from './continuation/mailbox.mjs'
import { matchRoute } from './continuation/match-route.mjs'

test('extension dispatcher records the template for actual nested paths only', () => {
  const path = '/api/extensions/ext/[...path]'
  const methods = ['GET', 'PATCH', 'PUT', 'POST', 'DELETE']
  const routes = [{ path, methods }]
  const match = (method, p) => matchRoute(routes, method, new URL('http://127.0.0.1/api/extensions/' + p))
  for (const m of methods) assert.equal(match(m, 'ext/test/inbox/item?q=abc'), path)
  for (const p of ['ext', 'ext/', 'ext//inbox', 'extension/name']) assert.throws(() => match('GET', p))
  assert.throws(() => match('OPTIONS', 'ext/test/inbox/item'))
})

test('outbox rejects other domains and simulated failures, and counts PDF headers', async () => {
  for (const dest of [
    { to: 'not-a-mailbox' },
    { to: 'labfail@audit.example.org' },
    { to: 'labunit@audit.example.org', bcc: ['not-a-mailbox'] },
    {},
  ])
    assert.equal(respond(dest)[0], 422)
  const server = mailbox()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + server.address().port
    const to = 'labjobs9xunit@audit.example.org'
    const attachment = Buffer.from('%PDF-1.6')
    for (const content of [attachment, attachment.toString('base64')]) {
      const res = await fetch(origin + '/emails', {
        method: 'POST',
        body: JSON.stringify({
          to,
          subject: 'Prov',
          text: 'Att betala: 135,41 kr /invoice-action/test',
          attachments: [{ content }],
        }),
      })
      assert.equal(res.status, 200)
    }
    const get = (path) => fetch(origin + path).then((r) => r.json())
    assert.deepEqual(await get('/counts/labjobs9xunit'), {
      accepted: 2,
      refused: 0,
      pdfs: 2,
      subjects: 2,
      body: 2,
    })
    assert.deepEqual(await get('/action/labjobs9xunit'), { href: '/invoice-action/test', amount: 135.41 })
    assert.equal((await fetch(origin + '/action/labunit')).status, 404)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('published delivery evidence agrees with each step, method and open acceptance case', async () => {
  const { readFileSync } = await import('node:fs')
  const root = new URL('../../docs/audits/system/underlag/', import.meta.url)
  const read = (name) => readFileSync(new URL(name, root), 'utf8')
  const rows = (name) =>
    read(name + '.tsv')
      .trimEnd()
      .split('\n')
      .slice(1)
      .map((row) => row.split('\t'))
  const expected = JSON.parse(read('resultat.json')).delivery
  const trials = rows('leverans-prov')
  const methods = rows('leverans-metoder')
  const previous = rows('extra-metoder')
  const open = rows('leverans-kvar')
  const trialKey = (r) => r[5] + ' ' + r[6]
  const methodKey = (r) => r[1] + ' ' + r[0]
  assert.equal(methods.length, 636)
  assert.equal(new Set(methods.map(methodKey)).size, methods.length)
  assert.equal(new Set(trials.map((r) => r[0])).size, trials.length)
  const counted = {}
  const blocks = {}
  for (const [step, status] of trials) {
    const [suite, number] = step.split('-')
    const block = (blocks[suite.toLowerCase()] ??= {})
    assert.equal(Number(number), Object.values(block).reduce((a, b) => a + b, 0) + 1)
    block[status] = (block[status] ?? 0) + 1
    counted[status] = (counted[status] ?? 0) + 1
  }
  assert.deepEqual(blocks, expected.groups)
  assert.deepEqual(counted, expected.steps)
  const measured = trials.filter((r) => r[7])
  assert.equal(measured.length, expected.responses)
  assert.equal(new Set(measured.map(trialKey)).size, expected.testedMethods)
  assert.equal(measured.filter((r) => Number(r[7]) >= 500).length, expected.errors)
  assert.equal(methods.filter((r) => Number(r[4]) > 0).length, expected.methods)
  assert.equal(methods.filter((r) => Number(r[5]) > 0).length, expected.compared)
  assert.equal(methods.filter((r) => r[2] === '0' && Number(r[3]) > 0).length, expected.newMethods)
  assert.deepEqual(
    open.map(methodKey).sort(),
    methods
      .filter((r) => r[5] === '0')
      .map(methodKey)
      .sort(),
  )
  for (const [i, r] of methods.entries()) {
    const subgroup = measured.filter((t) => trialKey(t) === methodKey(r))
    const prior = previous[i]
    assert.equal(methodKey(r), methodKey(prior))
    assert.equal(r[2], prior[4])
    assert.equal(Number(r[3]), subgroup.length)
    assert.equal(Number(r[4]), Number(prior[4]) + subgroup.length)
    assert.equal(
      Number(r[5]),
      Number(prior[5]) + subgroup.filter((t) => ['PASS', 'FAIL'].includes(t[1])).length,
    )
    assert.equal(Number(r[6]), Number(prior[6]) + subgroup.filter((t) => Number(t[7]) >= 500).length)
  }
})
