import { roundOre } from '@/lib/money'
import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import { checkDurableRateLimit } from '@/lib/auth/rate-limit-durable'
import { truncateIp } from '@/lib/api/truncate-ip'

/**
 * How long a reminder's reply link stays valid. The link can put an invoice
 * into `disputed`, so it must not live forever in an old mailbox.
 */
const ACTION_TOKEN_TTL_DAYS = 90

// Create a service client (no auth needed - public endpoint with token validation)
function createServiceClient() {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      cookies: {
        getAll() { return [] },
        setAll() { }
      }
    }
  )
}

export async function POST(request: Request) {
  try {
    const rawIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || ''
    const limit = await checkDurableRateLimit({
      prefix: 'invoice-reminder:action',
      identifier: truncateIp(rawIp || undefined) ?? 'unknown',
      maxRequests: 20,
      windowMs: 15 * 60 * 1000,
    })
    if (!limit.ok) return limit.response!

    const body = await request.json().catch(() => ({}))
    const { token, action } = body

    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      return NextResponse.json({ error: 'Token saknas' }, { status: 400 })
    }

    if (!action || !['marked_paid', 'disputed'].includes(action)) {
      return NextResponse.json({ error: 'Ogiltig åtgärd' }, { status: 400 })
    }

    const supabase = createServiceClient()

    const { data: outcome, error } = await supabase.rpc('answer_invoice_reminder', { p_token: token, p_action: action })
    if (error) return NextResponse.json({ error: 'Kunde inte spara ditt svar' }, { status: 500 })
    if (outcome !== 'saved') {
      const status = outcome === 'missing' ? 404 : outcome === 'expired' ? 410 : 409
      return NextResponse.json({ error: status === 409
        ? 'Fakturan är redan besvarad eller avslutad.'
        : 'Ogiltig eller utgången länk' }, { status })
    }

    return NextResponse.json({
      success: true,
      message: action === 'marked_paid'
        ? 'Tack! Vi har noterat att du har betalat fakturan.'
        : 'Tack! Vi har noterat din invändning och kommer att kontakta dig.'
    })
  } catch (error) {
    console.error('Action handler error:', error)
    return NextResponse.json(
      { error: 'Ett fel uppstod' },
      { status: 500 }
    )
  }
}

// GET endpoint to fetch reminder/invoice info by token (for the public page)
export async function GET(request: Request) {
  const url = new URL(request.url)
  const token = url.searchParams.get('token')

  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    return NextResponse.json({ error: 'Token saknas' }, { status: 400 })
  }

  const supabase = createServiceClient()

  // Find the reminder by action token
  const { data: reminder, error: findError } = await supabase
    .from('invoice_reminders')
    .select(`
      id,
      reminder_level,
      company_id,
      created_at,
      sent_at,
      response_type,
      action_token_used,
      interest_amount,
      interest_rate,
      interest_from_date,
      interest_days,
      reminder_fee,
      invoice:invoices(
        id,
        invoice_number,
        invoice_date,
        due_date,
        company_id,
        total,
        paid_amount,
        remaining_amount,
        currency,
        status,
        customer:customers(
          name
        )
      )
    `)
    .eq('send_status', 'sent')
    .eq('action_token', token)
    .single()

  if (findError || !reminder) {
    return NextResponse.json(
      { error: 'Ogiltig eller utgången länk' },
      { status: 404 }
    )
  }

  // Don't expose sensitive data, just what's needed for the public page
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const invoiceData = reminder.invoice as any
  const invoice = Array.isArray(invoiceData) ? invoiceData[0] : invoiceData

  if (!invoice || invoice.company_id !== reminder.company_id) {
    return NextResponse.json(
      { error: 'Faktura hittades inte' },
      { status: 404 }
    )
  }

  // Handle nested customer which may also be an array
  const customerData = invoice.customer
  const customer = Array.isArray(customerData) ? customerData[0] : customerData

  const sent = Date.parse(reminder.sent_at ?? reminder.created_at)
  if (!Number.isFinite(sent) || Date.now() - sent > ACTION_TOKEN_TTL_DAYS * 86400000) {
    return NextResponse.json({ error: 'Länken har gått ut.' }, { status: 410 })
  }
  const active = ['sent', 'overdue', 'partially_paid', 'collection_ready'].includes(invoice.status)
  if (active && invoice.remaining_amount == null) {
    return NextResponse.json({ error: 'Restbelopp saknas. Kontakta avsändaren.' }, { status: 409 })
  }
  const remainingAmount = active ? Math.max(0, roundOre(Number(invoice.remaining_amount))) : 0
  const interestAmount = remainingAmount > 0 ? Number(reminder.interest_amount ?? 0) : 0
  const reminderFee = remainingAmount > 0 ? Number(reminder.reminder_fee ?? 0) : 0
  const totalDue = roundOre(remainingAmount + interestAmount + reminderFee)

  return NextResponse.json({
    invoiceNumber: invoice.invoice_number,
    invoiceDate: invoice.invoice_date,
    dueDate: invoice.due_date,
    total: Number(invoice.total),
    paidAmount: Number(invoice.paid_amount ?? 0),
    remainingAmount,
    currency: invoice.currency,
    customerName: customer?.name,
    reminderLevel: reminder.reminder_level,
    alreadyResponded: reminder.action_token_used,
    previousResponse: reminder.response_type,
    // Dröjsmålsränta + lagstadgad påminnelseavgift surfaced to the
    // customer-facing action page. Numeric defaults preserve back-compat
    // for old reminders sent before the surcharge feature shipped.
    interestAmount,
    interestRate: reminder.interest_rate !== null ? Number(reminder.interest_rate) : 0,
    interestFromDate: reminder.interest_from_date,
    interestDays: reminder.interest_days,
    reminderFee,
    totalDue,
  })
}
