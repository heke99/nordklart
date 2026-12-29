/**
 * Return null when the editor should leave the current value alone. Customer
 * terms take precedence over the company default, including same-day payment.
 */
export function draftDueDate(input: {
  invoiceDate: string
  customerId: string
  customerDays?: number | null
  companyDays?: number | null
  manual?: boolean
  saved?: { invoice_date: string; customer_id: string | null; due_date: string } | null
}) {
  const { invoiceDate, customerId, saved } = input
  if (input.manual || !invoiceDate) return null
  if (saved && saved.invoice_date === invoiceDate && saved.customer_id === customerId) return saved.due_date
  const days = input.customerDays ?? input.companyDays ?? 30
  if (!Number.isSafeInteger(days) || days < 0) return null
  const date = new Date(invoiceDate + 'T00:00:00Z')
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== invoiceDate) return null
  date.setUTCDate(date.getUTCDate() + days)
  return Number.isFinite(date.valueOf()) && date.getUTCFullYear() <= 9999
    ? date.toISOString().slice(0, 10)
    : null
}
