import { buildSieAccountRow } from '@/lib/import/account-sync'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getBASReference } from '@/lib/bookkeeping/bas-reference'
import { classifyAccount } from '@/lib/bookkeeping/account-classifier'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'

/**
 * POST /api/import/sie/create-accounts
 * Create missing accounts from SIE file definitions
 */
export const POST = withRouteContext(
  'sie_import.create_accounts',
  async (request, ctx) => {
    const { user, supabase, companyId, log, requestId } = ctx
    try {
      const body = await request.json().catch(() => null)
      const parsed = z.array(z.object({
        number: z.string().trim().regex(/^[1-8]\d{3}$/),
        name: z.string().trim().min(1),
      })).min(1).safeParse(body?.accounts)
      if (!parsed.success) {
        return errorResponseFromCode('VALIDATION_ERROR', log, {
          requestId, messageSv: 'Ange minst ett fyrsiffrigt konto i kontoklass 1–8 med namn.',
        })
      }
      const accounts = parsed.data
      const unknown = accounts.filter(account => !getBASReference(account.number))
      if (unknown.length && body.confirmCustomAccounts !== true) {
        return errorResponseFromCode('VALIDATION_ERROR', log, {
          requestId, status: 409, messageSv: 'Bekräfta klassningen av egna konton innan de skapas.',
          details: { customAccounts: unknown.map(a => ({ number: a.number, ...classifyAccount(a.number) })) },
        })
      }

      const accountsToUpsert = accounts.map(({ number, name }) =>
        buildSieAccountRow(number, name, getBASReference(number), companyId, user.id)
      )

      const batchSize = 100
      let totalCreated = 0
      for (let i = 0; i < accountsToUpsert.length; i += batchSize) {
        const batch = accountsToUpsert.slice(i, i + batchSize)
        const { data: upserted, error } = await supabase
          .from('chart_of_accounts')
          .upsert(batch, {
            onConflict: 'company_id,account_number',
            ignoreDuplicates: true,
            count: 'exact',
          })
          .select('account_number')

        if (error) {
          return errorResponseFromCode('DATABASE_QUERY_FAILED', log, {
            requestId,
            reason: error.message,
            details: { operation: 'create_sie_accounts', created: totalCreated },
          })
        }
        totalCreated += upserted?.length ?? 0
      }

      return NextResponse.json({ success: true, created: totalCreated })
    } catch (error) {
      return errorResponseFromCode('SIE_IMPORT_ACCOUNT_ACTIVATION_FAILED', log, {
        requestId,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  },
  { requireWrite: true, accessPolicy: 'sie_import' },
)
