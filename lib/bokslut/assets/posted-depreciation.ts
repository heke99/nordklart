import type { SupabaseClient } from '@supabase/supabase-js'
import type { Asset } from '@/types'
import { roundOre, sumOre } from '@/lib/money'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { AssetInputError } from './amounts'

type Voucher = {
  id: string
  entry_date: string
  status: string
  reversed_by_id: string | null
}

type Adjustment = Voucher & {
  reverses_id: string | null
  correction_of_id: string | null
  lines: { account_number: string; credit_amount: number | string; debit_amount: number | string }[]
}

type Movement = { opening: number; current: number; currentEntryId?: string }
type Posting = { assetId: string; voucher: Voucher; amount: number }

/**
 * A schedule stays linked to the original voucher after a storno. Each
 * voucher affects the note on its own journal date, just as in the ledger.
 * Even a later original may have been corrected into an earlier year.
 */
export async function loadPostedDepreciation(
  supabase: SupabaseClient,
  companyId: string,
  assets: Pick<Asset, 'id' | 'bas_accumulated_account'>[],
  periodStart: string,
  periodEnd: string,
  purpose: 'period' | 'disposal' = 'period',
) {
  const totals = new Map<string, Movement>()
  if (!assets.length) return totals
  const accounts = new Map(assets.map(asset => [asset.id, asset.bas_accumulated_account]))
  const schedules = await fetchAllRows<{
    asset_id: string
    planned_depreciation: number | string
    entry: Voucher | Voucher[]
  }>(({ from, to }) => {
    const query = supabase
      .from('depreciation_schedules')
      .select('asset_id, planned_depreciation, entry:journal_entries!inner(id, company_id, status, entry_date, reversed_by_id)')
      .eq('company_id', companyId)
      .eq('entry.company_id', companyId)
      .in('entry.status', ['posted', 'reversed'])
    // A disposal must also detect later postings that would survive the sale.
    if (purpose === 'period') query.or(`entry_date.lte.${periodEnd},status.eq.reversed`, { referencedTable: 'entry' })
    if (assets.length === 1) query.eq('asset_id', assets[0].id)
    return query.order('id').range(from, to)
  })

  let latestDate = ''
  const seen = new Set<string>()
  const pending: Posting[] = []
  function book(posting: Posting) {
    const { assetId, voucher, amount } = posting
    if (!voucher?.id || !voucher.entry_date || seen.has(voucher.id)) {
      throw new Error('Avskrivningen saknar en entydig verifikationskedja.')
    }
    seen.add(voucher.id)
    if (voucher.entry_date > latestDate) latestDate = voucher.entry_date
    if (!Number.isFinite(amount)) throw new Error('Ogiltigt belopp i bokförd avskrivning.')
    if (voucher.status === 'reversed') pending.push(posting)
    if (voucher.entry_date > periodEnd) return
    const row = totals.get(assetId) ?? { opening: 0, current: 0 }
    const field = voucher.entry_date < periodStart ? 'opening' : 'current'
    row[field] = roundOre(row[field] + amount)
    if (field === 'current' && amount > 0) row.currentEntryId = voucher.id
    totals.set(assetId, row)
  }

  for (const schedule of schedules) {
    if (!accounts.has(schedule.asset_id)) continue
    const amount = Number(schedule.planned_depreciation)
    if (amount < 0) throw new Error('Ogiltigt belopp i bokförd avskrivning.')
    const entry = schedule.entry
    if (Array.isArray(entry) && entry.length !== 1) throw new Error('Avskrivningen saknar entydigt verifikat.')
    book({ assetId: schedule.asset_id, voucher: Array.isArray(entry) ? entry[0] : entry, amount })
  }

  // Fetch only descendants of reversed vouchers. Bound the URL size and
  // follow subsequent reversals of both the storno and the replacement.
  while (pending.length) {
    const batch = pending.splice(0, 40)
    const ids = batch.map(posting => posting.voucher.id).join(',')
    const children = await fetchAllRows<Adjustment>(({ from, to }) => supabase
      .from('journal_entries')
      .select('id, entry_date, status, reversed_by_id, reverses_id, correction_of_id, lines:journal_entry_lines(account_number, credit_amount, debit_amount)')
      .eq('company_id', companyId)
      .in('status', ['posted', 'reversed'])
      .or(`reverses_id.in.(${ids}),correction_of_id.in.(${ids})`)
      .order('id')
      .range(from, to))
    for (const { assetId, voucher, amount } of batch) {
      const reversals = children.filter(child => child.reverses_id === voucher.id)
      const corrections = children.filter(child => child.correction_of_id === voucher.id)
      if (reversals.length !== 1 || reversals[0].id !== voucher.reversed_by_id || corrections.length > 1) {
        throw new Error('Avskrivningen saknar en entydig vändning eller rättelse.')
      }
      book({ assetId, voucher: reversals[0], amount: -amount })
      const correction = corrections[0]
      if (correction) {
        // A replacement is a complete new posting, not a delta against the plan.
        const corrected = sumOre(correction.lines
          .filter(line => line.account_number === accounts.get(assetId))
          .map(line => Number(line.credit_amount) - Number(line.debit_amount)))
        book({ assetId, voucher: correction, amount: corrected })
      }
    }
  }
  if (purpose === 'disposal' && latestDate > periodEnd) {
    throw new AssetInputError(
      `Avyttringsdatum får inte vara tidigare än senaste bokförda avskrivning eller rättelse (${latestDate}).`,
    )
  }
  return totals
}
