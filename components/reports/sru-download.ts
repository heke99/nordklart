export type DeclarationSelection = { periodId: string; companyId?: string | null }

export function reportEndpoint(kind: 'ink2' | 'ne-bilaga', { periodId, companyId }: DeclarationSelection) {
  const params = new URLSearchParams({ period_id: periodId })
  if (companyId) params.set('company_id', companyId)
  return `/api/reports/${kind}?${params}`
}

export async function downloadSruArchive(endpoint: string, draft: boolean, options: {
  signal?: AbortSignal
  reviewId?: string
  fallbackName?: string
  onConflict?: () => void
} = {}) {
  const params = new URLSearchParams({ format: 'sru' })
  if (draft) params.set('allow_draft', '1')
  else if (options.reviewId) params.set('review_id', options.reviewId)
  const response = await fetch(endpoint + '&' + params, { cache: 'no-store', signal: options.signal })
  options.signal?.throwIfAborted()
  if (!response.ok) {
    if (response.status === 409) options.onConflict?.()
    const body = await response.json().catch(() => null)
    throw new Error(body?.validation?.errors?.[0] || body?.blockers?.[0]?.message || body?.message || 'Kunde inte ladda ner SRU-filer.')
  }
  if (!response.headers.get('Content-Type')?.startsWith('application/zip')) {
    throw new Error('Svaret innehöll inga SRU-filer. Läs in underlaget på nytt.')
  }
  const link = document.createElement('a')
  link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ||
    options.fallbackName || (draft ? 'SRU_UTKAST.zip' : 'INK2_SRU.zip')
  const blob = await response.blob()
  options.signal?.throwIfAborted()
  const url = URL.createObjectURL(blob)
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
