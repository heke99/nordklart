import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRouteContext } from '@/lib/api/with-route-context'
import { validateBody } from '@/lib/api/validate'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { generateINK2Declaration } from '@/lib/reports/ink2/ink2-engine'
import { readNEReview, NE_REVIEW_KEY } from '@/lib/reports/ne-bilaga/review'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'
import { listTaxDeclarationAdjustments } from '@/lib/tax-declaration/adjustments'
import { INK2S_ADJUSTABLE_CODES } from '@/lib/reports/ink2/types'
import { SKV_FIELD_CODES } from '@/lib/reports/sru/skv-field-codes'

/**
 * An adjustment must target a field that exists on the form it names, per
 * Skatteverket's field tables — otherwise it is stored, counted in the
 * readiness score, and silently never reaches the SRU file.
 */
const ADJUSTABLE_FIELDS: Record<string, ReadonlySet<string>> = {
  INK2: new Set(['7132','7133']),
  INK2S: new Set<string>(INK2S_ADJUSTABLE_CODES),
  NE: SKV_FIELD_CODES.NE,
}

const AdjustmentSchema = z.object({
  declaration_type: z.enum(['INK2', 'NE']).optional(),
  form: z.string().min(2).max(20).default('INK2S'),
  field_code: z.string().regex(/^\d{4}$/),
  amount: z.number().finite(),
  description: z.string().max(500).nullable().optional(),
  source: z.enum(['auto', 'account_rule', 'user_input', 'imported', 'calculated']).default('user_input'),
  confidence: z.number().min(0).max(1).nullable().optional(),
  requires_review: z.boolean().default(false),
  approved: z.boolean().optional(),
}).refine(
  (item) => Object.hasOwn(ADJUSTABLE_FIELDS, item.form) && ADJUSTABLE_FIELDS[item.form].has(item.field_code),
  { message: 'Fältkoden finns inte på blanketten.', path: ['field_code'] },
)

const AnswerSchema = z.object({
  declaration_type: z.enum(['INK2', 'NE']).optional(),
  question_key: z.string().trim().min(2).max(120).refine(key => key !== NE_REVIEW_KEY),
  answer: z.unknown(),
  requires_review: z.boolean().default(false),
})

const PostSchema = z.object({
  declaration_type: z.enum(['INK2', 'NE']).default('INK2'),
  adjustments: z.array(AdjustmentSchema).default([]),
  answers: z.array(AnswerSchema).default([]),
}).superRefine((body, ctx) => {
  const keys = new Set<string>()
  body.answers.forEach((answer, index) => {
    if (keys.has(answer.question_key) || answer.answer === undefined ||
        (answer.declaration_type && answer.declaration_type !== body.declaration_type)) {
      ctx.addIssue({ code: 'custom', path: ['answers', index], message: 'Dubblerat eller ogiltigt deklarationssvar.' })
    }
    keys.add(answer.question_key)
  })
  const pension = body.adjustments.filter(row => row.form === 'INK2')
  const costs = body.adjustments.filter(row => row.form === 'INK2S' && row.field_code === '8022')
  if (costs.length > 1 || costs.some(row => row.amount < 0 || !Number.isSafeInteger(row.amount))) {
    ctx.addIssue({code:'custom',path:['adjustments'],message:'Ange pensionskostnaden en gång i hela kronor utan minustecken.'})
  }
  if (new Set(pension.map(row => row.field_code)).size !== pension.length || pension.filter(row=>row.amount>0).length>1 || pension.some(row=>row.amount<0 || !Number.isSafeInteger(row.amount))) {
    ctx.addIssue({code:'custom',path:['adjustments'],message:'Ange endast ett positivt eller negativt underlag i hela kronor, utan minustecken.'})
  }
  body.adjustments.forEach((row, index) => {
    if ((row.form === 'NE') !== (body.declaration_type === 'NE') || (row.declaration_type && row.declaration_type !== body.declaration_type)) {
      ctx.addIssue({ code: 'custom', path: ['adjustments', index], message: 'Justeringen hör till en annan deklaration.' })
    }
  })
})

export const GET = withRouteContext(
  'tax_declaration.project_get',
  async (request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    const declarationType = (new URL(request.url).searchParams.get('type') === 'NE' ? 'NE' : 'INK2') as 'INK2' | 'NE'

    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, id, {
        operation: 'tax_declaration.project_get',
        requestId,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)

      const declaration = declarationType === 'NE'
        ? (await readNEReview(supabase, companyId, id, false)).declaration
        : await generateINK2Declaration(supabase, companyId, id)
      const adjustments = await listTaxDeclarationAdjustments(supabase, companyId, id, declarationType)

      return NextResponse.json({
        data: {
          declaration_type: declarationType,
          declaration,
          adjustments,
          readiness: declaration.taxAnalysis ?? null,
        },
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      if (/not found/i.test(message)) return errorResponseFromCode('PERIOD_NOT_FOUND', log, { requestId })
      return errorResponse(err, log, { requestId })
    }
  },
)

export const POST = withRouteContext(
  'tax_declaration.project_update',
  async (request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    const validation = await validateBody(request, PostSchema)
    if (!validation.success) return validation.response

    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, id, {
        operation: 'tax_declaration.project_update',
        requestId,
        requireWrite: true,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)

      const payload = validation.data
      const { data: projectId, error } = await supabase.rpc('save_tax_declaration', {
        p_company_id: companyId,
        p_period_id: id,
        p_type: payload.declaration_type,
        p_adjustments: payload.adjustments.map(item => ({
          ...item,
          approved: item.approved ?? !item.requires_review,
          requires_review: item.requires_review || item.approved === false,
        })),
        p_answers: payload.answers,
      })
      if (error) throw error
      if (!projectId) {
        return NextResponse.json({ error: 'TAX_DECLARATION_PROJECT_NOT_AVAILABLE' }, { status: 503 })
      }

      return NextResponse.json({ data: { project_id: projectId } })
    } catch (err) {
      return errorResponse(err, log, { requestId })
    }
  },
  { requireWrite: true, allowRequestedCompany: true },
)
