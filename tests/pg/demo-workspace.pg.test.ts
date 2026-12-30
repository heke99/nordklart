import { expect, it } from 'vitest'
import { insertAuthUser } from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'

it('seeds only an anonymous workspace and reuses the same company after a dropped response',async () => {
  const userId = await insertAuthUser()
  await withUserContext(userId, async c => {
    await c.query('savepoint regular_user')
    await expect(c.query('select public.seed_demo_workspace()')).rejects.toThrow('Anonymous demo user required')
    await c.query('rollback to regular_user')
    await c.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:userId,role:'authenticated',is_anonymous:true})])
    const seed = async () => (await c.query('select public.seed_demo_workspace() as result')).rows[0].result
    const first = await seed()
    expect(first.seeded).toBe(true)
    expect(await seed()).toEqual({...first,seeded:false})
    await c.query('reset role')
    const counts = await c.query(`
      select (select count(*)::int from public.companies where created_by=$1) as companies,
        (select count(*)::int from public.customers where company_id=$2) as customers,
        (select count(*)::int from public.invoices where company_id=$2) as invoices,
        (select count(*)::int from public.journal_entries where company_id=$2) as entries,
        (select count(*)::int from public.pending_operations where company_id=$2) as operations`,
      [userId,first.company_id])
    expect(counts.rows[0]).toMatchObject({companies:1,customers:3,invoices:4,entries:2})
    expect(counts.rows[0].operations).toBeGreaterThan(0)
  })
},60000)

it.each(['customers','pending_operations'] as const)('rolls back a failure during %s insertion',async table => {
  const userId = await insertAuthUser()
  const c = await getPool().connect()
  try {
    await c.query('begin')
    // A transaction-local fixture forces failures early and late. Never
    // persist a test switch in the production function.
    await c.query(`create function pg_temp.stop_demo_seed() returns trigger language plpgsql as $$
      begin raise exception 'demo fixture interruption'; end $$`)
    await c.query(`create trigger stop_demo_seed before insert on public.${table}
      for each row execute function pg_temp.stop_demo_seed()`)
    await c.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:userId,role:'authenticated',is_anonymous:true})])
    await c.query("select set_config('request.jwt.claim.sub',$1,true)",[userId])
    await c.query('set local role authenticated')
    await c.query('savepoint start_seed')
    await expect(c.query('select public.seed_demo_workspace()')).rejects.toThrow('demo fixture interruption')
    await c.query('rollback to start_seed')
    await c.query('reset role')
    expect((await c.query('select id from public.companies where created_by=$1',[userId])).rows).toEqual([])
    expect((await c.query('select id from public.company_members where user_id=$1',[userId])).rows).toEqual([])
  } finally {
    await c.query('rollback')
    c.release()
  }
},60000)
