// Fixed local Swedish fixture. Streamed React responses can have one tbody
// per fragment and extra placeholder rows. Only actual data rows have cells.
const fixtureNames = ['Testbolag A', ...Array.from({length:99}, (_, i) => 'Testkund ' + (i + 1))]
function visibleRows(html, names) {
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  if (!markup.includes('Kundbolag och status') || (markup.match(/<td\b/g) ?? []).length !== names.length * 8) return null
  const remaining = new Set(names)
  const displayed = []
  for (const [, row] of markup.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs)) {
    const cells = [...row.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs)]
    if (!cells.length) continue
    if (cells.length !== 8 || (row.match(/<button\b/g) ?? []).length !== 1) return null
    const name = /<div\b[^>]*>([^<]+)<\/div>/.exec(cells[0][1])?.[1]
    const button = /<button\b[^>]*>/.exec(cells[7][1])?.[0]
    if (!remaining.delete(name) || !button || /\sdisabled\b/.test(button) ||
        /\saria-label="([^"]+)"/.exec(button)?.[1] !== 'Öppna ' + name) return null
    displayed.push(name)
  }
  return !remaining.size && displayed.length === names.length ? displayed : null
}

export function completeAgencyTable(html, names = fixtureNames) {
  return visibleRows(html, names) !== null
}

// Join split Flight text records. Decode only JSON strings, never page JS.
function flightText(html) {
  const chunks = html.matchAll(/self\.__next_f\.push\((\[1,"(?:[^"\\]|\\.)*"\])\)/g)
  try { return Array.from(chunks, frame => JSON.parse(frame[1])[1]).join('') } catch { return null }
}

function validChoices(flight, expected) {
  const choices = /"companies":(\[.*?\]),"isTeamMember":/s.exec(flight)
  if (!choices) return false
  let rows
  try { rows = JSON.parse(choices[1]) } catch { return false }
  return Array.isArray(rows) && rows.length === expected.size &&
    new Set(rows.map(row => row?.company?.id)).size === expected.size &&
    rows.every(row => row?.company && expected.has(row.company.id) && expected.get(row.company.id) === row.company.name)
}

export function completeCompanyChoices(html, expected) {
  return validChoices(flightText(html), expected)
}

// The client component binds each row's button to its company_id. The menu
// uses a separate list, so a correct menu cannot establish correct actions.
function validClients(flight, expected, displayed) {
  const clients = /"clients":(\[.*?\])\}/s.exec(flight)
  if (!clients) return false
  let rows
  try { rows = JSON.parse(clients[1]) } catch { return false }
  const agency = rows[0]?.agency_id
  return Array.isArray(rows) && rows.length === expected.size && typeof agency === 'string' && agency.length > 0 &&
    rows.every((row, index) => row?.agency_id === agency && row.company_name === displayed[index] &&
      expected.get(row.company_id) === row.company_name)
}

// A streamed page may already have sent HTTP 200 when a later read fails.
// Preserve only a diagnostic category, never customer data from the response.
export function agencyResponseIssue(html, expected) {
  if (html.includes('Inloggningstjänsten svarar inte just nu')) return 'session-unavailable'
  if (html.includes('Kundlistan kan vara ofullständig')) return 'unconfirmed-links'
  if (!html.includes('Kundbolag och status')) return 'missing-client-page'
  const displayed = visibleRows(html, [...expected.values()])
  if (!displayed) return 'incomplete-table'
  const flight = flightText(html)
  if (flight === null || /^[0-9a-f]+:E\{/m.test(flight)) return 'stream-error'
  if (!validChoices(flight, expected)) return 'incomplete-switcher'
  if (!validClients(flight, expected, displayed)) return 'incomplete-clients'
  return null
}
