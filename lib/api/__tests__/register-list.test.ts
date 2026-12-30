import { describe, expect, it, vi } from 'vitest'
import { registerList } from '../register-list'
import { CreateSupplierSchema, UpdateCustomerSchema } from '../schemas'

describe('register lists', () => {
  it.each([999, 1000, 1001])('pages all %i active entries in a stable order', async count => {
    const rows = Array.from({ length: count }, (_, id) => ({ id: String(id) }))
    const db = {
      from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn(async (start: number, end: number) => ({ data: rows.slice(start, end + 1), count, error: null })),
    }
    for (const table of ['customers', 'suppliers', 'articles'] as const) {
      expect(await registerList(db as never, 'company', table, new URLSearchParams())).toEqual(rows)
      expect(db.eq).toHaveBeenCalledWith('company_id', 'company')
      expect(db.order).toHaveBeenLastCalledWith('id')
      if (table === 'articles') expect(db.eq).toHaveBeenCalledWith('active', true)
      else expect(db.is).toHaveBeenCalledWith('archived_at', null)
    }
    await registerList(db as never, 'company', 'customers', new URLSearchParams('archived=1'))
    expect(db.not).toHaveBeenCalledWith('archived_at', 'is', null)
  })

  it('accepts a cleared optional account, immediate payment and a customer restore', () => {
    const supplier = { name: 'S', supplier_type: 'swedish_business', default_payment_terms: 0 }
    expect(CreateSupplierSchema.safeParse(supplier).success).toBe(true)
    expect(CreateSupplierSchema.safeParse({ ...supplier, default_expense_account: null }).success).toBe(true)
    expect(CreateSupplierSchema.safeParse({ ...supplier, default_expense_account: 'x' }).success).toBe(false)
    expect(UpdateCustomerSchema.parse({ archived_at: null })).toEqual({ archived_at: null })
  })
})
