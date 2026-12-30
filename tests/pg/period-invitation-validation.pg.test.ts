import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { getPool } from './setup'

it('R4 keeps the validated rules and company-scoped period exclusion', async () => {
  const { rows } = await getPool().query(`
    select conname, convalidated, pg_get_constraintdef(oid) as definition
    from pg_constraint where
      (conrelid = 'public.fiscal_periods'::regclass and conname in
        ('fiscal_period_start_first_of_month','fiscal_period_end_last_of_month','no_overlapping_fiscal_periods'))
      or (conrelid = 'public.company_invitations'::regclass and conname = 'company_invitations_role_check')
    order by conname`)
  expect(rows.map(row => row.conname)).toEqual([
    'company_invitations_role_check', 'fiscal_period_end_last_of_month', 'no_overlapping_fiscal_periods',
  ])
  expect(rows.every(row => row.convalidated)).toBe(true)
  expect(rows[2].definition).toContain('company_id WITH =')
})

it('R4 maintenance must leave period constraints untouched', () => {
  const sql = readFileSync('scripts/clear-user-data.sql', 'utf8')
  expect(sql).not.toMatch(/alter\s+table\s+public\.fiscal_periods\s+(drop|add)\s+constraint/i)
})
