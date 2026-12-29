import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { afterEach, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { GET } from '@/app/api/salary/runs/[id]/payslips/[employeeId]/pdf/route'
import { POST } from '@/app/api/salary/runs/[id]/payslips/send/route'
import { collectPayslips, payslipFilename, PAYSLIP_DELIVERY_NOTICE } from '../payslip-download'

vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('../employee-identity', () => ({ readEmployeeIdentity: () => '199001010000' }))

const people = ['Åström', 'Åström', 'Łukasz', 'Новак'].map((last_name, i) => ({
  id: 'slip-' + i, employee_id: 'person-' + i,
  employee: { first_name: 'Ewa', last_name, employment_type: 'employee' },
}))
afterEach(() => vi.unstubAllGlobals())

async function download(i: number) {
  const person = people[i]
  const net = 14700 + i * 700
  const rows: Record<string, unknown> = {
    companies: { name: 'Test AB' },
    salary_runs: { period_year: 2026, period_month: 3, payment_date: '2026-03-25' },
    salary_run_employees: {
      ...person, gross_salary: net / 0.7, net_salary: net, tax_withheld: net / 0.7 - net,
      avgifter_rate: 0.3142, avgifter_amount: 7000, vacation_accrual: 0, vacation_accrual_avgifter: 0,
      ytd_gross: net / 0.7, ytd_tax: net / 0.7 - net, ytd_net: net,
    },
  }
  const supabase = { from(table: string) {
    return { select() { return this }, eq() { return this }, single() { return { data: rows[table] } } }
  } }
  return (GET as unknown as (...args: unknown[]) => Promise<Response>)(
    new Request('http://localhost'), { supabase, companyId: 'company' },
    { params: Promise.resolve({ id: 'run', employeeId: person.employee_id }) },
  )
}

it('F153–154 produces four distinct readable PDFs with correct names and net pay for four recipients', async () => {
  const responses: Response[] = []
  for (let i = 0; i < people.length; i++) {
    const response = await download(i)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    const disposition = response.headers.get('content-disposition')!
    expect(disposition).toMatch(/^inline; filename="[A-Za-z0-9._-]+"; filename\*=UTF-8''/)
    expect(decodeURIComponent(disposition)).toContain(people[i].employee.last_name)
    responses.push(response)
  }
  vi.stubGlobal('fetch', vi.fn(async () => responses.shift()))
  const { zip, added, missing } = await collectPayslips('run', '2026-03', people)
  expect(added).toBe(4)
  expect(missing).toEqual([])
  const archive = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }), { checkCRC32: true })
  expect(Object.keys(archive.files)).toHaveLength(4)
  for (const [i, person] of people.entries()) {
    const bytes = await archive.file(payslipFilename('2026-03', person))!.async('nodebuffer')
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0)
    expect(bytes.toString('latin1')).toContain('/FontFile2')
    if (existsSync('/usr/bin/pdftotext')) {
      const text = execFileSync('/usr/bin/pdftotext', ['-', '-'], { input: bytes, encoding: 'utf8' })
      expect(text).toContain(person.employee.last_name)
      expect(text.replace(/\s/g, '')).toContain(String(14700 + i * 700) + ',00')
    }
  }
}, 30000)

it('F153 identifies failed downloads and continues after network, HTTP and incomplete PDF errors', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('interrupted')).mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce(new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } }))
    .mockResolvedValueOnce(await download(3))
  vi.stubGlobal('fetch', fetch)
  const { added, missing } = await collectPayslips('run', '2026-03', people)
  expect(added).toBe(1)
  expect(missing).toEqual(people.slice(0, 3).map(person => payslipFilename('2026-03', person)))
})

it('F153 normalized name collisions are separated by document id', () => {
  const names = ['A/B', 'A:B'].map((last_name, i) => payslipFilename('2026-03', {
    ...people[i], employee: { first_name: 'Test', last_name },
  }))
  expect(names).toEqual(['Lonespec_2026-03_A_B_Test_slip-0.pdf', 'Lonespec_2026-03_A_B_Test_slip-1.pdf'])
})

it('F155 tells both forms and the run view to use PDF while delivery is disabled', async () => {
  expect(PAYSLIP_DELIVERY_NOTICE).toMatch(/avstängt.*PDF/)
  expect((await POST(new Request('http://localhost'), { params: Promise.resolve({ id: 'run' }) })).status).toBe(503)
})
