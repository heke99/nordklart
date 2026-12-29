import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/require-auth'
import { createClient } from '@/lib/supabase/server'
import { fetchExchangeRate } from '@/lib/currency/riksbanken'
import { getActiveCompanyId } from '@/lib/company/context'
import { guardSandbox } from '@/lib/sandbox/guard'
import { isSaneDateString } from '@/lib/utils'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { createLogger } from '@/lib/logger'
import type { Currency } from '@/types'

const log = createLogger('currency.rate')
const VALID_CURRENCIES: Currency[] = ['EUR', 'USD', 'GBP', 'NOK', 'DKK']

export async function GET(request: Request) {
  const supabase = await createClient()
  const authResult = await requireAuth()
  if (authResult.error) return authResult.error
  const { user } = authResult
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const companyId = await getActiveCompanyId(supabase, user.id)
  // Refuse the request when no active company resolves rather than letting
  // a session without one slip past the sandbox guard. Riksbanken's open
  // API is IP rate-limited; we don't want demo traffic eating that budget.
  if (!companyId) {
    return NextResponse.json({ error: 'No active company' }, { status: 400 })
  }
  const blocked = await guardSandbox(supabase, companyId)
  if (blocked) return blocked

  const { searchParams } = new URL(request.url)
  const currency = searchParams.get('currency') as Currency | null
  const dateStr = searchParams.get('date')

  if (!currency || !VALID_CURRENCIES.includes(currency)) {
    return NextResponse.json({ error: 'Invalid currency' }, { status: 400 })
  }

  if (dateStr !== null && !isSaneDateString(dateStr)) {
    return errorResponseFromCode('VALIDATION_ERROR', log, {
      status: 400, messageSv: 'Ange ett giltigt kursdatum i formatet ÅÅÅÅ-MM-DD.',
    })
  }
  const date = dateStr ? new Date(dateStr) : new Date()
  const requestedDate = date.toISOString().slice(0, 10)
  try {
    const rate = await fetchExchangeRate(currency, date, { throwOnFailure: true })
    if (!rate) return errorResponseFromCode('FX_NO_OBSERVATION', log)
    return NextResponse.json({ data: {
      ...rate, source: 'riksbanken', requested_date: requestedDate,
      status: rate.date === requestedDate ? 'exact' : 'previous',
    } })
  } catch {
    return errorResponseFromCode('TX_EXCHANGE_RATE_UNAVAILABLE', log, { status: 503 })
  }
}
