import { randomUUID } from 'node:crypto'
import { suite, sql, fixture } from './suite.mjs'
// Only generated rows in a disposable company. Match by a new number or address.
await suite('imports', async ({ check, compare, blocked }) => {
  for (const [table, label] of [
    ['suppliers', 'Leverantörer'],
    ['articles', 'Artiklar'],
    ['customers', 'Kunder'],
  ]) {
    const token = 'nk' + randomUUID().replaceAll('-', '').slice(0, 12)
    const path = '/api/import/' + table
    const article = table === 'articles'
    const header = article ? 'Artikelnummer;Benämning;Försäljningspris;Enhet;Moms' : 'Namn;E-post;Ort'
    const name = (tag) => token + ' Åäö ' + tag
    const line = (tag, upper = false) =>
      article
        ? token + ';' + name(tag) + ';123,45;st;12'
        : name(tag) + ';' + (upper ? token.toUpperCase() : token) + '@audit.example.org;Malmö'
    const scope =
      "company_id='" +
      fixture.company +
      "' and " +
      (article ? "article_number='" + token + "'" : "lower(email)='" + token + "@audit.example.org'")
    const count = () => Number(sql('select count(*) from ' + table + ' where ' + scope))
    if (count() !== 0) throw Error('Expected unallocated fixture')
    const parse = async (note, lines, duplicates) => {
      const data = new FormData()
      data.set('file', new File([[header, ...lines].join('\r\n')], 'lab.csv', { type: 'text/csv' }))
      const result = await check(
        label + ' ' + note,
        path + '/parse',
        'POST',
        data,
        (r) => {
          const d = r.json?.data
          return [r.http, d?.total_rows, d?.rows?.filter((x) => x.is_valid).length, d?.duplicate_count]
        },
        [200, lines.length, lines.length, duplicates],
      )
      return result?.json?.data?.rows
    }
    const execute = async (note, rows, update, expected) =>
      check(
        label + ' ' + note,
        path + '/execute',
        'POST',
        { rows, update_duplicates: update },
        (r) => {
          const d = r.json?.data
          return [r.http, d?.success, d?.created, d?.updated, d?.skipped, d?.failed]
        },
        [200, true, ...expected, 0],
      )
    const refuse = (r) => r.http >= 400 && r.http < 500
    await check(
      label + ' avvisa tomt urval',
      path + '/execute',
      'POST',
      { rows: [], update_duplicates: false },
      refuse,
      true,
    )
    const first = await parse('läs svensk CSV', [line('A')], 0)
    if (!first?.[0]?.is_valid) {
      blocked(label + ' import', 'Inga giltiga rader')
      continue
    }
    compare(
      label + ' svenska tecken och värden',
      [first[0].name === name('A'), article ? first[0].price_excl_vat : first[0].city],
      [true, article ? 123.45 : 'Malmö'],
    )
    await execute('skapa en post', first, false, [1, 0, 0])
    compare(label + ' SQL en ny post', count(), 1)
    if (count() !== 1) {
      blocked(label + ' återimport och uppdatering', 'Ingen unik post efter körning')
      continue
    }
    if (article) {
      compare(
        'Artiklar SQL pris, enhet, moms',
        sql('select price_excl_vat,unit,vat_rate from articles where ' + scope).split('|'),
        ['123.45', 'st', '12'],
      )
    }
    const again = await parse('hitta dubblett', [line('B', true)], 1)
    if (!again?.[0]?.duplicate_match) {
      blocked(label + ' uppdatera', 'Dubblettmatchning saknas')
      continue
    }
    const read = (tag) =>
      Number(
        sql(
          `select count(*) from ${table} where ${scope} and name='${name(tag)}' and ${article ? 'price_excl_vat=123.45' : "city='Malmö'"}`,
        ),
      )
    await execute('hoppa över dubblett', again, false, [0, 0, 1])
    compare(label + ' SQL oförändrad ursprungspost', [count(), read('A')], [1, 1])
    await execute('uppdatera dubblett', again, true, [0, 1, 0])
    compare(label + ' SQL rätt ändring utan extra rad', [count(), read('B')], [1, 1])
    const double = await parse('två upprepade rader', [line('A'), line('A', true)], 2)
    if (double?.length === 2) await execute('hoppa över båda', double, false, [0, 0, 2])
    compare(label + ' SQL antal efter omförsök', count(), 1)
  }

  const csv = (note, kind, data, extract, expected) => {
    const f = new FormData()
    f.set('file', new File([data], 'prov.csv', { type: 'text/csv' }))
    return check(
      note,
      '/api/import/' + kind + '/parse',
      'POST',
      f,
      (r) => [r.http, ...extract(r.json?.data)],
      [200, ...expected],
    )
  }
  for (const quoted of [false, true]) {
    const escape = (x) => (quoted ? '"' + x + '"' : x)
    const note = quoted ? ' omslutet av citattecken' : ' utan citattecken'
    await csv(
      'Artikel med ören och 12 procent' + note,
      'articles',
      'Artikelnummer;Benämning;Försäljningspris;Enhet;Moms\nNK-TEST;Test ÅÄÖ;' + escape('0,99') + ';st;12',
      (d) => {
        const r = d.rows[0]
        return [d.preview_rows[0].length, r.price_excl_vat, r.unit, r.vat_rate, r.is_valid, d.warnings.length]
      },
      [5, 0.99, 'st', 12, true, 0],
    )
    for (const name of ['customers', 'suppliers']) {
      await csv(
        (name === 'customers' ? 'Kund' : 'Leverantör') + ' med komma i gatuadress' + note,
        name,
        'Namn;Adress;Ort\nTest ÅÄÖ;' + escape('Gatan 1, bv') + ';Malmö',
        (d) => [d.rows[0].address_line1, d.rows[0].city, d.rows[0].is_valid],
        ['Gatan 1, bv', 'Malmö', true],
      )
    }
    await csv(
      'Ingående balans med ören' + note,
      'opening-balance',
      'Konto;Kontonamn;Saldo\n1930;Bank;' + escape('123,45') + '\n2440;Skuld;' + escape('-123,45'),
      (d) => [d.total_debit, d.total_credit, d.is_balanced, d.warnings.length],
      [123.45, 123.45, true, 0],
    )
  }
  const mappings = '/api/import/sie/mappings'
  const scope = "company_id='" + fixture.company + "'"
  const source = sql(
    `select i from generate_series(9000,9999) i where not exists (select 1 from sie_account_mappings where ${scope} and source_account=i::text) order by i desc limit 1`,
  )
  if (!/^9[0-9]{3}$/.test(source)) throw Error('New test source required')
  const targets = () =>
    sql(`select target_account from sie_account_mappings where ${scope} and source_account='${source}'`)
  const baseline = sql('select count(*) from sie_account_mappings where ' + scope)
  const mapping = {
    sourceAccount: source,
    targetAccount: '1930',
    sourceName: 'Test',
    confidence: 1,
    matchType: 'manual',
  }
  await check(
    'SIE spara kontomappning',
    mappings,
    'POST',
    { mappings: [mapping] },
    (r) => [r.http, r.json?.success],
    [200, true],
  )
  compare('SIE mål i SQL efter spara', targets(), '1930')
  await check(
    'SIE hämta sparad mappning',
    mappings,
    'GET',
    undefined,
    (r) => r.json?.data?.filter((x) => x.source_account === source).map((x) => x.target_account),
    ['1930'],
  )
  await check(
    'SIE avvisa ofullständigt mål',
    mappings,
    'PUT',
    { ...mapping, targetAccount: '12' },
    (r) => r.http,
    400,
  )
  compare('SIE oförändrat efter avslag', targets(), '1930')
  await check(
    'SIE ändra målkonto',
    mappings,
    'PUT',
    { ...mapping, targetAccount: '2440' },
    (r) => [r.http, r.json?.data?.target_account],
    [200, '2440'],
  )
  compare('SIE mål i SQL efter ändring', targets(), '2440')
  await check(
    'SIE ta bort enbart provmappningen',
    mappings + '?sourceAccount=' + source,
    'DELETE',
    undefined,
    (r) => [r.http, r.json?.success],
    [200, true],
  )
  compare(
    'SIE provmappning borta, tidigare antal kvar',
    [targets(), sql('select count(*) from sie_account_mappings where ' + scope)],
    ['', baseline],
  )
})
