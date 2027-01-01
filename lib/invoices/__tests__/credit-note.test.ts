import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { expect, it, vi } from 'vitest'
import { makeCompanySettings, makeCustomer, makeInvoice, createQueuedMockSupabase } from '@/tests/helpers'
import type { CreateJournalEntryInput, Invoice, InvoiceItem } from '@/types'
import { createCreditNoteJournalEntry, createInvoiceJournalEntry } from '@/lib/bookkeeping/invoice-entries'
import { creditAmounts, creditItemsFor } from '../credit-note'
import { getDisplayTotal } from '../rounding'
import { InvoicePDF } from '../pdf-template'
import { buildInvoiceWriteData } from '../build-invoice-write'

vi.mock('@/lib/bookkeeping/engine', () => ({
  findFiscalPeriod: async () => 'period',
  createJournalEntry: async (_db: unknown, _company: string, _user: string, input: CreateJournalEntryInput) => input,
}))

function item(price: number, rate: number, vat: number, extra: Partial<InvoiceItem> = {}): InvoiceItem {
  return {
    id: 'item', invoice_id: 'sale', sort_order: 0, description: 'Test',
    quantity: 1, unit: 'st', unit_price: price, line_total: price,
    vat_rate: rate, vat_amount: vat, created_at: '2026-03-01', ...extra,
  }
}

function reverse(sale: Invoice): Invoice {
  return {
    ...sale, ...creditAmounts(sale), credited_invoice_id: sale.id, invoice_number: 'KR-1',
    items: creditItemsFor(sale).map((row, i) => ({ ...row, id: String(i), invoice_id: 'kr', created_at: '2026-03-01' })),
  }
}

function mixed(discountAccount?: string) {
  return makeInvoice({
    subtotal: 1000, vat_amount: 237, total: 1237,
    items: [item(1000, 25, 250), item(-100, 25, -25, { revenue_account: discountAccount }), item(100, 12, 12)],
  })
}

async function verifyReversal(sale: Invoice) {
  const original = await createInvoiceJournalEntry(null as never, 'co', 'user', sale)
  const credit = await createCreditNoteJournalEntry(null as never, 'co', 'user', reverse(sale), 'enskild_firma', undefined, undefined, sale)
  const balances = new Map<string, number>()
  for (const line of [...original!.lines!, ...credit!.lines!]) {
    expect(line.debit_amount).toBeGreaterThanOrEqual(0)
    expect(line.credit_amount).toBeGreaterThanOrEqual(0)
    balances.set(line.account_number, (balances.get(line.account_number) ?? 0) + line.debit_amount - line.credit_amount)
  }
  for (const [account, balance] of balances) expect(balance, account).toBe(0)
  return credit!.lines!
}

it.each([undefined, '3730'])('M1 reverses a discount on account %s', async account => {
  const invoice = mixed(account)
  expect(creditItemsFor(invoice)[1]).toMatchObject({ line_total: 100, vat_amount: 25 })
  const lines = await verifyReversal(invoice)
  expect(lines.find(line => line.account_number === '1510')?.credit_amount).toBe(1237)
})

it.skipIf(!existsSync('/usr/bin/pdftotext'))('M2 renders the signed VAT groups for both sale and credit', async () => {
  for (const invoice of [mixed(), reverse(mixed())]) {
    const bytes = await renderToBuffer(InvoicePDF({
      invoice, items: invoice.items!, customer: makeCustomer(), company: makeCompanySettings(), language: 'sv',
    }))
    const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input: bytes, encoding: 'utf8' })
      .replace(/\s+/g, ' ').replace(/−/g, '-')
    for (const value of ['900,00', '225,00', '12,00', '1 237,00']) {
      expect(text).toContain((invoice.credited_invoice_id ? '-' : '') + value)
    }
    expect(text).not.toContain('275,00')
  }
}, 30000)

it.each([['rot', 300], ['rut', 500]] as const)('M3 reverses historical %s amounts', async (kind, amount) => {
  const sale = makeInvoice({
    subtotal: 1000, vat_amount: 250, total: 1250, deduction_total: amount,
    items: [item(1000, 25, 250, { deduction_type: kind, deduction_amount: amount })],
  })
  const lines = await verifyReversal(sale)
  expect(lines.find(l => l.account_number === '1513')?.credit_amount).toBe(amount)
})

it.each([['export', '3105'], ['reverse_charge', '3108']] as const)('M4 preserves goods in %s', async (vat_treatment, account) => {
  const sale = makeInvoice({
    sale_type: 'goods', subtotal: 1000, vat_amount: 0, total: 1000, vat_treatment,
    items: [item(1000, 0, 0)],
  })
  const lines = await verifyReversal(sale)
  expect(lines.find(l => l.account_number === account)?.debit_amount).toBe(1000)
})

it('M8 respects invoice overrides, including the sign of a credit half-krona', () => {
  const invoice = makeInvoice({ total: 100.5, ore_rounding: false })
  expect(getDisplayTotal(invoice, { ore_rounding: true }).displayed).toBe(100.5)
  invoice.ore_rounding = true
  expect(getDisplayTotal(invoice, { ore_rounding: false }).displayed).toBe(101)
  expect(getDisplayTotal(reverse(invoice), { ore_rounding: false }).displayed).toBe(-101)
})

it('M7 and M14 stop on lookup errors and ignore stale deductions on text rows', async () => {
  const { supabase, enqueue } = createQueuedMockSupabase()
  const row = item(1000, 25, 250)
  const build = () => buildInvoiceWriteData({
    companyId: 'company', customer: makeCustomer(), documentType: 'invoice', supabase: supabase as never,
    input: {
      invoice_date: '2026-04-15', due_date: '2026-05-15', customer_id: 'customer', currency: 'SEK',
      items: [row, { ...row, line_type: 'text', deduction_type: 'rut' }],
    },
  })
  enqueue({ data: null, error: { message: 'timeout' } })
  expect(await build()).toMatchObject({ ok: false, dbError: { message: 'timeout' } })
  enqueue({ data: { vat_registered: true }, error: null })
  expect(await build()).toMatchObject({ ok: true, invoiceFields: { deduction_total: 0, remaining_amount: 1250 } })
})

vi.mock('@/lib/salary/personnummer', () => ({
  validatePersonnummer: () => ({ valid: true }),
  encryptPersonnummer: () => 'encrypted',
  extractLast4: () => '0000',
}))

function buildLabour(
  items: Array<InvoiceItem & { deduction_limit?: number }>, vatRegistered = true,
  priorUsage?: { rot?: number; rut?: number }, buyer = 'customer',
) {
  const { supabase, enqueue } = createQueuedMockSupabase()
  enqueue({ data: { vat_registered: vatRegistered, f_skatt: true }, error: null })
  return buildInvoiceWriteData({
    companyId: 'company', customer: makeCustomer({ id: buyer, customer_type: 'individual' }),
    documentType: 'invoice', supabase: supabase as never,
    input: {
      invoice_date: '2026-04-15', due_date: '2026-05-15', customer_id: buyer, currency: 'SEK',
      deduction_personnummer: buyer, deduction_housing_designation: 'Test 1', items,
      deduction_prior_usage: priorUsage,
    },
  })
}

it.each([['rot', 375], ['rut', 625]] as const)('M5 books and credits %s on VAT-inclusive labour', async (kind, amount) => {
  const work = item(1000, 25, 0, { deduction_type: kind, labor_hours: 2, work_type: kind === 'rot' ? 'BYGG' : 'STAD' })
  const result = await buildLabour([work])
  expect(result).toMatchObject({
    ok: true, invoiceFields: { deduction_total: amount, remaining_amount: 1250 - amount },
    items: [{ vat_amount: 250, deduction_amount: amount, housing_designation: 'Test 1' }],
  })
  if (!result.ok) throw new Error('Invoice validation failed')
  const sale = makeInvoice({
    subtotal: result.invoiceFields.subtotal,
    total: result.invoiceFields.total,
    vat_amount: result.invoiceFields.vat_amount,
    deduction_total: result.invoiceFields.deduction_total,
    items: result.items.map(row => ({ ...row, id: 'item', invoice_id: 'sale', created_at: '2026-04-15' })),
  })
  const lines = await verifyReversal(sale)
  expect(lines.find(line => line.account_number === '1513')?.credit_amount).toBe(amount)
  expect(lines.find(line => line.account_number === '1510')?.credit_amount).toBe(1250 - amount)
})

it('M5 separates materials and travel, uses actual VAT and only permits lower reductions', async () => {
  const work = item(900, 25, 0, { deduction_type: 'rot' })
  const other = [item(100, 25, 25), item(200, 25, 50)]
  expect(await buildLabour([work, ...other])).toMatchObject({ invoiceFields: { deduction_total: 337.5 } })
  expect(await buildLabour([work, ...other], false)).toMatchObject({ invoiceFields: { deduction_total: 270 } })
  expect(await buildLabour([{ ...work, deduction_limit: 100 }])).toMatchObject({
    invoiceFields: { deduction_total: 100, remaining_amount: 1025 }, items: [{ deduction_amount: 100 }],
  })
  expect(await buildLabour([{ ...work, deduction_limit: 900 }])).toMatchObject({ invoiceFields: { deduction_total: 337.5 } })
  expect(await buildLabour([work, item(-100, 25, -25)])).toMatchObject({ ok: false, code: 'INVOICE_CREATE_ROT_RUT_VALIDATION' })
})

it('M6 rejects excess combined or ROT amounts, and accepts a lower amount at the exact boundary', async () => {
  const rot = { ...item(150000, 25, 0, { deduction_type: 'rot' }), deduction_limit: 50000 }
  const rut = { ...item(50000, 25, 0, { deduction_type: 'rut' }), deduction_limit: 25000 }
  expect(await buildLabour([rot, rut])).toMatchObject({ ok: true, invoiceFields: { deduction_total: 75000 } })
  for (const items of [[rot, { ...rut, deduction_limit: 25001 }], [{ ...rot, deduction_limit: 50001 }]]) {
    expect(await buildLabour(items)).toMatchObject({
      ok: false, code: 'INVOICE_CREATE_ROT_RUT_VALIDATION', details: { warnings: [expect.stringMatching(/ROT/)] },
    })
  }
})

it('M6 applies external usage to each buyer’s own share and never persists it on the invoice', async () => {
  const rot = item(1000, 25, 0, { deduction_type: 'rot' })
  const rut = item(1000, 25, 0, { deduction_type: 'rut' })
  const buyerA = { rot: 49625, rut: 24375 }
  const buyerB = { rot: 49500, rut: 24500.01 }
  const first = await buildLabour([rot, rut], true, buyerA, 'a')
  expect(first).toMatchObject({ ok: true, invoiceFields: { customer_id: 'a', deduction_total: 1000, remaining_amount: 1500 } })
  if (!first.ok) throw new Error('Expected buyer A to be at the exact limit')
  expect(first.invoiceFields).not.toHaveProperty('deduction_prior_usage')
  expect(await buildLabour([rot, rut], true, buyerB, 'b')).toMatchObject({
    ok: false, code: 'INVOICE_CREATE_ROT_RUT_VALIDATION', details: { warnings: [expect.stringMatching(/tillsammans/)] },
  })
  expect(await buildLabour([rot, { ...rut, deduction_limit: 624.99 }], true, buyerB, 'b')).toMatchObject({
    ok: true, invoiceFields: { customer_id: 'b', deduction_total: 999.99, remaining_amount: 1500.01 },
  })
  expect(await buildLabour([rot], true, { rot: 49625.01 })).toMatchObject({ ok: false })
  expect(await buildLabour([rut], true, { rot: 50000, rut: 24375 })).toMatchObject({ ok: true })
  expect(await buildLabour([rot], true, { rot: -100 })).toMatchObject({ ok: false })
})

it('cancels matching discounts even when the line net or VAT is exactly half an öre', async () => {
  const built = await buildLabour([
    item(100, 25, 0), item(10.075, 25, 0), item(-10.075, 25, 0), item(0.02, 25, 0), item(-0.02, 25, 0),
  ])
  expect(built).toMatchObject({
    ok: true, invoiceFields: { subtotal: 100, vat_amount: 25, total: 125 },
    items: [
      { line_total: 100 }, { line_total: 10.08 }, { line_total: -10.08 },
      { vat_amount: 0.01 }, { vat_amount: -0.01 },
    ],
  })
})

it('only permits revenue deferral for an explicitly confirmed accrual method', async () => {
  const { supabase, enqueue } = createQueuedMockSupabase()
  const build = () => buildInvoiceWriteData({
    companyId: 'company', customer: makeCustomer(), documentType: 'invoice', supabase: supabase as never,
    input: {
      invoice_date: '2026-04-15', due_date: '2026-05-15', customer_id: 'customer', currency: 'SEK',
      items: [item(100, 25, 25, { accrual_period_start: '2026-05-01', accrual_period_end: '2026-06-30' })],
    },
  })
  enqueue({ data: null })
  expect(await build()).toMatchObject({ ok: false, code: 'COMPANY_SETTINGS_MISSING' })
  enqueue({ data: { vat_registered: true, accounting_method: 'cash' } })
  expect(await build()).toMatchObject({ ok: false, code: 'INVOICE_CREATE_ACCRUAL_INVALID' })
  enqueue({ data: { vat_registered: true, accounting_method: 'accrual' } })
  expect(await build()).toMatchObject({ ok: true, items: [{ accrual_period_start: '2026-05-01' }] })
})
