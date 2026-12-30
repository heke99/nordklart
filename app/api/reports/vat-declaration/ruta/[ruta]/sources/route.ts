import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import {
  ACCOUNT_RUTA,
  calculatePeriodDates,
} from '@/lib/reports/vat-declaration'
import { journalCursor, journalSourcePage } from '@/lib/reports/journal-source-page'
import type { VatDeclarationRutor, VatPeriodType } from '@/types'

/**
 * GET /api/reports/vat-declaration/ruta/[ruta]/sources
 *
 * Returns the journal entry lines that contribute to a single ruta on the
 * VAT declaration. The mapping ruta → BAS accounts is the inverse of
 * `ACCOUNT_RUTA` in `lib/reports/vat-declaration.ts`.
 *
 * Period can be specified either via:
 *   ?periodType=monthly|quarterly|yearly&year=2026&period=5
 *   ?fiscal_period_id=<uuid>
 *
 * Pass next_cursor as cursor unchanged. The last journal line ID is unique
 * even across identical voucher dates, numbers and multiple lines per entry.
 */

export const GET = withRouteContext<{ params: Promise<{ ruta: string }> }>(
  'reports.vat_declaration.ruta.ruta.sources',
  async (request, ctx, { params }) => {
    const { supabase, companyId } = ctx
    const { ruta: rutaParam } = await params

    const { searchParams } = new URL(request.url)
    const cursor = searchParams.get('cursor')
    if (!journalCursor.safeParse(cursor).success) {
      return NextResponse.json({ error: 'Ogiltig sidmarkör' }, { status: 400 })
    }

    // Normalise ruta param to the keyof VatDeclarationRutor (`ruta10`, `ruta48`).
    const rutaKey = (
      rutaParam.startsWith('ruta') ? rutaParam : `ruta${rutaParam}`
    ) as keyof VatDeclarationRutor

    // Invert ACCOUNT_RUTA: which BAS accounts feed this ruta?
    const accountsForRuta = Object.entries(ACCOUNT_RUTA)
      .filter(([, m]) => m.box === rutaKey)
      .map(([acc]) => acc)

    if (accountsForRuta.length === 0) {
      return NextResponse.json(
        { error: `Ruta ${rutaParam} har inga underliggande konton` },
        { status: 404 }
      )
    }

    // Resolve the period — either by fiscal_period_id or periodType/year/period.
    let start: string
    let end: string
    const fiscalPeriodId = searchParams.get('fiscal_period_id')
    if (fiscalPeriodId !== null) {
      if (!fiscalPeriodId || (searchParams.has('periodType') && searchParams.get('periodType') !== 'yearly')) {
        return NextResponse.json({ error: 'Ogiltig period' }, { status: 400 })
      }
      const { data: period, error } = await supabase
        .from('fiscal_periods')
        .select('period_start, period_end')
        .eq('id', fiscalPeriodId)
        .eq('company_id', companyId)
        .maybeSingle()
      if (error) return NextResponse.json({ error: 'Kunde inte läsa perioden' }, { status: 500 })
      if (!period) {
        return NextResponse.json({ error: 'Period saknas' }, { status: 404 })
      }
      start = period.period_start
      end = period.period_end
    } else {
      const periodType = searchParams.get('periodType') as VatPeriodType | null
      const yearStr = searchParams.get('year')
      const periodStr = searchParams.get('period')
      if (!periodType || !yearStr || !periodStr) {
        return NextResponse.json(
          { error: 'periodType/year/period or fiscal_period_id is required' },
          { status: 400 }
        )
      }
      const year = /^\d{4}$/.test(yearStr) ? Number(yearStr) : NaN
      const periodNum = /^\d{1,2}$/.test(periodStr) ? Number(periodStr) : NaN
      const max = periodType === 'monthly' ? 12 : periodType === 'quarterly' ? 4 : periodType === 'yearly' ? 1 : 0
      if (!(year >= 2000 && year <= 2100 && periodNum >= 1 && periodNum <= max)) {
        return NextResponse.json({ error: 'Invalid period' }, { status: 400 })
      }
      const dates = calculatePeriodDates(periodType, year, periodNum)
      start = dates.start
      end = dates.end
    }

    const page = await journalSourcePage(supabase, companyId, { accounts: accountsForRuta, start, end }, cursor)
    return NextResponse.json({ data: { ruta: rutaKey, ...page } })
  },
)
