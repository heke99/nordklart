import { AnnualReviewSchema } from '@/lib/bokslut/arsredovisning/ledger-review'
import { roundOre } from '@/lib/money'
import { K3ReviewSchema } from '@/lib/bokslut/arsredovisning/k3-review'
import { certificateRole, invalidCertificateRole } from '@/lib/bokslut/arsredovisning/signing-roles'
import { parentOrgNumber } from '@/lib/bokslut/arsredovisning/parent-disclosure'
import { frameworkHistoryProblem } from '@/lib/bokslut/arsredovisning/framework-history'
import { FrameworkAssessmentSchema, assessFramework } from '@/lib/bokslut/arsredovisning/framework-assessment'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { validateBody } from '@/lib/api/validate'
import {
  getNarrative,
  upsertNarrative,
} from '@/lib/bokslut/arsredovisning/narrative-service'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'
import { stripAnnualReportControlCharacters } from '@/lib/bokslut/arsredovisning/format'

const sanitizedText = (max: number) =>
  z
    .string()
    .max(max)
    .transform(stripAnnualReportControlCharacters)

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) => {
      const date = new Date(`${value}T00:00:00Z`)
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    },
    { message: 'Invalid calendar date' },
  )

const PostSchema = z.object({
  // Match the DB CHECK lengths exactly so a payload that would fail at the
  // storage layer instead returns a clean 400 here. Free-text fields are
  // rendered verbatim into the årsredovisning PDF, so we strip ASCII
  // control bytes (NUL, ESC, etc.) at the schema layer — otherwise a
  // tampered payload could corrupt PDF output or hide content from auditors.
  description: sanitizedText(4000).nullable().optional(),
  k3_review: K3ReviewSchema.nullish(),
  annual_review: AnnualReviewSchema.nullish(),
  framework_assessment: FrameworkAssessmentSchema.optional(),
  report_framework: z.enum(['k2','k3']).optional(),
  turnover_comment: sanitizedText(4000).nullable().optional(),
  important_events: sanitizedText(4000).nullable().optional(),
  events_after_balance_sheet: sanitizedText(4000).nullable().optional(),
  report_legal_name: sanitizedText(200).nullable().optional(),
  report_registered_office: sanitizedText(100).nullable().optional(),
  prior_legal_name: sanitizedText(200).nullable().optional(),
  in_liquidation: z.boolean().nullable().optional(),
  resultatdisposition: sanitizedText(2000).nullable().optional(),
  // ISO YYYY-MM-DD per the DATE column; null clears it. Validate as a
  // real calendar date (not just regex) so '2024-13-99' returns 400 from
  // the API instead of bubbling up as a Postgres 500.
  report_date: isoDate.nullable().optional(),
  agm_date: isoDate.nullable().optional(),
  agm_accounts_adopted: z.boolean().nullable().optional(),
  agm_result_disposition_decision: sanitizedText(2000).nullable().optional(),
  certificate_signer_name: sanitizedText(200).nullable().optional(),
  certificate_signer_role: sanitizedText(100)
    .refine(value => Boolean(certificateRole(value)), { message: invalidCertificateRole })
    .nullable().optional(),
  certificate_signed_at: isoDate.nullable().optional(),
  // Disclosure fields per ÅRL 5:13-15 § + BFNAR koncernförhållanden. All
  // optional. Null clears the disclosure and requires reconfirmation.
  // Cap at 1 trillion SEK — well above any realistic Swedish company's
  // long-term debt (Volvo Group ~500 G SEK), prevents overflow in PDF
  // formatting and downstream numeric handling.
  long_term_debt_over_five_years: z
    .number()
    .min(0)
    .max(1_000_000_000_000)
    .refine(n => roundOre(n) === n)
    .nullable()
    .optional(),
  securities_pledged: sanitizedText(4000).nullable().optional(),
  contingent_liabilities: sanitizedText(4000).nullable().optional(),
  parent_company_name: sanitizedText(200).nullable().optional(),
  // ÅRL 5:21 also mentions personnummer. They are outside this form's scope.
  parent_company_org_number: z
    .union([
      z.literal(''),
      z.string().regex(parentOrgNumber, {
        message: 'Ogiltigt organisationsnummer (NNNNNN-NNNN, ej personnummer)',
      }),
    ])
    .nullable()
    .optional(),
  parent_company_city: sanitizedText(100).nullable().optional(),
})

export const GET = withRouteContext(
  'period.arsredovisning_narrative_get',
  async (_request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, id, {
        operation: 'period.arsredovisning_narrative_get',
        requestId,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)

      // Mirror the POST handler's period-ownership pre-check so a valid
      // JWT for company A can't probe / enumerate company B's period IDs
      // through this endpoint.
      const { data: period } = await supabase
        .from('fiscal_periods')
        .select('id')
        .eq('id', id)
        .eq('company_id', companyId)
        .maybeSingle()
      if (!period) {
        return errorResponseFromCode('PERIOD_NOT_FOUND', log, { requestId })
      }
      const data = await getNarrative(supabase, companyId, id)
      return NextResponse.json({ data })
    } catch (err) {
      return errorResponse(err, log, { requestId })
    }
  },
  { allowRequestedCompany: true },
)

export const POST = withRouteContext(
  'period.arsredovisning_narrative_post',
  async (request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    const validation = await validateBody(request, PostSchema)
    if (!validation.success) return validation.response
    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, id, {
        operation: 'period.arsredovisning_narrative_post',
        requestId,
        requireWrite: true,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)

      // The ledger lock and annual-report lock are separate. Narrative,
      // signer, AGM and disclosure edits do not create journal entries and
      // therefore remain editable after the fiscal period is closed. Only a
      // locked final annual-report version blocks document edits.
      const [{ data: period, error: periodError }, { data: project, error: projectError }] = await Promise.all([
        supabase
          .from('fiscal_periods')
          .select('id, ledger_locked, period_start, period_end, previous_period_id')
          .eq('id', id)
          .eq('company_id', companyId)
          .maybeSingle(),
        supabase
          .from('annual_report_projects')
          .select('id, status, annual_report_locked')
          .eq('company_id', companyId)
          .eq('fiscal_period_id', id)
          .maybeSingle(),
      ])
      if (periodError) throw periodError
      if (projectError) throw projectError
      if (!period) {
        return errorResponseFromCode('PERIOD_NOT_FOUND', log, { requestId })
      }
      if (project?.annual_report_locked) {
        return errorResponseFromCode('VALIDATION_FAILED', log, {
          requestId,
          details: {
            code: 'ANNUAL_REPORT_LOCKED',
            reason: 'Slutversionen är låst. Skapa en ny årsredovisningsversion innan dokumentuppgifter ändras.',
            action: 'create_new_version',
          },
        })
      }
      const assessment = validation.data.framework_assessment
      if (assessment && (assessment.periodStart !== period.period_start || assessment.periodEnd !== period.period_end)) {
        return errorResponseFromCode('VALIDATION_FAILED', log, { requestId, details: { reason: 'Prövningen avser fel år.' } })
      }
      if (assessment && !validation.data.report_framework) {
        return errorResponseFromCode('VALIDATION_FAILED', log, {
          requestId,
          details: { reason: 'Välj ett regelverk för räkenskapsåret innan prövningen sparas.' },
        })
      }
      if (assessment?.history === 'first' && period.previous_period_id) {
        return errorResponseFromCode('VALIDATION_FAILED', log, {
          requestId,
          details: {
            code: 'K2_COMPARATIVE_HISTORY',
            reason: 'Bolaget har ett tidigare räkenskapsår. Kontrollera svaret om första året i regelprövningen.',
          },
        })
      }
      if (assessment) {
        const problem = await frameworkHistoryProblem(supabase, companyId, assessment)
        if (problem?.status === 503) return errorResponseFromCode('DATABASE_QUERY_FAILED', log, {
          requestId, status: 503, messageSv: problem.reason,
        })
        if (problem) return errorResponseFromCode('VALIDATION_FAILED', log, {
          requestId, details: { code: 'K2_COMPARATIVE_HISTORY', reason: problem.reason },
        })
      }
      const data = await upsertNarrative(supabase, companyId, user.id, id, {
        ...validation.data,
        ...(assessment ? { framework_version: assessFramework(assessment).version } : {}),
      })
      return NextResponse.json({ data })
    } catch (err) {
      if (err instanceof Error && err.message.includes('ANNUAL_REPORT_DATE_ORDER')) {
        return errorResponseFromCode('VALIDATION_ERROR', log, {
          requestId, messageSv: 'Kontrollera verkliga datum för årsredovisning, underskrifter, årsstämma och intyg samt bekräftelse av fastställelsen.',
        })
      }
      return errorResponse(err, log, { requestId })
    }
  },
  { allowRequestedCompany: true },
)
