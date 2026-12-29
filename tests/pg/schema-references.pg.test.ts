import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { getPool } from './setup'
import { insertAuthUser } from './fixtures'

it('F05 checks the original field references against the migrated database', async () => {
  const snapshot = readFileSync('docs/audits/system/underlag/schemaavvikelser.tsv', 'utf8')
  const rows = snapshot.trimEnd().split('\n').slice(1)
  expect(rows.length).toBeGreaterThanOrEqual(69)
  const columns = await getPool().query(
    "select table_name || '.' || column_name as name from information_schema.columns where table_schema='public'",
  )
  const schema = new Set(columns.rows.map(row => row.name))
  const stale: string[] = []
  // Only test literal calls at the known locations. Aliases on reads preserve
  // public response names and refer to the column after the colon.
  for (const row of rows) {
    const [table, column, method, file] = row.split('\t')
    if (schema.has(`${table}.${column}`)) continue
    const code = readFileSync(file, 'utf8')
    for (const chain of code.split(`.from('${table}')`).slice(1)) {
      const query = chain.split(/\.from\(|\n\s*(?:const |let |if |return |\})/)[0]
      const call = query.split(`.${method}(`)[1]?.split(')')[0]
      if (!call) continue
      const refs = method === 'select'
        ? call.replace(/\b\w+:/g, '')
        : ['insert', 'update', 'upsert'].includes(method) ? call : call.split(',')[0]
      if (new RegExp(`\\b${column}\\b`).test(refs)) stale.push(`${file} ${table}.${column}`)
    }
  }
  expect(stale).toEqual([])
})

it('F05 creates one preference per user and preserves an opt-out when the panel reopens', async () => {
  const user = await insertAuthUser()
  const db = getPool()
  const init = 'insert into notification_settings (user_id) values ($1) on conflict (user_id) do nothing'
  await db.query(init, [user])
  const result = await db.query(
    'update notification_settings set missing_underlag_enabled=false where user_id=$1 and missing_underlag_enabled',
    [user],
  )
  expect(result.rowCount).toBe(1)
  await db.query(init, [user])
  const rows = await db.query('select missing_underlag_enabled from notification_settings where user_id=$1', [user])
  expect(rows.rows).toEqual([{ missing_underlag_enabled: false }])
})
