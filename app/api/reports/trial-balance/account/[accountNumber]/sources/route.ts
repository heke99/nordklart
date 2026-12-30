import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { journalCursor, journalSourcePage } from '@/lib/reports/journal-source-page'

/**
 * GET /api/reports/trial-balance/account/[accountNumber]/sources
 *
 * Pass next_cursor as cursor unchanged. The client sorts by voucher after
 * loading all pages in stable journal line ID order.
 */
export const GET = withRouteContext<{ params: Promise<{ accountNumber: string }> }>(
  'reports.trial_balance.account.accountNumber.sources',
  async (request, ctx, { params }) => {
    const { supabase, companyId } = ctx
    const { accountNumber } = await params

    const { searchParams } = new URL(request.url)
    const fiscalPeriodId = searchParams.get('fiscal_period_id')
    const cursor = searchParams.get('cursor')

    if (!journalCursor.safeParse(cursor).success) {
      return NextResponse.json({ error: 'Ogiltig sidmarkör' }, { status: 400 })
    }
    if (!fiscalPeriodId) {
      return NextResponse.json(
        { error: 'fiscal_period_id is required' },
        { status: 400 }
      )
    }

    // Look up account name (and verify account belongs to the company)
    const { data: account, error } = await supabase
      .from('chart_of_accounts')
      .select('account_number, account_name')
      .eq('company_id', companyId)
      .eq('account_number', accountNumber)
      .maybeSingle()

    if (error) return NextResponse.json({ error: 'Kunde inte läsa kontot' }, { status: 500 })
    if (!account) {
      return NextResponse.json(
        { error: 'Konto saknas' },
        { status: 404 }
      )
    }

    const page = await journalSourcePage(supabase, companyId, { accountNumber, fiscalPeriodId }, cursor)
    return NextResponse.json({
      data: {
        account_number: account.account_number,
        account_name: account.account_name,
        ...page,
      },
    })
  },
)
