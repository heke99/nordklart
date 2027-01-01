import { describe, expect, it, vi } from 'vitest'
import { decodeBuffer, detectEncoding, parseSIEFile, validateSIEFile } from '../sie-parser'
import { buildOpeningBalancePayload, executeSIEImport, generateImportPreview, validateIBBalance } from '../sie-import'
import { resolveSieFiscalYearAccess } from '../access'
vi.mock('server-only', () => ({}))

const header = '#FLAGGA 0\n#SIETYP 4\n#RAR 0 20250101 20251231\n'
const voucher = '#VER A 1 20250302 "Köp"\n{\n#TRANS 1910 {} 10\n#TRANS 1930 {} -10\n}\n'
const parse = (records: string) => parseSIEFile(header + records)

describe('SIE for year-end closing', () => {
  it('recognises valid UTF-8 punctuation even when PC8 is declared', () => {
    const text = '#FORMAT PC8\n#FNAMN "Åka – båtar € …"'
    const bytes = new TextEncoder().encode(text).buffer
    expect(decodeBuffer(bytes, detectEncoding(bytes))).toBe(text)
  })

  it('reads quoted PC8-style fields, decimal commas and CR-only line endings', () => {
    const parsed = parseSIEFile((header + '#KONTO "1930" "Bank"\n#IB "0" "1930" "10,20"\n#IB 0 1910 -10.20').replaceAll('\n', '\r'))
    expect(validateSIEFile(parsed).valid).toBe(true)
    expect(parsed.accounts.map(a => a.number)).toEqual(['1930', '1910'])
    expect(parsed.openingBalances[0]).toMatchObject({ account: '1930', yearIndex: 0, amount: 10.2 })
  })

  it.each([
    '#IB 0 1930 123kr', '#UB 0 1930 1,000.00', '#RES 0 3010 NaN', '#IB 0 1930 1.005',
    '#RES 0 3010 1e4', '#UB 0 1930 ""', '#IB 0 1930', '#IB 0x 1930 1',
    '#VER A 2 20250505\n{\n#TRANS 1910 {} 10oops\n#TRANS 1930 {} -10\n}',
    '#VER A 2 20250505\n{\n#TRANS 1910 {}\n}',
    '#VER A 2 20250505\n{\n#TRANS 1910 {} 15',
    '#VER A 2 20250505\n{\n' + voucher,
    '#VER A 2 2025051x\n{\n}',
    '#RAR 0 20240101 20241231',
    '#ORGNR 556677-8899\n#ORGNR 556677-1122',
    '#VALUTA EUR',
    '#VALUTA EUR\n#VALUTA SEK',
  ])('blocks partial or ambiguous imports even after a valid voucher: %s', invalid => {
    expect(validateSIEFile(parse(voucher + invalid)).valid).toBe(false)
  })

  it.each(['#RAR -1 20240101 20241231', '#RAR 0 20240101 20250701', '#RAR 0 20251231 20250101'])('rejects unusable periods %s', period => {
    expect(validateSIEFile(parseSIEFile('#SIETYP 4\n' + period)).valid).toBe(false)
  })

  it('exposes a one-öre imbalance in preview and blocks an unsupported posting', () => {
    const parsed = parse('#IB 0 1930 100.01\n#IB 0 2440 -100')
    const map = new Map([['1930', '1930'], ['2440', '2440']])
    expect(validateSIEFile(parsed).warnings.join(' ')).toContain('0.01')
    expect(generateImportPreview(parsed, []).trialBalance.isBalanced).toBe(false)
    const { roundingAdjustment } = validateIBBalance(parsed, map)
    expect(roundingAdjustment).toBe(0.01)
    expect(() => buildOpeningBalancePayload(parsed, map)).toThrow('0.01 kr')
  })

  it.each(['2019', '2099'])('preserves the source equity account %s and rejects an unbalanced mapping', account => {
    const parsed = parse('#IB 0 1930 100\n#IB 0 ' + account + ' -100')
    const map = new Map([['1930', '1930'], [account, account]])
    expect(buildOpeningBalancePayload(parsed, map)?.lines.at(-1)).toMatchObject({ account_number: account, credit_amount: 100 })
    map.delete(account)
    expect(() => buildOpeningBalancePayload(parsed, map)).toThrow('100.00 kr')
  })

  it.each(['#IB 0 1930 100', '#UB -1 1930 -100'])('stops %s before the first database call', async source => {
    const from = vi.fn()
    const result = await executeSIEImport({ from } as never, 'company', 'actor', parse(source), [{
      sourceAccount: '1930', targetAccount: '1930', sourceName: 'Bank', targetName: 'Bank',
      matchType: 'exact', confidence: 1, isOverride: false,
    }], {
      filename: 'bokslut.se', fileContent: header + source, importOpeningBalances: true,
      importTransactions: false, createFiscalPeriod: true,
    })
    expect(result.success).toBe(false)
    expect(result.errors.join(' ')).toContain('Ingen automatisk motbokning')
    expect(from).not.toHaveBeenCalled()
  })

  it('limits a single purchase to the matching company and exact start and end dates', async () => {
    const access = { allowed: true, companyExists: true, canWrite: true, allowedPeriodIds: ['p1'], mode: 'one_off' as const }
    const filters = new Map<string, string>()
    const query = {
      from: () => query, select: () => query,
      eq: (field: string, value: string) => { filters.set(field, value); return query },
      maybeSingle: async () => ({
        data: filters.get('company_id') === 'c1' && filters.get('period_start') === '2025-01-01' && filters.get('period_end') === '2025-12-31'
          ? { id: 'p1' } : { id: 'p2' }, error: null,
      }),
    }
    const check = (company: string, start: string, end: string) =>
      resolveSieFiscalYearAccess(query as never, access, company, start, end)
    expect((await check('c1', '2025-01-01', '2025-12-31')).allowed).toBe(true)
    expect((await check('c2', '2025-01-01', '2025-12-31')).allowed).toBe(false)
    expect((await check('c1', '2025-01-02', '2025-12-31')).allowed).toBe(false)
    expect((await check('c1', '2025-01-01', '2025-12-30')).allowed).toBe(false)
  })
})
