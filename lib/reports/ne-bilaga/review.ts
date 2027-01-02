import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { listTaxDeclarationAdjustments } from '@/lib/tax-declaration/adjustments'
import { buildDeclarationReadiness, issue } from '@/lib/tax-declaration/readiness'
import { personalIdentityValid, senderProblem } from '../sru/transfer'
import { completeNE, neCompletionSchema, type NECompletionInput } from './completion'
import { generateNEDeclaration } from './ne-engine'
import { neIdentity } from './sru-generator'

export const NE_REVIEW_KEY = 'ne_complete_v1'
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const savedAnswer = z.strictObject({
  revision: z.string().uuid(),
  source: z.string().length(64),
  closingEntryId: z.string().uuid().nullable(),
  input: neCompletionSchema,
  approved: z.boolean(),
})

export async function readNEReview(db: SupabaseClient, companyId: string, periodId: string, canWrite: boolean) {
  let ledgerHash = ''
  let closingEntryId: string | null = null
  const blockers: string[] = []
  const declaration = await generateNEDeclaration(db, companyId, periodId, 'sru', undefined, ledger => {
    ledgerHash = digest(ledger)
    closingEntryId = ledger.closingEntryId
    blockers.push(...ledger.blockers)
    if (!ledger.locked || !closingEntryId) blockers.push('Lås bokslutet med en bokslutsverifikation före godkännande.')
  })
  if (!ledgerHash || !declaration.fiscalYear.isClosed) blockers.push('Stäng räkenskapsåret innan du godkänner NE.')
  const { data, error } = await db.from('tax_declaration_questionnaire_answers')
    .select('answer, requires_review')
    .eq('company_id', companyId).eq('fiscal_period_id', periodId)
    .eq('declaration_type', 'NE').eq('question_key', NE_REVIEW_KEY).maybeSingle()
  if (error) throw error
  const saved = data ? savedAnswer.parse(data.answer) : null
  const { companyName, orgNumber, postalCode, city } = declaration.companyInfo
  const identity = neIdentity(orgNumber)
  if (!personalIdentityValid(identity, new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }))) {
    blockers.push('Kontrollera person- eller samordningsnumret i företagsinställningarna.')
  }
  const problem = senderProblem(companyName, postalCode, city)
  if (problem) blockers.push(problem)
  const adjustments = await listTaxDeclarationAdjustments(db, companyId, periodId, 'NE')
  if (adjustments.length) {
    blockers.push('Separata skattejusteringar finns för NE. Stäm av och flytta dem till frågeformuläret innan du godkänner.')
  }

  // Bind the review to all account nets (including öre), the closing voucher,
  // identity and calculated rows. Always recompute on the server after a save.
  const source = digest([NE_REVIEW_KEY, companyId, ledgerHash, declaration.fiscalYear,
    declaration.companyInfo, identity, declaration.rutor, declaration.balance, declaration.bookChecks, adjustments])
  const stamp = (input: NECompletionInput) => digest([source, input, completeNE(declaration, input).rows])
  const stale = Boolean(saved && saved.source !== stamp(saved.input))
  const approved = Boolean(saved?.approved && saved.input.reviewed && !stale && !data?.requires_review && !blockers.length)
  const completion = completeNE(declaration, { ...saved?.input, reviewed: approved })
  const review = {
    companyId, canWrite, basis: digest([source, saved?.revision ?? null]), stale, blockers,
    approved: approved && completion.ready, reviewId: saved?.revision ?? null,
  }
  declaration.review = review
  declaration.completion = completion
  const issues = [
    issue('ne_books', 'ok', 'B1–B16 och R1–R11 har beräknats från bokföringen.'),
    ...blockers.map(message => issue('ne_books_review', 'blocker', message)),
    ...[...declaration.warnings, ...completion.warnings].map(message => issue('ne_warning', 'warning', message)),
    ...completion.errors.map(message => issue('ne_questionnaire', 'blocker', message)),
    review.approved
      ? issue('ne_approved', 'ok', 'NE har granskats och godkänts för export.')
      : issue('ne_review', 'blocker', 'Granska och godkänn NE på det aktuella bokslutet.'),
  ]
  const readiness = buildDeclarationReadiness(issues)
  declaration.taxAnalysis = {
    readinessScore: readiness.score, status: review.approved ? 'ready_to_export' : readiness.status,
    blockerCount: readiness.blockers.length, issues,
  }
  return {
    declaration, review,
    async save(input: NECompletionInput, approve: boolean) {
      const revision = randomUUID()
      const { error } = await db.rpc('save_ne_review', {
        p_company_id: companyId, p_period_id: periodId, p_expected_review_id: review.reviewId,
        p_answer: { revision, source: stamp(input), closingEntryId, input, approved: approve },
      })
      if (error?.code === '40001') return null
      if (error) throw error
      return revision
    },
  }
}
