'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/use-toast'
import { getYearEndApiErrorMessage } from '@/lib/year-end/api-error'
import type { BokslutReadinessReport } from '@/lib/bokslut/readiness-aggregator'

type Transfer = { date: string; amount: string }
type Period = BokslutReadinessReport['period']

function validTransfer(value: Transfer | null, period: Period): value is Transfer {
  if (!value || typeof value.amount !== 'string' || typeof value.date !== 'string') return false
  const { amount, date } = value
  return /^-?\d+\.\d{2}$/.test(amount) && /[1-9]/.test(amount)
    && /^\d{4}-\d{2}-\d{2}$/.test(date) && date === period.period_start
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date
}

// Show the exact amount being confirmed without converting a decimal string to a float.
function amountLabel(amount: string) {
  const [whole, fraction] = amount.replace(/^-/, '').split('.')
  return BigInt(whole).toLocaleString('sv-SE') + ',' + fraction + ' kr'
}

export function PriorResultAction({ period, companyId, onRefresh }: {
  period: Period
  companyId: string | null
  onRefresh: () => void
}) {
  const { toast } = useToast()
  const [transfer, setTransfer] = useState<Transfer | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const suffix = companyId ? `?company_id=${encodeURIComponent(companyId)}` : ''
  const url = `/api/bookkeeping/fiscal-periods/${encodeURIComponent(period.id)}/prior-result${suffix}`
  const loss = transfer?.amount.startsWith('-')
  const current = '2099 Årets resultat'
  const prior = '2098 Vinst eller förlust från föregående år'

  async function review() {
    if (busy) return
    setBusy(true)
    setError(null)
    setConfirmed(false)
    try {
      const response = await fetch(url, { cache: 'no-store' })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setError(getYearEndApiErrorMessage(body, 'Omföringen kunde inte hämtas.', response.status))
      } else if (validTransfer(body?.data, period)) {
        setTransfer({ date: body.data.date, amount: body.data.amount })
      } else {
        setError('Det saknas ett giltigt belopp eller bokföringsdatum. Läs in kontrollerna igen.')
      }
    } catch {
      setError('Omföringen kunde inte hämtas. Försök igen.')
    } finally {
      setBusy(false)
    }
  }

  async function post() {
    if (busy || !confirmed || !transfer) return
    setBusy(true)
    setError(null)
    const unknown = 'Bokföringen kunde inte bekräftas. Läs in kontrollerna igen och kontrollera verifikationerna.'
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(transfer),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setError(getYearEndApiErrorMessage(body, unknown, response.status))
      } else if (typeof body?.data?.entry_id !== 'string' || !body.data.entry_id.trim()) {
        setError(unknown)
      } else {
        toast({ title: 'Omföringen är bokförd', description: 'Bokslutskontrollerna läses in igen.' })
        onRefresh()
      }
    } catch {
      setError(unknown)
    } finally {
      setTransfer(null)
      setConfirmed(false)
      setBusy(false)
    }
  }

  return transfer ? (
    <div className="space-y-3 rounded-md border p-3">
      <p className="font-medium">Omföring av föregående års {loss ? 'förlust' : 'vinst'}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 tabular-nums">
        <dt>Bokföringsdag</dt><dd>{transfer.date}</dd>
        <dt>Belopp</dt><dd>{amountLabel(transfer.amount)}</dd>
        <dt>Debet</dt><dd>{loss ? prior : current}</dd>
        <dt>Kredit</dt><dd>{loss ? current : prior}</dd>
      </dl>
      <p className="text-muted-foreground">
        Omföringen bokförs på räkenskapsårets första dag. Verifikationen gör att föregående
        räkenskapsår inte längre kan öppnas igen. Omföringen innebär inget beslut om utdelning.
      </p>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" disabled={busy}
          checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        Jag har kontrollerat datum, belopp och konton och vill bokföra omföringen.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || !confirmed} onClick={post}>
          {busy ? 'Bokför…' : 'Bokför omföring'}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setTransfer(null)}>Avbryt</Button>
      </div>
    </div>
  ) : (
    <div className="space-y-2">
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={review}>
          {busy ? 'Hämtar…' : 'Granska omföring'}
        </Button>
        {error && <Button type="button" size="sm" variant="outline" onClick={onRefresh}>Läs in kontrollerna igen</Button>}
      </div>
    </div>
  )
}
