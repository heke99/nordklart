'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { getYearEndApiErrorMessage } from '@/lib/year-end/api-error'

type Entry = {
  id: string
  account_number: string
  amount: number
  reason: string
  target_presentation: string
  revoked_at: string | null
}

// Independent of the K2 model. An old presentation entry can prevent the
// normal report (and the controls inside it) from being rendered at all.
export function PresentationRecovery({ endpoint }: { endpoint: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [locked, setLocked] = useState(true)
  const [selected, setSelected] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function read() {
      const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-store' })
      const body = await response.json()
      if (!response.ok || !Array.isArray(body?.data)) throw new Error('Unavailable')
      if (controller.signal.aborted) return
      setEntries(body.data.filter((entry: Entry) => !entry.revoked_at))
      setLocked(body.annual_report_locked !== false)
    }
    read().catch(() => {
      if (!controller.signal.aborted) setError('Det gick inte att läsa presentationsändringarna.')
    })
    return () => controller.abort()
  }, [endpoint])

  async function revoke() {
    if (locked || saving || !selected || reason.trim().length < 10) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(endpoint, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selected, reason: reason.trim() }),
      })
      const body = await response.json()
      if (!response.ok || body?.data?.id !== selected || body.data.revoked !== true) {
        setError(getYearEndApiErrorMessage(body, 'Återkallelsen kunde inte bekräftas.', response.status))
        return
      }
      window.location.reload()
    } catch {
      setError('Återkallelsen kunde inte bekräftas. Läs om sidan och kontrollera ändringen.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-4" aria-label="Återställ årsredovisning">
      <Button variant="outline" disabled={saving} onClick={() => window.location.reload()}>Läs om sidan</Button>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {entries && entries.length > 0 && <>
        <h2 className="font-semibold">Aktiva presentationsändringar</h2>
        <p>Kontrollera ändringarna innan du återkallar någon. Huvudboken påverkas inte.</p>
        {locked && <p>Återkallelse är inte tillgänglig. Kontrollera om årsredovisningen är låst.</p>}
        {entries.map(entry => (
          <div className="space-y-2 rounded-md border p-3 break-words" key={entry.id}>
            <p>Konto {entry.account_number} → {entry.target_presentation} · {Number(entry.amount).toLocaleString('sv-SE')} kr</p>
            <p>{entry.reason}</p>
            {!locked && (selected !== entry.id ? (
              <Button variant="outline" disabled={!!selected} onClick={() => {
                setSelected(entry.id)
                setReason('')
                setError('')
              }}>Återkalla ändring på {entry.account_number}</Button>
            ) : <>
              <label htmlFor="revoke-reason">Ange skäl för återkallelsen (minst 10 tecken)</label>
              <Textarea id="revoke-reason" maxLength={1000} value={reason} disabled={saving}
                onChange={event => setReason(event.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button disabled={saving || reason.trim().length < 10} onClick={revoke}>Bekräfta återkallelse</Button>
                <Button variant="outline" disabled={saving} onClick={() => {
                  setSelected('')
                  setError('')
                }}>Avbryt</Button>
              </div>
            </>)}
          </div>
        ))}
      </>}
    </section>
  )
}
