'use client'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { ArsredovisningData } from '@/lib/bokslut/arsredovisning/types'
import { possibleCapitalShortfall, type AnnualReview } from '@/lib/bokslut/arsredovisning/ledger-review'
import { formatCurrency } from '@/lib/utils'
import type { PurchaseUse } from '@/lib/bokslut/ixbrl/k2-mapper'

const selectClass = 'mt-1 block w-full min-w-0 rounded border bg-background p-2'

export function AnnualLedgerReview({ report, framework, value, onChange }: {
  report: ArsredovisningData
  framework: 'k2' | 'k3'
  value: AnnualReview
  onChange: (value: AnnualReview) => void
}) {
  const basis = report.review_basis
  const registered = value.registered_capital_sek
  const edit = (changes: AnnualReview) => onChange({ ...value, ...changes })
  const amount = (key: 'registered_capital_sek' | 'capital_adjustment' | 'debt_due_within_five_years', label: string) => (
    <label className="block">
      {label}
      <Input type="number" step="0.01" min={0} max={1_000_000_000_000}
        id={'ar-' + key} className="mt-1 max-w-[220px] tabular-nums" value={value[key] ?? ''}
        onChange={event => edit({ [key]: event.target.value === '' ? null : event.target.valueAsNumber })} />
    </label>
  )
  return (
    <section aria-labelledby="annual-ledger-review-title" className="space-y-3 rounded-lg border p-4 text-sm">
      <h3 id="annual-ledger-review-title" className="font-semibold">Stäm av mot bokslutet</h3>
      <p>Kontrollera att bolaget är ett privat aktiebolag som redovisar i kronor. Ange beloppet på balansdagen enligt registreringsbeviset.</p>
      {amount('registered_capital_sek', 'Registrerat aktiekapital i SEK')}
      {basis && <>
        <p>På konto 2081 finns {formatCurrency(basis.booked_capital)} i aktiekapital. Bokfört eget kapital är {formatCurrency(basis.equity)}.</p>
        {(basis.booked_capital < 25000 || (registered != null && registered !== basis.booked_capital)) &&
          <p role="alert">Kontrollera registreringen och rätta eventuella bokföringsfel. Beloppen måste stämma och aktiekapitalet ska vara minst 25 000 kr.</p>}
        {framework === 'k2' && basis.deferred_tax &&
          <p role="alert">K2 tillåter inte uppskjuten skatt. Granska konton 1370, 2240 och 8940. Rätta bokföringen eller ompröva regelverket.</p>}
        {possibleCapitalShortfall(basis, value) && (
          <p role="alert">Möjlig kapitalbrist. Eget kapital understiger halva aktiekapitalet. Styrelsen ska genast bedöma om en kontrollbalansräkning krävs enligt 25 kap. 13–14 §§ aktiebolagslagen.</p>
        )}
      </>}
      {framework === 'k2' && (
        <label className="block">Kontrollbalansräkning under räkenskapsåret
          <select className={selectClass} value={value.k2_control_balance ?? ''}
            onChange={event => edit({ k2_control_balance: (event.target.value || null) as AnnualReview['k2_control_balance'] })}>
            <option value="">Ej bedömt</option>
            <option value="not_required">Behöver inte upprättas</option>
            <option value="required">Måste upprättas</option>
            <option value="prepared">Har upprättats</option>
          </select>
        </label>
      )}
      {basis && possibleCapitalShortfall(basis, value) && <>
        {amount('capital_adjustment', 'Tillåtna värdejusteringar som höjer kapitalet (kr)')}
        <label className="block">Styrelsens bedömning, underlag och eventuella justeringar
          <Textarea rows={3} maxLength={2000} value={value.capital_assessment ?? ''}
            onChange={event => edit({ capital_assessment: event.target.value })} />
        </label>
        <p>Bedömningen sparas som arbetsunderlag. Om kontrollbalansräkning krävs eller har upprättats visas det i förvaltningsberättelsen.</p>
      </>}
      {basis?.wages_without_staff && (
        <label className="block">Det finns bokförda löner men inga anställningar i personalregistret. Komplettera anställningarna eller förklara vilket löneunderlag som styrker att bolaget saknat anställda.
          <Textarea id="ar-staff-zero" rows={3} maxLength={2000} value={value.staff_zero_basis ?? ''}
            onChange={event => edit({ staff_zero_basis: event.target.value })} />
          <span className="text-muted-foreground">Ange inga personuppgifter. Förklaringen sparas som arbetsunderlag.</span>
        </label>
      )}
      {basis && (basis.long_term_debt > 0 || value.debt_due_within_five_years != null) && <>
        <p>Stäm av förfalloplanen för långfristiga skulder på {formatCurrency(basis.long_term_debt)}. Ange beloppet som förfaller efter fem år under Lagstadgade upplysningar.</p>
        {amount('debt_due_within_five_years', 'Av långfristiga skulder förfaller inom fem år (kr)')}
      </>}
      {!!basis?.funds?.length && <>
        <h4 className="font-medium">Periodiseringsfonder</h4>
        <p>Kontrollera avsättningsår och fondslag mot bokslutet och avsättning eller återföring på 8810–8819.</p>
        <ul>{basis.funds.map(f => <li key={f.account}>
          {f.account} {f.name} · Ingående {formatCurrency(f.opening)} · Utgående {formatCurrency(f.closing)}
        </li>)}</ul>
      </>}
      {!!basis?.purchases.length && <>
        <h4 className="font-medium">Hur användes inköpen?</h4>
        <p>Kontrollera mot fakturor och avtal. Klassificeringen styr årsredovisningen. Stäm även av motsvarande rader i INK2.</p>
        {basis.purchases.map(p => (
          <label key={p.account} className="block">{p.account} {p.name} · {formatCurrency(p.amount)}
            <select className={selectClass} value={value.purchase_use?.[p.account] ?? ''}
              onChange={event => {
                const uses = { ...value.purchase_use }
                if (event.target.value) uses[p.account] = event.target.value as PurchaseUse
                else delete uses[p.account]
                edit({ purchase_use: uses })
              }}>
              <option value="">{p.needs_confirmation ? 'Bekräfta användning' : /^4[02]/.test(p.account)
                ? 'Enligt BAS 2026 – handelsvaror' : 'Enligt BAS 2026 – råvaror och förnödenheter'}</option>
              <option value="resale">Handelsvaror för vidareförsäljning utan bearbetning</option>
              <option value="production">Råvaror, förnödenheter eller direkt rörlig underentreprenad</option>
              <option value="external">Övriga externa kostnader</option>
            </select>
          </label>
        ))}
      </>}
    </section>
  )
}
