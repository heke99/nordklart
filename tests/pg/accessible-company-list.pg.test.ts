import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { insertAuthUser } from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'

type Scenario = {
  name: string
  direct?: [role: string, status?: string]
  agency?: [role: string, level: string, memberStatus?: string, clientStatus?: string]
  archived?: boolean
}

async function seed(scenarios: Scenario[]) {
  const owner = await insertAuthUser()
  const user = await insertAuthUser()
  const db = getPool()
  // Insert the tied rows in descending UUID order. The largest UUID is
  // deliberately older, so neither insertion order nor UUID alone suffices.
  const ids = scenarios.map(() => randomUUID()).sort().reverse()
  for (const [i, scenario] of scenarios.entries()) {
    await db.query(
      `INSERT INTO public.companies
         (id, name, entity_type, org_number, created_by, created_at, archived_at)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7 THEN now() END)`,
      [ids[i], scenario.name, i === 0 ? 'enskild_firma' : 'aktiebolag',
        i === 0 ? null : '5560000001', owner,
        i === 0 ? '2026-01-01T00:00:00Z' : '2026-01-02T00:00:00Z', !!scenario.archived],
    )
    if (scenario.direct) {
      const [role, status = 'active'] = scenario.direct
      await db.query(
        'INSERT INTO public.company_members (company_id, user_id, role, status) VALUES ($1,$2,$3,$4)',
        [ids[i], user, role, status],
      )
    }
    if (scenario.agency) {
      const [role, level, membership = 'active', engagement = 'active'] = scenario.agency
      const agency = randomUUID()
      await db.query("INSERT INTO public.agencies (id, name, created_by) VALUES ($1,'Byrån AB',$2)", [agency, owner])
      await db.query(
        'INSERT INTO public.agency_members (agency_id, user_id, role, status) VALUES ($1,$2,$3,$4)',
        [agency, user, role, membership],
      )
      await db.query(
        'INSERT INTO public.agency_clients (agency_id, company_id, access_level, status) VALUES ($1,$2,$3,$4)',
        [agency, ids[i], level, engagement],
      )
    }
  }
  return { user, ids }
}

async function compare(user: string, ids: string[], platform = false) {
  // Read just the fixture metadata before assuming the user's role. A
  // company SELECT policy must not pre-filter the reference result.
  const { rows: companies } = await getPool().query(
    `SELECT id AS company_id, name AS company_name, org_number, entity_type, archived_at
       FROM public.companies WHERE id = ANY($1::uuid[]) ORDER BY created_at, id`,
    [ids],
  )
  expect(companies).toHaveLength(ids.length)
  return withUserContext(user, async client => {
    const expected = []
    for (const company of companies) {
      const { rows } = await client.query('SELECT * FROM public.resolve_company_access($1)', [company.company_id])
      expect(rows.length).toBeLessThanOrEqual(1)
      if (rows.length && !company.archived_at) expected.push({ ...company, ...rows[0] })
    }
    // Never sort the RPC output. Platform admins can see fixtures left by
    // other test files, so only for them compare the seeded subsequence.
    const listed = async () => {
      const { rows } = await client.query('SELECT * FROM public.list_accessible_companies()')
      return platform ? rows.filter(row => ids.includes(row.company_id)) : rows
    }
    const actual = await listed()
    expect(actual).toEqual(expected)
    expect(await listed()).toEqual(expected)
    // Compare the IDs used for register reads to both the per-company
    // resolver above and the previous non-archived membership predicate.
    const { rows: idRows } = await client.query('SELECT public.user_company_ids() AS id ORDER BY id')
    const actualIds = idRows.map(row => row.id)
    const { rows: previous } = await client.query(
      'SELECT id FROM unnest($1::uuid[]) AS t(id) WHERE public.user_can_access_company_v2(id) ORDER BY id',
      [companies.filter(company => !company.archived_at).map(company => company.company_id)],
    )
    const scoped = platform ? actualIds.filter(id => ids.includes(id)) : actualIds
    expect(scoped).toEqual(previous.map(row => row.id))
    expect(scoped).toEqual(expected.filter(row => row.can_read).map(row => row.company_id).sort())
    expect(new Set(actualIds).size).toBe(actualIds.length)
    return actual
  })
}

describe('list_accessible_companies matches resolve_company_access', () => {
  it('preserves direct roles, limited access and created_at/id order, excluding inactive and archived companies', async () => {
    const { user, ids } = await seed([
      { name: 'Ägare', direct: ['owner'] },
      { name: 'Admin', direct: ['admin'] },
      { name: 'Medlem', direct: ['member'] },
      { name: 'Läsare', direct: ['viewer'] },
      { name: 'Konsult', direct: ['accountant'] },
      { name: 'Revisor', direct: ['auditor'] },
      { name: 'Begränsad', direct: ['owner', 'active_limited'] },
      { name: 'Inväntar', direct: ['owner', 'pending'] },
      { name: 'Pausad', direct: ['admin', 'suspended'] },
      { name: 'Återkallad', direct: ['viewer', 'revoked'] },
      { name: 'Arkiverad', direct: ['owner'], archived: true },
      { name: 'Utan koppling' },
    ])
    const rows = await compare(user, ids)
    expect(rows.map(row => row.company_id)).toEqual([ids[0], ...ids.slice(1, 7).reverse()])
    expect(rows[1]).toMatchObject({
      effective_role: 'company_owner', can_read: true, can_write: false, can_review: false, can_manage_company: false,
    })
  })

  it('selects one winning role per company including ties, capped mandates and inactive relationships', async () => {
    const { user, ids } = await seed([
      { name: 'Direkt', direct: ['admin'], agency: ['agency_owner', 'full_service'] },
      { name: 'Byrå', direct: ['viewer'], agency: ['agency_admin', 'full_service'] },
      { name: 'Lika', direct: ['accountant'], agency: ['payroll', 'bookkeeping'] },
      { name: 'Granskning', agency: ['agency_admin', 'review'] },
      { name: 'Revision', agency: ['agency_owner', 'audit'] },
      { name: 'Reserv', direct: ['owner', 'revoked'], agency: ['accountant', 'bookkeeping'] },
      { name: 'Läsning', agency: ['read_only', 'review'] },
      { name: 'Pausat uppdrag', agency: ['accountant', 'bookkeeping', 'active', 'paused'] },
      { name: 'Avslutat uppdrag', agency: ['agency_owner', 'full_service', 'active', 'ended'] },
      { name: 'Avstängd', agency: ['agency_admin', 'full_service', 'suspended'] },
      { name: 'Arkiverad', agency: ['reviewer', 'review'], archived: true },
    ])
    const rows = await compare(user, ids)
    expect(rows.map(row => [row.company_name, row.access_source, row.effective_role])).toEqual([
      ['Direkt', 'direct', 'company_admin'],
      ['Läsning', 'agency', 'read_only'],
      ['Reserv', 'agency', 'accountant'],
      ['Revision', 'agency', 'auditor'],
      ['Granskning', 'agency', 'reviewer'],
      ['Lika', 'agency', 'accountant'],
      ['Byrå', 'agency', 'company_admin'],
    ])
  })

  it('prioritises platform access, then falls back to memberships on revocation', async () => {
    const { user, ids } = await seed([
      { name: 'Eget', direct: ['owner'], agency: ['agency_admin', 'full_service'] },
      { name: 'Annat' },
      { name: 'Arkiverat', archived: true },
    ])
    await getPool().query("INSERT INTO public.platform_roles (user_id, role) VALUES ($1, 'platform_admin')", [user])
    const rows = await compare(user, ids, true)
    expect(rows.map(row => row.access_source)).toEqual(['platform', 'platform'])
    await getPool().query('UPDATE public.platform_roles SET revoked_at = now() WHERE user_id = $1', [user])
    const remaining = await compare(user, ids)
    expect(remaining.map(row => row.access_source)).toEqual(['direct'])
    expect(await compare(await insertAuthUser(), ids)).toEqual([])
  })
})
