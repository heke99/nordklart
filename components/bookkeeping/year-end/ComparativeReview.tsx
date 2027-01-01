'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ArsredovisningData } from '@/lib/bokslut/arsredovisning/types'

type Props = {
  report: ArsredovisningData
  companySuffix: string
  onSaved: () => Promise<void>
}

export function ComparativeReview({ report, companySuffix, onSaved }: Props) {
  const prior = report.prior_period
  const [candidate, setCandidate] = useState<ArsredovisningData | null>(null)
  const [label, setLabel] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [fromFile, setFromFile] = useState(false)
  if (!prior) return null
  const overview = candidate?.forvaltningsberattelse.flerarsoversikt.at(-1)

  async function load(file?: File) {
    if (!prior || busy) return
    setBusy(true)
    setCandidate(null)
    setConfirmed(false)
    setMessage('')
    setLabel('')
    try {
      if (file && file.size > 5_000_000) throw new Error('Välj en JSON-fil på högst 5 MB.')
      const body = file
        ? JSON.parse(await file.text())
        : await fetch(`/api/bookkeeping/fiscal-periods/${prior.id}/arsredovisning${companySuffix}`).then(
            (r) => r.json(),
          )
      const source = (body.data ?? body) as ArsredovisningData
      const row = source?.forvaltningsberattelse?.flerarsoversikt?.at(-1)
      if (
        !source?.formal_report ||
        source.fiscal_period?.id !== prior.id ||
        !report.company.org_number ||
        source.company?.org_number !== report.company.org_number ||
        row?.year !== prior.name ||
        row.data_missing ||
        !Number.isFinite(row.net_revenue) ||
        !Number.isFinite(row.result_after_financial) ||
        (row.soliditet_pct !== null && !Number.isFinite(row.soliditet_pct))
      ) {
        throw new Error('Kontrollera företag, jämförelseår och att underlaget innehåller samtliga årsredovisningsposter.')
      }
      setFromFile(!!file)
      setCandidate(source)
    } catch (error) {
      setMessage(
        error instanceof Error && !(error instanceof SyntaxError)
          ? error.message
          : 'Kunde inte läsa rapporten. Välj Nordklarts årsredovisning i JSON-format.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!prior || !candidate || !overview || !confirmed || busy) return
    setBusy(true)
    try {
      const result = await fetch(
        `/api/bookkeeping/fiscal-periods/${report.fiscal_period.id}/arsredovisning/comparatives${companySuffix}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source_fiscal_period_id: prior.id,
            source_type: fromFile ? 'established_annual_report' : 'manually_verified',
            source_label: label,
            formal_report_snapshot: candidate.formal_report,
            overview_snapshot: overview,
          }),
        },
      )
      const body = await result.json()
      if (!result.ok) {
        setMessage(body.error?.details?.reason || body.error?.message || 'Jämförelsetalen kunde inte sparas.')
        return
      }
      setCandidate(null)
      setMessage('Jämförelsetalen har sparats.')
      await onSaved()
    } catch {
      setMessage('Kontrollera sparstatus genom att läsa in årsredovisningen på nytt.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <details id="annual-comparatives" className="rounded-lg border p-4 space-y-3">
      <summary className="cursor-pointer font-medium">Jämförelsetal för {prior.name}</summary>
      <p>
        Kontrollera föregående års uppgifter mot den fastställda årsredovisningen. Ange vilka handlingar du
        har använt.
      </p>
      <Button variant="outline" type="button" disabled={busy} onClick={() => void load()}>
        Hämta föregående års uppgifter
      </Button>
      <label className="block">
        Importera Nordklarts årsredovisning för {prior.name} som JSON
        <Input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void load(file)
            event.target.value = ''
          }}
        />
      </label>
      {candidate && overview && (
        <div className="space-y-3">
          <p>
            Nettoomsättning {overview.net_revenue.toLocaleString('sv-SE')} kr · Resultat efter finansiella
            poster {overview.result_after_financial.toLocaleString('sv-SE')} kr · Soliditet{' '}
            {overview.soliditet_pct == null ? 'saknas' : overview.soliditet_pct + ' %'}
          </p>
          <details>
            <summary>Visa alla rapportbelopp</summary>
            {[candidate.formal_report?.rr, candidate.formal_report?.br].map((section, index) => (
              <dl key={index}>
                {Object.entries(section ?? {}).map(([name, value]) => (
                  <div className="flex flex-wrap justify-between gap-2 text-sm" key={name}>
                    <dt className="break-all">{name}</dt>
                    <dd>{String(value?.current ?? 'Saknas')}</dd>
                  </div>
                ))}
              </dl>
            ))}
          </details>
          <label className="block">
            Underlag och datum
            <Input value={label} maxLength={300} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label className="block">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Jag
            har kontrollerat samtliga belopp mot fastställd årsredovisning för {prior.name}.
          </label>
          <Button
            disabled={!confirmed || label.trim().length < 3 || busy}
            type="button"
            onClick={() => void save()}
          >
            Spara verifierade jämförelsetal
          </Button>
        </div>
      )}
      <p role="status">{message}</p>
    </details>
  )
}
