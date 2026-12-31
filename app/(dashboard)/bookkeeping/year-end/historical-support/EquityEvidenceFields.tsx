import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const amounts = [
  ['opening_equity', 'Ingående eget kapital'],
  ['increases', 'Ökningar'],
  ['decreases', 'Minskningar'],
  ['current_year_result', 'Årets resultat'],
] as const

export function EquityEvidenceFields({ category }: { category: string }) {
  if (category !== 'equity') return null
  return (
    <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-4">
      <legend className="mb-2 text-sm font-medium">Förändring av eget kapital (kr)</legend>
      {amounts.map(([name, label]) => (
        <div key={name} className="space-y-1">
          <Label htmlFor={`equity-${name}`}>{label}</Label>
          <Input id={`equity-${name}`} name={name} type="number" step="0.01" required
            min={name === 'increases' || name === 'decreases' ? 0 : undefined} />
        </div>
      ))}
      <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
        Ingående eget kapital + ökningar − minskningar + årets resultat ska motsvara verifierat saldo.
        Ange minskningar utan minustecken, förlust med minustecken och 0 där belopp saknas.
      </p>
    </fieldset>
  )
}
