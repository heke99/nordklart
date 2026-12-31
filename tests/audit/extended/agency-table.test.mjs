import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agencyResponseIssue, completeAgencyTable, completeCompanyChoices } from './agency-table.mjs'

const expected = new Map([['a', 'Testbolag A'], ['b', 'Testkund 1']])
const names = [...expected.values()]
const clients = [...expected].map(([company_id, company_name]) => ({
  agency_id: 'agency', company_id, company_name,
}))
const companies = [...expected].map(([id, name]) => ({ company: { id, name }, role: 'member' }))
const title = '<h1>Kundbolag och status</h1>'
const button = name => '<button type="button" aria-label="Öppna ' + name + '">Öppna</button>'
function row(name, action = button(name), cells = 8) {
  return '<tr><td><div class="font-medium">' + name + '</div><div>5560000001</div></td>' +
    '<td>data</td>'.repeat(cells - 2) + '<td>' + action + '</td></tr>'
}
const table = title + '<table><thead><tr><th>Kund</th></tr></thead><tbody>' + row(names[0]) +
  '</tbody><tbody><tr><template id="P:1"></template></tr>' + row(names[1]) + '</tbody></table>'
const frame = data => '<script>self.__next_f.push(' + JSON.stringify([1, data]) + ')</script>'
const menu = frame('6:' + JSON.stringify({ companies, isTeamMember: true }) + '\n')
function customerFrames(rows) {
  const record = '9:' + JSON.stringify(['$', '$L4', null, { clients: rows }]) + '\n'
  const split = record.indexOf('company_id') + 4
  return frame(record.slice(0, split)) + frame(record.slice(split))
}
const html = table + menu + customerFrames(clients)

test('separates streamed fallback pages and incomplete agency data from complete responses', () => {
  assert.equal(agencyResponseIssue(html, expected), null)
  assert(completeAgencyTable(table, names))
  assert(completeCompanyChoices(menu, expected))
  assert.equal(agencyResponseIssue('Inloggningstjänsten svarar inte just nu', expected), 'session-unavailable')
  assert.equal(agencyResponseIssue(html + 'Kundlistan kan vara ofullständig', expected), 'unconfirmed-links')
  assert.equal(agencyResponseIssue('<html></html>', expected), 'missing-client-page')
  assert.equal(agencyResponseIssue(title, expected), 'incomplete-table')
  assert.equal(agencyResponseIssue(table, expected), 'incomplete-switcher')
})

test('requires eight cells and the matching enabled action in each client row', () => {
  const [a, b] = names
  for (const rows of [
    row(a, button(b)) + row(b, button(a)),
    row(a, button(a) + button(b)) + row(b, ''),
    row(a, button(a), 7) + row(b, button(b), 9),
    row(a) + '<script>' + row(b) + '</script>',
    row(a) + row(b, button(b).replace('type=', 'disabled="" type=')),
  ]) {
    assert.equal(agencyResponseIssue(title + rows + menu + customerFrames(clients), expected), 'incomplete-table')
  }
})

test('ties the streamed client props to the expected IDs and the corresponding visible rows', () => {
  const [a, b] = clients
  for (const rows of [
    [a], [a, b, b], [a, a], [b, a],
    [{ ...a, company_id: 'b' }, { ...b, company_id: 'a' }],
    [a, { ...b, company_id: 'unknown' }],
    [a, { ...b, agency_id: 'other' }],
  ]) {
    assert.equal(agencyResponseIssue(table + menu + customerFrames(rows), expected), 'incomplete-clients')
  }
  assert.equal(agencyResponseIssue(table + menu, expected), 'incomplete-clients')
})

test('rejects errors after a complete page and broken streamed payloads', () => {
  assert.equal(agencyResponseIssue(html + frame('ab:E{"digest":"error"}\n'), expected), 'stream-error')
  assert.equal(agencyResponseIssue(table + menu + frame('9:{"clients":['), expected), 'incomplete-clients')
})
