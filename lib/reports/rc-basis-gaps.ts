import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { roundOre } from '@/lib/money'
import { resolvePeriodDates, VAT_MOVEMENT_FILTER } from './vat-declaration'
import type { VatPeriodType } from '@/types'

/**
 * Per-voucher detection of FK004: reverse-charge output VAT booked
 * (2614/2624/2634) without a matching basbelopp pair on 44xx/45xx.
 *
 * Used by the momsdeklaration UI to give the user a concrete list of
 * verifikationer to correct, rather than a generic "ruta 30-32 utan
 * ruta 20-24" warning that doesn't tell them what to fix.
 */

const RC_OUTPUT_ACCOUNTS = ['2614', '2624', '2634'] as const
type RcOutputAccount = typeof RC_OUTPUT_ACCOUNTS[number]

const BASIS_BY_TYPE = {
  eu_business: { service: ['4535', '4536', '4537'], goods: ['4515', '4516', '4517'] },
  non_eu_business: { service: ['4531', '4532', '4533'], goods: [] },
  swedish_business: { service: ['4425', '4426', '4427'], goods: ['4415', '4416', '4417'] },
} satisfies Record<string, Record<string, string[]>>

type Supplier = keyof typeof BASIS_BY_TYPE
type Supply = 'goods' | 'service'

export function basisAccountFor(output: RcOutputAccount, supplier: Supplier, supply: Supply): string | undefined {
  return BASIS_BY_TYPE[supplier][supply][RC_OUTPUT_ACCOUNTS.indexOf(output)]
}

const basisAccounts = (Object.keys(BASIS_BY_TYPE) as Supplier[]).flatMap(supplierType =>
  (['service', 'goods'] as const).flatMap(supplyType =>
    BASIS_BY_TYPE[supplierType][supplyType].map((account, index) => ({
      account, supplierType, supplyType, output: RC_OUTPUT_ACCOUNTS[index],
    })),
  ),
)

const RATE_BY_OUTPUT: Record<RcOutputAccount, number> = {
  '2614': 0.25,
  '2624': 0.12,
  '2634': 0.06,
}

export interface RcBasisGap {
  entryId: string
  voucherNumber: number
  voucherSeries: string
  entryDate: string
  description: string
  rcOutputAccount: RcOutputAccount
  rcOutputAmount: number
  expectedBasisAmount: number
  missingBasisAmount: number
  existingBasisAccount: string | null
  supplierType: Supplier
  supplyType: Supply
  manualReason: string | null
  suggestedBasisAccount: string
  rate: number
}

type RcLineRow = SiblingLineRow & { journal_entries: EntryFields | EntryFields[] }

interface EntryFields {
  id: string
  voucher_number: number
  voucher_series: string
  entry_date: string
  description: string
}

function pickEntry(row: RcLineRow): EntryFields | null {
  const j = row.journal_entries
  if (Array.isArray(j)) return j.length > 0 ? j[0] : null
  return j ?? null
}

interface SiblingLineRow {
  journal_entry_id: string
  account_number: string
  debit_amount: number
  credit_amount: number
}

type GapAmounts = Omit<RcBasisGap, 'entryId' | 'voucherNumber' | 'voucherSeries' | 'entryDate' | 'description'>

/** The same immutable lines drive both the preview and the storno. */
export function calculateRcGaps(lines: Omit<SiblingLineRow, 'journal_entry_id'>[]): GapAmounts[] {
  const net = new Map<string, number>()
  for (const line of lines) {
    const debit = Number(line.debit_amount) - Number(line.credit_amount)
    net.set(line.account_number, roundOre((net.get(line.account_number) ?? 0) + debit))
  }
  const outputs = RC_OUTPUT_ACCOUNTS.filter(a => net.get(a))
  const bases = basisAccounts.filter(b => net.get(b.account))
  const hasImport = ['2615', '2625', '2635', '4545', '4546', '4547'].some(a => net.get(a))
  return outputs.flatMap(rcOutputAccount => {
    const rcOutputAmount = -net.get(rcOutputAccount)!
    if (rcOutputAmount <= 0) return []
    const rate = RATE_BY_OUTPUT[rcOutputAccount]
    const expectedBasisAmount = roundOre(rcOutputAmount / rate)
    const matching = bases.filter(b => b.output === rcOutputAccount)
    const actual = roundOre(matching.reduce((sum, b) => sum + net.get(b.account)!, 0))
    const missingBasisAmount = roundOre(expectedBasisAmount - actual)
    // Do not infer a gap when the booked base already produces the exact VAT
    // after öre rounding (for example 6% of 1,000.16 = 60.01).
    if (missingBasisAmount <= 0 || roundOre(actual * rate) === rcOutputAmount) return []
    const existing = matching[0]
    const manualReason = outputs.length > 1
      ? 'Verifikationen har flera momssatser. Korrigera den manuellt.'
      : hasImport
        ? 'Verifikationen innehåller importmoms. Korrigera den manuellt.'
        : bases.length > matching.length || matching.length > 1 || actual < 0
          ? 'Underlagen kan inte fördelas säkert. Korrigera verifikationen manuellt.'
          : null
    return [{
      rcOutputAccount, rcOutputAmount, rate, expectedBasisAmount, missingBasisAmount, manualReason,
      existingBasisAccount: existing?.account ?? null,
      suggestedBasisAccount: existing?.account ?? basisAccountFor(rcOutputAccount, 'eu_business', 'service')!,
      supplierType: existing?.supplierType ?? 'eu_business',
      supplyType: existing?.supplyType ?? 'service',
    }]
  })
}

export async function findRcBasisGaps(
  supabase: SupabaseClient,
  companyId: string,
  periodType: VatPeriodType,
  year: number,
  period: number,
  fiscalPeriodId?: string,
): Promise<RcBasisGap[]> {
  const { start, end } = await resolvePeriodDates(supabase, companyId, periodType, year, period, fiscalPeriodId)

  const rcLines = (await fetchAllRows<unknown>(({ from, to }) =>
    supabase
      .from('journal_entry_lines')
      .select(`
        journal_entry_id,
        account_number,
        debit_amount,
        credit_amount,
        journal_entries!inner (
          id, voucher_number, voucher_series, entry_date, description, status, company_id
        )
      `)
      .in('account_number', RC_OUTPUT_ACCOUNTS as unknown as string[])
      .eq('journal_entries.company_id', companyId)
      .eq('journal_entries.status', 'posted')
      .or(VAT_MOVEMENT_FILTER, { referencedTable: 'journal_entries' })
      .is('journal_entries.reverses_id', null)
      .gte('journal_entries.entry_date', start)
      .lte('journal_entries.entry_date', end)
      .order('id', { ascending: true }).range(from, to),
  )) as RcLineRow[]

  if (rcLines.length === 0) return []

  const entries = new Map(rcLines.map(line => [line.journal_entry_id, pickEntry(line)]))
  const entryIds = [...entries.keys()]
  const gaps: RcBasisGap[] = []
  for (let i = 0; i < entryIds.length; i += 50) {
    const ids = entryIds.slice(i, i + 50)
    const siblings = await fetchAllRows<SiblingLineRow>(({ from, to }) =>
      supabase
        .from('journal_entry_lines')
        .select('journal_entry_id, account_number, debit_amount, credit_amount, journal_entries!inner(company_id)')
        .eq('journal_entries.company_id', companyId)
        .eq('journal_entries.status', 'posted')
        .in('journal_entry_id', ids)
        .order('id', { ascending: true }).range(from, to),
    )
    for (const id of ids) {
      const entry = entries.get(id)
      if (!entry) continue
      const amounts = calculateRcGaps(siblings.filter(line => line.journal_entry_id === id))
      for (const gap of amounts) {
        gaps.push({
          entryId: id,
          voucherNumber: entry.voucher_number,
          voucherSeries: entry.voucher_series,
          entryDate: entry.entry_date,
          description: entry.description,
          ...gap,
        })
      }
    }
  }

  gaps.sort((a, b) => {
    if (a.voucherSeries !== b.voucherSeries) {
      return a.voucherSeries.localeCompare(b.voucherSeries)
    }
    return a.voucherNumber - b.voucherNumber
  })

  return gaps
}
