import { z } from 'zod'
import { basisLabels } from './ef-adjustments'

// Whole kronor in the NE form. Do not silently coerce blanks or decimals to 0.
const amount = z.number().int().min(-999_999_999_999).max(999_999_999_999)
const positive = amount.nonnegative().optional()

const basisFields = Object.fromEntries(
  Object.keys(basisLabels).map(key => [key, positive]),
) as Record<keyof typeof basisLabels, typeof positive>

export const efInputSchema = z.object({
  category: z.enum(['full', 'pensioner', 'passive']).optional(),
  shareSource: z.enum(['lead','jointOnly','ownPlusJoint','ownNEA']).optional(),
  otherNegativeCapital: amount.nonpositive().optional(),
  employerPaidIncome: positive,
  employerPaidCosts: positive,
  adjustmentsBeforeAllocation: amount.optional(),
  r13: positive, r14: positive, r15: positive, r16: positive,
  r18: positive, r19: positive, r20: amount.optional(),
  r22: positive, r23: positive, r24: positive, r25: positive,
  r26: positive, r27: positive, r28: positive,
  ...basisFields,
  depositSurplus: positive,
  authorIncome: positive,
  priorAuthorIncome: positive,
  earlierAuthorIncome: positive,
  depositType: z.enum(['forest', 'damage', 'author', 'review']).optional(),
  fundEvent: z.enum(['ordinary', 'ceased', 'review']).optional(),
  pfondOpeningTotal: positive,
  kapitalunderlag: amount.optional(),
  positiveAllocationDesired: positive,
  savedAllocation: positive,
  pfondReversal: positive,
  pfondHistory: z.record(z.string().regex(/^\d{4}$/), amount.nonnegative()).optional(),
  pfondDesiredAmount: positive,
  expansionsfondKapitalunderlag: amount.optional(),
  expansionsfondExistingBalance: positive,
  expansionsfondDesiredChange: amount.optional(),
  pensionIncomeBasis: positive,
  pensionDeduction: positive,
  pensionTaxExempt: positive,
  sicknessBenefit: positive,
  lossStartYear: z.number().int().min(1900).max(9999).optional(),
  lossUsedGeneral: positive,
  lossUsedCapital: positive,
  lossCapitalBasis: positive,
  priorYearSchablonavdrag: positive,
  priorYearActualCharged: amount.optional(),
}).strict()

export type EfDeclarationPreviewInput = z.infer<typeof efInputSchema>

export function efQueryInput(params: URLSearchParams) {
  const values = new Map<string, unknown>()
  const funds = new Map<string, number>()
  for (const [key, value] of params) {
    const year = /^pfondOpening(\d{4})$/.exec(key)?.[1]
    if (year) {
      if (funds.has(year) || !/^\d+$/.test(value)) return null
      funds.set(year, Number(value))
      continue
    }
    if (key === 'company_id') continue
    if (values.has(key)) return null
    values.set(key, key !== 'category' && /^-?\d+$/.test(value) ? Number(value) : value)
  }
  if (values.has('pfondHistory')) return null
  if (funds.size) values.set('pfondHistory', Object.fromEntries(funds))
  const parsed = efInputSchema.safeParse(Object.fromEntries(values))
  return parsed.success ? parsed.data : null
}

export function efAgentInput(args: Record<string, unknown>) {
  const values = Object.entries(args)
    .filter(([key]) => key !== 'fiscal_period_id')
    .map(([key,value]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), value])
  return efInputSchema.parse(Object.fromEntries(values))
}
