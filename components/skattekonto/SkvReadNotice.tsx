import Link from 'next/link'
import { skvReadErrors, type SkvReadError } from '@/lib/skatteverket/read-service'
import { Button } from '@/components/ui/button'

export function SkvReadNotice({ issue, retry, loading, label }: {
  issue: SkvReadError
  retry: () => void
  loading?: boolean
  label: string
}) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
      <span><strong>{label}.</strong> {skvReadErrors[issue]}</span>
      {issue === 'unauthorized' && <Link className="underline" href="/settings/tax">Skatteinställningar</Link>}
      <Button type="button" size="sm" variant="outline" disabled={loading} onClick={retry}>
        {loading ? 'Hämtar…' : 'Försök igen'}
      </Button>
    </div>
  )
}
