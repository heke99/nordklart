import { createClient } from '@supabase/supabase-js'
import type { Asset } from '@/types'

type Schedule = { planned_depreciation: number; entry?: { id: string; entry_date: string; status: string; reversed_by_id: string | null } }

/** Run SDK filters locally, with no network or writes. */
export function makeSupabaseForDispose(
  asset: Asset,
  schedules: Schedule[],
  adjustments: unknown[] = [],
  periodYear = 2026,
) {
  const supabase = createClient('http://127.0.0.1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async input => {
        const { pathname, searchParams } = new URL(String(input))
        if (searchParams.get('company_id') !== 'eq.' + asset.company_id) throw new Error('Fel företag')
        if (pathname.endsWith('/assets')) return Response.json([asset])
        if (pathname.endsWith('/fiscal_periods')) {
          return Response.json({ id: 'fp', period_start: `${periodYear}-01-01`, period_end: `${periodYear}-12-31` })
        }
        if (pathname.endsWith('/journal_entries')) return Response.json(adjustments)
        if (!pathname.endsWith('/depreciation_schedules')) throw new Error('Oväntad tabell')
        const rows = schedules.map((schedule, index) => {
          const entry = schedule.entry ?? {
            id: 'v' + index, status: 'posted', entry_date: asset.acquisition_date, reversed_by_id: null,
          }
          return { ...schedule, entry, asset_id: asset.id, id: 's' + index, journal_entry_id: entry.id }
        })
        if (searchParams.get('fiscal_period_id') === 'eq.fp') {
          return Response.json(rows.filter(row => row.entry.entry_date.startsWith(String(periodYear))))
        }
        if (searchParams.get('asset_id') !== 'eq.' + asset.id) throw new Error('Fel tillgång')
        return Response.json(rows)
      },
    },
  })
  return { supabase }
}
