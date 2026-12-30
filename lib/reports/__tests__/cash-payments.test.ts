import { readCashPayments } from '../cash-payments'
import { booked, cashDb, type Entry } from './cash-flow-fixture'
import { existsSync } from 'node:fs'
import { it, expect, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { generateKassaflodesanalys } from '../kassaflodesanalys'
import { KassaflodesanalysPDF } from '../kassaflodesanalys-pdf-template'
import { generateTrialBalance } from '../trial-balance'
vi.mock('../trial-balance', () => ({ generateTrialBalance: vi.fn() }))


async function audit(opening: Entry, vouchers: Entry[], cash: number, prior?: Entry) {
  for (const entry of [opening, ...vouchers])
    expect(Object.values(entry).reduce((a, b) => a + b, 0)).toBe(0)
  const rows = [...new Set([opening, ...vouchers].flatMap(Object.keys))].map(account_number => {
    const start = opening[account_number] ?? 0
    const moves = vouchers.map(v => v[account_number] ?? 0)
    const period_debit = moves.reduce((a, b) => a + Math.max(0, b), 0)
    const period_credit = moves.reduce((a, b) => a + Math.max(0, -b), 0)
    const end = start + period_debit - period_credit
    return {
      account_number, account_name: 'test', account_class: Number(account_number[0]),
      opening_debit: Math.max(0, start), opening_credit: Math.max(0, -start), period_debit, period_credit,
      closing_debit: Math.max(0, end), closing_credit: Math.max(0, -end)
    }
  })
  vi.mocked(generateTrialBalance).mockResolvedValue({ rows, totalDebit: 0, totalCredit: 0, isBalanced: true })
  const period = { period_start: '2026-01-01', period_end: '2026-12-31' }
  const db = cashDb(period, vouchers.map((v, i) => prior
    ? booked(v, String(i), 'invoice_paid', 'sale') : booked(v, String(i))),
    prior ? [booked(prior, 'last', 'invoice_created', 'sale')] : [])
  const r = await generateKassaflodesanalys(db, 'co', 'year')
  expect(r.reconciliation.is_reconciled).toBe(true)
  expect(r.reconciliation.delta_actual).toBe(cash)
  expect(r.total_cash_flow).toBe(cash)
  return r
}
it('C1 classifies the proceeds, including the gain, as investing', async () => {
  const r = await audit({ 1220: 40000, 2081: -40000 }, [{ 1930: 60000, 1220: -40000, 3973: -20000 }], 60000)
  expect(r.lopande.total).toBe(0)
  expect(r.investerings.avyttring_anlaggningar).toBe(60000)
})
it('C2 reports both payments even when net investment is zero', async () => {
  const r = await audit({ 1220: 60000, 1930: 60000, 2081: -120000 }, [{ 1930: 60000, 1220: -60000 }, { 1210: 60000, 1930: -60000 }], 0)
  expect(r.investerings.forvarv_anlaggningar).toBe(-60000)
  expect(r.investerings.avyttring_anlaggningar).toBe(60000)
})
it('C3 debt converted to share capital has no bank movement', async () => {
  const r = await audit({ 1930: 75000, 2081: -25000, 2350: -50000 }, [{ 2350: 50000, 2081: -50000 }], 0)
  expect(r.finansierings.delta_lan).toBe(0)
  expect(r.finansierings.nyemission).toBe(0)
})
it.skipIf(!existsSync('/usr/bin/pdftotext'))('C4 discloses interest separately in the PDF', async () => {
  const r = await audit({ 1930: 100000, 2081: -100000 }, [{ 1930: 11000, 8311: -11000 }, { 8410: 9000, 1930: -9000 }], 2000)
  expect(r.lopande.total).toBe(2000)
  const bytes = await renderToBuffer(KassaflodesanalysPDF({
    report: r, company: { company_name: 'Prov AB' } as never, generatedAt: '2027-01-05',
  }))
  const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], {
    input: bytes, encoding: 'utf8',
  }).replace(/\s+/g, ' ')
  expect(text).toContain('Avstämning mot likvida medel')
  expect(text).toContain('erhållen ränta 11 000,00')
  expect(text).toContain('betald ränta -9 000,00')
}, 60000)
it('C5 deferred tax is never a payment', async () => {
  const r = await audit({ 1930: 50000, 2081: -50000 }, [{ 8940: 20600, 2240: -20600 }], 0)
  expect(r.lopande.skatt_betald).toBe(0)
  expect(r.lopande.ovriga_ej_kassaflodesposter).toBe(0)
})
it('control cash equipment purchase', async () => {
  const r = await audit({ 1930: 100000, 2081: -100000 }, [{ 1220: 20000, 1930: -20000 }], -20000)
  expect(r.investerings.forvarv_anlaggningar).toBe(-20000)
})

it('C1 separates loss from proceeds and handles accumulated depreciation', async () => {
  const r = await audit({ 1220: 60000, 1229: -20000, 2081: -40000 }, [
    { 1930: 37500, 2611: -7500, 1220: -60000, 1229: 20000, 7973: 10000 },
  ], 37500)
  expect(r.investerings.avyttring_anlaggningar).toBe(30000)
  expect(r.lopande.justering_realisationsresultat).toBe(10000)
  expect(r.lopande.total).toBe(7500)
})

it('C1 reports a credit sale only when the linked invoice is paid the following year', async () => {
  const sale = { 1510: 60000, 1220: -40000, 3973: -20000 }
  const first = await audit({ 1220: 40000, 2081: -40000 }, [sale], 0)
  expect(first.investerings.total).toBe(0)
  expect(first.lopande.total).toBe(0)
  const next = await audit({ 1510: 60000, 2081: -60000 }, [{ 1930: 30000, 1510: -30000 }], 30000, sale)
  expect(next.investerings.avyttring_anlaggningar).toBe(30000)
  expect(next.lopande.total).toBe(0)
})

it.each([true, false])('C2 shows different gross amounts in either order (sale first %s)', async first => {
  const vouchers: Entry[] = [{ 1930: 60000, 1220: -60000 }, { 1210: 80000, 1930: -80000 }]
  const r = await audit({ 1220: 60000, 1930: 80000, 2081: -140000 }, first ? vouchers : vouchers.reverse(), -20000)
  expect(r.investerings).toEqual({ forvarv_anlaggningar: -80000, avyttring_anlaggningar: 60000, total: -20000 })
})

it('C3 distinguishes paid capital from a loan conversion and displays both gross loan flows', async () => {
  const r = await audit({ 1930: 75000, 2081: -25000, 2350: -50000 }, [
    { 1930: 50000, 2081: -50000 }, { 2350: 50000, 1930: -50000 },
    { 1930: 25000, 2350: -25000 }, { 2350: 25000, 1930: -25000 },
  ], 0)
  expect(r.finansierings).toMatchObject({ upptagna_lan: 25000, amorteringar: -75000, nyemission: 50000, total: 0 })
})

it('C4 excludes accrued interest and separates interest from a principal repayment', async () => {
  const r = await audit({ 1930: 100000, 2081: -50000, 2350: -50000 }, [
    { 1760: 11000, 8311: -11000 }, { 8410: 9000, 2960: -9000 },
    { 1930: -23000, 2350: 20000, 8410: 3000 }, { 1930: 1000, 8210: -1000 },
  ], -22000)
  expect(r.lopande).toMatchObject({ erhallen_ranta: 0, betald_ranta: -3000, erhallen_utdelning: 1000, total: -2000 })
  expect(r.finansierings.amorteringar).toBe(-20000)
})

it('C5 counts instalments and refunds on 1630 once, excluding deferred assets and liabilities', async () => {
  const r = await audit({ 1930: 50000, 2081: -50000 }, [
    { 1370: 10000, 8940: -10000 }, { 8910: 25000, 2512: -25000 },
    { 1630: 15000, 1930: -15000 }, { 2512: 15000, 1630: -15000 },
    { 1630: 2000, 2512: -2000 }, { 1930: 2000, 1630: -2000 },
  ], -13000)
  expect(r.lopande).toMatchObject({ skatt_betald: -15000, skatt_aterbetald: 2000, total: -13000 })
  expect(r.investerings.total).toBe(0)
})

it('includes the second page of bank receipts and payments', async () => {
  const vouchers = Array.from({ length: 1000 }, (_, i) => booked({ 1930: 100, 2350: -100 }, String(i)))
  vouchers.push(booked({ 2350: 100000, 1930: -100000 }, 'last'))
  const flows = await readCashPayments(cashDb(null, vouchers), 'co', 'year', null)
  expect(flows).toMatchObject({ borrowing: 100000, repayments: -100000 })
})

it('rejects a truncated voucher even if the remaining cash amounts net to zero', async () => {
  const vouchers = [booked({ 1930: 10, 1940: -10, 1220: 20 }, 'incomplete')]
  await expect(readCashPayments(cashDb(null, vouchers), 'co', 'year', null)).rejects.toThrow('balanserar')
})
