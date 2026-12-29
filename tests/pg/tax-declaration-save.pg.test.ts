import { expect, it } from 'vitest'
import { getPool } from './setup'
import { insertAuthUser, insertCompany, insertFiscalPeriod } from './fixtures'

it('F81/F82 replaces a field once and rolls back a failed answer together with its adjustment', async () => {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  const period = await insertFiscalPeriod({ userId, companyId })
  const db = await getPool().connect()
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])
    const answer = { question_key: 'travel', answer: true, requires_review: false }
    const save = (amount: number, answers: object[] = [answer]) =>
      db.query("select public.save_tax_declaration($1,$2,'INK2',$3,$4)", [
        companyId,
        period,
        JSON.stringify([
          {
            form: 'INK2S',
            field_code: '7661',
            source: 'user_input',
            amount,
            requires_review: false,
            approved: true,
          },
        ]),
        JSON.stringify(answers),
      ])
    const read = async () =>
      (
        await db.query(
          'select amount::int from tax_declaration_adjustments where company_id=$1 and deleted_at is null',
          [companyId],
        )
      ).rows
    await save(125)
    await save(125)
    expect(await read()).toEqual([{ amount: 125 }])
    await expect(save(17, [answer, answer])).rejects.toMatchObject({ code: '22023' })
    await expect(save(17, [{ question_key: 'invalid', requires_review: true }])).rejects.toMatchObject({
      code: '23502',
    })
    expect(await read()).toEqual([{ amount: 125 }])
    await save(92)
    expect(await read()).toEqual([{ amount: 92 }])
  } finally {
    await db.query('reset "request.jwt.claim.sub"')
    db.release()
  }
})

it('T8 persists the two alternative bases and the separate expense in one revision', async () => {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  const period = await insertFiscalPeriod({ userId, companyId })
  const db = await getPool().connect()
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId])
    for (const net of [100000, -3000]) {
      const rows = [
        { form: 'INK2', field_code: '7132', amount: Math.max(0, net) },
        { form: 'INK2', field_code: '7133', amount: Math.max(0, -net) },
        { form: 'INK2S', field_code: '8022', amount: 100000 },
      ]
      await db.query("select public.save_tax_declaration($1,$2,'INK2',$3,'[]')", [
        companyId, period,
        JSON.stringify(rows.map(row => ({ ...row, source: 'user_input', approved: true, requires_review: false }))),
      ])
      const result = await db.query(
        `select form, field_code, amount::int from tax_declaration_adjustments
         where company_id=$1 and fiscal_period_id=$2 and deleted_at is null and approved_at is not null
         order by field_code`, [companyId, period],
      )
      expect(result.rows).toEqual(rows)
    }
  } finally {
    await db.query('reset "request.jwt.claim.sub"')
    db.release()
  }
})
