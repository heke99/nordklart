import { expect, it } from 'vitest'
import { draftDueDate } from '../draft-due-date'
import { isEditableInvoiceDraft } from '../is-editable-draft'

const base = { invoiceDate: '2026-03-26', customerId: 'original' }
it('F199/F200 respects the invoice day, company settings, explicit customer terms and Swedish DST boundaries', () => {
  expect(draftDueDate(base)).toBe('2026-04-25')
  expect(draftDueDate({ ...base, companyDays: 11 })).toBe('2026-04-06')
  expect(draftDueDate({ ...base, companyDays: 0 })).toBe('2026-03-26')
  expect(draftDueDate({ ...base, companyDays: 16, customerDays: 0 })).toBe('2026-03-26')
  expect(draftDueDate({ ...base, invoiceDate: '2026-10-25', customerDays: 1 })).toBe('2026-10-26')
  expect(draftDueDate({ ...base, invoiceDate: '2026-02-29' })).toBeNull()
})
it('F200 never overwrites a manual date and restores the original terms on an unchanged draft', () => {
  const saved = { customer_id: 'original', invoice_date: '2026-03-26', due_date: '2026-03-31' }
  expect(draftDueDate({ ...base, saved, companyDays: 11 })).toBe('2026-03-31')
  expect(draftDueDate({ ...base, saved, customerId: 'other', customerDays: 1 })).toBe('2026-03-27')
  expect(draftDueDate({ ...base, saved, customerId: 'other', customerDays: 1, manual: true })).toBeNull()
})
it('F203 exposes editing only for own unposted drafts', () => {
  expect(isEditableInvoiceDraft({ status: 'draft' })).toBe(true)
  expect(isEditableInvoiceDraft({ status: 'draft', journal_entry_id: 'journal' })).toBe(false)
  expect(isEditableInvoiceDraft({ status: 'draft', is_self_billed: true })).toBe(false)
  expect(isEditableInvoiceDraft({ status: 'sent' })).toBe(false)
})
