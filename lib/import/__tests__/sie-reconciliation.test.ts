import { describe, expect, it, vi } from 'vitest'
import { BAS_REFERENCE } from '@/lib/bookkeeping/bas-reference'
import { suggestMappings } from '../account-mapper'
import { executeSIEImport, generateImportPreview } from '../sie-import'
import { getEffectiveOpeningBalances, parseSIEFile, validateSIEFile } from '../sie-parser'
import { prepareStagedVouchers } from '../sie-staging'

const header = `#FLAGGA 0
#SIETYP 4
#FNAMN "Test AB"
#RAR 0 20260101 20261231
`
const opening = '#IB 0 1930 25000\n#IB 0 2081 -25000\n'
const prior = '#RAR -1 20250101 20251231\n#UB -1 1930 25000\n#UB -1 2081 -25000\n'
const balances = '#UB 0 1930 33000\n#UB 0 2081 -25000\n#RES 0 3001 -10000\n#RES 0 4000 2000\n'
const sales = '#VER A 1 20260108 "Försäljning"\n{\n#TRANS 1930 {} 10000\n#TRANS 3001 {} -10000\n}\n'
const costs = '#VER A 2 20261215 "Köp"\n{\n#TRANS 4000 {} 2000\n#TRANS 1930 {} -2000\n}\n'
const activity = sales + costs
const annual = header + opening + balances + activity
const stage = (source: string) => {
  const parsed = parseSIEFile(source)
  return prepareStagedVouchers(parsed, new Map(parsed.accounts.map(a => [a.number, a.number])), 'A', {
    approveOreRounding: false, approveSkippedVouchers: false,
  })
}

describe('SIE source reconciliation', () => {
  it('S2 shows exactly what an annual balance file can supply, including a dormant year', () => {
    for (const ending of [balances, opening.replaceAll('#IB', '#UB')]) {
      const file = parseSIEFile(header.replace('SIETYP 4', 'SIETYP 1') + opening + ending)
      expect(validateSIEFile(file).warnings.join()).toContain('SIE1 är saldounderlag')
      expect(generateImportPreview(file, [])).toMatchObject({
        balanceOnly: true, voucherCount: 0,
        openingRows: [{ account: '1930', amount: 25000 }, { account: '2081', amount: -25000 }],
      })
    }
  })

  it('S3 compares each account even when the annual net is identical', () => {
    const file = parseSIEFile(annual.replace('3001 -10000', '3001 -90000').replace('4000 2000', '4000 82000'))
    expect(validateSIEFile(file).errors).toEqual([
      expect.stringMatching(/3001.*-90000.00.*-10000.00/),
      expect.stringMatching(/4000.*82000.00.*2000.00/),
    ])
    expect(validateSIEFile(parseSIEFile(annual)).valid).toBe(true)
  })

  it.each(['IB', 'Ib', 'Ing. balans', 'Ingående balans', 'Öppningsbalans', 'Opening balance', 'Opening  balance'])(
    'S5 uses one verified opening for "%s"', text => {
      const voucher = `#VER I 1 20260101 "${text}"\n{\n#TRANS 1930 {} 25000\n#TRANS 2081 {} -25000\n}\n`
      const source = header + prior + balances + voucher + activity
      for (const input of [source, source + opening]) {
        const parsed = parseSIEFile(input)
        expect(validateSIEFile(parsed).errors).toEqual([])
        expect(getEffectiveOpeningBalances(parsed).balances).toEqual([])
        expect(generateImportPreview(parsed, []).openingBalanceTotal).toBe(25000)
        const prepared = stage(input)
        expect(prepared.staged[0].source_type).toBe('opening_balance')
        expect(prepared.movementsByAccount.get('1930')).toBe(33000)
      }
      const wrong = voucher.replaceAll('25000', '24000')
      expect(validateSIEFile(parseSIEFile(header + prior + wrong)).errors.join()).toContain('Oklar ingående balans')
    },
  )

  it('S5 retains a separate transaction and distinguishes a reversed opening on re-export', () => {
    const event = '#VER I 1 20260101 "Insättning aktiekapital"\n{\n#TRANS 1930 {} 25000\n#TRANS 2081 {} -25000\n}\n'
    expect(stage(header + prior + event).staged[0].source_type).toBe('import')
    const reversal = event.replace('I 1', 'I 2').replace('1930 {} 25000', '1930 {} -25000').replace('2081 {} -25000', '2081 {} 25000')
    const source = annual + (event + reversal).replaceAll('Insättning aktiekapital', 'Ingående balans')
    expect(validateSIEFile(parseSIEFile(source)).valid).toBe(true)
    expect(stage(source).staged.every(v => v.source_type === 'import')).toBe(true)
  })

  it('S6 rejects omitted offsetting accounts and a noncontiguous previous year', () => {
    const missing = validateSIEFile(parseSIEFile(annual + prior + '#UB -1 1680 30000\n#UB -1 2990 -30000'))
    expect(missing.errors.join()).toMatch(/1680.*30000.*2990.*30000/)
    expect(validateSIEFile(parseSIEFile(annual + prior.replaceAll('2025', '2023'))).errors.join()).toContain('#RAR -1')
  })

  it('S6 requires the opening to agree after a documented account reclassification', () => {
    const file = parseSIEFile(annual + prior.replace('1930', '1940'))
    expect(generateImportPreview(file, []).requiresMapping).toBe(true)
    expect(validateSIEFile(file, new Map()).valid).toBe(false)
    expect(validateSIEFile(file, new Map([['1940', '1930']])).valid).toBe(true)
  })

  it('S7 detects both different and identical vouchers sharing one key, including fallback series', () => {
    const duplicate = costs.replace('2 20261215', '1 20260108')
    expect(validateSIEFile(parseSIEFile(header + sales + duplicate)).errors.join()).toContain('olika innehåll')
    expect(validateSIEFile(parseSIEFile(header + sales + sales)).errors.join()).toContain('upprepas')
    expect(stage(header + sales + duplicate.replace('VER A', 'VER ""')).blockingErrors.join()).toContain('olika innehåll')
    expect(stage(header + sales + duplicate.replace('VER A', 'VER B')).staged).toHaveLength(2)
    expect(stage(header + sales + duplicate.replace('20260108', '20260109')).blockingErrors).toEqual([])
  })

  it('S8 validates each #IB by explicit type, then BAS, then mapped account before writing', () => {
    const source = header + '#IB 0 3001 -20000\n#IB 0 1930 20000\n'
    for (const type of ['', '#KTYP 3001 I']) {
      const validation = validateSIEFile(parseSIEFile(source + type))
      expect(validation.errors.join()).toMatch(/Rad 5.*3001.*-20000.00/)
    }
    expect(validateSIEFile(parseSIEFile(header + opening), new Map([['1930', '4000']])).valid).toBe(false)
  })

  it('S9 requires a compatible manual target despite a same-number match and saved mapping', async () => {
    const file = parseSIEFile(annual.replace('#RES 0 4000', '#UB 0 4000') + '#KTYP 4000 T\n#KONTO 4000 "Fordran"')
    const mappings = suggestMappings(file.accounts, BAS_REFERENCE, [{
      id: 'm', user_id: 'u', source_account: '4000', source_name: 'Varor',
      target_account: '4000', confidence: 1, match_type: 'exact', created_at: '', updated_at: '',
    }])
    const conflict = mappings.find(m => m.sourceAccount === '4000')!
    expect(conflict).toMatchObject({ targetAccount: '', requiredType: 'T', confidence: 0 })
    conflict.targetAccount = '4000'
    conflict.isOverride = true
    const db = { from: vi.fn() }
    const result = await executeSIEImport(db as never, 'company', 'user', file, mappings, {
      filename: 't.se', fileContent: '', createFiscalPeriod: true, importOpeningBalances: true, importTransactions: true,
    })
    expect(result.errors.join()).toContain('#KTYP T')
    expect(db.from).not.toHaveBeenCalled()
    expect(validateSIEFile(file, new Map([['4000', '1680']])).valid).toBe(true)
    expect(suggestMappings([{ number: '4000', name: 'Varor', accountType: 'K' }], BAS_REFERENCE)[0].targetAccount).toBe('4000')
  })

  it.each(['2010', '2099'])('S10 preserves a full result transfer against %s', equity => {
    const close = `#VER B 1 20261231 "Årsbokslut"\n{\n#TRANS 3001 {} 10000\n#TRANS 4000 {} -2000\n#TRANS ${equity} {} -8000\n}\n`
    const source = header + opening + activity + close
    expect(stage(source).staged.at(-1)?.source_type).toBe('year_end_closing')
    expect(validateSIEFile(parseSIEFile(source)).warnings.join()).toMatch(/8000.00.*0.00/)
    expect(stage(source.replace('20261231 "Årsbokslut"', '20261230 "Årsbokslut"')).staged.at(-1)?.source_type).toBe('import')
    expect(stage(source.replace('4000 {} -2000', '4000 {} -3000').replace('-8000', '-7000')).staged.at(-1)?.source_type).toBe('import')
  })

  it('S11 catches a missing voucher, accepts the corrected file and identifies a partial transfer', () => {
    const missing = annual.replace('4000 2000', '4000 7000') + '#UB 0 2990 -5000\n'
    expect(validateSIEFile(parseSIEFile(missing)).errors.join()).toMatch(/2990.*-5000.*4000.*7000/)
    const corrected = missing + '#VER A 3 20261231 "Skuld"\n{\n#TRANS 4000 {} 5000\n#TRANS 2990 {} -5000\n}\n'
    expect(validateSIEFile(parseSIEFile(corrected)).valid).toBe(true)
    expect(validateSIEFile(parseSIEFile(header + sales)).warnings.join()).toContain('delfil')
    const transfer = header.replace('SIETYP 4', 'SIETYP 4i') + sales
    expect(validateSIEFile(parseSIEFile(transfer))).toMatchObject({ valid: true, warnings: [expect.stringContaining('delfil')] })
    expect(validateSIEFile(parseSIEFile(transfer + balances)).errors.join()).toContain('SIE4i')
  })

  it('S12 only flags previously imported files, and EUBAS97 is BAS', () => {
    const source = annual + '#KPTYP EUBAS97\n'
    expect(validateSIEFile(parseSIEFile(source)).warnings).toEqual([])
    expect(validateSIEFile(parseSIEFile(source.replace('FLAGGA 0', 'FLAGGA 1'))).warnings).toEqual([
      expect.stringContaining('#FLAGGA 1'),
    ])
  })
})
