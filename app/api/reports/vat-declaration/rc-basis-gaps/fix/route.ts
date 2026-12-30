import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRouteContext } from '@/lib/api/with-route-context'
import { validateBody } from '@/lib/api/validate'
import { basisAccountFor, calculateRcGaps } from '@/lib/reports/rc-basis-gaps'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { correctEntry } from '@/lib/core/bookkeeping/storno-service'
import type { CreateJournalEntryLineInput, JournalEntryLine } from '@/types'

/**
 * POST /api/reports/vat-declaration/rc-basis-gaps/fix
 *
 * Adds the missing basbelopp pair (44xx/45xx debit + 4598 credit) to a
 * posted journal entry that has reverse-charge output VAT (2614/2624/2634)
 * but no corresponding basis lines. Uses correctEntry() so the original
 * voucher is preserved in compliance with BFL (storno + corrected entry).
 */

const SUPPLIER_TYPE = z.enum(['eu_business', 'non_eu_business', 'swedish_business'])
const SERVICE_OR_GOODS = z.enum(['service', 'goods'])

const FixGapSchema = z.object({
  entryId: z.string().uuid(),
  supplierType: SUPPLIER_TYPE,
  supplyType: SERVICE_OR_GOODS,
  missingBasisAmount: z.number().positive().optional(),
})

export const POST = withRouteContext(
  'report.vat_declaration.rc_basis_gaps.fix',
  async (request, ctx) => {
    const { user, supabase, companyId, log, requestId } = ctx

    const result = await validateBody(request, FixGapSchema)
    if (!result.success) return result.response
    const { entryId, supplierType, supplyType } = result.data

    // Fetch the entry + its lines (RLS + explicit company filter)
    const { data: entry, error: fetchErr } = await supabase
      .from('journal_entries')
      .select('*, lines:journal_entry_lines(*), line_count:journal_entry_lines(count)')
      .eq('id', entryId)
      .eq('company_id', companyId)
      .single()

    if (fetchErr || !entry) {
      return errorResponseFromCode('JOURNAL_ENTRY_NOT_FOUND', log, { requestId, details: { entryId } })
    }

    const invalid = (messageSv: string, status = 422) =>
      errorResponseFromCode('VALIDATION_ERROR', log, { requestId, status, messageSv })
    const stale = () => invalid('Förslaget är inaktuellt. Hämta momsdeklarationen igen.', 409)
    if (entry.status !== 'posted') return stale()
    if (entry.source_type === 'opening_balance' || entry.reverses_id) {
      return invalid('Ingående balans och stornorader kan inte rättas här.')
    }

    const originalLines = (entry.lines as JournalEntryLine[]) || []
    if (originalLines.length !== entry.line_count?.[0]?.count) {
      return invalid('Alla verifikationsrader kunde inte läsas. Korrigera manuellt.')
    }
    const [gap] = calculateRcGaps(originalLines)
    if (!gap) return stale()
    if (gap.manualReason) return invalid(gap.manualReason)
    const basisAccount = basisAccountFor(gap.rcOutputAccount, supplierType, supplyType)
    if (!basisAccount) {
      return invalid('Varor från leverantörer utanför EU hanteras som import. Korrigera verifikationen manuellt.')
    }
    if (gap.existingBasisAccount && basisAccount !== gap.existingBasisAccount) {
      return invalid('Det valda kontot avviker från bokfört underlag. Korrigera verifikationen manuellt.')
    }
    const basisAmount = gap.missingBasisAmount
    if (result.data.missingBasisAmount !== undefined && result.data.missingBasisAmount !== basisAmount) {
      return stale()
    }
    const rateLabel = `${gap.rate * 100}%`

    // Build corrected lines = original lines + basis pair (44xx debit + 4598 credit)
    const correctedLines: CreateJournalEntryLineInput[] = [
      ...originalLines.map((l) => {
        const line: CreateJournalEntryLineInput = {
          account_number: l.account_number,
          debit_amount: Number(l.debit_amount) || 0,
          credit_amount: Number(l.credit_amount) || 0,
        }
        if (l.currency) line.currency = l.currency
        if (l.amount_in_currency != null) line.amount_in_currency = Number(l.amount_in_currency)
        if (l.exchange_rate != null) line.exchange_rate = Number(l.exchange_rate)
        if (l.line_description) line.line_description = l.line_description
        if (l.tax_code) line.tax_code = l.tax_code
        if (l.cost_center) line.cost_center = l.cost_center
        if (l.project) line.project = l.project
        return line
      }),
      {
        account_number: basisAccount,
        debit_amount: basisAmount,
        credit_amount: 0,
        line_description: `Basbelopp omvänd skattskyldighet ${rateLabel}`,
      },
      {
        account_number: '4598',
        debit_amount: 0,
        credit_amount: basisAmount,
        line_description: `Motkonto beräknad omvänd moms ${rateLabel}`,
      },
    ]

    try {
      const correction = await correctEntry(supabase, companyId, user.id, entryId, correctedLines, { preloadedOriginal: entry })
      return NextResponse.json({
        data: {
          reversalId: correction.reversal.id,
          correctedId: correction.corrected.id,
          basisAccount,
          basisAmount,
        },
      })
    } catch (err) {
      return errorResponse(err, log, { requestId, details: { entryId } })
    }
  },
  { requireWrite: true },
)
