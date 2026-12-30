import { roundOre, sumOre } from '@/lib/money'
import type { TaxDeclarationAdjustment } from '@/lib/tax-declaration/adjustments'

// SLP 1991:687 § 2. Use reviewed amounts after the statutory exclusions,
// valuation and time adjustments. A negative prior basis is entered unsigned.
export function pensionBasis(plus: number, minus: number, previous: number) {
  if ([plus, minus, previous].some((n) => !Number.isFinite(n) || n < 0))
    throw new Error('Ange positiva belopp eller noll.')
  const base = Math.trunc(roundOre(plus - minus - previous))
  return { '7132': Math.max(0, base), '7133': Math.max(0, -base) }
}

export function pensionDeclaration(accounts: Map<string, number>, rows: TaxDeclarationAdjustment[]) {
  const net = (regex: RegExp) =>
    sumOre([...accounts].filter(([key]) => regex.test(key)).map(([, value]) => value))
  const premium = net(/^741\d$/)
  const booked = net(/^7533$/)
  const field = (code: string) =>
    rows.filter((row) => row.field_code === code && (!row.requires_review || row.approved_at))
  const pos = field('7132')
  const neg = field('7133')
  const costs = field('8022')
  const manual = pos.length + neg.length > 0
  const proposed = pensionBasis(Math.max(0, premium), Math.max(0, -premium), 0)
  const basis = manual
    ? { '7132': Math.trunc(pos[0]?.amount ?? 0), '7133': Math.trunc(neg[0]?.amount ?? 0) }
    : proposed
  const conflict =
    [pos, neg, costs].some(
      (group) => group.length > 1 || group.some((row) => row.amount < 0 || !Number.isFinite(row.amount)),
    ) ||
    (basis['7132'] > 0 && basis['7133'] > 0)
  const fields = conflict ? { '7132': 0, '7133': 0 } : basis
  const difference = roundOre(Math.round(fields['7132'] * 0.2426) - booked)
  const hasActivity =
    booked !== 0 ||
    [...accounts].some(([account, value]) => /^(74\d\d|22[12]\d|2514)$/.test(account) && value !== 0)
  return {
    fields,
    manual,
    premium,
    booked,
    difference,
    conflict,
    cost: conflict ? 0 : Math.trunc(costs[0]?.amount ?? Math.max(0, premium)),
    needsReview: (hasActivity || manual || costs.length > 0) && (!manual || !costs.length || conflict),
  }
}
