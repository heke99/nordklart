import { ok } from '@/lib/api/v1/response'
import { reportQueries, reportResponses } from '@/lib/api/v1/report-contracts'
import { registerEndpoint } from '@/lib/api/v1/registry'
import { withApiV1 } from '@/lib/api/v1/with-api-v1'
import { v1ErrorResponseFromCode } from '@/lib/api/v1/errors'
import { safeGenerate } from '@/lib/api/v1/report-period'
import { calculateVatDeclaration, VatFiscalPeriodNotFound } from '@/lib/reports/vat-declaration'

const reverseCharge = {
  ruta20: 0, ruta21: 0, ruta22: 0, ruta23: 0, ruta24: 0, ruta30: 0, ruta31: 0, ruta32: 0,
}
const sales = {
  ruta05: 1000, ruta06: 0, ruta07: 0, ruta10: 250, ruta11: 0, ruta12: 0, ruta39: 0, ruta40: 0,
}

registerEndpoint({
  operation: 'reports.vat-declaration',
  method: 'GET',
  path: '/api/v1/companies/:companyId/reports/vat-declaration',
  summary: 'Swedish VAT declaration (momsdeklaration) for a period.',
  description:
    'Calculates Swedish VAT boxes from posted ledger movements, including reversals. The result includes the inclusive date range, numeric boxes, a breakdown and reconciliation. This read-only report does not file a declaration. For April 2026 append `?period_type=monthly&year=2026&period=4`.',
  useWhen:
    'Reviewing the period and reconciling VAT before filing or building a VAT dashboard.',
  doNotUseFor:
    'Submitting a declaration, determining tax treatment or validating individual invoices.',
  pitfalls: [
    '`period_type`, `year` and `period` are required. Use monthly with 1–12, quarterly with 1–4 or yearly with 1.',
    'For yearly VAT pass `fiscal_period_id` from GET /fiscal-periods and the year in which that fiscal year ends. Omitting the ID uses January–December and may miss or include movements for a non-calendar, short or extended year.',
    '`accounting_method` is accepted for compatibility. Ledger posting dates determine the reporting period.',
    'Box 35 covers EU goods, 39 EU services, 36 exported goods and 40 other services supplied abroad. Boxes 20–24 hold purchase bases, 30–32 reverse-charge VAT, 50 the import base and 60–62 import VAT.',
    'Box 49 = (10+11+12+30+31+32+60+61+62) − 48. A positive amount is payable and a negative amount is refundable.',
    'Review unmapped accounts and any EU accounts listed in reconciliation.eu_accounts_to_review before filing. Accounts 3107 and 3109 require separate review for triangular trade and are not assigned to box 38 automatically.',
  ],
  example: {
    response: {
      data: {
        period: { type: 'monthly', year: 2026, period: 4, start: '2026-04-01', end: '2026-04-30' },
        rutor: {
          ...sales, ...reverseCharge, ruta08: 0, ruta35: 0, ruta36: 0, ruta37: 0, ruta38: 0,
          ruta41: 0, ruta42: 0, ruta48: 0, ruta49: 250, ruta50: 0, ruta60: 0, ruta61: 0, ruta62: 0,
        },
        invoiceCount: 1,
        transactionCount: 0,
        breakdown: {
          invoices: { ...sales, base25: 1000, base12: 0, base6: 0 },
          transactions: { ruta48: 0 }, receipts: { ruta48: 0 }, reverseCharge,
        },
        reconciliation: {
          gl_balances: { '2611': 250 }, unmapped_accounts: [], eu_accounts_to_review: [], rutor_match_gl: true,
        },
      },
      meta: { request_id: 'req_example', api_version: '2026-05-12' },
    },
  },
  scope: 'reports:read',
  risk: 'low',
  idempotent: true,
  reversible: false,
  dryRunSupported: false,
  request: { query: reportQueries['vat-declaration'] },
  response: { success: reportResponses['vat-declaration'] },
})

export const GET = withApiV1<{ params: Promise<{ companyId: string }> }>(
  'reports.vat-declaration',
  async (request, ctx) => {
    const { searchParams } = new URL(request.url)
    const rawYear = searchParams.get('year') ?? ''
    const rawPeriod = searchParams.get('period') ?? ''
    const filters = reportQueries['vat-declaration'].safeParse({
      period_type: searchParams.get('period_type'),
      year: /^\d{4}$/.test(rawYear) ? Number(rawYear) : NaN,
      period: /^\d{1,2}$/.test(rawPeriod) ? Number(rawPeriod) : NaN,
      accounting_method: searchParams.get('accounting_method') ?? undefined,
      fiscal_period_id: searchParams.get('fiscal_period_id') ?? undefined,
    })
    if (!filters.success) {
      return v1ErrorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        details: {
          issues: filters.error.issues.map((i) => ({
            field: i.path.join('.'),
            message: i.message,
          })),
        },
      })
    }
    const { period_type, year, period, accounting_method, fiscal_period_id } = filters.data

    const gen = await safeGenerate(
      () =>
        calculateVatDeclaration(
          ctx.supabase,
          ctx.companyId!,
          period_type,
          year,
          period,
          accounting_method,
          { fiscalPeriodId: fiscal_period_id },
        ).catch(error => {
          if (error instanceof VatFiscalPeriodNotFound) return null
          throw error
        }),
      { log: ctx.log, requestId: ctx.requestId, reportName: 'vat-declaration' },
    )
    if (!gen.ok) return gen.response
    if (!gen.result) {
      return v1ErrorResponseFromCode('NOT_FOUND', ctx.log, {
        requestId: ctx.requestId,
        details: { resource: 'fiscal_period', id: fiscal_period_id },
      })
    }

    // Validate the same company-scoped period the calculator actually read.
    if (fiscal_period_id && gen.result.period.end.slice(0, 4) !== String(year)) {
      return v1ErrorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        details: { field: 'year', message: 'Use the year in which the selected fiscal period ends.' },
      })
    }
    return ok(gen.result, { requestId: ctx.requestId })
  },
)
