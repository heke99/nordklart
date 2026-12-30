import { NextResponse } from 'next/server'
import { saveMappings } from '@/lib/import/sie-import'
import { z } from 'zod'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'

export const GET = withRouteContext(
  'sie_import.mappings.list',
  async (_request, ctx) => {
    const { supabase, companyId, log, requestId } = ctx
    const { data, error } = await supabase
      .from('sie_account_mappings')
      .select('*')
      .eq('company_id', companyId)
      .order('source_account')
    if (error) return errorResponseFromCode('DATABASE_QUERY_FAILED', log, { requestId, reason: error.message })
    return NextResponse.json({ data: data ?? [] })
  },
  { accessPolicy: 'sie_import' },
)

export const POST = withRouteContext(
  'sie_import.mappings.save',
  async (request, ctx) => {
    const { supabase, companyId, user, log, requestId } = ctx
    const body = await request.json().catch(() => null)
    const parsed = z.array(z.object({
      sourceAccount: z.string().trim().min(1),
      sourceName: z.string().default(''),
      targetAccount: z.string().trim().regex(/^\d{4}$/),
      targetName: z.string().default(''),
      confidence: z.number().min(0).max(1).default(1),
      matchType: z.enum(['exact', 'name', 'class', 'manual', 'bas_range']).default('manual'),
      isOverride: z.boolean().default(false),
    })).min(1).safeParse(body?.mappings)
    if (!parsed.success || new Set(parsed.data.map(m => m.sourceAccount)).size !== parsed.data.length) {
      return errorResponseFromCode('VALIDATION_ERROR', log, { requestId, messageSv: 'Ange unika källkonton och fyrsiffriga målkonton.' })
    }
    try {
      const saved = await saveMappings(supabase, companyId, parsed.data, user.id)
      return NextResponse.json({ success: true, saved })
    } catch (error) {
      return errorResponseFromCode('DATABASE_QUERY_FAILED', log, {
        requestId,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  },
  { requireWrite: true, accessPolicy: 'sie_import' },
)

export const PUT = withRouteContext(
  'sie_import.mappings.update',
  async (request, ctx) => {
    const { user, supabase, companyId, log, requestId } = ctx
    const body = await request.json().catch(() => null)
    const sourceAccount = typeof body?.sourceAccount === 'string' ? body.sourceAccount.trim() : ''
    const targetAccount = typeof body?.targetAccount === 'string' ? body.targetAccount.trim() : ''
    if (!sourceAccount || !/^\d{4}$/.test(targetAccount)) {
      return errorResponseFromCode('VALIDATION_ERROR', log, { requestId, details: { reason: 'Källkonto och fyrsiffrigt målkonto krävs.' } })
    }
    const { data, error } = await supabase
      .from('sie_account_mappings')
      .upsert({
        user_id: user.id,
        company_id: companyId,
        source_account: sourceAccount,
        target_account: targetAccount,
        confidence: 1,
        match_type: 'manual',
      }, { onConflict: 'company_id,source_account' })
      .select()
      .single()
    if (error) return errorResponseFromCode('DATABASE_QUERY_FAILED', log, { requestId, reason: error.message })
    return NextResponse.json({ data })
  },
  { requireWrite: true, accessPolicy: 'sie_import' },
)

export const DELETE = withRouteContext(
  'sie_import.mappings.delete',
  async (request, ctx) => {
    const { supabase, companyId, log, requestId } = ctx
    const sourceAccount = new URL(request.url).searchParams.get('sourceAccount')
    let query = supabase.from('sie_account_mappings').delete().eq('company_id', companyId)
    if (sourceAccount) query = query.eq('source_account', sourceAccount)
    const { error } = await query
    if (error) return errorResponseFromCode('DATABASE_QUERY_FAILED', log, { requestId, reason: error.message })
    return NextResponse.json({ success: true })
  },
  { requireWrite: true, accessPolicy: 'sie_import' },
)
