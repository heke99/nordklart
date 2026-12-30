import { expect, it } from 'vitest'
import { CreateCustomerSchema, UpdateCustomerSchema, UpdateSettingsSchema } from '@/lib/api/schemas'

it('retains explicit same-day terms and second address lines', () => {
  const values = { name: 'Kund', customer_type: 'swedish_business', default_payment_terms: 0, address_line2: 'Plan 2' }
  expect(CreateCustomerSchema.parse(values)).toMatchObject(values)
  expect(CreateCustomerSchema.safeParse({ ...values, name: '   ' }).success).toBe(false)
  expect(UpdateSettingsSchema.parse({ invoice_default_days: 0 }).invoice_default_days).toBe(0)
})

it('distinguishes an omitted email from explicit clearing when updating a customer', () => {
  expect(UpdateCustomerSchema.parse({ notes: 'Anteckning' })).toEqual({ notes: 'Anteckning' })
  expect(UpdateCustomerSchema.parse({ email: '' })).toEqual({ email: null })
  expect(UpdateCustomerSchema.safeParse({ email: 'invalid' }).success).toBe(false)
})
