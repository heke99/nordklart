import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { confirmedAgencyClients } from '@/lib/agency/batches'
import { insertAuthUser, insertCompany, insertCompanyMember } from './fixtures'
import { getPool, withUserContext } from './setup'

type Client = { agency_id: string; company_id: string }

it('F17/F70 reconciles a committed client replacement between the two list queries', async () => {
  const owner = await insertAuthUser()
  const accountant = await insertAuthUser()
  const first = await insertCompany({ createdBy: owner })
  const next = await insertCompany({ createdBy: owner })
  const agency = randomUUID()
  const db = getPool()
  await db.query("INSERT INTO public.agencies(id, name, created_by) VALUES ($1,'Testbyrå',$2)", [agency, owner])
  await db.query(
    "INSERT INTO public.agency_members(agency_id,user_id,role,status) VALUES ($1,$2,'accountant','active')",
    [agency, accountant],
  )
  await db.query(
    `INSERT INTO public.agency_clients(agency_id,company_id,status,access_level)
       VALUES ($1,$2,'active','bookkeeping'), ($1,$3,'paused','bookkeeping')`,
    [agency, first, next],
  )
  await withUserContext(accountant, async reader => {
    let reads = 0
    const result = await confirmedAgencyClients(async () => {
      const overview = await reader.query<Client>(
        `SELECT agency_id, company_id FROM public.agency_client_overview_v
          WHERE agency_id = $1 AND agency_client_status = 'active'`, [agency],
      )
      if (++reads === 1) {
        expect(overview.rows.map(row => row.company_id)).toEqual([first])
        // A separate connection commits a same-size swap before the history
        // read. Waiting for the commit avoids a timing-dependent test.
        const writer = await db.query(
          `UPDATE public.agency_clients SET status = CASE WHEN company_id = $2 THEN 'paused' ELSE 'active' END
            WHERE agency_id = $1 AND company_id IN ($2,$3)`, [agency, first, next],
        )
        expect(writer.rowCount).toBe(2)
      }
      const history = await reader.query<Client & { status: string }>(
        'SELECT agency_id, company_id, status FROM public.agency_clients WHERE agency_id = $1', [agency],
      )
      return [overview.rows, history.rows]
    })
    expect(reads).toBe(2)
    expect(result.complete).toBe(true)
    expect(result.clients).toEqual([{ agency_id: agency, company_id: next }])
  })
})

it('counts active clients separately per agency before paging', async () => {
  const owner = await insertAuthUser()
  const accountant = await insertAuthUser()
  const db = getPool()
  const agencies = [randomUUID(), randomUUID()]
  for (const [index, agency] of agencies.entries()) {
    await db.query("insert into agencies(id, name, created_by) values ($1,'Byrå',$2)", [agency, owner])
    await db.query("insert into agency_members(agency_id,user_id,role,status) values ($1,$2,'accountant','active')",
      [agency, accountant])
    for (let i = 0; i < index + 2; i++) {
      const company = await insertCompany({ createdBy: owner })
      await db.query(`insert into agency_clients(agency_id,company_id,status,access_level)
        values ($1,$2,$3,'bookkeeping')`, [agency, company, i ? 'active' : 'paused'])
    }
  }
  await withUserContext(accountant, async client => {
    const source = 'from public.agency_active_directory_v where agency_id = any($1::uuid[])'
    const { rows } = await client.query(`select agency_id, agency_total::int ${source} order by agency_total`, [agencies])
    expect(rows).toEqual([
      { agency_id: agencies[0], agency_total: 1 },
      { agency_id: agencies[1], agency_total: 2 },
      { agency_id: agencies[1], agency_total: 2 },
    ])
    const second = await client.query(`select company_id, agency_total::int ${source}
      order by company_name,agency_id,company_id limit 1 offset 1`, [[agencies[1]]])
    const expected = await client.query(`select company_id from public.agency_client_overview_v
      where agency_id=$1 and agency_client_status='active' order by company_name,agency_id,company_id`, [agencies[1]])
    expect(second.rows).toEqual([{ ...expected.rows[1], agency_total: 2 }])
  })
})

it('checks platform role and active agency memberships once per predicate and refreshes access on the next statement', async () => {
  const db = getPool()
  const owner = await insertAuthUser()
  const actor = await insertAuthUser()
  const agency = randomUUID()
  await db.query("insert into agencies(id,name,created_by) values($1,'Kundlista',$2)", [agency, owner])
  await db.query(`with customers as (
    insert into companies(name,entity_type,created_by)
    select 'Kund ' || n,'aktiebolag',$1 from generate_series(1,12) n returning id
  ) insert into agency_clients(agency_id,company_id,status,access_level)
    select $2,id,'active','bookkeeping' from customers`, [owner, agency])

  await withUserContext(actor, async client => {
    const history = 'select company_id from agency_clients where agency_id=$1 order by company_id'
    const directory = 'select company_id from agency_active_directory_v where agency_id=$1 order by company_id'
    const read = async () => (await client.query(history, [agency])).rows
    expect(await read()).toEqual([])
    await db.query("insert into platform_roles(user_id,role) values($1,'platform_admin')", [actor])
    const all = await read()
    expect(all).toHaveLength(12)
    await db.query("update platform_roles set revoked_at=now() where user_id=$1 and role='platform_admin'", [actor])
    expect(await read()).toEqual([])
    await db.query("insert into agency_members(agency_id,user_id,role,status) values($1,$2,'accountant','active')",
      [agency, actor])
    expect(await read()).toEqual(all)
    expect((await client.query(directory, [agency])).rows).toEqual(all)
    type Plan = {
      Plans?: Plan[]
      Output?: string[]
      Alias?: string
      'Relation Name'?: string
      'Parent Relationship'?: string
      'Actual Loops': number
    }
    const flatten = (plan: Plan): Plan[] => [plan, ...(plan.Plans ?? []).flatMap(flatten)]
    for (const sql of [history, directory]) {
      const { rows } = await client.query('explain (analyze, verbose, timing off, format json) ' + sql, [agency])
      const nodes = flatten(rows[0]['QUERY PLAN'][0].Plan)
      const checks = nodes.filter(plan =>
        plan['Parent Relationship'] === 'InitPlan' &&
        plan.Output?.some(field => field.includes('is_platform_admin()')))
      // History has the policy predicate. The directory also has the view predicate.
      expect(checks.filter(plan => plan['Actual Loops'] === 1).length).toBeGreaterThanOrEqual(sql === history ? 1 : 2)
      // PostgreSQL can suffix the second alias when expanding the invoker view.
      // Count actual table scans, independent of the index chosen for the fixture.
      const memberships = nodes.filter(plan =>
        plan['Relation Name'] === 'agency_members' && /^am(?:_\d+)?$/.test(plan.Alias ?? ''))
      expect(memberships.map(plan => plan['Actual Loops'])).toEqual(sql === history ? [1] : [1, 1])
    }

    await db.query("delete from agency_members where user_id=$1 and agency_id=$2", [actor, agency])
    expect(await read()).toEqual([])
    expect((await client.query(directory, [agency])).rows).toEqual([])
    await insertCompanyMember({ companyId: all[0].company_id, userId: actor, role: 'owner' })
    await insertCompanyMember({ companyId: all[1].company_id, userId: actor, role: 'admin' })
    await insertCompanyMember({ companyId: all[2].company_id, userId: actor, role: 'viewer' })
    expect(await read()).toEqual(all.slice(0, 2))
    expect((await client.query(directory, [agency])).rows).toEqual(all.slice(0, 2))
  })
})
