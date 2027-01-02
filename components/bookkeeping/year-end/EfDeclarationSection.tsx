'use client'

import { adjustmentLabels, basisLabels, depositTypes, fundEvents, shareSources } from '@/lib/bokslut/enskild-firma/ef-adjustments'
import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatCurrency } from '@/lib/utils'
import { getYearEndApiErrorMessage } from '@/lib/year-end/api-error'
import type { EfDeclarationPreview } from '@/lib/bokslut/enskild-firma/ef-declaration-preview'
import type { EfDeclarationPreviewInput } from '@/lib/bokslut/enskild-firma/ef-input'

interface EfDeclarationSectionProps {
  fiscalPeriodId: string
  companyId?: string | null
  periodStart: string
  periodEnd: string
  fiscalYear: number
}

const choices = {
  shareSource: {label:'Underlag för fördelning i R18 och R19', options:shareSources},
  fundEvent: {label:'Tidig återföring av fonder', options:fundEvents},
  depositType: {label:'Kontotyp vid insättning i R28', options:depositTypes},
}
const choiceKeys = Object.keys(choices) as Array<keyof typeof choices>
const fields = {
  ...adjustmentLabels,
  depositSurplus: 'Särskilt beräknat överskott före avdrag för vald kontotyp (R28)',
  authorIncome: 'Avdragsgrundande upphovsmannaintäkt för året, exklusive kontouttag och fotografiska verk (R28)',
  priorAuthorIncome: 'Jämförbar upphovsmannaintäkt föregående beskattningsår (R28)',
  earlierAuthorIncome: 'Jämförbar upphovsmannaintäkt två beskattningsår tillbaka (R28)',
  adjustmentsBeforeAllocation: 'Alternativ till R13–R28 · Nettojustering inklusive tidigare underskott',
  kapitalunderlag: 'Justerat kapitalunderlag vid föregående års slut inklusive sparat fördelningsbelopp enligt SKV 2196',
  positiveAllocationDesired: 'Önskad positiv räntefördelning (R30)',
  savedAllocation: 'Sparat positivt fördelningsbelopp vid årets ingång',
  otherNegativeCapital: 'Övriga negativa kapitalunderlag för gränsprövningen (ange med minustecken)',
  employerPaidIncome: 'Intäkter där uppdragsgivaren betalat arbetsgivaravgifter',
  employerPaidCosts: 'Tillhörande kostnader inklusive andel av gemensamma kostnader',
  pfondOpeningTotal: 'Totalt ingående saldo för periodiseringsfonder enligt tidigare deklarationer',
  pfondReversal: 'Återföring av periodiseringsfond inklusive obligatorisk del (R32)',
  pfondDesiredAmount: 'Önskad periodiseringsfond (R34, högst 30 % av R33)',
  expansionsfondKapitalunderlag: 'Justerat kapitalunderlag för expansionsfond vid årets slut',
  expansionsfondExistingBalance: 'Tidigare expansionsfond, saldo',
  expansionsfondDesiredChange: 'Ändring av expansionsfond (+ ökning, − minskning)',
  pensionIncomeBasis: 'Avdragsgrundande inkomst av aktiv näringsverksamhet för valt år (antingen detta eller föregående år)',
  pensionDeduction: 'Avdragsgillt eget pensionssparande (R38, löneskatt i R39 beräknas automatiskt)',
  pensionTaxExempt: 'Del av R38 som är undantagen från löneskatt enligt 3 § tredje stycket (normalt 0 kr)',
  priorYearSchablonavdrag: 'Föregående års medgivna schablonavdrag (R40)',
  priorYearActualCharged: 'Påförda avgifter enligt slutskattebeskedet (R41)',
  sicknessBenefit: 'Sjukpenning som hör till näringsverksamheten (R44)',
  lossStartYear: 'Startår vid allmänt avdrag för nystartad verksamhet (R45)',
  lossUsedGeneral: 'Underskott som utnyttjas som allmänt avdrag (R45)',
  lossUsedCapital: 'Underskott som utnyttjas i kapital (R46)',
  lossCapitalBasis: 'Totalt underskott som tagits i anspråk enligt underlagen för kapitalavdrag (R46, före eventuell kvotering)',
  ...basisLabels,
} satisfies Record<Exclude<keyof EfDeclarationPreviewInput, 'category' | 'pfondHistory' | keyof typeof choices>, string>

type FundKey = `pfondOpening${number}`
type Overrides = Partial<Record<keyof typeof fields | 'category' | keyof typeof choices | FundKey, string>>
function fundKeys(year: number): FundKey[] {
  return Array.from({length:6}, (_, i) => `pfondOpening${year-6+i}` as FundKey)
}
const oldKeys: Record<string, string> = {
  priorYearSchablonavdrag:'priorSchablon', priorYearActualCharged:'priorActual',
  pfondDesiredAmount:'pfondDesired', expansionsfondExistingBalance:'expansionsfondBalance',
  expansionsfondDesiredChange:'expansionsfondChange',
}

function restore(storageKey: string, year: number): Overrides {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    const values: Overrides = {}
    for (const key of ['category', ...choiceKeys, ...Object.keys(fields), ...fundKeys(year)] as Array<keyof Overrides>) {
      const value = saved[key] ?? saved[oldKeys[key]]
      if (typeof value === 'string') values[key] = value
    }
    return values
  } catch {
    return {}
  }
}

function allocationRows(balance: NonNullable<EfDeclarationPreview['allocationBalance']>) {
  return {
    'Sparat vid årets ingång': balance.opening,
    'Årets positiva fördelningsbelopp (+)': balance.earned,
    'Kvittat mot negativt fördelningsbelopp (−)': balance.offset,
    'Utnyttjat i R30 (−)': balance.used,
    'Kvar att spara till nästa år': balance.closing,
  }
}

function downloadWorkingCopy(preview: EfDeclarationPreview, values: Overrides) {
  const {period_start,period_end} = preview.fiscalPeriod
  const lines = [
    'NE · ARBETSKOPIA · FÅR INTE LÄMNAS IN',
    `Räkenskapsår ${period_start} – ${period_end}`,
    'Belopp i hela kronor.',
    '', 'Räkenskapsschema och preliminärt räkneexempel',
    ...Object.entries({...preview.balance, ...preview.rutor, ...preview.scenario})
      .map(([key,value]) => `${key}\t${value ?? 'Saknar underlag'}`),
    ...(preview.allocationBalance ? ['', 'Sparat fördelningsbelopp',
      ...Object.entries(allocationRows(preview.allocationBalance)).map(([key,value]) => `${key}\t${value}`),
    ] : []),
    '', 'Inmatade val',
    `Avgiftskategori\t${values.category ? ({full:'Aktiv',pensioner:'Enbart ålderspensionsavgift',passive:'Passiv'} as Record<string,string>)[values.category] : 'Ej angiven'}`,
    ...choiceKeys.map(key => `${choices[key].label}\t${(choices[key].options as Record<string,string>)[values[key] ?? ''] ?? 'Ej angivet'}`),
    ...Object.entries(fields).map(([key,label]) => `${label}\t${values[key as keyof Overrides] || 'Ej angivet'}`),
    '', 'Periodiseringsfonder vid årets ingång',
    ...fundKeys(Number(period_end.slice(0,4))).map(key => `${key.slice(-4)}\t${values[key] || 'Ej angivet'}`),
    ...preview.items.filter(item => item.ne_ruta === 'R32').map(item => `${item.label}. ${item.description}`),
    '', 'Återstår att kontrollera', ...preview.inputWarnings,
    ...preview.items.flatMap(item => item.warnings),
  ]
  const url = URL.createObjectURL(new Blob(['\uFEFF', lines.join('\r\n')], {type:'text/plain;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = `NE-arbetskopia-${period_start}-${period_end}.txt`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function EfDeclarationSection(props: EfDeclarationSectionProps) {
  return <EfForm key={`${props.companyId}-${props.fiscalPeriodId}-${props.periodStart}-${props.periodEnd}`} {...props} />
}

function EfForm({fiscalPeriodId,companyId,fiscalYear,periodStart,periodEnd}: EfDeclarationSectionProps) {
  const storageKey = `ef-declaration-overrides:${fiscalPeriodId}`
  const [showBasis,setShowBasis] = useState(false)
  const [values,setValues] = useState<Overrides | null>(null)
  const [preview,setPreview] = useState<EfDeclarationPreview | null>(null)
  const [error,setError] = useState<string | null>(null)
  const [storageFailed,setStorageFailed] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setValues(restore(storageKey,fiscalYear)), 0)
    return () => clearTimeout(timer)
  }, [storageKey,fiscalYear])

  useEffect(() => {
    if (!values) return
    const params = new URLSearchParams()
    if (companyId) params.set('company_id',companyId)
    for (const [key,value] of Object.entries(values)) if (value) params.set(key,value)
    const controller = new AbortController()
    async function read() {
      try {
        const res = await fetch(`/api/bookkeeping/fiscal-periods/${fiscalPeriodId}/ef-declaration?${params}`, {
          signal: controller.signal, cache:'no-store',
        })
        const body = await res.json()
        if (controller.signal.aborted) return
        if (!res.ok) {
          setError(getYearEndApiErrorMessage(body,'Kontrollera NE-uppgifterna och ange hela kronor.',res.status))
        } else if (body.data?.draft !== true || body.data.fiscalPeriod?.id !== fiscalPeriodId ||
            !body.data.fiscalPeriod?.period_start || !body.data.fiscalPeriod?.period_end ||
            !body.data.rutor || !body.data.balance || !Array.isArray(body.data?.items) || !Array.isArray(body.data?.inputWarnings)) {
          setError('NE-underlaget är ofullständigt. Försök igen.')
        } else {
          const period = body.data.fiscalPeriod
          if (period.period_start !== periodStart || period.period_end !== periodEnd) {
            setError('Räkenskapsåret har ändrats. Läs in bokslutet igen.')
            return
          }
          setPreview(body.data)
        }
      } catch {
        if (!controller.signal.aborted) setError('Kunde inte ladda NE-underlaget.')
      }
    }
    const timer = setTimeout(read,350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [companyId,fiscalPeriodId,periodStart,periodEnd,values])

  function update(key: keyof Overrides, value: string) {
    const next = {...values,[key]:value}
    setValues(next)
    setPreview(null)
    setError(null)
    try {
      localStorage.setItem(storageKey,JSON.stringify(next))
      setStorageFailed(false)
    } catch {
      setStorageFailed(true)
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">NE-bilaga {fiscalYear} · Utkast</CardTitle>
          <p className="text-sm text-muted-foreground">
            Prova dina val i hela kronor. Uppgifterna sparas lokalt i webbläsaren. Inga verifikationer skapas.
            Privata uttag, insättningar och ägarens inkomstskatt ska hållas utanför verksamhetens resultat.
          </p>
          <p className="text-sm">Det här är en separat provberäkning. Dina val förs inte över automatiskt. Fyll i och granska NE efter stängning eller under Rapporter → NE-bilaga.</p>
          {storageFailed && <p role="alert">Ändringarna kunde inte sparas i webbläsaren.</p>}
        </CardHeader>
        <CardContent>
          <fieldset disabled={!values} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ef-category">Tillämpligt schablonavdrag (R43)</Label>
              <select id="ef-category" className="border rounded-md h-9 text-sm px-2 w-full bg-background"
                value={values?.category ?? ''} onChange={(e) => update('category',e.target.value)}>
                <option value="">Välj efter kontroll av avgiftsvillkor</option>
                <option value="full">Aktiv, full avgift (25 %)</option>
                <option value="pensioner">Enbart ålderspensionsavgift (10 %)</option>
                <option value="passive">Passiv, särskild löneskatt (20 %)</option>
              </select>
            </div>
            {choiceKeys.map(key => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`ef-${key}`}>{choices[key].label}</Label>
                <select id={`ef-${key}`} className="border rounded-md h-9 text-sm px-2 w-full bg-background"
                  value={values?.[key] ?? ''} onChange={(e) => update(key,e.target.value)}>
                  <option value="">Ej bedömt</option>
                  {Object.entries(choices[key].options).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </div>
            ))}
            <p className="sm:col-span-2 text-sm">Ange positiva belopp för R13–R28 utom R20 där du själv anger tecknet.
              R17 och R21 summeras automatiskt. Om du använder nettojustering ska alla separata justeringar lämnas tomma.</p>
            {(Object.keys(fields) as Array<keyof typeof fields>).filter(key => !(key in basisLabels)).map(key => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`ef-${key}`} className="text-xs">{fields[key]}</Label>
                <Input id={`ef-${key}`} type="number" step="1" value={values?.[key] ?? ''}
                  onChange={e => update(key,e.target.value)} className="tabular-nums h-9"/>
              </div>
            ))}
            <Button type="button" variant="outline" aria-expanded={showBasis}
              aria-controls="ef-basis" onClick={() => setShowBasis(!showBasis)}>
              {showBasis ? 'Dölj underlag för R13–R28' : 'Stäm av R13–R28 mot underlag'}
            </Button>
            <div className="sm:col-span-2" id="ef-basis" hidden={!showBasis}>
              <p className="text-sm my-2">Ange belopp från separata underlag i hela kronor. Noll innebär att inget belopp finns att använda. Tomt fält innebär att gränsen inte har kontrollerats. Avdragsrätten behöver prövas separat.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {(Object.keys(basisLabels) as Array<keyof typeof basisLabels>).map(key => (
                  <div key={key} className="space-y-1">
                    <Label htmlFor={`ef-${key}`} className="text-xs">{basisLabels[key]}</Label>
                    <Input id={`ef-${key}`} type="number" step="1" min="0" value={values?.[key] ?? ''}
                      onChange={e => update(key,e.target.value)} />
                  </div>
                ))}
              </div>
            </div>
            <fieldset className="sm:col-span-2 grid gap-3 sm:grid-cols-3">
              <legend className="text-sm font-medium">Periodiseringsfonder vid årets ingång</legend>
              <p className="sm:col-span-3 text-sm text-muted-foreground">
                Ange kvarvarande belopp per avsättningsår. Fyll i alla sex år med noll för år utan fond.
                Lämna R32 tom för automatisk återföring av det obligatoriska beloppet. Vid avslut utan övertagande krävs alla sex år samt expansionsfondens saldo.
              </p>
              {fundKeys(fiscalYear).map(key => (
                <div key={key} className="space-y-1">
                  <Label htmlFor={`ef-${key}`}>Avsatt {key.slice(-4)} (kr)</Label>
                  <Input id={`ef-${key}`} type="number" step="1" min="0" value={values?.[key] ?? ''}
                    onChange={e => update(key,e.target.value)} />
                </div>
              ))}
            </fieldset>
          </fieldset>
        </CardContent>
      </Card>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!preview && !error && <p role="status">Beräknar utkast…</p>}
      {preview && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Bokfört resultat R11 · {formatCurrency(preview.bookedSurplus)}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <details>
              <summary className="cursor-pointer">Visa räkenskapsschema R1–R11 och B1–B16</summary>
              <Amounts rows={{...preview.rutor,...preview.balance}}/>
            </details>
            {values && preview.scenario?.R47 != null && preview.scenario.R48 != null && (
              <div className="space-y-2">
                <Button type="button" variant="outline" onClick={() => downloadWorkingCopy(preview,values)}>
                  Hämta NE-arbetskopia (.txt)
                </Button>
                <p className="text-sm">Arbetskopian innehåller dina val, beräkningar och kvarstående frågor. Den kan inte lämnas in till Skatteverket.</p>
              </div>
            )}
            <h4 className="font-medium">Återstår att kontrollera</h4>
            <ul className="list-disc pl-5 text-sm space-y-1">
              {preview.inputWarnings.map((w,i) => <li key={i}>{w}</li>)}
            </ul>
            {preview.scenario && <>
              <h4 className="font-medium">Preliminärt räkneexempel</h4>
              <Amounts rows={preview.scenario}/>
              {preview.allocationBalance && <>
                <h4 className="font-medium">Sparat fördelningsbelopp</h4>
                <Amounts rows={allocationRows(preview.allocationBalance)}/>
                <p className="text-sm">Stäm av det kvarvarande beloppet mot NE. Det förs inte automatiskt över till nästa år.</p>
              </>}
              {preview.items.map(item => (
                <div key={`${item.kind}-${item.label}`} className="text-sm">
                  <strong>{item.ne_ruta} · {item.label}</strong>
                  <p>{item.description}</p>
                  {item.warnings.map((w,i) => <p key={i}>{w}</p>)}
                </div>
              ))}
            </>}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function Amounts({rows}: {rows:Record<string,number | null>}) {
  return <dl className="divide-y text-sm">
    {Object.entries(rows).map(([row,value]) => (
      <div key={row} className="flex justify-between gap-2 py-1">
        <dt>{row}</dt>
        <dd className="tabular-nums">{value === null ? 'Saknar underlag' : formatCurrency(value)}</dd>
      </div>
    ))}
  </dl>
}
