// Run alone in the loopback agency fixture. The gateway must call
// interruptSelection(req,res) with the same temporary marker path.
import assert from 'node:assert/strict'
import { writeFileSync, unlinkSync } from 'node:fs'
import { fixture, login, sql, uuid } from './local.mjs'

const marker = process.env.AUDIT_SELECTION_MARKER
assert(marker?.startsWith('/tmp/'))
const original = uuid(fixture.company)
const target = uuid(sql("select id from public.companies where name='Testkund 99'"))
const session = await login('labconsultant248')
const current = () => sql(`select active_company_id from user_preferences where user_id='${uuid(session.id)}'`)
const select = id => session.send('/agency/clients/switch', 'POST', { companyId: id })
try {
  assert(current() === original)
  assert.equal((await select(target)).http, 200)
  assert(current() === target)
  for (const [mode, path] of [['preferences', '/app'], ['access', '/agency/clients'], ['save', '/agency/clients/switch']]) {
    writeFileSync(marker, mode, { flag: 'wx' })
    try {
      const result = mode === 'save' ? await select(original) : await session.send(path)
      assert.equal(result.http, 503)
      if (mode === 'save') assert.equal(result.json.code, 'switch_failed')
      else assert.match(result.bytes.toString(), /Bolagsvalet kunde inte bekräftas/)
      assert(current() === target, 'Selection was replaced during an outage')
    } finally {
      unlinkSync(marker)
    }
    const confirmation = await session.send('/api/company/selection')
    assert.equal(confirmation.http, 200)
    assert(confirmation.json.companyId === target)
    console.log(mode, '503, original selection preserved, confirmed after recovery')
  }
} finally {
  try {
    if (current() === target) assert.equal((await select(original)).http, 200)
    assert(current() === original)
  } finally {
    await session.close()
  }
}
