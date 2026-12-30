import { describe, expect, it } from 'vitest'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { buildMomsuppgift, checkVatDeclarationLockBlockers, vatStatusPeriod, VatPeriodConflict } from '../lib/declaration-prep'

const settings = { org_number: '5566778899', entity_type: 'aktiebolag' }
const yearly = { periodType: 'yearly', year: 2026, period: 1, fiscalPeriodId: 'fp1' } as const
const previous = { redovisare: '165566778899', saved: null }
const monthly = { periodType: 'monthly', year: 2026, period: 2 } as const
const lines = [{ account_number: '2611', debit_amount: 0, credit_amount: 125 }]
function client(...rows: unknown[]) {
  const mock = createQueuedMockSupabase()
  mock.enqueueMany(rows.map(data => ({ data })))
  return mock.supabase as unknown as Parameters<typeof buildMomsuppgift>[0]
}

describe('Momsutkast, årsperiod och avstämning', () => {
  it.each([
    ['2025-07-01', '2026-06-30', '202606'],
    ['2025-07-03', '2026-12-31', '202612'],
    ['2026-01-01', '2026-03-31', '202603'],
  ])('använder %s till %s även vid låsning', async (period_start, period_end, redovisningsperiod) => {
    const dates = { period_start, period_end }
    const result = await buildMomsuppgift(client(settings, dates, lines, []), 'company', yearly)
    expect(result.redovisningsperiod).toBe(redovisningsperiod)
    expect(result.momsuppgift.summaMoms).toBe(125)
    await expect(vatStatusPeriod(client(dates), 'company', yearly)).resolves.toBe(redovisningsperiod)
    const empty = await buildMomsuppgift(client(settings, dates, [], []), 'company', yearly)
    await expect(checkVatDeclarationLockBlockers(client(dates, [], [], settings), 'company', {
      ...yearly, redovisningsperiod, redovisare: empty.redovisare, saved: JSON.stringify({ ...empty, status: 'draft_saved', kontrollresultat: { status: 'OK' } }),
    })).resolves.toEqual([])
  })
  it.each([undefined, {}, {status:'ERROR'}, {status:'OK',resultat:[{kod:'49',status:'ERROR',beskrivning:'Fel'}]}])(
    'stoppar låsning vid saknat eller underkänt kontrollresultat %j', async kontrollresultat => {
      const prep = await buildMomsuppgift(client(settings, [], []), 'company', monthly)
      await expect(checkVatDeclarationLockBlockers(client([], [], settings), 'company', {
        ...monthly, redovisningsperiod: prep.redovisningsperiod, redovisare: prep.redovisare,
        saved: JSON.stringify({ ...prep, status: 'draft_saved', kontrollresultat }),
      })).rejects.toThrow('kontrollresultat')
    })
  it('kräver aktuellt underlag och skiljer månad från kvartal med samma slutmånad', async () => {
    const march = { ...monthly, period: 3 }
    const result = await buildMomsuppgift(client(settings, [], []), 'company', march)
    const draft = { ...previous, redovisningsperiod: '202603', saved: JSON.stringify({ ...result, status: 'draft_saved', kontrollresultat: { status: 'OK' } }) }
    await expect(checkVatDeclarationLockBlockers(client(lines, []), 'company', { ...draft, ...march }))
      .rejects.toThrow('aktuellt utkast')
    await expect(checkVatDeclarationLockBlockers(client([], []), 'company', {
      ...draft, year: 2026, periodType: 'quarterly', period: 1,
    })).rejects.toThrow('aktuellt utkast')
    await expect(checkVatDeclarationLockBlockers(client([], []), 'company', { ...draft, ...march, saved: null }))
      .rejects.toThrow('aktuellt utkast')
    await expect(checkVatDeclarationLockBlockers(client([], [], { ...settings, org_number: '5566998899' }), 'company', { ...draft, ...march }))
      .rejects.toThrow('aktuellt utkast')
  })
  it('stoppar saknat år, annat slutår och felaktig månad', async () => {
    await expect(buildMomsuppgift(client(settings), 'company', { ...yearly, fiscalPeriodId: undefined }))
      .rejects.toThrow(VatPeriodConflict)
    await expect(buildMomsuppgift(client(settings, { period_start: '2024-07-01', period_end: '2025-06-30' }, [], []),
      'company', yearly)).rejects.toThrow('avslutas')
    await expect(buildMomsuppgift(client(settings), 'company', { ...monthly, period: 13 }))
      .rejects.toThrow(VatPeriodConflict)
    await expect(checkVatDeclarationLockBlockers(client([], []), 'company', {
      ...previous, ...monthly, redovisningsperiod: '202601',
    })).rejects.toThrow('skiljer sig')
  })
  it.each(['3107', '3109'])('stoppar osäker klassning för %s före mappning och låsning', async account_number => {
    const eu = [{ account_number, debit_amount: 0, credit_amount: 100 }]
    await expect(buildMomsuppgift(client(settings, eu, []), 'company', monthly)).rejects.toThrow(account_number)
    await expect(checkVatDeclarationLockBlockers(client(eu, []), 'company', {
      ...previous, ...monthly, redovisningsperiod: '202602',
    })).rejects.toThrow('ruta 38')
  })
})
