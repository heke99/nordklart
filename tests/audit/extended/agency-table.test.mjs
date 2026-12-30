import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agencyResponseIssue } from './agency-table.mjs'

test('separates streamed fallback pages and incomplete agency data from complete responses', () => {
  const expected = new Map([['a', 'Testbolag A']])
  const title = '<h1>Kundbolag och status</h1>'
  const row = '<td></td>'.repeat(8) + '<div>Testbolag A</div><button aria-label="Öppna Testbolag A"></button>'
  const flight = JSON.stringify({ companies: [{company: { id: 'a', name: 'Testbolag A' }}], isTeamMember: true })
  const html = title + row + 'self.__next_f.push(' + JSON.stringify([1,flight]) + ')'
  assert.equal(agencyResponseIssue(html, expected), null)
  assert.equal(agencyResponseIssue('Inloggningstjänsten svarar inte just nu', expected), 'session-unavailable')
  assert.equal(agencyResponseIssue(html + 'Kundlistan kan vara ofullständig', expected), 'unconfirmed-links')
  assert.equal(agencyResponseIssue('<html></html>', expected), 'missing-client-page')
  assert.equal(agencyResponseIssue(title, expected), 'incomplete-table')
  assert.equal(agencyResponseIssue(title + row, expected), 'incomplete-switcher')
})
