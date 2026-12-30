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
