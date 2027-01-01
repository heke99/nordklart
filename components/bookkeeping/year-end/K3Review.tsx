'use client'

import { Textarea } from '@/components/ui/textarea'
import type { ArsredovisningData } from '@/lib/bokslut/arsredovisning/types'
import type { FrameworkAssessmentInput } from '@/lib/bokslut/arsredovisning/framework-assessment'
import { K3_SCOPE_DESCRIPTION, k3ReviewIssues, type K3Review } from '@/lib/bokslut/arsredovisning/k3-review'
import { formatCurrency } from '@/lib/utils'

const checks = {
  opening_balance_reviewed: 'Jag har stämt av ingående balanser och eventuell ingångsbalansräkning enligt kapitel 35.',
  components_reviewed: 'Jag har kontrollerat betydande komponenter, nyttjandeperioder och avskrivningar enligt kapitel 17.',
  deferred_tax_reviewed: 'Jag har granskat temporära skillnader, underskottsavdrag och uppskjuten skatt enligt kapitel 29.',
  adjustments_booked: 'Jag har kontrollerat att nödvändiga K3-justeringar är bokförda i rätt period.',
  disclosures_reviewed: 'Jag har kontrollerat att förvaltningsberättelsen och noterna innehåller alla väsentliga upplysningar.',
}

const notes = {
  ownership_and_changes: 'Ägare med mer än tio procent, ägarförändringar, externa faktorer och särskilda omständigheter',
  accounting_policies: 'Bolagets redovisnings- och värderingsprinciper enligt K3',
  transition_changes: 'Ändrade principer och påverkan på jämförbarheten vid övergång till K3',
  transition_reliefs: 'Lättnader och eventuella poster som inte har räknats om enligt kapitel 35',
  deferred_tax_disclosure: 'Förklaring av uppskjuten skatt och dess underlag',
  additional_disclosures: 'Övriga upplysningar som behöver ingå i noterna',
}

export function K3ReviewFields({ report, assessment, value, onChange }: {
  report: ArsredovisningData
  assessment: FrameworkAssessmentInput
  value: K3Review
  onChange: (value: K3Review) => void
}) {
  const tax = report.k3_tax
  const issues = k3ReviewIssues({ ...report, accounting_framework: 'k3', framework_assessment: assessment, k3_review: value })
  const selectClass = 'mt-1 block w-full min-w-0 rounded border bg-background p-2'
  function edit(changes: K3Review) {
    onChange({ ...value, disclosures_reviewed: false, ...changes })
  }
  function note(key: keyof typeof notes) {
    return <label className="block">
      {notes[key]}
      <Textarea className="mt-1" id={`k3-${key}`} rows={4} maxLength={10000} value={value[key] ?? ''}
        onChange={event => edit({ [key]: event.target.value })} />
    </label>
  }

  return (
    <section id="annual-k3-review" aria-labelledby="annual-k3-title" tabIndex={-1}
      className="scroll-mt-20 space-y-4 rounded-lg border p-4 text-sm">
      <h3 id="annual-k3-title" className="font-semibold">Granska årsredovisningen enligt K3</h3>
      <p>{K3_SCOPE_DESCRIPTION}</p>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={value.supported_scope_confirmed === true}
          onChange={event => edit({ supported_scope_confirmed: event.target.checked })} />
        Bolaget och årets transaktioner ryms inom det beskrivna K3-stödet.
      </label>
      <label className="block">
        Tillämpar bolaget K3 för första gången?
        <select className={selectClass} value={String(value.first_application ?? '')}
          onChange={event => edit({ first_application: event.target.value === '' ? null : event.target.value === 'true' })}>
          <option value="">Ej angivet</option>
          <option value="true">Ja</option>
          <option value="false">Nej</option>
        </select>
      </label>
      {(value.first_application || assessment.priorK2) && <>
        <p>Kontrollera ingångsbalansräkningen per {report.fiscal_period.period_start}. Beskriv övergången i noterna.
          Ange uttryckligen om det saknas lättnader eller poster som inte räknats om.</p>
        {note('transition_changes')}
        {note('transition_reliefs')}
      </>}
      <label className="block">
        Kontrollbalansräkning
        <select className={selectClass} value={value.control_balance ?? ''}
          onChange={event => edit({ control_balance: (event.target.value || null) as K3Review['control_balance'] })}>
          <option value="">Ej bedömt</option>
          <option value="not_required">Behöver inte upprättas</option>
          <option value="required">Måste upprättas</option>
          <option value="prepared">Har upprättats</option>
        </select>
      </label>
      <p className="text-muted-foreground">Följande texter tas med i årsredovisningen. Ange förhållanden som gäller bolaget under det valda året.</p>
      {note('ownership_and_changes')}
      {note('accounting_policies')}
      <h4 className="font-medium">Uppskjuten skatt</h4>
      {tax ? (
        <dl className="space-y-2 rounded-md bg-muted/50 p-3">
          {([
            ['Skattefordran vid årets början', tax.openingAsset],
            ['Skattefordran vid årets slut', tax.closingAsset],
            ['Avsättning vid årets början', tax.openingProvision],
            ['Avsättning vid årets slut', tax.closingProvision],
            ['Årets uppskjutna skattekostnad', tax.expense],
          ] as const).map(([label, amount]) => (
            <div key={label} className="flex flex-wrap justify-between gap-2">
              <dt>{label}</dt><dd className="tabular-nums">{formatCurrency(amount)}</dd>
            </div>
          ))}
        </dl>
      ) : <p>Spara K3-granskningen för att läsa in bokförda belopp och stämma av dem.</p>}
      <p>Stäm av mot konton för uppskjuten skatt. Särredovisa inte skatten på obeskattade reserver i juridisk person.</p>
      {note('deferred_tax_disclosure')}
      {note('additional_disclosures')}
      <h4 className="font-medium">Kontroll mot bokslutet</h4>
      <p>Markeringarna sparar din granskning. Gör eventuella rättelser i bokföringen innan du bekräftar.</p>
      {(Object.keys(checks) as (keyof typeof checks)[]).map(key => (
        <label key={key} className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={value[key] === true}
            onChange={event => onChange({ ...value, [key]: event.target.checked })} />
          {checks[key]}
        </label>
      ))}
      {issues.length > 0 && <div className="space-y-1">
        <p className="font-medium">Kvar i K3-granskningen</p>
        <ul className="list-disc space-y-1 pl-5">{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
      </div>}
      <p className="text-muted-foreground">Spara med knappen Spara texten. Kontrollera sedan resultatdispositionen, PDF-utkastet och återstående kontroller före låsning.</p>
    </section>
  )
}
