import { expect, it, vi } from 'vitest'
import { tools } from '../server'

const customer = tools.find(tool => tool.name === 'nordklart_create_customer')!
const db = { from: vi.fn() }
const preview = (payment_terms?: number) => customer.execute({
  name: 'Lab', customer_type: 'individual', dry_run: true, payment_terms,
}, 'company', 'user', db as never)

it.each([[0, 0], [45, 45], [undefined, 30]])('previews payment_terms=%s as %s days', async (input, days) => {
  expect(await preview(input)).toMatchObject({ dry_run: true, preview: { payment_terms: days } })
  expect(db.from).not.toHaveBeenCalled()
})

it.each([-1, 0.5, NaN])('rejects invalid payment terms %s before approval', async input => {
  await expect(preview(input)).rejects.toThrow(/payment_terms/)
})
