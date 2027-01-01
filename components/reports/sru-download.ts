export type DeclarationSelection = { periodId: string; companyId?: string | null }

export function reportEndpoint(kind: 'ink2' | 'ne-bilaga', { periodId, companyId }: DeclarationSelection) {
  const params = new URLSearchParams({ period_id: periodId })
  if (companyId) params.set('company_id', companyId)
  return `/api/reports/${kind}?${params}`
}

export async function downloadSruArchive(endpoint: string, draft: boolean) {
  const response = await fetch(endpoint + '&format=sru' + (draft ? '&allow_draft=1' : ''), { cache: 'no-store' })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.validation?.errors?.[0] || body?.blockers?.[0]?.message || body?.message || 'Kunde inte ladda ner SRU-filer.')
  }
  if (!response.headers.get('Content-Type')?.startsWith('application/zip')) {
    throw new Error('Svaret innehöll inga SRU-filer. Läs in underlaget på nytt.')
  }
  const link = document.createElement('a')
  link.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ||
    (draft ? 'SRU_UTKAST.zip' : 'INK2_SRU.zip')
  const url = URL.createObjectURL(await response.blob())
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
