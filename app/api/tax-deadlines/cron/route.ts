import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { generateNewYearDeadlines } from '@/lib/tax/deadline-generator'
import { withCronContext } from '@/lib/api/with-cron-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'

/**
 * GET /api/tax-deadlines/cron — annual on January 2nd 00:00.
 * Generates the next year's tax deadlines for every company.
 */
export const GET = withCronContext('cron.tax_deadlines', async (_request, ctx) => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !supabaseServiceKey) {
    return errorResponseFromCode('INTERNAL_ERROR', ctx.log, {
      requestId: ctx.requestId,
      details: { reason: 'Missing Supabase configuration' },
    })
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey)
  const result = await generateNewYearDeadlines(supabase)

  const success = result.usersFailed === 0
  if (success) ctx.log.info('tax deadlines cron summary', result)
  else ctx.log.error('Tax deadlines missing for one or more companies', new Error('Incomplete tax deadline refresh'), result)
  return NextResponse.json({ success, ...result }, { status: success ? 200 : 500 })
})
