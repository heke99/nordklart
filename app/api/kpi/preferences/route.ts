import { createClient } from '@/lib/supabase/server'
import { requireAuth } from '@/lib/auth/require-auth'
import { NextResponse } from 'next/server'
import { ALL_KPI_IDS, mergeWithDefaults } from '@/lib/reports/kpi-definitions'
import { requireCompanyId } from '@/lib/company/context'
import { requireWritePermission } from '@/lib/auth/require-write'
import type { KPIPreferences } from '@/types'

const EXTENSION_ID = 'core/kpi'
const KEY = 'preferences'

export async function GET() {
  const supabase = await createClient()
  const authResult = await requireAuth()
  if (authResult.error) return authResult.error
  const { user } = authResult
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const companyId = await requireCompanyId(supabase, user.id)

  const { data, error } = await supabase
    .from('extension_data')
    .select('value')
    .eq('company_id', companyId)
    .eq('extension_id', EXTENSION_ID)
    .eq('key', KEY)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const preferences = mergeWithDefaults((data?.value as Partial<KPIPreferences>) ?? {})
  return NextResponse.json({ data: preferences })
}

export async function PUT(request: Request) {
  const supabase = await createClient()
  const authResult = await requireAuth()
  if (authResult.error) return authResult.error
  const { user } = authResult
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const writeCheck = await requireWritePermission(supabase, user.id)
  if (!writeCheck.ok) return writeCheck.response

  const companyId = await requireCompanyId(supabase, user.id)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid preferences' }, { status: 400 })
  }
  const prefs = body as Partial<KPIPreferences>
  for (const ids of [prefs.visibleKpis, prefs.kpiOrder]) {
    if (ids !== undefined && (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !ALL_KPI_IDS.includes(id)))) {
      return NextResponse.json({ error: 'Invalid KPI list' }, { status: 400 })
    }
  }
  if (prefs.accountOverrides !== undefined && (!prefs.accountOverrides || typeof prefs.accountOverrides !== 'object' || Array.isArray(prefs.accountOverrides))) {
    return NextResponse.json({ error: 'Invalid account overrides' }, { status: 400 })
  }

  // Validate account overrides — must be 4-digit numeric strings
  if (prefs.accountOverrides) {
    for (const [kpiId, accounts] of Object.entries(prefs.accountOverrides)) {
      if (!ALL_KPI_IDS.some(id => id === kpiId) || !Array.isArray(accounts)) {
        return NextResponse.json(
          { error: `accountOverrides.${kpiId} must be an array` },
          { status: 400 }
        )
      }
      for (const acc of accounts) {
        if (typeof acc !== 'string' || !/^\d{4}$/.test(acc)) {
          return NextResponse.json(
            { error: `Invalid account number "${acc}" in ${kpiId} — must be 4 digits` },
            { status: 400 }
          )
        }
      }
    }
  }

  const merged = mergeWithDefaults(prefs)

  const { data, error } = await supabase
    .from('extension_data')
    .upsert(
      {
        user_id: user.id,
        company_id: companyId,
        extension_id: EXTENSION_ID,
        key: KEY,
        value: merged,
      },
      { onConflict: 'company_id,extension_id,key' }
    )
    .select()
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ data: data.value })
}
