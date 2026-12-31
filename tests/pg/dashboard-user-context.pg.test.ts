import { expect, it } from 'vitest'
import { insertAuthUser } from './fixtures'
import { getPool, withUserContext } from './setup'

const shell = 'select * from public.dashboard_user_context()'

it('F17/F70 returns only the current user, including a missing profile and no team', async () => {
  const user = await insertAuthUser()
  const other = await insertAuthUser()
  const db = getPool()
  await db.query('delete from public.profiles where id=$1', [user])
  await db.query("insert into public.platform_roles(user_id,role) values ($1,'platform_admin')", [other])
  await withUserContext(user, async client => {
    expect((await client.query(shell)).rows).toEqual([{
      user_id: user, full_name: null, team_id: null, team: null, can_manage_platform: false,
    }])
  })
  const { rows } = await db.query("select has_function_privilege('anon','public.dashboard_user_context()','execute') as allowed")
  expect(rows[0].allowed).toBe(false)
})

it('F17/F70 reflects team removal and platform revocation on the next read', async () => {
  const user = await insertAuthUser()
  const db = getPool()
  await db.query(`insert into public.profiles(id,email,full_name) values ($1::uuid,'team-' || $1::uuid::text || '@test.invalid','Kim')
    on conflict(id) do update set full_name=excluded.full_name`, [user])
  const { rows: [team] } = await db.query("insert into public.teams(name,created_by) values ('Team A',$1) returning id", [user])
  await db.query("insert into public.team_members(team_id,user_id,role) values ($1,$2,'owner')", [team.id, user])
  await db.query("insert into public.platform_roles(user_id,role) values ($1,'platform_support')", [user])
  await withUserContext(user, async client => {
    const { rows: [row] } = await client.query(shell)
    expect(row).toMatchObject({
      user_id: user, full_name: 'Kim', team_id: team.id, can_manage_platform: true,
      team: { id: team.id, name: 'Team A', created_by: user },
    })
    expect(Object.keys(row.team).sort()).toEqual(['created_at', 'created_by', 'id', 'name', 'updated_at'])
    await db.query('update public.platform_roles set revoked_at=now() where user_id=$1', [user])
    await db.query('delete from public.team_members where user_id=$1', [user])
    expect((await client.query(shell)).rows).toEqual([{
      user_id: user, full_name: 'Kim', team_id: null, team: null, can_manage_platform: false,
    }])
  })
})

it('F70 uses the earliest membership with a stable tie break even if another team was inserted first', async () => {
  const user = await insertAuthUser()
  const db = getPool()
  const { rows } = await db.query(
    "insert into public.teams(name,created_by) values ('One',$1),('Two',$1),('Three',$1) returning id", [user],
  )
  const [first, second, third] = rows.map(row => row.id).sort()
  await db.query(`insert into public.team_members(team_id,user_id,role,joined_at) values
    ($2,$1,'member','2026-03-01'),($3,$1,'member','2026-02-01'),($4,$1,'member','2026-02-01')`, [user, first, third, second])
  await withUserContext(user, async client => {
    expect((await client.query(shell)).rows).toMatchObject([{ team_id: second, team: { id: second } }])
  })
})
