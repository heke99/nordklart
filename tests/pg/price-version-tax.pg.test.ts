import { expect, it } from 'vitest'
import { insertAuthUser } from './fixtures'
import { getPool } from './setup'

it('Å1 snapshots the product tax treatment on new drafts only', async () => {
  const admin = await insertAuthUser()
  const client = await getPool().connect()
  try {
    await client.query('begin')
    await client.query("insert into platform_roles(user_id,role) values ($1,'platform_admin')", [admin])
    const { rows: [plan] } = await client.query(
      'select id, product_id from platform_price_plans where product_id is not null order by id limit 1',
    )
    await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [admin, JSON.stringify({ sub: admin, role: 'authenticated' })])
    await client.query('set local role authenticated')
    const ids: string[] = []
    for (const behavior of ['inclusive', 'exclusive']) {
      await client.query("select platform_set_product_tax_settings($1,'txcd_10103001',$2)", [plan.product_id, behavior])
      const { rows } = await client.query('select platform_create_price_plan_version($1,799,25,p_effective_from => clock_timestamp()) as id', [plan.id])
      ids.push(rows[0].id)
    }
    await client.query('reset role')
    const { rows } = await client.query(
      'select stripe_tax_behavior from platform_plan_versions where id=any($1::uuid[]) order by version_number', [ids],
    )
    expect(rows.map(row => row.stripe_tax_behavior)).toEqual(['inclusive', 'exclusive'])
  } finally {
    await client.query('rollback')
    client.release()
  }
})
