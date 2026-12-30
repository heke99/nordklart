// Fixed local Swedish fixture. Streamed React responses can have one tbody
// per fragment and extra placeholder rows. Count actual cells and all actions.
const fixtureNames = ['Testbolag A', ...Array.from({length:99}, (_, i) => 'Testkund ' + (i + 1))]
export function completeAgencyTable(html, names = fixtureNames) {
  const links = Array.from(html.matchAll(/<button\b[^>]*\baria-label="Öppna (Testbolag A|Testkund \d+)"/g), m => m[1])
  const displayed = Array.from(html.matchAll(/<div\b[^>]*>(Testbolag A|Testkund \d+)<\/div>/g), m => m[1])
  const matches = values => {
    const actual = new Set(values)
    return values.length === names.length && actual.size === names.length && names.every(name => actual.has(name))
  }
  return html.includes('Kundbolag och status') && (html.match(/<td\b/g) ?? []).length === 8 * names.length &&
    matches(links) && matches(displayed)
}

// A complete HTML table is not sufficient. The switcher is hydrated from a
// separate list in the layout. Decode only JSON string frames, never page JS.
export function completeCompanyChoices(html, expected) {
  const chunks = html.matchAll(/self\.__next_f\.push\((\[1,"(?:[^"\\]|\\.)*"\])\)/g)
  const flight = Array.from(chunks, frame => JSON.parse(frame[1])[1]).join('')
  const choices = /"companies":(\[.*?\]),"isTeamMember":/s.exec(flight)
  if (!choices) return false
  let rows
  try { rows = JSON.parse(choices[1]) } catch { return false }
  return rows.length === expected.size &&
    new Set(rows.map(row => row.company?.id)).size === expected.size &&
    rows.every(({company}) => company && expected.has(company.id) && expected.get(company.id) === company.name)
}

// A streamed page may already have sent HTTP 200 when a later read fails.
// Preserve only a diagnostic category, never customer data from the response.
export function agencyResponseIssue(html, expected) {
  if (html.includes('Inloggningstjänsten svarar inte just nu')) return 'session-unavailable'
  if (html.includes('Kundlistan kan vara ofullständig')) return 'unconfirmed-links'
  if (!html.includes('Kundbolag och status')) return 'missing-client-page'
  if (!completeAgencyTable(html, [...expected.values()])) return 'incomplete-table'
  if (!completeCompanyChoices(html, expected)) return 'incomplete-switcher'
  return null
}
