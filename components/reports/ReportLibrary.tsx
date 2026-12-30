'use client'

import { useTranslations } from 'next-intl'
import { ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import { DataList } from '@/components/ui/data-list'
import { getLibrarySections, type ReportDescriptor } from '@/lib/reports/catalog'
import type { EntityType } from '@/types'

let lastReport: string | null = null

/**
 * The report library — the calm landing for /reports. Reports grouped by
 * accounting taxonomy, each section a single DataList. One report = one row =
 * one destination; no data preview, so the landing stays a fast index.
 */
export function ReportLibrary({
  entityType,
  hasEmployees,
  onOpen,
}: {
  entityType?: EntityType
  hasEmployees?: boolean
  onOpen: (slug: string) => void
}) {
  const t = useTranslations('reports')
  useEffect(() => {
    if (!lastReport) return
    document.getElementById(`library-${lastReport}`)?.focus()
    lastReport = null
  }, [])

  const sections = getLibrarySections(entityType, hasEmployees)

  return (
    <div className="space-y-8">
      {sections.map((section) => (
        <div key={section.category} className="space-y-3">
          <h2 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
            {t(section.labelKey)}
          </h2>
          <DataList>
            {section.items.map((item) => (
              <button
                key={item.slug}
                type="button"
                id={`library-${item.slug}`}
                onClick={() => {
                  lastReport = item.slug
                  onOpen(item.slug)
                }}
                className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="min-w-0 flex-1 basis-44">
                  <span className="block text-sm font-medium">{t(item.labelKey)}</span>
                  <span className="block text-xs text-muted-foreground">{t(item.descKey)}</span>
                </span>
                <EntityBadge item={item} />
                {item.params === 'calendar' && (
                  <span className="text-xs text-muted-foreground">{t('calendar_badge')}</span>
                )}
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </button>
            ))}
          </DataList>
        </div>
      ))}
    </div>
  )
}

function EntityBadge({ item }: { item: ReportDescriptor }) {
  if (item.entityType === 'enskild_firma') return <span className="rounded border px-2 py-0.5 text-xs">EF</span>
  if (item.entityType === 'aktiebolag') return <span className="rounded border px-2 py-0.5 text-xs">AB</span>
  return null
}
