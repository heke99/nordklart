import Link from 'next/link'
import { ReceiptText } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { activeYearEndPurchase, expiredYearEndPurchase, soleTraderScope, yearEndDescription, type PeriodPurchase } from '@/lib/billing/year-end-purchase'
import { yearEndHref } from '@/lib/year-end/period-selection'
import { stockholmToday } from '@/lib/dates/stockholm'

export type PurchaseRow = PeriodPurchase & {
  purchase_type: string
  price_excl_vat: number | string | null
  gross_paid_minor: number | string
  refunded_minor: number | string
  currency: string
  created_at: string
}

type Period = { id: string; name: string; period_start: string; period_end: string }

export function minorUnits(amount: number | string) {
  const value = typeof amount === 'string' && /^\d+$/.test(amount) ? Number(amount) : amount
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

const currencies = new Set(Intl.supportedValuesOf('currency'))

function refundSummary(row: PurchaseRow, money: Intl.NumberFormat) {
  // These are cumulative amounts for this payment. Notifications may repeat
  // or reverse a credit and do not establish a VAT breakdown for it.
  const gross = minorUnits(row.gross_paid_minor)
  const refunded = minorUnits(row.refunded_minor)
  if (!gross || !refunded || refunded > gross) return null
  const { currency, maximumFractionDigits } = money.resolvedOptions()
  if (maximumFractionDigits == null) return null
  // Stripe represents whole ISK and UGX in hundredths on the wire.
  const wholeHundredths = currency === 'ISK' || currency === 'UGX'
  if (wholeHundredths && (gross % 100 !== 0 || refunded % 100 !== 0)) return null
  const scale = wholeHundredths ? 100 : 10 ** maximumFractionDigits
  return (
    <p>
      Debiterat {money.format(gross / scale)} · Återbetalat {money.format(-refunded / scale)} · Efter återbetalning {money.format((gross - refunded) / scale)}
    </p>
  )
}

function purchaseLabel(row: PurchaseRow, now: number) {
  if (row.status === 'refunded') return 'Återbetald'
  if (row.revocation_reason === 'stripe_repurchase_review') return 'Betalning behöver stämmas av'
  if (row.revocation_reason === 'stripe_dispute_open') return 'Pågående betalningstvist'
  if (row.revocation_reason === 'stripe_dispute_lost') return 'Avslutad betalningstvist'
  if (row.access_revoked_at || row.status === 'revoked') return 'Åtkomst återkallad'
  if (['pending_payment', 'pending'].includes(row.status)) return 'Väntar på betalning'
  if (row.status === 'cancelled') return 'Avbruten'
  if (row.status === 'failed') return 'Misslyckad'
  if (row.status === 'expired' || expiredYearEndPurchase(row, now)) return 'Utgången'
  if (!row.paid_at || !Number.isFinite(Date.parse(row.paid_at))) return 'Betalning behöver kontrolleras'
  if (row.access_starts_at && Date.parse(row.access_starts_at) > now) return 'Åtkomst börjar senare'
  return 'Kontrollera köpstatus'
}

export function PurchaseHistory({ purchases, periods, companyId, companyName, entity, unavailable, now, pagination }: {
  purchases: PurchaseRow[]
  periods: Period[]
  companyId: string
  companyName: string | null
  entity?: string | null
  unavailable: boolean
  now: number
  pagination?: { current: number; pages: number; newer: string | null; older: string | null }
}) {
  const byId = new Map(periods.map(period => [period.id, period]))
  return (
    <section id="kop" className="min-w-0 scroll-mt-24 rounded-3xl border bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2"><ReceiptText className="h-5 w-5 text-primary" /><h2 className="text-xl font-semibold">Köp och fakturering</h2></div>
      <div className="mt-4 space-y-3">
        {unavailable && <p role="alert">Köphistoriken kunde inte hämtas i sin helhet. Ladda om sidan.</p>}
        {!unavailable && !purchases.length && <p className="text-sm text-muted-foreground">Inga engångsköp ännu.</p>}
        {purchases.map(row => {
          const period = row.fiscal_period_id ? byId.get(row.fiscal_period_id) : null
          const yearEnd = row.purchase_type === 'year_end'
          const active = activeYearEndPurchase(row, now) && (!yearEnd || Boolean(period && !unavailable))
          const paid = row.paid_at && Number.isFinite(Date.parse(row.paid_at)) ? row.paid_at : null
          const currency = row.currency?.toUpperCase()
          const money = currencies.has(currency) ? new Intl.NumberFormat('sv-SE', { style: 'currency', currency }) : null
          const amount = row.price_excl_vat === null ? null : money?.format(Number(row.price_excl_vat))
          return (
            <article key={row.id} className="space-y-2 break-words rounded-2xl border bg-background/60 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">{yearEnd ? 'Bokslut' : 'Engångsköp'}{companyName && ' · ' + companyName}</h3>
                <Badge variant={active ? 'success' : 'secondary'}>{active ? 'Aktiv' : purchaseLabel(row, now)}</Badge>
              </div>
              {yearEnd && <p>{period ? period.period_start + ' – ' + period.period_end : 'Räkenskapsår behöver kontrolleras'}</p>}
              {row.access_revoked_at && (row.revocation_reason === 'stripe_dispute_open' || row.revocation_reason === 'stripe_dispute_lost') && (
                <p>Åtkomst återkallad för det här köpet. Kontakta Nordklart om du har frågor om tvisten.</p>
              )}
              {yearEnd && row.revocation_reason === 'stripe_repurchase_review' && (
                <p>Det finns ett annat köp för samma räkenskapsår. Kontakta Nordklart för att stämma av betalningen innan du köper på nytt.</p>
              )}
              <p>{paid ? 'Betalt' : 'Skapat'} {stockholmToday(new Date(paid ?? row.created_at))}{amount && ' · ' + amount + ' exkl. moms'}</p>
              {paid && money && refundSummary(row, money)}
              {yearEnd && active && period && !unavailable && <>
                <p>{yearEndDescription(entity)}</p>
                {entity === 'enskild_firma' && <p>{soleTraderScope(period.period_start)}</p>}
                <Button asChild size="sm" variant="outline">
                  <Link href={yearEndHref(period.id, companyId)}>Öppna bokslut {period.period_end.slice(0, 4)}</Link>
                </Button>
              </>}
            </article>
          )
        })}
        {pagination && (
          <nav aria-label="Köphistorik" className="flex flex-wrap items-center gap-3 text-sm">
            {pagination.newer && <Link prefetch={false} className="underline" href={pagination.newer}>Nyare köp</Link>}
            <span>Sida {pagination.current} av {pagination.pages}</span>
            {pagination.older && <Link prefetch={false} className="underline" href={pagination.older}>Äldre köp</Link>}
          </nav>
        )}
      </div>
    </section>
  )
}
