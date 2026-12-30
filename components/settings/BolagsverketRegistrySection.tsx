'use client'

import { useEffect, useState } from 'react'
import { useToast } from '@/components/ui/use-toast'
import { Skeleton } from '@/components/ui/skeleton'
import { BolagsverketRegistryView, type BolagsverketDiffRow, type BolagsverketSnapshot } from './BolagsverketRegistryView'
import type { CompanySettings } from '@/types'

type SnapshotResponse = { snapshot: BolagsverketSnapshot | null }
type SyncResponse = {
  snapshot: BolagsverketSnapshot | null
  diff: BolagsverketDiffRow[]
  updatedSettings?: Partial<CompanySettings> | null
  error?: string
  code?: string
  status?: number | null
  requestId?: string | null
}

export function BolagsverketRegistrySection({
  onSettingsUpdated,
}: {
  onSettingsUpdated?: (settings: Partial<CompanySettings>) => void
}) {
  const { toast } = useToast()
  const [snapshot, setSnapshot] = useState<BolagsverketSnapshot | null>(null)
  const [diff, setDiff] = useState<BolagsverketDiffRow[]>([])
  const [readFailed, setReadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/company-registry/bolagsverket/snapshot')
      .then(async (res) => {
        if (!res.ok) throw new Error('snapshot')
        return await res.json() as SnapshotResponse
      })
      .then((payload) => {
        if (cancelled) return
        if (!payload || !('snapshot' in payload)) throw new Error('snapshot')
        setSnapshot(payload.snapshot)
      })
      .catch(() => { if (!cancelled) setReadFailed(true) })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [attempt])

  async function sync(applySafeFields = false) {
    applySafeFields ? setApplying(true) : setSyncing(true)
    try {
      const response = await fetch('/api/company-registry/bolagsverket/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applySafeFields }),
      })
      const payload = await response.json().catch(() => ({})) as SyncResponse
      if (!response.ok) {
        const details = [payload.error || 'Kunde inte hämta registeruppgifter.']
        if (payload.code) details.push(`Kod: ${payload.code}`)
        if (payload.status) details.push(`Status: ${payload.status}`)
        if (payload.requestId) details.push(`Request-ID: ${payload.requestId}`)
        throw new Error(details.join(' · '))
      }

      if (!payload.snapshot || (applySafeFields && !payload.updatedSettings)) {
        throw new Error('Uppdateringen kunde inte bekräftas.')
      }
      setSnapshot(payload.snapshot)
      setDiff(payload.updatedSettings ? [] : payload.diff ?? [])
      if (payload.updatedSettings) onSettingsUpdated?.(payload.updatedSettings)
      toast({
        title: applySafeFields ? 'Företagsuppgifter uppdaterade' : 'Uppgifter hämtade',
        description: applySafeFields ? 'Säkra fält har uppdaterats från Bolagsverket.' : 'Kontrollera eventuella skillnader innan du uppdaterar inställningarna.',
      })
    } catch (error) {
      toast({
        title: 'Bolagsverket kunde inte uppdateras',
        description: error instanceof Error ? error.message : 'Försök igen om en stund.',
        variant: 'destructive',
      })
    } finally {
      setSyncing(false)
      setApplying(false)
    }
  }

  if (readFailed) return (
    <div role="alert">
      Registerkopian kunde inte läsas.{' '}
      <button type="button" className="underline" onClick={() => {
        setLoading(true)
        setReadFailed(false)
        setAttempt(n => n + 1)
      }}>Läs igen</button>
    </div>
  )
  if (loading) return <Skeleton className="h-52 w-full rounded-lg" />

  return (
    <BolagsverketRegistryView
      snapshot={snapshot}
      diff={diff}
      loading={syncing}
      applying={applying}
      onSync={() => void sync(false)}
      onApply={() => void sync(true)}
    />
  )
}
