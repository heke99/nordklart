import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { it, expect, vi } from 'vitest'
import { makeCustomer, makeCompanySettings, createQueuedMockSupabase } from '@/tests/helpers'
import { POST } from '../route'

vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_name: string, handler: unknown) => handler,
}))

async function preview(amount: number, deduction_limit?: number, prior?: { rot?: number; rut?: number }) {
  const { supabase, enqueue } = createQueuedMockSupabase()
  enqueue({ data: makeCustomer({ customer_type: 'individual', language: 'sv' }), error: null })
  enqueue({ data: makeCompanySettings({ vat_registered: true }), error: null })
  return POST(new Request('http://localhost/api/invoices/preview-pdf', {
    method: 'POST',
    body: JSON.stringify({
      customer_id: 'test', invoice_date: '2026-04-15', due_date: '2026-05-15', currency: 'SEK',
      deduction_housing_designation: 'Linden 7', ore_rounding: false, deduction_prior_usage: prior,
      items: [{
        description: 'Arbete', unit_price: amount, quantity: 1, unit: 'tim', vat_rate: 25,
        deduction_type: 'rot', deduction_limit, work_type: 'BYGG',
      }],
    }),
  }), { user: { id: 'user' }, companyId: 'company', supabase } as never)
}

it.skipIf(!existsSync('/usr/bin/pdftotext'))('M5 PDF preview includes the same ROT and customer share as the invoice', async () => {
  for (const limit of [undefined, 200]) {
    const response = await preview(1000, limit)
    expect(response.status).toBe(200)
    const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], {
      input: Buffer.from(await response.arrayBuffer()), encoding: 'utf8',
    }).replace(/\s+/g, ' ')
    expect(text).toContain('Linden 7')
    expect(text).toContain(limit ? '-200,00' : '-375,00')
    expect(text).toContain(limit ? '1 050,00' : '875,00')
  }
}, 60000)

it('M6 rejects a preview over the single buyer ROT limit', async () => {
  expect((await preview(150000)).status).toBe(400)
})

it('M6 checks external usage in the PDF preview before rendering', async () => {
  expect((await preview(1000, undefined, { rot: 49625.01 })).status).toBe(400)
  expect((await preview(1000, undefined, { rut: 74625.01 })).status).toBe(400)
  expect((await preview(1000, 374.99, { rut: 74625.01 })).status).toBe(200)
  expect((await preview(1000, undefined, { rut: -1 })).status).toBe(400)
})
