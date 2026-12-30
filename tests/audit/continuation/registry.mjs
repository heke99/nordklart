import { randomUUID } from 'node:crypto'
import { integration, root } from './client.mjs'
import { sql, fixture, uuid } from './suite.mjs'
const config = {
  articles: { price_excl_vat: 125 },
  suppliers: { supplier_type: 'swedish_business' },
  customers: { customer_type: 'swedish_business' },
}
const scopes = Object.keys(config).flatMap((name) => [name + ':read', name + ':write'])
const payload = (name) => ({ name: 'LabV1' + randomUUID().slice(0, 8), ...config[name] })
await integration('registry', scopes, async ({ call, compare, blocked }) => {
  for (const name of Object.keys(config)) {
    const path = root + '/' + name
    const active = name === 'articles' ? 'active' : 'archived_at is null'
    const where = `from ${name} where company_id='${fixture.company}'`
    const ids = sql(`select id ${where} and ${active} order by created_at,id`)
      .split('\n')
      .filter(Boolean)
      .map(uuid)
    const count = (body) => Number(sql(`select count(*) ${where} and name='${body.name}'`))
    const title = (text) => name + ' · ' + text
    let cursor = null
    const all = []
    for (let page = 1; page <= 20; page++) {
      const params = new URLSearchParams({ limit: 100 })
      if (cursor) params.set('cursor', cursor)
      const first = (page - 1) * 100
      const r = await call(
        title('Sida ' + page),
        path + '?' + params,
        'GET',
        undefined,
        (r) => [r.http, r.json?.data?.length],
        [200, Math.min(ids.length - first, 100)],
      )
      if (r?.http !== 200 || !Array.isArray(r.json?.data)) break
      all.push(...r.json.data.map((a) => a.id))
      cursor = r.json.meta?.next_cursor
      if (!cursor) break
    }
    if (all.length) {
      compare(
        title('Antal, unika id och exakt följd mot SQL'),
        [all.length, new Set(all).size, all.join() === ids.join(), !!cursor],
        [ids.length, ids.length, true, false],
      )
    } else blocked(title('Sidföljd'), 'Ingen lista')
    async function archive(body) {
      const id = sql(`select id ${where} and name='${body.name}' and ${active}`)
      if (!id) return
      const url = path + '/' + uuid(id)
      await call(
        title('Arkivera egen post'),
        url,
        'DELETE',
        undefined,
        (r) => [r.http, r.bytes.length],
        [204, 0],
      )
      compare(
        title('Arkivstatus i SQL'),
        Number(sql(`select count(*) ${where} and id='${id}' and not (${active})`)),
        1,
      )
    }
    const body = payload(name)
    const ref = randomUUID()
    await call(
      title('Förhandsvisa'),
      path + '?dry_run=true',
      'POST',
      body,
      (r) => [r.http, r.preview, r.json?.data?.dry_run],
      [200, true, true],
      ref,
    )
    compare(title('Ingen post efter förhandsvisning'), count(body), 0)
    await call(
      title('Spara enligt dry-run med samma referens'),
      path,
      'POST',
      body,
      (r) => [r.http, r.replayed, !!r.json?.data?.id, !!r.json?.data?.dry_run],
      [201, false, true, false],
      ref,
    )
    compare(title('En post efter bekräftelse'), count(body), 1)
    await archive(body)
    const next = payload(name)
    const own = randomUUID()
    const before = await call(
      title('Skapa direkt'),
      path,
      'POST',
      next,
      (r) => [r.http, !!r.json?.data?.id],
      [201, true],
      own,
    )
    const id = before?.json?.data?.id
    if (id && before.http === 201) {
      const url = path + '/' + uuid(id)
      await call(
        title('Skicka samma skapande igen'),
        path,
        'POST',
        next,
        (r) => [r.http, r.replayed, r.json?.data?.id === id],
        [200, true, true],
        own,
      )
      compare(title('Exakt en rad efter omförsök'), count(next), 1)
      const change = payload(name)
      await call(
        title('Byt namn'),
        url,
        'PATCH',
        { name: change.name },
        (r) => [r.http, r.json?.data?.name === change.name],
        [200, true],
      )
      await call(
        title('Läs tillbaka'),
        url,
        'GET',
        undefined,
        (r) => [r.http, r.json?.data?.name === change.name],
        [200, true],
      )
      await call(
        title('Sök på uppdaterat namn'),
        path + '?search=' + change.name,
        'GET',
        undefined,
        (r) => [r.http, r.json?.data?.length, r.json?.data?.[0]?.id === id],
        [200, 1, true],
      )
      await archive(change)
    } else blocked(title('Ändra och läsa tillbaka'), 'Skapandet gav inget id')
    await archive(next)
    if (name === 'articles') continue
    const many = [payload(name), payload(name)]
    await call(
      title('Skapa två i grupp'),
      path + '/bulk-create',
      'POST',
      { [name]: many },
      (r) => [r.http, r.json?.data?.summary?.succeeded, r.json?.data?.summary?.failed],
      [200, 2, 0],
    )
    compare(title('Båda sparade i SQL'), many.map(count), [1, 1])
    for (const row of many) await archive(row)
  }
})
