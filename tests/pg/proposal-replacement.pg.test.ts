import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember, insertTransaction } from '@/tests/pg/fixtures'
import { getPool } from '@/tests/pg/setup'

it('preserves originals and serializes concurrent proposal edits', async () => {
  const user = await insertAuthUser()
  const company = await insertCompany({ createdBy: user })
  await insertCompanyMember({ userId: user, companyId: company, role: 'owner' })
  const tx = await insertTransaction({ companyId: company, userId: user, amount: -125 })
  const pool = getPool()
  const params = { transaction_id: tx, category: 'expense_software' }
  const { rows: [original] } = await pool.query(
    "INSERT INTO public.pending_operations(user_id,company_id,title,params,preview_data,operation_type) VALUES($1,$2,'Syntetiskt förslag',$3,'{}','categorize_transaction') RETURNING id",
    [user, company, params],
  )
  const replace = (id: string, category: string, editor = user) => pool.query(
    'SELECT public.replace_pending_category($1,$2,$3,$4,$5,(SELECT updated_at FROM public.transactions WHERE id=$6)) AS op',
    [company, editor, id, { ...params, category }, { category }, tx],
  )
  await expect(replace(original.id, 'expense_bank_fees', await insertAuthUser())).rejects.toMatchObject({ code: '42501' })
  const outcomes = await Promise.allSettled([replace(original.id, 'expense_bank_fees'), replace(original.id, 'expense_bank_fees')])
  expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  const { rows: [prior] } = await pool.query('SELECT * FROM public.pending_operations WHERE id=$1', [original.id])
  expect(prior).toMatchObject({ params, status: 'superseded', preview_data: {} })
  await expect(pool.query("UPDATE public.pending_operations SET status='pending' WHERE id=$1", [original.id])).rejects.toMatchObject({ code: '23514' })
  const { rows: [{ op }] } = await replace(prior.result_data.replaced_by, 'expense_software')
  expect(op).toMatchObject({ params, status: 'pending', agent_metadata: { replaces: prior.result_data.replaced_by } })
}, 120000)

it('deduplicates retries but permits distinct notes and customer creations with identical text', async () => {
  const user = await insertAuthUser()
  const company = await insertCompany({ createdBy: user })
  const pool = getPool()
  for (const sql of [
    "INSERT INTO public.agent_memory(company_id,created_by_user_id,request_id,kind,content,source) VALUES($1,$2,$3,'fact','Testanteckning','user_taught')",
    "INSERT INTO public.customers(company_id,user_id,source_pending_operation_id,customer_type,name,default_payment_terms) VALUES($1,$2,$3,'swedish_business','Testkund AB',30)",
  ]) {
    const id = randomUUID()
    await pool.query(sql, [company, user, id])
    await expect(pool.query(sql, [company, user, id])).rejects.toMatchObject({ code: '23505' })
    await pool.query(sql, [company, user, randomUUID()])
  }
}, 120000)
