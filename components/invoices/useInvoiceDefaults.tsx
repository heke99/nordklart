'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Button } from '@/components/ui/button'

// Both invoice editors depend on the complete projection, including the
// accounting method and rounding. Missing settings must not silently default.
export async function readInvoiceDefaults(supabase: SupabaseClient, companyId: string, signal: AbortSignal) {
  const { data, error } = await supabase
    .from('company_settings')
    .select('invoice_default_days, invoice_default_notes, default_our_reference, clearing_number, account_number, bankgiro, accounting_method, ore_rounding, logo_url, vat_registered')
    .eq('company_id', companyId)
    .abortSignal(signal)
    .single()
  if (error || !data) throw new Error('Invoice settings unavailable')
  return data
}

export function useInvoiceDefaults(
  supabase: SupabaseClient,
  companyId: string | undefined,
  apply: (data: Awaited<ReturnType<typeof readInvoiceDefaults>>) => void,
) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ companyId: string; attempt: number; failed: boolean }>()
  const onLoaded = useEffectEvent(apply)
  useEffect(() => {
    if (!companyId) return
    const controller = new AbortController()
    const { signal } = controller
    readInvoiceDefaults(supabase, companyId, signal).then(data => {
      if (signal.aborted) return
      onLoaded(data)
      setResult({ companyId, attempt, failed: false })
    }).catch(() => {
      if (!signal.aborted) setResult({ companyId, attempt, failed: true })
    })
    return () => controller.abort()
  }, [supabase, companyId, attempt])
  const loaded = result && result.companyId === companyId && result.attempt === attempt
  return { loading: !loaded, failed: loaded && result.failed, retry: () => setAttempt(n => n + 1) }
}

export function InvoiceDefaultsError({ retry }: { retry: () => void }) {
  const t = useTranslations('invoice_editor')
  const common = useTranslations('common')
  return (
    <div role="alert" className="space-y-3">
      <p>{t('load_defaults_failed')}</p>
      <Button type="button" onClick={retry}>{common('retry')}</Button>
    </div>
  )
}
