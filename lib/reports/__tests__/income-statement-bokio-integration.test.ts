import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('../trial-balance', () => ({
  generateTrialBalance: vi.fn(),
}))

import { generateIncomeStatement } from '../income-statement'
import { generateTrialBalance } from '../trial-balance'
import {
  detectEncoding,
  decodeBuffer,
  parseSIEFile,
} from '@/lib/import/sie-parser'
import { getBASReference } from '@/lib/bookkeeping/bas-reference'
import type { ParsedSIEFile } from '@/lib/import/types'
import type { TrialBalanceRow } from '@/types'

const mockTrialBalance = vi.mocked(generateTrialBalance)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const supabase = {} as any

beforeEach(() => {
  vi.clearAllMocks()
})

// Synthetic, balanced SIE fixtures with independent amounts in kronor and öre.
function loadSIE(year: 2024 | 2025): ParsedSIEFile {
  const close = year === 2025
  const buffer = Buffer.from(`#FLAGGA 0
#FORMAT PC8
#SIETYP 4
#FNAMN "Exempel"
#RAR 0 ${year}0101 ${year}1231
#KONTO 1930 "Bank"
#KONTO 3001 "Sales"
#KONTO 5010 "Rent"
#KONTO 8999 "Result"
#KONTO 2019 "Equity"
#VER A 1 ${year}0301 "Sales"
{
#TRANS 1930 {} ${close ? '370314.68' : '620702.71'}
#TRANS 3001 {} -${close ? '370314.68' : '620702.71'}
}
#VER A 2 ${year}0401 "Rent"
{
#TRANS 5010 {} ${close ? '149408.41' : '80000.00'}
#TRANS 1930 {} -${close ? '149408.41' : '80000.00'}
}
${close ? `#VER A 3 20251231 "Closing"
{
#TRANS 8999 {} 220906.27
#TRANS 2019 {} -220906.27
}` : ''}
`, 'ascii')
  // Only decode the bytes of this fixture.
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ) as ArrayBuffer
  const encoding = detectEncoding(arrayBuffer)
  const content = decodeBuffer(arrayBuffer, encoding)
  return parseSIEFile(content)
}

/**
 * Build trial balance rows for a given fiscal-year SIE file, simulating what
 * the database would contain after a clean SIE import:
 *   - Opening balance entry (from #IB 0)
 *   - Period activity (from all #VER lines)
 *
 * Maps source accounts to themselves (Bokio uses BAS-compliant numbers, so
 * no translation is needed). Uses BAS reference for account_class; falls back
 * to the first digit of the account number.
 */
function buildTrialBalanceFromSIE(parsed: ParsedSIEFile): TrialBalanceRow[] {
  const opening = new Map<string, { debit: number; credit: number }>()
  const period = new Map<string, { debit: number; credit: number }>()

  // Opening balances — only class 1-2 (Swedish SIE #IB convention)
  for (const ib of parsed.openingBalances.filter((b) => b.yearIndex === 0)) {
    const bucket = opening.get(ib.account) || { debit: 0, credit: 0 }
    if (ib.amount > 0) bucket.debit += ib.amount
    else bucket.credit += Math.abs(ib.amount)
    opening.set(ib.account, bucket)
  }

  // Period activity — every #VER line
  for (const voucher of parsed.vouchers) {
    for (const line of voucher.lines) {
      const bucket = period.get(line.account) || { debit: 0, credit: 0 }
      if (line.amount > 0) bucket.debit += line.amount
      else bucket.credit += Math.abs(line.amount)
      period.set(line.account, bucket)
    }
  }

  const allAccounts = new Set([...opening.keys(), ...period.keys()])
  const rows: TrialBalanceRow[] = []

  for (const account of allAccounts) {
    const op = opening.get(account) || { debit: 0, credit: 0 }
    const pe = period.get(account) || { debit: 0, credit: 0 }
    const basRef = getBASReference(account)
    const accountClass = basRef?.account_class ?? parseInt(account[0], 10)
    const accountName = parsed.accounts.find((a) => a.number === account)?.name ??
      basRef?.account_name ?? `Konto ${account}`

    rows.push({
      account_number: account,
      account_name: accountName,
      account_class: accountClass,
      opening_debit: Math.round(op.debit * 100) / 100,
      opening_credit: Math.round(op.credit * 100) / 100,
      period_debit: Math.round(pe.debit * 100) / 100,
      period_credit: Math.round(pe.credit * 100) / 100,
      closing_debit: Math.round((op.debit + pe.debit) * 100) / 100,
      closing_credit: Math.round((op.credit + pe.credit) * 100) / 100,
    })
  }

  return rows.sort((a, b) => a.account_number.localeCompare(b.account_number))
}

describe('income statement — synthetic SIE regression', () => {
  it('excludes the 8999 closing voucher from financial items', async () => {
    const parsed = loadSIE(2025)
    expect(parsed.vouchers).toHaveLength(3)
    const rows = buildTrialBalanceFromSIE(parsed)

    mockTrialBalance.mockResolvedValue({
      rows,
      totalDebit: rows.reduce((s, r) => s + r.closing_debit, 0),
      totalCredit: rows.reduce((s, r) => s + r.closing_credit, 0),
      isBalanced: true,
    })

    const report = await generateIncomeStatement(supabase, 'company-1', 'period-2025')

    expect(report.net_result).toBeCloseTo(220_906.27, 2)
    expect(report.total_revenue).toBeCloseTo(370_314.68, 2)
    expect(report.total_expenses).toBeCloseTo(149_408.41, 2)

    // Sanity: revenue and expenses are in the expected ballpark (~370k / ~149k)
    expect(report.total_revenue).toBeGreaterThan(365_000)
    expect(report.total_revenue).toBeLessThan(375_000)
    expect(report.total_expenses).toBeGreaterThan(145_000)
    expect(report.total_expenses).toBeLessThan(155_000)

    // 8999 must not contribute to the financial section total.
    // Other class 8 accounts (interest) may still appear with small amounts.
    const flat = report.financial_sections.flatMap((s) => s.rows)
    expect(flat.find((r) => r.account_number === '8999')).toBeUndefined()
  })

  it('preserves the unclosed result in the preceding year', async () => {
    const parsed = loadSIE(2024)
    expect(parsed.vouchers).toHaveLength(2)
    const rows = buildTrialBalanceFromSIE(parsed)

    mockTrialBalance.mockResolvedValue({
      rows,
      totalDebit: rows.reduce((s, r) => s + r.closing_debit, 0),
      totalCredit: rows.reduce((s, r) => s + r.closing_credit, 0),
      isBalanced: true,
    })

    const report = await generateIncomeStatement(supabase, 'company-1', 'period-2024')

    // 620 702.71 less 80 000.00.
    expect(report.net_result).toBeCloseTo(540_702.71, 2)
  })
})
