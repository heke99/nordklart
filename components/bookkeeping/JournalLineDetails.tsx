import { Input } from '@/components/ui/input'
import type { FormLine } from '@/lib/bookkeeping/edit-journal-line'

export function JournalLineDetails({ line, update }: {
  line: FormLine
  update: (key: 'tax_code' | 'cost_center' | 'project', value: string) => void
}) {
  if (!line.originalAccount) return null
  const changed = line.account_number !== line.originalAccount
  const foreign = line.currency && line.currency !== 'SEK'
  return (
    <div className="text-xs text-muted-foreground space-y-1">
      {foreign && <p>{line.amount_in_currency} {line.currency} · kurs {line.exchange_rate ?? 'saknas'}</p>}
      {changed && <p>Kontrollera momskod, kostnadsställe och projekt för det nya kontot.</p>}
      <details>
        <summary className="cursor-pointer">Kontering</summary>
        {([['tax_code', 'Momskod'], ['cost_center', 'Kostnadsställe'], ['project', 'Projekt']] as const)
          .map(([key, label]) => (
            <label key={key} className="block">{label}
              <Input value={line[key] ?? ''} onChange={event => update(key, event.target.value)} />
            </label>
          ))}
      </details>
    </div>
  )
}
