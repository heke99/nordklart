'use client'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export function DispositionReview({ value, onChange, proposal, saving }: {
  value: string
  onChange: (value: string) => void
  proposal?: string | null
  saving: boolean
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="ar-rd">Resultatdisposition</Label>
      <Textarea id="ar-rd" value={value} onChange={(e) => onChange(e.target.value)} rows={3} disabled={saving} />
      {proposal && value !== proposal && (
        <details className="text-sm">
          <summary className="cursor-pointer">Jämför med aktuellt förslag i hela kronor</summary>
          <p className="my-2 whitespace-pre-wrap break-words">{proposal}</p>
          <Button type="button" variant="outline" disabled={saving} onClick={() => onChange(proposal)}>
            Ersätt texten i utkastet
          </Button>
        </details>
      )}
      {proposal && <p className="text-xs text-muted-foreground">Granska förslaget innan du sparar.</p>}
    </div>
  )
}
