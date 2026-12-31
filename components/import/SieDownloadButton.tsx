'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function SieDownloadButton({ periodId, excludeClosing, disabled }: {
  periodId: string | null
  excludeClosing: boolean
  disabled: boolean
}) {
  const t = useTranslations('import')
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'export_sie_changed' | 'export_sie_failed' | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  async function download() {
    if (!periodId || disabled || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(null)
    try {
      const params = new URLSearchParams({ period_id: periodId })
      if (excludeClosing) params.set('exclude_closing', 'true')
      const response = await fetch('/api/reports/sie-export?' + params, {
        signal: controller.signal, cache: 'no-store', redirect: 'error',
      })
      if (controller.signal.aborted) return
      if (response.status === 409) {
        const body = await response.json()
        if (controller.signal.aborted) return
        // Preserve the status-only response while respecting explicit conflicts
        // from the route wrapper that do not indicate a changed ledger.
        const code = body?.code ?? body?.error?.code
        setError(code == null || code === 'SIE_EXPORT_CHANGED' ? 'export_sie_changed' : 'export_sie_failed')
        return
      }
      if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== 'application/octet-stream') {
        throw new Error('Unexpected SIE response')
      }
      const file = await response.blob()
      if (controller.signal.aborted) return
      if (!file.size) throw new Error('Empty SIE response')
      const link = document.createElement('a')
      const url = URL.createObjectURL(file)
      try {
        link.href = url
        link.download = 'export_' + periodId + '.se'
        link.click()
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
    } catch {
      if (!controller.signal.aborted) setError('export_sie_failed')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
      active.current = null
    }
  }

  return (
    <div>
      <Button type="button" onClick={download} disabled={!periodId || disabled || busy}
        aria-busy={busy} className="w-full sm:w-auto">
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
        {t(busy ? 'export_sie_busy' : 'export_sie_button')}
      </Button>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{t(error)}</p>}
    </div>
  )
}
