import { z } from 'zod'
import { roundOre } from '@/lib/money'

export const INTEREST_REVIEW_KEY = 'ink2_interest_v1'
export const INTEREST_LIMIT = 5_000_000

const amount = z.number().int().min(0).max(999_999_999_999)
export const interestReviewSchema = z.object({
  bookedIncome: z.number().finite(),
  bookedExpense: z.number().finite(),
  income: amount,
  expense: amount,
  rule: z.enum(['simplified', 'ebitda']),
  group: z.boolean(),
  allowance: amount,
  previousDeduction: amount,
  otherN9Reason: z.boolean(),
  appendixReviewed: z.boolean(),
  evidence: z.string().trim().min(3).max(500),
}).strict().refine(row => row.rule !== 'simplified' ||
  (row.allowance <= INTEREST_LIMIT && (row.group || row.allowance === INTEREST_LIMIT) &&
   row.previousDeduction === 0), 'Kontrollera fördelningen enligt förenklingsregeln.')
export type InterestReview = z.infer<typeof interestReviewSchema>

/** IL 24 kap. 23–26 §§. Tax interest can differ from INK2R financial items.
 * An EBITDA allowance and use of prior net interest must come from N9. */
export function interestAssessment(review: InterestReview) {
  const netExpense = Math.max(0, review.expense - review.income)
  const addBack = Math.max(0, netExpense - review.allowance)
  const needsAppendix = review.group || review.rule === 'ebitda' ||
    netExpense >= INTEREST_LIMIT || review.previousDeduction > 0 || review.otherN9Reason
  const exceedsAllowance = Math.min(netExpense, review.allowance) + review.previousDeduction > review.allowance
  return { netExpense, addBack, needsAppendix, exceedsAllowance }
}

export function lossProblem(a: number, b: number, c: number) {
  if (![a,b,c].every(x => Number.isSafeInteger(x) && x >= 0)) {
    return 'Ange underskott och reduktioner i 4.14 i hela kronor utan minustecken.'
  }
  return b + c > a ? 'Minskningarna i 4.14b och 4.14c får tillsammans inte överstiga underskottet i 4.14a.' : null
}

export function currentTax(taxable: number, rate: number) {
  return Math.floor(roundOre(Math.max(0, Math.floor(taxable / 10) * 10) * rate))
}

export type TaxReview = {
  fields: Record<string, number>
  enteredLoss: Record<string, number>
  manual: string[]
  fixed: Record<string, number>
  taxAccountInterest: number
  impairment: number
  interestIncome: number
  interestExpense: number
  nonDeductible: number
  interest: InterestReview | null
  transition: number
  problems: string[]
  warnings: string[]
}
