import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agencyLogin } from './agency-login.mjs'

const origin = 'http://127.0.0.1:3420'
function fixture(status, target) {
  const submit = { last: () => submit, click: async () => {}, fill: async () => {} }
  return {
    goto: async url => assert.equal(url, origin + '/login?next=/agency/clients'),
    locator: () => submit,
    waitForResponse: async accept => {
      const response = {
        url: () => origin + '/api/auth/signup-draft/claim',
        request: () => ({ method: () => 'POST' }), status: () => status,
      }
      assert(!accept({ ...response, request: () => ({ method: () => 'GET' }) }))
      assert(accept(response))
      return response
    },
    waitForURL: async accept => assert(accept(new URL(target, origin))),
    url: () => origin + target,
  }
}
test('accepts a fixture without a signup draft on its requested page', async () => {
  await agencyLogin(fixture(204, '/agency/clients'), origin, 'fixture', '/agency/clients')
})
test('rejects a failed workspace check even if the expected page loads', async () => {
  await assert.rejects(agencyLogin(fixture(503, '/agency/clients'), origin, 'fixture', '/agency/clients'), /workspace setup/)
})
test('rejects a recovery redirect instead of forcing navigation to the directory', async () => {
  await assert.rejects(agencyLogin(fixture(204, '/onboarding/problem'), origin, 'fixture', '/agency/clients'), /destination/)
})
