// Run alone in the loopback agency fixture. The gateway must call
// interruptSelection(req,res) with the same temporary marker path.
import assert from 'node:assert/strict'
import { existsSync, writeFileSync, unlinkSync } from 'node:fs'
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
  for (const [mode, path, hint] of [
    ['preferences', '/app'],
    ['preferences', '/app', original],
    ['access', '/app', target],
    ['access', '/agency/clients'],
    ['save', '/agency/clients/switch'],
    ['transport', '/agency/clients/switch'],
  ]) {
    writeFileSync(marker, mode, { flag: 'wx' })
    try {
      const result = path === '/agency/clients/switch' ? await select(original) : await session.send(path, 'GET', undefined, hint)
      assert.equal(result.http, 503)
      if (path === '/agency/clients/switch') assert.equal(result.json.code, 'switch_failed')
      else assert.match(result.bytes.toString(), /Bolagsvalet kunde inte bekräftas/)
      assert(current() === target, 'Selection was replaced during an outage')
    } finally {
      unlinkSync(marker)
    }
    const confirmation = await session.send('/api/company/selection')
    assert.equal(confirmation.http, 200)
    assert(confirmation.json.companyId === target)
    console.log(mode, path, hint ? 'with hint' : 'without hint', '503, original selection preserved, confirmed after recovery')
  }
  const stale = await session.send('/app', 'GET', undefined, original)
  assert.equal(stale.http, 200)
  assert.match(stale.bytes.toString(), /Testkund 99/)
  assert(current() === target)
  console.log('stale hint ignored on dashboard')
  const clear = async () => {
    const { error } = await session.client.from('user_preferences').update({ active_company_id: null }).eq('user_id', session.id)
    assert(!error)
    assert(!current())
  }
  await clear()
  const normal = await session.send('/agency/clients')
  assert.equal(normal.http, 200)
  assert(current() && current() !== target)
  console.log('verified default saved for an empty selection')

  await clear()
  const waiting = marker + '.waiting'
  assert(!existsSync(waiting))
  writeFileSync(marker, 'race', { flag: 'wx' })
  const pending = session.send('/agency/clients')
  try {
    for (let i = 0; i < 200 && !existsSync(waiting); i++) {
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    assert(existsSync(waiting), 'Conditional default did not reach gateway')
    const { error } = await session.client.from('user_preferences').upsert(
      { user_id: session.id, active_company_id: target }, { onConflict: 'user_id' },
    )
    assert(!error)
    assert(current() === target)
  } finally {
    unlinkSync(marker)
    if (existsSync(waiting)) unlinkSync(waiting)
  }
  assert.equal((await pending).http, 503)
  assert(current() === target, 'Stale default overwrote a newer selection')
  console.log('concurrent explicit selection preserved')
} finally {
  try {
    if (current() !== original) assert.equal((await select(original)).http, 200)
    assert(current() === original)
  } finally {
    await session.close()
  }
}
