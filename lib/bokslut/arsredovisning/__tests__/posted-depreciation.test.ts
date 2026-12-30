import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { buildAnlaggningstillgangarNote } from '../anlaggningstillgangar-note'
import { loadPostedDepreciation } from '@/lib/bokslut/assets/posted-depreciation'

const asset = {
  id: 'a', bas_accumulated_account: '1259', bas_asset_account: '1250', category: 'computer',
  acquisition_date: '2024-01-01', acquisition_cost: 60_000, salvage_value: 0, useful_life_months: 60, disposed_at: null,
}
const original = { id: 'v1', status: 'reversed', reversed_by_id: 'v2', entry_date: '2025-12-31' }
const reversal = {
  id: 'v2', reverses_id: 'v1', correction_of_id: null, entry_date: '2026-01-02', status: 'posted', reversed_by_id: null,
}
const correction = {
  id: 'v3', reverses_id: null, correction_of_id: 'v1', entry_date: '2025-12-31', status: 'posted', reversed_by_id: null,
  lines: [
    { account_number: '7835', debit_amount: 9000, credit_amount: 0 },
    { account_number: '1259', debit_amount: 0, credit_amount: '8700.10' },
    { account_number: '1259', debit_amount: 0, credit_amount: '299.90' },
  ],
}

async function note(year: number, batches: unknown[][], entry = original) {
  const periodStart = `${year}-01-01`
  const periodEnd = `${year}-12-31`
  const db = createClient('http://127.0.0.1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async input => {
        const { pathname, searchParams } = new URL(String(input))
        expect(searchParams.get('company_id')).toBe('eq.co1')
        expect(searchParams.get('order')).toBe('id.asc')
        if (pathname.endsWith('/depreciation_schedules')) {
          expect(searchParams.get('entry.status')).toBe('in.(posted,reversed)')
          expect(searchParams.get('entry.or')).toBe(`(entry_date.lte.${periodEnd},status.eq.reversed)`)
          return Response.json([{ asset_id: 'a', planned_depreciation: 12_000, entry }])
        }
        expect(pathname).toMatch(/\/journal_entries$/)
        expect(searchParams.get('status')).toBe('in.(posted,reversed)')
        expect(searchParams.get('or')).toMatch(/^\(reverses_id\.in\.\(v\d\),correction_of_id\.in\.\(v\d\)\)$/)
        return Response.json(batches.shift() ?? [])
      },
    },
  })
  const posted = await loadPostedDepreciation(db, 'co1', [asset], periodStart, periodEnd)
  expect(batches).toHaveLength(0)
  return buildAnlaggningstillgangarNote({
    noteNumber: 3, periodStart, periodEnd, assets: [{ ...asset, postedDepreciation: posted.get('a') ?? { opening: 0, current: 0 } }],
  })!.asset_rollforward![0]
}

describe('Å4 – avskrivningar efter vändning och rättelse', () => {
  it('behåller originalåret och vänder först när motverifikatet bokförs', async () => {
    expect(await note(2025, [[reversal]])).toMatchObject({ aretsAvskrivning: 12_000, ubRedovisat: 48_000 })
    expect(await note(2026, [[reversal]])).toMatchObject({
      ibAck: 12_000, aretsAvskrivning: -12_000, ubAck: 0, ubRedovisat: 60_000,
    })
  })

  it('räknar ersättningsverifikatets nettokredit på tillgångens konto en gång', async () => {
    const storno = { ...reversal, entry_date: original.entry_date }
    expect(await note(2025, [[storno]])).toMatchObject({ aretsAvskrivning: 0, ubRedovisat: 60_000 })
    expect(await note(2025, [[storno, correction]])).toMatchObject({ aretsAvskrivning: 9000, ubRedovisat: 51_000 })
  })

  it('följer en rättelse till året före originalet', async () => {
    const later = { ...original, entry_date: reversal.entry_date }
    expect(await note(2025, [[reversal, correction]], later)).toMatchObject({ aretsAvskrivning: 9000, ubRedovisat: 51_000 })
    expect(await note(2026, [[reversal, correction]], later)).toMatchObject({ ibAck: 9000, aretsAvskrivning: 0, ubRedovisat: 51_000 })
  })

  it('följer även en vändning av rättelsen', async () => {
    expect(await note(2026, [
      [{ ...reversal, entry_date: original.entry_date }, { ...correction, status: 'reversed', reversed_by_id: 'v4' }],
      [{ ...reversal, id: 'v4', reverses_id: 'v3' }],
    ])).toMatchObject({ ibAck: 9000, aretsAvskrivning: -9000, ubRedovisat: 60_000 })
  })

  it('avbryter vid saknad eller felkopplad vändning', async () => {
    await expect(note(2025, [[]])).rejects.toThrow('entydig vändning')
    await expect(note(2025, [[{ ...reversal, id: 'v9' }]])).rejects.toThrow('entydig vändning')
  })
})
