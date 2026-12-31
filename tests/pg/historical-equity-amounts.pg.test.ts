import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { insertDraftJournalEntry, insertEvidenceDocument, seedCompany } from './fixtures'
import { getPool, withServiceRole } from './setup'

it('reconciles historical equity using the API decimal strings and rejects one öre of drift', async () => {
  const company = await seedCompany()
  const { companyId, fiscalPeriodId, userId } = company
  const documentId = await insertEvidenceDocument({ ...company, fileName: 'eget-kapital.pdf' })
  const entryId = await insertDraftJournalEntry(company)
  const pool = getPool()
  await pool.query(
    `INSERT INTO public.journal_entry_lines (journal_entry_id, account_number, debit_amount, credit_amount)
     VALUES ($1, '2081', 0, 25000), ($1, '2093', 0, 100.55), ($1, '2091', 1000.20, 0),
            ($1, '2099', 100.05, 0), ($1, '1930', 24000.30, 0)`,
    [entryId],
  )
  await pool.query('SELECT public.commit_journal_entry($1, $2)', [companyId, entryId])

  // Exercise the JSON-to-numeric conversion of the RPC argument as well as
  // the four strings that the function reads directly from p_details.
  const record = (verified: string, result: string) => withServiceRole(async client => {
    const payload = {
      p_verified_balance: verified,
      p_details: {
        opening_equity: '25000', increases: '100.55', decreases: '1000.20', current_year_result: result,
      },
    }
    const { rows } = await client.query(
      `SELECT public.record_historical_balance_reconciliation(
         'equity', $1, $2, $3, args.p_verified_balance, $4, 'Avstämning',
         'Verifierat mot underlag', $5, args.p_details
       ) AS receipt
       FROM jsonb_to_record($6::jsonb) AS args(p_verified_balance numeric, p_details jsonb)`,
      [companyId, fiscalPeriodId, userId, documentId, randomUUID(), JSON.stringify(payload)],
    )
    return rows[0].receipt
  })

  await expect(record('24000.30', '-100.04')).rejects.toThrow('HISTORICAL_EQUITY_ROLLFORWARD_DIFFERENCE')
  await expect(record('24000.31', '-100.04')).rejects.toThrow('HISTORICAL_BALANCE_RECONCILIATION_DIFFERENCE')
  const receipt = await record('24000.30', '-100.05')
  expect(receipt).toMatchObject({ ledger_balance: 24000.30, difference: 0 })
  const { rows } = await pool.query(
    `SELECT r.id, r.opening_equity, r.increases, r.decreases, r.current_year_result,
            r.closing_equity, r.ledger_equity, r.difference, d.document_id
       FROM public.historical_equity_reconciliations r
       JOIN public.historical_equity_reconciliation_documents d
         ON d.reconciliation_id = r.id AND d.company_id = r.company_id
      WHERE r.company_id = $1 AND r.fiscal_period_id = $2`,
    [companyId, fiscalPeriodId],
  )
  expect(rows).toEqual([{
    id: receipt.id, opening_equity: '25000.00', increases: '100.55', decreases: '1000.20',
    current_year_result: '-100.05', closing_equity: '24000.30', ledger_equity: '24000.30',
    difference: '0.00', document_id: documentId,
  }])
})
