'use client'

import { useState } from 'react'
import { pensionBasis } from '@/lib/reports/ink2/pension'
import type { INK2Declaration } from '@/lib/reports/ink2/types'
import { Button } from '@/components/ui/button'

export function PensionReview({
  report,
  companyId,
  refresh,
}: {
  companyId?: string | null
  report: INK2Declaration
  refresh: () => Promise<void>
}) {
  const review = report.pension
  const [values, setValues] = useState({
    plus: review?.manual ? '' : String(Math.max(0, review?.premium ?? 0)),
    minus: review?.manual ? '' : String(Math.max(0, -(review?.premium ?? 0))),
    previous: review?.manual ? '' : '0',
    costs: String(report.ink2s['8022'] ?? 0),
  })
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  if (!review) return null
  const valid = Object.values(values).every(
    (v) => /^\d+([.,]\d{1,2})?$/.test(v) && Number(v.replace(',', '.')) < 1e13,
  )
  const number = (s: string) => Number(s.replace(',', '.'))
  const fields = valid
    ? pensionBasis(number(values.plus), number(values.minus), number(values.previous))
    : null
  async function save() {
    if (!fields || !confirmed || saving) return
    setSaving(true)
    setError('')
    const description = `SLP 2 § a–f ${values.plus} kr, g–k ${values.minus} kr, föregående negativt underlag ${values.previous} kr.`
    try {
      const response = await fetch(
        '/api/bookkeeping/fiscal-periods/' + report.fiscalYear.id + '/tax-declaration' +
          (companyId ? '?company_id=' + encodeURIComponent(companyId) : ''),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            declaration_type: 'INK2',
            adjustments: [
              { form: 'INK2', field_code: '7132', amount: fields['7132'], description },
              { form: 'INK2', field_code: '7133', amount: fields['7133'], description },
              {
                form: 'INK2S',
                field_code: '8022',
                amount: Math.trunc(number(values.costs)),
                description: 'Pensionskostnader som ingår i punkt 3.8.',
              },
            ],
          }),
        },
      )
      if (!response.ok) throw new Error()
      setConfirmed(false)
      await refresh()
    } catch {
      setError('Underlaget kunde inte bekräftas. Läs in deklarationen igen innan du försöker på nytt.')
    } finally {
      setSaving(false)
    }
  }
  return (
    <details className="space-y-3 rounded border p-4 text-sm">
      <summary className="font-semibold">
        Pensionskostnader och särskild löneskatt för {report.fiscalYear.name}
      </summary>
      <p>
        Aktuellt underlag i punkt 1.4 är {report.ink2['7132'] ?? 0} kr. Negativt underlag i punkt 1.5 är{' '}
        {report.ink2['7133'] ?? 0} kr. Bokförd löneskatt på 7533 är {review.booked} kr.
      </p>
      <p>
        {review.manual
          ? 'Du har redan granskat underlaget. Fyll i alla delbelopp på nytt om du vill ersätta det.'
          : 'Förslaget utgår från konto 7410–7419.'}{' '}
        Granska alla poster enligt{' '}
        <a
          className="underline"
          href="https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1991687-om-sarskild-loneskatt-pa_sfs-1991-687/"
        >
          2 § lagen om särskild löneskatt på pensionskostnader
        </a>
        . Kontrollera bland annat gruppsjukförsäkring, pensionsstiftelse, avsättningar, överföringar och
        jämkning av ränteposten vid avvikande årslängd.
      </p>
      <p>
        Nya värden ersätter dina manuella värden för dessa tre rutor. Ange beloppen i kronor utan minustecken.
        Ingen bokföring skapas.
      </p>
      <fieldset disabled={saving} className="space-y-3">
        {(['plus', 'minus', 'previous', 'costs'] as const).map((key) => (
          <label key={key} className="grid gap-1">
            {
              {
                plus: 'Summa plusposter a–f',
                minus: 'Summa minusposter g–k',
                previous: 'Föregående års negativa underlag enligt l',
                costs: 'Pensionskostnader i punkt 3.8 till INK2S punkt 4.21',
              }[key]
            }
            <input
              inputMode="decimal"
              className="rounded border bg-background p-2"
              value={values[key]}
              onChange={(e) => {
                setConfirmed(false)
                setValues({ ...values, [key]: e.target.value })
              }}
            />
          </label>
        ))}
        {fields ? (
          <p>
            Nytt underlag i 1.4 blir {fields['7132']} kr och i 1.5 blir det {fields['7133']} kr.
          </p>
        ) : (
          <p role="alert">Kontrollera beloppen. Ange även nollvärden.</p>
        )}
        <label className="block">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Jag
          har kontrollerat posterna mot bokslutet och föregående deklaration.
        </label>
        {error && <p role="alert">{error}</p>}
        <Button disabled={!fields || !confirmed || saving} onClick={save}>
          Spara granskat underlag
        </Button>
      </fieldset>
    </details>
  )
}
