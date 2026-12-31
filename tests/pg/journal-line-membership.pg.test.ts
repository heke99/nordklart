import { expect, it } from 'vitest'
import { getPool, withUserContext } from './setup'
import { insertBalancedLines, insertCompanyMember, insertDraftJournalEntry, seedCompany } from './fixtures'

it('resolves journal line membership for each statement, including membership changes', async () => {
  const first = await seedCompany()
  const second = await seedCompany()
  const a = await insertDraftJournalEntry(first)
  const b = await insertDraftJournalEntry(second)
  await insertBalancedLines(a, 123.45)
  await insertBalancedLines(b, 456.78)
  const read = async () => withUserContext(first.userId, async client => (await client.query(
    `select journal_entry_id, count(*)::int as lines,
        sum(debit_amount)::float as debit, sum(credit_amount)::float as credit
       from public.journal_entry_lines
      where journal_entry_id = any($1::uuid[])
      group by journal_entry_id order by debit`, [[a, b]],
  )).rows)
  const one = { journal_entry_id: a, lines: 2, debit: 123.45, credit: 123.45 }
  const two = { journal_entry_id: b, lines: 2, debit: 456.78, credit: 456.78 }
  expect(await read()).toEqual([one])
  await insertCompanyMember({ userId: first.userId, companyId: second.companyId, role: 'viewer' })
  expect(await read()).toEqual([one, two])
  await getPool().query('delete from company_members where company_id=$1 and user_id=$2', [second.companyId, first.userId])
  expect(await read()).toEqual([one])
})
