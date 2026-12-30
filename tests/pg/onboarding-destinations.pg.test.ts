import { expect, it } from 'vitest'
import { seedCompany } from '@/tests/pg/fixtures'
import { withUserContext } from '@/tests/pg/setup'

it('records each workspace choice once, returns its destination and supports retries',async () => {
  const {companyId,userId} = await seedCompany()
  const choices = {
    bookkeeping_direct:'/app', bank_automation:'/bank-automation', year_end_one_time:'/year-end',
    bankgiro_autogiro:'/payments/bankgiro?start=1#bankgiro-application-form', agency_setup:'/agency',
  }
  await withUserContext(userId, async client => {
    const sessions = new Set<string>()
    for (const [path,href] of [...Object.entries(choices), ...Object.entries(choices)]) {
      const choose = async () => (await client.query('select * from public.select_onboarding_start_path($1,$2)', [companyId,path])).rows[0]
      const initial = await choose()
      expect(initial).toMatchObject({path,next_href:href})
      expect(await choose()).toEqual(initial)
      sessions.add(initial.session_id)
      const finish = async () => (await client.query('select * from public.complete_core_onboarding($1)',[companyId])).rows[0]
      expect(await finish()).toEqual({company_id:companyId,dashboard_href:href})
      expect(await finish()).toEqual({company_id:companyId,dashboard_href:href})
      const rows = await client.query("select choice_value,metadata->>'source' as source from onboarding_choices where session_id=$1 and choice_key='starting_path'",[initial.session_id])
      expect(rows.rows).toEqual([{choice_value:path,source:'dashboard_start_choice'}])
    }
    expect(sessions.size).toBe(10)
  })
},120000)
