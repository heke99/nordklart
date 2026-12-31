import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { generateSIEExport } from '../sie-export'
import { GET as download } from '@/app/api/reports/sie-export/route'

vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_operation: string, handler: unknown) => handler,
}))

const limit = 350
const options = { fiscal_period_id: 'period', company_name: 'Test AB', org_number: null }
const period = { id: 'period', period_start: '2025-01-01', period_end: '2025-12-31' }

// Exercise the Supabase client's actual Prefer and Range handling without a network.
function cappedClient(tables: Record<string, unknown[]>, explicitOpening = false, observe?: (url: URL) => Response | undefined) {
  return createClient('http://127.0.0.1:1', 'local-test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input))
      const observed = observe?.(url)
      if (observed) return observed
      const table = url.pathname.split('/').at(-1)!
      if (table === 'compute_prior_opening_balances_snapshot') {
        return Response.json({ code: 'PGRST202', message: 'Older schema' }, { status: 404 })
      }
      const params = url.searchParams
      if (table === 'fiscal_periods') {
        return Response.json(params.has('id')
          ? { ...period, opening_balance_entry_id: explicitOpening ? 'ob' : null }
          : [])
      }
      let rows = tables[table] ?? []
      if (table === 'journal_entries' && params.has('id')) {
        const ids = params.get('id')!.slice(4, -1).split(',')
        rows = rows.filter(row => ids.includes((row as { id: string }).id))
      }
      const offset = Number(params.get('offset') ?? 0)
      const size = Math.min(Number(params.get('limit') ?? limit), limit)
      const page = rows.slice(offset, offset + size)
      const counted = new Headers(init?.headers).get('prefer')?.includes('count=exact')
      const range = page.length ? `${offset}-${offset + page.length - 1}` : '*'
      const data = table === 'journal_entries'
        ? page.map(row => {
            const entry = row as { lines: unknown[] }
            const countedLines = params.get('select')?.includes('line_count:journal_entry_lines(count)')
            return { ...entry, lines: entry.lines.slice(0, limit),
              line_count: countedLines ? [{ count: entry.lines.length }] : undefined }
          })
        : page
      return Response.json(data, { headers: { 'content-range': `${range}/${counted ? rows.length : '*'}` } })
    } },
  })
}

function markerRow(created_at: string | null, count = 1) {
  return Response.json([{ created_at }], { headers: { 'Content-Range': '0-0/' + count } })
}

it.each([0, 1])('F17 catches late commits even with %i visible unrelated changes', async visible => {
  let reads = 0
  const client = cappedClient({ journal_entries: [voucher(1)] }, false, url => {
    if (!url.pathname.endsWith('/audit_log')) return
    if (url.searchParams.get('select') === 'created_at') {
      return markerRow('2026-01-02T03:04:05Z', ++reads === 1 ? 10 : 11 + visible)
    }
    return Response.json(visible ? [{ id: 'other', table_name: 'articles' }] : [],
      { headers: { 'Content-Range': visible ? '0-0/1' : '*/0' } })
  })
  await expect(generateSIEExport(client, 'company', options)).rejects.toThrow(/ändrades under exporten/)
  expect(reads).toBe(2)
})

it.each([
  ['journal_entries', null, '2025-02-01'],
  ['journal_entries', '2024-12-31', '2026-01-01'],
  ['fiscal_periods', '2025-01-01', '2025-01-01'],
  ['chart_of_accounts', null, null],
] as const)('F17 stops if %s changes after the last voucher page %#', async (table_name, old_date, new_date) => {
  const marker = '2026-01-02T03:04:05.123456+00:00'
  let readingBalances = false
  const probes: URL[] = []
  const client = cappedClient({ journal_entries: [voucher(1)] }, false, url => {
    if (url.pathname.endsWith('/compute_prior_opening_balances')) readingBalances = true
    if (!url.pathname.endsWith('/audit_log')) return
    probes.push(url)
    if (!readingBalances) return markerRow(marker)
    return Response.json([{ id:'changed', table_name, old_date, new_date,
      old_start: old_date, new_start: new_date }], { headers:{ 'Content-Range':'0-0/1' } })
  })
  await expect(generateSIEExport(client, 'company', options)).rejects.toThrow(/ändrades under exporten/)
  expect(probes).toHaveLength(2)
  expect(probes[0].searchParams.get('limit')).toBe('1')
  expect(probes[1].searchParams.get('created_at')).toBe('gt.' + marker)
  for (const probe of probes) expect(probe.searchParams.get('company_id')).toBe('eq.company')
})

it('F17 allows a later year posting during export and does not read complete audit payloads', async () => {
  let reads = 0
  const client = cappedClient({ journal_entries: [voucher(1)] }, false, url => {
    if (!url.pathname.endsWith('/audit_log')) return
    const select = url.searchParams.get('select')
    if (select === 'created_at') return markerRow('2026-01-01T10:00:00Z', ++reads)
    expect(select).toContain('new_date:new_state->>entry_date')
    expect(select).not.toContain('*')
    return Response.json([{ id:'later', table_name:'journal_entries', old_date:null, new_date:'2026-01-01' }],
      { headers:{ 'Content-Range':'0-0/1' } })
  })
  expect(await generateSIEExport(client, 'company', options)).toContain('#VER "A" 1 ')
})

it.each(['start', 'timestamp', 'finish', 'missing count', 'second page'])(
  'F17 rejects incomplete change checks at %s', async mode => {
    const client = cappedClient({ journal_entries: [voucher(1)] }, false, url => {
      if (!url.pathname.endsWith('/audit_log')) return
      if (url.searchParams.get('select') === 'created_at') {
        if (mode === 'start') return Response.json({ message:'unavailable' }, { status: 400 })
        return markerRow(mode === 'timestamp' ? null : '2026-01-01T10:00:00Z')
      }
      if (mode === 'finish') return Response.json({ message:'unavailable' }, { status: 400 })
      if (mode === 'second page') {
        if (url.searchParams.get('offset') === '1') return Response.json([], { headers: { 'Content-Range':'*/2' } })
        return Response.json([{ id:'later', table_name:'journal_entries', old_date:null, new_date:'2026-01-01' }],
          { headers:{ 'Content-Range':'0-0/2' } })
      }
      return Response.json([])
    })
    await expect(generateSIEExport(client, 'company', options))
      .rejects.toThrow(/Ändringshistoriken|unavailable|Antalet registerposter/)
  },
)

it.each(['project', 'cost_center'])('F17 refuses a missing %s referenced by a posted line', async key => {
  const entry = voucher(1)
  Object.assign(entry.lines[0], { [key]:'removed' })
  const client = cappedClient({ journal_entries: [entry] })
  await expect(generateSIEExport(client, 'company', options)).rejects.toThrow(/projekt|kostnadsställe/i)
})

function voucher(n: number, length = 2) {
  return {
    id: 'v' + n, voucher_number: n, entry_date: '2025-06-02', description: 'Sale',
    lines: Array.from({ length }, (_, i) => ({
      id: 'l' + i, account_number: i % 2 ? '3001' : '1930',
      debit_amount: i % 2 ? 0 : 1, credit_amount: i % 2 ? 1 : 0,
    })),
  }
}

it('exports 351 vouchers even if a gateway serves only 350 at a time', async () => {
  const client = cappedClient({ journal_entries: Array.from({ length: 351 }, (_, i) => voucher(i + 1)) })
  const sie = await generateSIEExport(client, 'company', options)
  expect(sie.match(/#VER /g)?.length).toBe(351)
  expect(sie).toContain('#RES 0 3001 -351.00')
})

it('recovers all 352 lines even when the first 350 are balanced', async () => {
  const entry = voucher(1, 352)
  Object.assign(entry.lines[351], { cost_center: 'K', project: 'P', dimensions: { 8: 'Extra' } })
  const projections = new Map<string, string>()
  const client = cappedClient({
    journal_entries: [entry], journal_entry_lines: entry.lines,
    cost_centers: [{ id: 'cost', code: 'K', name: 'Kontor' }],
    projects: [{ id: 'project', code: 'P', name: 'Projekt' }],
  }, false, url => {
    projections.set(url.pathname.split('/').at(-1)!, url.searchParams.get('select') ?? '')
    return undefined
  })
  const sie = await generateSIEExport(client, 'company', options)
  for (const table of ['journal_entries', 'journal_entry_lines']) {
    expect(projections.get(table)).not.toContain('*')
    for (const field of ['cost_center', 'project', 'dimensions']) expect(projections.get(table)).toContain(field)
  }
  expect(projections.get('journal_entry_lines')?.split(',')).toContain('id')
  expect(sie.match(/#TRANS /g)?.length).toBe(352)
  expect(sie).toContain('#TRANS 3001 {1 "K" 6 "P" 8 "Extra"} -1.00')
  expect(sie).toContain('#UB 0 1930 176.00')
})

it('rejects a balanced but incomplete re-read of a wide voucher', async () => {
  const entry = voucher(1, 352)
  const client = cappedClient({ journal_entries: [entry], journal_entry_lines: entry.lines.slice(0, 350) })
  await expect(generateSIEExport(client, 'company', options)).rejects.toThrow(/verifikationsrader/)
})

it.each([true, false])('keeps all 351 opening balances with explicit voucher = %s', async explicit => {
  const balances = Array.from({ length: 351 }, (_, i) => ({
    id: 'line' + i, account_number: i === 350 ? '2440' : String(1000 + i),
    debit: i === 350 ? 0 : 1, credit: i === 350 ? 350 : 0,
  }))
  const client = cappedClient(explicit
    ? { journal_entry_lines: balances.map(row => ({ ...row, debit_amount: row.debit, credit_amount: row.credit })) }
    : { compute_prior_opening_balances: balances }, explicit)
  const sie = await generateSIEExport(client, 'company', options)
  expect(sie.match(/#IB /g)?.length).toBe(351)
  expect(sie).toContain('#UB 0 2440 -350.00')
})

it.each(['id', 'voucher_series', 'voucher_number', 'missing'])('F17 aborts when the detail page changes %s', async field => {
  const entry = { ...voucher(1), voucher_series: 'A' }
  const client = cappedClient({ journal_entries: [entry] }, false, url => {
    const params = url.searchParams
    if (!params.get('select')?.includes('lines:journal_entry_lines')) return
    expect(params.get('company_id')).toBe('eq.company')
    expect(params.get('fiscal_period_id')).toBe('eq.period')
    expect(params.get('voucher_series')).toBe('eq.A')
    expect(params.getAll('voucher_number')).toEqual(['gte.1', 'lte.1'])
    if (field === 'missing') return Response.json([], { headers: { 'Content-Range': '*/0' } })
    return Response.json([{ ...entry, [field]: field === 'voucher_number' ? 2 : 'B', line_count: [{ count: 2 }] }],
      { headers: { 'Content-Range': '0-0/1' } })
  })
  await expect(generateSIEExport(client, 'company', options)).rejects.toThrow(/ändrades under exporten/)
})

it('F17 keeps gaps and starts a fresh interval on a series change', async () => {
  const rows = [1, 3, 5, 6].map((n, i) => ({ ...voucher(n), voucher_series: i < 2 ? 'A' : 'B' }))
  const ranges: string[][] = []
  const client = cappedClient({ journal_entries: rows }, false, url => {
    const q = url.searchParams
    if (!q.get('select')?.includes('lines:journal_entry_lines')) return
    const series = q.get('voucher_series')!
    ranges.push([series, ...q.getAll('voucher_number')])
    return Response.json(rows.filter(row => 'eq.' + row.voucher_series === series)
      .map(row => ({ ...row, line_count: [{ count: 2 }] })), { headers: { 'Content-Range': '0-1/2' } })
  })
  const sie = await generateSIEExport(client, 'company', options)
  expect(ranges).toEqual([['eq.A', 'gte.1', 'lte.3'], ['eq.B', 'gte.5', 'lte.6']])
  expect(sie.match(/^#VER "[AB]" \d+/gm)).toEqual(['#VER "A" 1', '#VER "A" 3', '#VER "B" 5', '#VER "B" 6'])
})

it.each(['insert', 'remove', 'replace', 'late commit'] as const)(
  'F17 reports an opening-balance conflict when a prior posting changes between pages (%s)', async mode => {
    const balances = (n: number) => [
      ...Array.from({ length: n }, (_, i) => ({ account_number: String(1000 + i), debit: 1, credit: 0 })),
      { account_number: '2440', debit: 0, credit: n },
    ]
    const tables = { compute_prior_opening_balances: balances(351) }
    const offsets: number[] = []
    let committed = false
    let checking = false
    const client = cappedClient(tables, false, url => {
      const table = url.pathname.split('/').at(-1)
      if (table === 'company_settings') return Response.json({ company_name: 'Test AB', org_number: null })
      if (table === 'fiscal_periods' && !url.searchParams.has('id')) {
        return Response.json([{ id: 'prior', period_start: '2024-01-01', period_end: '2024-12-31' }])
      }
      if (table === 'sie_comparative_result') return Response.json({ row_count: 0, movements: {} })
      if (table === 'compute_prior_opening_balances') {
        offsets.push(Number(url.searchParams.get('offset')))
        if (!committed && offsets.at(-1) === limit) {
          committed = true
          if (mode === 'replace') {
            tables.compute_prior_opening_balances[0].debit = 2
            tables.compute_prior_opening_balances.at(-1)!.credit = 352
          } else tables.compute_prior_opening_balances = balances(mode === 'remove' ? 350 : 352)
        }
      }
      if (table !== 'audit_log') return
      if (url.searchParams.get('select') === 'created_at') {
        checking = !committed
        return markerRow('2026-01-02T03:04:05.123456Z', committed ? 11 : 10)
      }
      if (checking && committed && mode !== 'late commit') {
        return Response.json([{ id: 'prior-posting', table_name: 'journal_entries',
          old_date: mode === 'insert' ? null : '2024-01-01', new_date: mode === 'remove' ? null : '2024-01-01' }],
          { headers: { 'Content-Range': '0-0/1' } })
      }
    })
    const request = () => download(new Request('http://local.invalid/api/reports/sie-export?period_id=period'), {
      supabase: client, companyId: 'company', requestId: 'test', log: { child: () => ({ error: vi.fn() }) },
    } as never)
    const conflict = await request()
    expect(conflict.status).toBe(409)
    expect(await conflict.json()).toMatchObject({ error: { code: 'SIE_EXPORT_CHANGED' } })
    expect(conflict.headers.has('Content-Disposition')).toBe(false)
    expect(offsets).toEqual([0, limit])
    const downloaded = await request()
    expect(downloaded.status).toBe(200)
    expect(downloaded.headers.get('Content-Disposition')).toContain('attachment')
    const retry = await downloaded.text()
    const n = mode === 'remove' ? 350 : mode === 'replace' ? 351 : 352
    for (const tag of ['#IB 0', '#UB -1', '#UB 0']) {
      const rows = retry.split('\r\n').filter(line => line.startsWith(tag + ' '))
      expect(rows).toHaveLength(n + 1)
      expect(rows).toContain(tag + ' 2440 -' + (mode === 'replace' ? 352 : n) + '.00')
      expect(rows.reduce((sum, line) => sum + Number(line.split(' ')[3]), 0)).toBe(0)
    }
  },
)

it.each(['no changes', 'next year only', 'unavailable audit'])('F17 preserves an opening balance read error with %s', async mode => {
  let reads = 0
  const client = cappedClient({}, false, url => {
    if (url.pathname.endsWith('/compute_prior_opening_balances')) {
      return Response.json({ message: 'historical lookup failed' }, { status: 400 })
    }
    if (mode === 'no changes' || !url.pathname.endsWith('/audit_log')) return
    if (url.searchParams.get('select') === 'created_at') return markerRow('2026-01-02T03:04:05Z', ++reads)
    if (mode === 'unavailable audit') return Response.json({ message: 'audit unavailable' }, { status: 400 })
    return Response.json([{ id: 'later', table_name: 'journal_entries', new_date: '2026-01-01' }],
      { headers: { 'Content-Range': '0-0/1' } })
  })
  await expect(generateSIEExport(client, 'company', options)).rejects.toThrow('historical lookup failed')
})

it.each([true, false])('reads a full opening balance for regular reports despite a 350-row cap (explicit %s)', async explicit => {
  const { getOpeningBalances } = await import('../opening-balances')
  const rows = Array.from({ length: 351 }, (_, n) => ({
    id: String(n), account_number: String(1000 + n), debit: 1, credit: 0, debit_amount: 1, credit_amount: 0,
  }))
  const db = cappedClient({ journal_entry_lines: rows, compute_prior_opening_balances: rows }, explicit)
  const { balances } = await getOpeningBalances(db, 'company', {
    period_start: '2025-01-01', opening_balance_entry_id: explicit ? 'ob' : null,
  })
  expect(balances.size).toBe(351)
  expect(balances.get('1350')).toEqual({ debit: 1, credit: 0 })
})
