'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { agmDeadline } from '@/lib/bokslut/arsredovisning/disclosure-checks'
import { k1Allowed, type k1Figures } from '@/lib/reports/ne-bilaga/k1'
import { NE_BALANCE_LABELS, NE_RUTA_LABELS } from '@/lib/reports/ne-bilaga/types'
import { Button } from '@/components/ui/button'

type Figures = ReturnType<typeof k1Figures>
const money = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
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
          <tr key={key} className="border-b">
            <th scope="row" className="pr-1">
              {key}
            </th>
            {key === 'B11' || key === 'B12' ? (
              <td colSpan={2}>
                {key === 'B11' ? 'Obeskattade reserver ingår i eget kapital' : 'Avsättningar får inte göras'}
              </td>
            ) : (
              <>
                <td>{label}</td>
                <td className="text-right whitespace-nowrap">
                  {/^R(5|6|7|8|9|10)$/.test(key) && '− '}
                  {money.format(amounts[key])}
                </td>
              </>
            )}
          </tr>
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
        {name} · {data.company.orgNumber} · {data.company.companyName}
      </p>
      <p>
        Räkenskapsår {data.year.start} – {data.year.end} · Verksamhetens art är {business}
      </p>
      <Rows title="Balansräkning" labels={NE_BALANCE_LABELS} amounts={data.balance} />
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

export function SoleTraderStatement({
  periodId,
  periodEnd,
  companyId,
  acknowledged,
}: {
  periodId: string
  periodEnd: string
  companyId: string
  acknowledged: boolean
}) {
  const [data, setData] = useState<Figures>()
  const [turnover, setTurnover] = useState('')
  const [business, setBusiness] = useState('')
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const allowed = acknowledged && k1Allowed(turnover, confirmed)
  const valid =
    allowed &&
    name.trim() &&
    business.trim() &&
    date >= periodEnd &&
    date <= new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
  const sheet = valid && data && <Sheet data={data} name={name} date={date} business={business} />
  async function load() {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ company_id: companyId, period_id: periodId, format: 'k1' })
      const res = await fetch('/api/reports/ne-bilaga?' + params, { cache: 'no-store' })
      const body = await res.json()
      if (!res.ok || body.data?.year?.id !== periodId || body.data.year.end !== periodEnd) {
        setError(typeof body.error === 'string' ? body.error : 'Kontrollera uppgifterna och försök igen.')
        return
      }
      setData(body.data)
    } catch {
      setError('Årsbokslutet kunde inte hämtas. Försök igen.')
    } finally {
      setLoading(false)
    }
  }
  return (
    <section className="space-y-3 rounded-lg border p-4 text-sm">
      <h3 className="font-semibold">Årsbokslut för enskild firma</h3>
      <p>
        Färdigställ årsbokslutet senast {agmDeadline(periodEnd)}. NE-bilagan hör till deklarationen och är en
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
      <details>
        <summary>Förenklat årsbokslut enligt K1 för år som börjar 2026 eller senare</summary>
        <div className="grid gap-3 pt-3 [&_input]:border [&_input]:rounded [&_input]:p-1">
          <label>
            Normal årlig nettoomsättning i kr, högst 3 000 000{' '}
            <input inputMode="decimal" value={turnover} onChange={(e) => setTurnover(e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Jag
            har kontrollerat att jag får använda K1, saknar årsredovisningsplikt och har tillämpat K1 för
            året.
          </label>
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
                <input type="date" min={periodEnd} value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              {!data && (
                <Button disabled={!valid || loading} onClick={load}>
                  Granska årsbokslutet
                </Button>
              )}
              {error && <p role="alert">{error}</p>}
              {sheet && (
                <>
                  {sheet}
                  <Button onClick={() => window.print()}>Skriv ut för underskrift</Button>
                  {createPortal(
                    <div id="k1-print" className="hidden">
                      <style>
                        {
                          '@media print{body > :not(#k1-print){display:none!important} #k1-print{display:block!important} #k1-print article{font:10pt/1.22 sans-serif} #k1-print tr{break-inside:avoid}}'
                        }
                      </style>
                      {sheet}
                    </div>,
                    document.body,
                  )}
                </>
              )}
            </>
          )}
        </div>
      </details>
    </section>
  )
}
