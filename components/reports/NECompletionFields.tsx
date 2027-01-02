'use client'

import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { shareSources } from '@/lib/bokslut/enskild-firma/ef-adjustments'
import {
  NE_DEPOSIT_FIELDS, NE_DEPOSIT_TYPES, NE_INPUT_FIELDS, NE_OTHER_FIELDS, NE_ROW_LABELS, neCompletionSchema,
  type NECompletion, type NECompletionInput, type NECompletionRow,
} from '@/lib/reports/ne-bilaga/completion'

// Keep partially typed amounts (including a lone minus sign) intact. A blank
// field and an explicit zero can have different meanings in the declaration.
export type NEDraft = Partial<Record<keyof NECompletionInput, string | boolean | number>>
type Change = (field: keyof NECompletionInput, value: string | boolean) => void
const amounts = [...NE_INPUT_FIELDS, ...NE_OTHER_FIELDS, ...NE_DEPOSIT_FIELDS]

export function parseNEDraft(draft: NEDraft) {
  const values = { ...draft }
  const errors = new Map<string, string>()
  for (const { key, signed } of amounts) {
    const raw = values[key]
    if (raw === undefined) continue
    const text = String(raw).trim()
    const amount = Number(text)
    if (!(signed ? /^[+-]?\d+$/ : /^\d+$/).test(text) || !Number.isSafeInteger(amount)) {
      errors.set(key, signed ? 'Ange hela kronor med rätt tecken.' : 'Ange noll eller ett positivt belopp i hela kronor.')
    } else if (Math.abs(amount) > 999_999_999_999) {
      errors.set(key, 'Ange högst tolv siffror i hela kronor.')
    } else {
      values[key] = amount
    }
  }
  const result = neCompletionSchema.safeParse(values)
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = String(issue.path[0] ?? '')
      if (!errors.has(field)) errors.set(field, issue.message)
    }
  }
  return { errors, input: result.success && !errors.size ? result.data : null }
}

const kroner = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 })
const categories = [
  ['full', 'Aktiv, fulla egenavgifter'],
  ['reduced', 'Aktiv, endast ålderspensionsavgift'],
  ['none', 'Aktiv, inga egenavgifter'],
  ['passive', 'Passiv, särskild löneskatt'],
]
const questions = {
  outsideEEA: 'Bedriver du självständig näringsverksamhet utanför EES?',
  simplified: 'Har du tillämpat reglerna om förenklat årsbokslut?',
  assisted: 'Har en uppdragstagare, till exempel en redovisningskonsult, hjälpt dig med årsbokslutet?',
  ceased: 'Har verksamheten upphört?',
  leasedCar: 'Har du dragit av kostnader för personbil eller lätt lastbil som är leasad, hyrd eller bokförd som tillgång?',
}

const groups = [
  { title: 'Bokfört resultat och justeringar', from: 12, to: 17 },
  { title: 'Gemensam verksamhet och medhjälpande make', from: 18, to: 21 },
  { title: 'Övriga justeringar och tidigare underskott', from: 22, to: 29 },
  { title: 'Räntefördelning och periodiseringsfond', from: 30, to: 35 },
  { title: 'Expansionsfond, pension och avgifter', from: 36, to: 42 },
  { title: 'Årets avdrag och resultat', from: 43, to: 48 },
]

const explanations: Partial<Record<NECompletionRow, string>> = {
  R12: 'Från bokföringen i R11',
  R17: 'R12 + R13 − R14 + R15 − R16',
  R21: 'R17 − R18 + R19 ± R20',
  R29: 'R21 − R22 + R23 − R24 − R25 + R26 + R27 − R28',
  R31: 'Alla negativa underlag räknas vid gränsen 500 000 kr. Räntan beräknas bara på firmans negativa underlag efter prövningen.',
  R33: 'R29 − R30 + R31 + R32',
  R35: 'R33 − R34',
  R39: 'Beräknas på pensionsavdraget i R38',
  R42: 'R35 − R36 + R37 − R38 − R39 + R40 − R41',
  R47: 'Positivt belopp från R42 − R43 + R44 + R45 + R46',
  R48: 'Underskott från samma beräkning. För vidare till nästa års R24.',
}

export function NECompletionFields({ draft, onChange, errors, calculation, year }: {
  draft: NEDraft
  onChange: Change
  errors: Map<string, string>
  calculation: NECompletion | null
  year: string
}) {
  const selectClass = 'mt-1 h-10 w-full rounded-lg border border-input bg-card px-2 text-sm'
  const showDeposit = Number(draft.R28) > 0 || draft.depositType || draft.natureAgreement ||
    NE_DEPOSIT_FIELDS.some(({ key }) => draft[key] !== undefined)
  const question = (key: keyof typeof questions) => (
    <label key={key} className="flex min-w-0 flex-col justify-end text-sm">
      {questions[key]}
      <select className={selectClass} value={draft[key] === undefined ? '' : draft[key] ? 'yes' : 'no'}
        onChange={event => onChange(key, event.target.value === '' ? '' : event.target.value === 'yes')}
      >
        <option value="">Ej besvarad</option>
        <option value="yes">Ja</option>
        <option value="no">Nej</option>
      </select>
    </label>
  )

  const amountInput = (field: typeof amounts[number]): ReactNode => {
    const { key, label, signed } = field
    const error = errors.get(key)
    return (
      <div key={key} className="grid items-center gap-1 border-b py-3 sm:grid-cols-[1fr_10rem] sm:gap-x-5">
        <label className="text-sm" htmlFor={`ne-${key}`}>{label}</label>
        <Input id={`ne-${key}`} type="text" inputMode={signed ? 'text' : 'numeric'}
          className="text-right tabular-nums" autoComplete="off"
          value={String(draft[key] ?? '')} placeholder={key === 'R43' ? 'Automatiskt' : ''}
          aria-invalid={Boolean(error)} aria-describedby={error ? `ne-${key}-error` : undefined}
          onChange={event => onChange(key, event.target.value)} />
        {error && <span id={`ne-${key}-error`} className="text-sm text-destructive sm:col-span-2">{error}</span>}
        {key === 'R20' && <p className="text-xs text-muted-foreground sm:col-span-2">
          Ange din andel som ett positivt belopp eller andelen till medhjälpande make med minustecken.
        </p>}
        {key === 'R28' && showDeposit && <fieldset className="min-w-0 space-y-3 rounded-md bg-muted/40 p-3 sm:col-span-2">
          <legend className="text-sm font-medium">Underlag för R28</legend>
          <label className="block text-sm">
            Kontotyp för insättningen
            <select className={selectClass} value={String(draft.depositType ?? '')}
              onChange={event => onChange('depositType', event.target.value)}>
              <option value="">Välj kontotyp</option>
              {Object.entries(NE_DEPOSIT_TYPES).filter(([value]) => value !== 'nature' || year === '2026' ||
                draft.depositType === 'nature').map(([value,label]) =>
                <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            Kontrollera att insättningen gjorts senast på deklarationsdagen. Ange överskottet före avdraget.
            R29 är redan minskat med R28. Vid flera konton krävs separat bedömning.
          </p>
          {draft.depositType === 'author' && <p className="text-xs text-muted-foreground">
            Beräkna överskottet före årets avdrag för egenavgifter. Ange minst ett jämförelseår som styrker en ökning med minst 50 procent.
          </p>}
          {(draft.depositType === 'nature' || draft.natureAgreement) && <label className="block text-sm">
            Datum då naturvårdsavtalet ingicks
            <Input type="date" min="2026-04-01" max={year + '-12-31'} value={String(draft.natureAgreement ?? '')}
              onChange={event => onChange('natureAgreement', event.target.value)} />
            <span className="text-xs text-muted-foreground">
              Gäller avtal på minst fem år från 1 april 2026. Högst 90 procent av ersättningen får dras av.
            </span>
          </label>}
          {NE_DEPOSIT_FIELDS.filter(({ key: field }) => {
            // Stale inputs stay visible so switching accounts never traps an uneditable value.
            if (draft[field] !== undefined) return true
            if (field === 'depositPaid' || field === 'depositSurplus') return true
            if (field === 'forestLimit') return draft.depositType === 'forest' || draft.depositType === 'damage'
            if (field === 'natureCompensation' || field === 'natureYears') return draft.depositType === 'nature'
            return draft.depositType === 'author'
          }).map(amountInput)}
        </fieldset>}
        {key === 'R43' && <p className="text-xs text-muted-foreground sm:col-span-2">
          Lämna tomt för automatisk beräkning eller ange ett lägre avdrag. Avdrag i beräkningen{' '}
          <strong>{calculation ? kroner.format(calculation.rows.R43) + ' kr' : '—'}</strong>
        </p>}
      </div>
    )
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Verksamhet och årsbokslut</CardTitle>
          <p className="text-sm text-muted-foreground">Välj avgiftskategori efter kontroll av dina personliga förutsättningar för {year}.</p>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Verksamhetens art
            <Input className="mt-1" maxLength={80} value={String(draft.businessDescription ?? '')}
              onChange={event => onChange('businessDescription', event.target.value)} />
          </label>
          <label className="min-w-0 text-sm">
            Avgiftskategori
            <select className={selectClass} value={String(draft.category ?? '')}
              onChange={event => onChange('category', event.target.value)}>
              <option value="">Välj kategori</option>
              {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {question('outsideEEA')}
          {question('simplified')}
          {question('assisted')}
          {question('ceased')}
          <label className="text-sm sm:col-span-2">
            Vems resultat redovisar du vid fördelning i R18 eller R19?
            <select className={selectClass} value={String(draft.shareSource ?? '')}
              onChange={event => onChange('shareSource', event.target.value)}>
              <option value="">Ingen fördelning</option>
              {Object.entries(shareSources).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            {draft.shareSource === 'jointOnly' && <span>Din NE börjar i R18 eller R19. B1–B16 och R1–R17 utelämnas.</span>}
          </label>
          <label className="text-sm sm:col-span-2">
            Personnummer för redovisningsansvarig vid gemensam verksamhet (12 siffror)
            <Input className="mt-1" autoComplete="off" inputMode="numeric" maxLength={12}
              value={String(draft.responsiblePerson ?? '')}
              onChange={event => onChange('responsiblePerson', event.target.value)} />
            <span className="text-xs text-muted-foreground">Fyll i ditt eget nummer om du är redovisningsansvarig. Lämna fältet tomt om verksamheten inte är gemensam.</span>
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Skattemässiga justeringar R12–R48</CardTitle>
          <p className="text-sm text-muted-foreground">
            Ange hela kronor utan tusentalsavgränsare. Ange även avdrag som positiva belopp.
            R20 och R41 kan ha minustecken. Beräknade rader uppdateras medan du fyller i.
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {groups.map(({ title, from, to }) => (
            <section key={from}>
              <h4 className="font-medium">{title}</h4>
              {Array.from({ length: to - from + 1 }, (_, index) => {
                const row = `R${from + index}` as NECompletionRow
                const field = NE_INPUT_FIELDS.find(item => item.key === row)
                if (field) return amountInput(field)
                return (
                  <div key={row} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">{row} {NE_ROW_LABELS[row]}</p>
                      <p className="text-xs text-muted-foreground">{draft.shareSource === 'jointOnly' && from === 12
                        ? 'Redovisas av den redovisningsansvariga' : explanations[row]}</p>
                    </div>
                    <output aria-label={row} className="font-semibold tabular-nums">
                      {calculation ? kroner.format(calculation.rows[row]) + ' kr' : '—'}
                    </output>
                  </div>
                )
              })}
            </section>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Övriga uppgifter och kontrollunderlag</CardTitle>
          <p className="text-sm text-muted-foreground">
            Använd kapitalunderlagen och föregående års deklaration. Ange även noll för kontrollerade belopp när ingen fond eller fördelning finns.
          </p>
        </CardHeader>
        <CardContent>
          {question('leasedCar')}
          {NE_OTHER_FIELDS.filter(field => field.key !== 'replacementFunds' || year === '2025').map(amountInput)}
          {calculation && <dl className="mt-4 space-y-2 rounded-md bg-muted/50 p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <dt>Sparat fördelningsbelopp till nästa år</dt>
              <dd className="font-medium tabular-nums">{kroner.format(calculation.savedAllocationClosing)} kr</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt>Expansionsfond vid årets slut</dt>
              <dd className="font-medium tabular-nums">{kroner.format(calculation.expansionClosing)} kr</dd>
            </div>
          </dl>}
        </CardContent>
      </Card>
    </>
  )
}
