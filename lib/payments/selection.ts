export const PAYABLE_STATUSES = ['approved', 'overdue', 'partially_paid']

type PaymentCandidate = { status: string; currency: string; remaining_amount: number; is_credit_note?: boolean }

export function isPayable(row: PaymentCandidate) {
  return PAYABLE_STATUSES.includes(row.status) && Number(row.remaining_amount) > 0 && !row.is_credit_note
}

export function isPayableInSek(row: PaymentCandidate) {
  return isPayable(row) && row.currency === 'SEK'
}
