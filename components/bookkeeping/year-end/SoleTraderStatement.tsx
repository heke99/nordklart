'use client'

import { Fragment, useState } from 'react'
import { createPortal } from 'react-dom'
import { agmDeadline, isCalendarDate } from '@/lib/bokslut/arsredovisning/annual-deadlines'
import { k1Allowed, k1PeriodValid, type k1Figures } from '@/lib/reports/ne-bilaga/k1'
import { NE_BALANCE_LABELS, NE_RUTA_LABELS } from '@/lib/reports/ne-bilaga/types'
import { Button } from '@/components/ui/button'

type Figures = ReturnType<typeof k1Figures>
const money = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// BFNAR 2006:1, bilaga 2.
const groups: Record<string, string> = {
  B1: 'Anläggningstillgångar', B6: 'Omsättningstillgångar', B10: 'Eget kapital',
  B11: 'Obeskattade reserver', B12: 'Avsättningar', B13: 'Skulder',
  R1: 'Intäkter', R5: 'Kostnader', R9: 'Avskrivningar', R11: 'Årets resultat',
}

function Rows({
  title,
  labels,
  amounts,
}: {
  title: string
  labels: Record<string, string>
  amounts: Record<string, number>
}) {
  return (
    <table className="w-full text-left">
      <caption className="text-left font-semibold">{title} i kronor</caption>
      <tbody>
        {Object.entries(labels).map(([key, label]) => (
          <Fragment key={key}>
            {groups[key] && <tr className="k1-group"><th colSpan={3}>{groups[key]}</th></tr>}
            <tr className="border-b">
              <th scope="row" className="pr-1">
                {key}
              </th>
              {key === 'B11' || key === 'B12' ? (
                <td colSpan={2}>
                  {key === 'B11' ? 'Obeskattade reserver redovisas inte i K1' : 'Avsättningar får inte göras'}
                </td>
              ) : (
                <>
                  <td>{label}</td>
                  <td className="text-right whitespace-nowrap">
                    {money.format(/^R(5|6|7|8|9|10)$/.test(key) && amounts[key] !== 0 ? -amounts[key] : amounts[key])}
                  </td>
                </>
              )}
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

function Sheet({
  data,
  business,
  date,
  name,
}: {
  data: Figures
  business: string
  date: string
  name: string
}) {
  return (
    <article className="space-y-2 bg-white p-3 text-xs text-black break-words">
      <h3 className="text-lg font-bold">Förenklat årsbokslut för enskild näringsidkare</h3>
      <p>
        Upprättat enligt Bokföringsnämndens regler om förenklat årsbokslut (BFNAR 2006:1, ändrat genom BFNAR
        2026:3).
      </p>
      <p>
        Namn {name} · Person- eller organisationsnummer {data.company.orgNumber} · {data.company.companyName}
      </p>
      <p>
        Räkenskapsår {data.year.start} – {data.year.end} · Verksamhetens art är {business}
      </p>
      <Rows title="Balansräkning" labels={NE_BALANCE_LABELS} amounts={{ ...data.balance }} />
      <p>
        Summa tillgångar {money.format(data.assets)} kr · Summa skulder och eget kapital{' '}
        {money.format(data.funds)} kr
      </p>
      <Rows title="Resultaträkning" labels={NE_RUTA_LABELS} amounts={{ ...data.income }} />
      <p>Upprättat {date}</p>
      <p className="pt-8">Underskrift _____________________________________ Datum __________________</p>
      <p>
        Bevara det underskrivna årsbokslutet tillsammans med bokföringen och bokslutsunderlagen i sju år efter
        det kalenderår då räkenskapsåret avslutades.
      </p>
    </article>
  )
}

type StatementProps = {
  periodId: string
  periodStart: string
  periodEnd: string
  companyId: string
  acknowledged: boolean
}

export function SoleTraderStatement(props: StatementProps) {
  return <StatementForm key={[props.companyId, props.periodId, props.periodStart, props.periodEnd, props.acknowledged].join(':')} {...props} />
}

function StatementForm({ periodId, periodStart, periodEnd, companyId, acknowledged }: StatementProps) {
  const [data, setData] = useState<Figures>()
  const [turnover, setTurnover] = useState('')
  const [business, setBusiness] = useState('')
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [accountsConfirmed, setAccountsConfirmed] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const allowed = acknowledged && k1Allowed(turnover, confirmed)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
  const deadline = agmDeadline(periodEnd)
  const validDate = isCalendarDate(date) && date >= periodEnd && date <= today
  const valid =
    allowed &&
    name.trim() &&
    business.trim() &&
    validDate
  const needsConfirmation = Boolean(data?.confirmations?.length) && !accountsConfirmed
  const sheet = valid && data && <Sheet data={data} name={name} date={date} business={business} />
  async function load(printButton?: HTMLButtonElement) {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ company_id: companyId, period_id: periodId, format: 'k1' })
      const res = await fetch('/api/reports/ne-bilaga?' + params, { cache: 'no-store' })
      const body = await res.json()
      if (!res.ok || body.data?.year?.id !== periodId || body.data.year.start !== periodStart || body.data.year.end !== periodEnd) {
        setData(undefined)
        setError(typeof body.error === 'string' ? body.error : 'Kontrollera uppgifterna och försök igen.')
        return
      }
      if (printButton) {
        if (needsConfirmation) return
        // A reopened year or changed amounts must not leave the old signing copy available.
        if (JSON.stringify(body.data) !== JSON.stringify(data)) {
          setData(undefined)
          setError('Årsbokslutet har ändrats. Granska de nya uppgifterna före utskrift.')
          return
        }
        const copy = document.getElementById('k1-print')
        if (copy && printButton.isConnected && printButton.closest('details')?.open) {
          // Browser menu printing cannot await a fresh read. Only the copy
          // captured during this verified print call may omit the draft label.
          copy.dataset.verified = 'true'
          try {
            window.print()
          } finally {
            delete copy.dataset.verified
          }
        }
        return
      }
      setAccountsConfirmed(false)
      setData(body.data)
    } catch {
      setData(undefined)
      setError('Årsbokslutet kunde inte hämtas. Försök igen.')
    } finally {
      setLoading(false)
    }
  }
  return (
    <section className="space-y-3 rounded-lg border p-4 text-sm">
      <h3 className="font-semibold">Årsbokslut för enskild firma</h3>
      <p>
        Färdigställ årsbokslutet senast {deadline}. NE-bilagan hör till deklarationen och är en
        separat handling.
      </p>
      <details>
        <summary>Ordinarie årsbokslut med extern färdigställning</summary>
        <p>
          Hämta resultat- och balansräkning under Generera rapporter. Komplettera med värderingsprinciper,
          anläggningsposter, långfristiga skulder, säkerheter, eventualförpliktelser och ändrade principer
          enligt BFNAR 2017:3. Datera, skriv under och arkivera handlingen med underlagen. Kontrollera först
          om årsredovisning krävs.
        </p>
      </details>
      {k1PeriodValid(periodStart, periodEnd) ? <details onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary>Förenklat årsbokslut enligt K1 för år som börjar 2026 eller senare</summary>
        <fieldset disabled={loading} className="grid min-w-0 gap-3 pt-3 [&_input]:border [&_input]:rounded [&_input]:p-1">
          <label>
            Normal årlig nettoomsättning i kr, högst 3 000 000{' '}
            <input inputMode="decimal" value={turnover} onChange={(e) => setTurnover(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Jag
            har kontrollerat att jag får använda K1, saknar årsredovisningsplikt och har tillämpat K1 för
            året.
          </label>
          {turnover && !k1Allowed(turnover, true) && (
            <p role="status">Ange beloppet i siffror med högst två decimaler. Överstiger den normala nettoomsättningen 3 000 000 kr behöver du välja ett annat regelverk.</p>
          )}
          {!acknowledged && <p>Bekräfta först avstämningen nedan.</p>}
          {allowed && (
            <>
              <label>
                Näringsidkarens namn{' '}
                <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Verksamhetens art{' '}
                <input value={business} maxLength={150} onChange={(e) => setBusiness(e.target.value)} />
              </label>
              <label>
                Datum för upprättande{' '}
                <input type="date" min={periodEnd} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              {date && !validDate && <p role="alert">Ange verkligt datum från och med balansdagen till och med i dag.</p>}
              {validDate && date > deadline && <p role="status">Datumet är efter sexmånadersfristen. Ange ändå det faktiska datumet för upprättandet.</p>}
              {!data && (
                <Button type="button" disabled={!valid || loading} onClick={() => load()}>
                  Granska årsbokslutet
                </Button>
              )}
              {error && <p role="alert">{error}</p>}
              {sheet && (
                <>
                  {sheet}
                  <p>Du ansvarar för att skriva under, datera underskriften och spara handlingen tillsammans med bokslutsunderlagen. Skriv under på papper. En elektronisk handling kräver en avancerad elektronisk underskrift utanför Nordklart.</p>
                  {Boolean(data?.confirmations?.length) && <div className="space-y-2 rounded-md border p-3">
                    <ul className="list-disc pl-5">{data?.confirmations.map(text => <li key={text}>{text}</li>)}</ul>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" checked={accountsConfirmed} disabled={loading}
                        onChange={event => setAccountsConfirmed(event.target.checked)} />
                      Jag har stämt av de markerade kontona mot bokslutsunderlagen och kontrollerat att de hör till företaget och rätt balans- eller resultatpost.
                    </label>
                  </div>}
                  <Button type="button" disabled={loading || needsConfirmation} onClick={event => load(event.currentTarget)}>Skriv ut för underskrift</Button>
                  {expanded && createPortal(
                    <div id="k1-print" className="hidden">
                      <style>
                        {`@media print {
                          body > :not(#k1-print) { display:none!important }
                          #k1-print { display:block!important }
                          #k1-print:not([data-verified="true"])::before {
                            content:"UTKAST – Använd Skriv ut för underskrift för att kontrollera bokslutet.";
                            display:block; font:bold 12pt sans-serif; margin-bottom:8pt
                          }
                          #k1-print article { font:9pt/1.15 sans-serif; overflow-wrap:anywhere; padding:0 }
                          #k1-print article>* { margin:0 0 4pt }
                          #k1-print table { width:100%; border-collapse:collapse; text-align:left }
                          #k1-print caption { text-align:left; font-weight:bold }
                          #k1-print th, #k1-print td { padding:1pt }
                          #k1-print td:last-child { text-align:right }
                          #k1-print tr { break-inside:avoid }
                          #k1-print .k1-group { break-after:avoid }
                          #k1-print p.pt-8 { padding-top:18pt }
                        }` }
                      </style>
                      {sheet}
                    </div>,
                    document.body,
                  )}
                </>
              )}
            </>
          )}
        </fieldset>
      </details> : <p>K1-utskrift saknas för den här perioden. Färdigställ årsbokslutet externt.</p>}
    </section>
  )
}
