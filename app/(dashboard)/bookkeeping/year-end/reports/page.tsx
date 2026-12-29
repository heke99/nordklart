'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { BalanceSheetView, GeneralLedgerView, IncomeStatementView } from '@/components/reports/views'
import { Button } from '@/components/ui/button'
import { getYearEndApiErrorMessage } from '@/lib/year-end/api-error'
import { yearEndHref } from '@/lib/year-end/period-selection'
import type { FiscalPeriod } from '@/types'

export default function YearEndReports() {
  const params = useSearchParams()
  const companyId = params.get('company_id')
  return <ReportPeriods key={companyId} companyId={companyId} requested={params.get('period')} />
}

function ReportPeriods({ companyId, requested }: { companyId: string | null; requested: string | null }) {
  const [periods, setPeriods] = useState<FiscalPeriod[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const suffix = companyId ? `?company_id=${encodeURIComponent(companyId)}` : ''
    void fetch(`/api/bookkeeping/fiscal-periods${suffix}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json()
        if (!res.ok) throw new Error(getYearEndApiErrorMessage(body, 'Räkenskapsåren kunde inte hämtas.', res.status))
        if (!controller.signal.aborted) setPeriods(body.periods ?? body.data ?? [])
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Räkenskapsåren kunde inte hämtas.')
      })
    return () => controller.abort()
  }, [companyId])

  const selected = periods?.find((period) => period.id === requested)
  return (
    <main className="space-y-6">
      <Link href={yearEndHref(selected?.id ?? requested, companyId)} className="underline">Till bokslutet</Link>
      <h1 className="font-display text-3xl">Bokslutsrapporter</h1>
      {error && <p role="alert">{error}</p>}
      {!periods && !error && <p role="status">Hämtar räkenskapsår…</p>}
      {periods && requested !== null && !selected && <p role="alert">Det valda räkenskapsåret är inte tillgängligt för företaget.</p>}
      {periods && !periods.length && <p>Inga tillgängliga räkenskapsår.</p>}
      {periods && periods.length > 0 && (
        <nav aria-label="Välj räkenskapsår" className="flex flex-wrap gap-2">
          {periods.map((period) => (
            <Button key={period.id} asChild variant={selected === period ? 'default' : 'outline'}>
              <Link href={yearEndHref(period.id, companyId, true)} aria-current={selected === period ? 'page' : undefined}>
                {period.name} ({period.period_start} – {period.period_end})
              </Link>
            </Button>
          ))}
        </nav>
      )}
      {selected && <Statements key={selected.id} period={selected} companyId={companyId} />}
    </main>
  )
}

function Statements({ period, companyId }: { period: FiscalPeriod; companyId: string | null }) {
  const [report, setReport] = useState('Resultaträkning')
  const [account, setAccount] = useState<string | null>(null)
  const props = {
    periodId: period.id,
    yearEndCompanyId: companyId ?? period.company_id ?? null,
    dateRange: {},
    onNavigateToAccount(number: string) {
      setAccount(number)
      setReport('Huvudbok')
    },
  }
  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {period.is_closed ? 'Stängt räkenskapsår.' : 'Öppet räkenskapsår. Beloppen kan ändras.'} Rapporterna hämtas från periodens bokföring.
      </p>
      <div className="flex flex-wrap gap-2">
        {['Resultaträkning', 'Balansräkning', 'Huvudbok'].map((name) => (
          <Button key={name} variant={name === report ? 'default' : 'outline'} aria-pressed={name === report}
            onClick={() => { setAccount(null); setReport(name) }}>
            {name}
          </Button>
        ))}
      </div>
      {report === 'Resultaträkning' && <IncomeStatementView {...props} />}
      {report === 'Balansräkning' && <BalanceSheetView {...props} />}
      {report === 'Huvudbok' && <GeneralLedgerView key={account} periodId={period.id} yearEndCompanyId={props.yearEndCompanyId} initialAccountFilter={account} />}
    </section>
  )
}
