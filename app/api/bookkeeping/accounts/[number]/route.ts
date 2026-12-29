import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { validateBody } from '@/lib/api/validate'
import { UpdateAccountSchema } from '@/lib/api/schemas'
import { requireWritePermission } from '@/lib/auth/require-write'

export const DELETE = withRouteContext<{ params: Promise<{ number: string }> }>(
  'bookkeeping.accounts.number.delete',
  async (_request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { number } = await params


    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response


    // Fetch the account to check if it's a system account
    const { data: account, error: fetchError } = await supabase
      .from('chart_of_accounts')
      .select('id, is_system_account')
      .eq('company_id', companyId)
      .eq('account_number', number)
      .single()

    if (fetchError && fetchError.code !== 'PGRST116') {
      return NextResponse.json({ error: 'Kontot kunde inte läsas' }, { status: 500 })
    }
    if (!account) {
      return NextResponse.json({ error: 'Kontot hittades inte' }, { status: 404 })
    }

    if (account.is_system_account) {
      return NextResponse.json(
        { error: 'Systemkonton kan inte tas bort' },
        { status: 400 }
      )
    }

    // Draft lines also retain their account references.
    const { count, error: usageError } = await supabase
      .from('journal_entry_lines')
      .select('id, journal_entries!inner(company_id)', { count: 'exact', head: true })
      .eq('journal_entries.company_id', companyId)
      .eq('account_number', number)

    if (usageError) return NextResponse.json({ error: 'Kunde inte kontrollera kontots användning' }, { status: 500 })
    if (count && count > 0) {
      const { count: drafts, error: draftError } = await supabase
        .from('journal_entry_lines')
        .select('id, journal_entries!inner(company_id, status)', { count: 'exact', head: true })
        .eq('journal_entries.company_id', companyId)
        .eq('journal_entries.status', 'draft')
        .eq('account_number', number)
      if (draftError || drafts == null) {
        return NextResponse.json({ error: 'Kunde inte kontrollera kontots användning' }, { status: 500 })
      }
      const reason = drafts === count
        ? 'Kontot används i utkast. Byt konto i utkasten eller inaktivera kontot.'
        : drafts > 0
          ? 'Kontot används i både utkast och bokförda verifikationer. Inaktivera kontot i stället.'
          : 'Kontot används i bokförda verifikationer. Inaktivera kontot i stället.'
      return NextResponse.json({ error: reason }, { status: 400 })
    }

    const { count: deleted, error: deleteError } = await supabase
      .from('chart_of_accounts')
      .delete({ count: 'exact' })
      .eq('id', account.id)
      .eq('company_id', companyId)

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 })
    }

    if (!deleted) return NextResponse.json({ error: 'Kontot hittades inte' }, { status: 404 })
    return NextResponse.json({ success: true })
  },
)

export const PUT = withRouteContext<{ params: Promise<{ number: string }> }>(
  'bookkeeping.accounts.number.put',
  async (request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { number } = await params


    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response


    const validation = await validateBody(request, UpdateAccountSchema)
    if (!validation.success) return validation.response
    const body = validation.data

    const { data, error } = await supabase
      .from('chart_of_accounts')
      .update(body)
      .eq('company_id', companyId)
      .eq('account_number', number)
      .select()
      .single()

    if (error?.code === 'PGRST116') return NextResponse.json({ error: 'Kontot hittades inte' }, { status: 404 })
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ data })
  },
)
