'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'

export default function CompleteCoreOnboardingButton({
  href = '/app',
  label = 'Öppna översikten',
}: {
  href?: string
  label?: string
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function complete() {
    setError(null)
    startTransition(async () => {
      const failure = 'Kunde inte öppna arbetsytan just nu.'
      const response = await fetch('/api/onboarding/complete-core', { method: 'POST' }).catch(() => null)
      const body = await response?.json().catch(() => null)
      const target = body?.data?.dashboard_href
      if (!response?.ok || typeof target !== 'string' || !target.trim()) {
        setError(typeof body?.error === 'string' && body.error.trim() ? body.error : failure)
        return
      }
      // Older database versions always return /app. Preserve the target
      // displayed on the button while the matching RPC rolls out.
      router.push(target === '/app' ? href : target)
    })
  }

  return (
    <div className="space-y-2">
      <Button type="button" onClick={complete} disabled={pending} className="h-auto max-w-full whitespace-normal [overflow-wrap:anywhere]">
        {pending ? 'Öppnar…' : label}
        <ArrowRight className="ml-2 h-4 w-4" />
      </Button>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  )
}
