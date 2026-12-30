import { createHash } from 'node:crypto'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eventBus } from '@/lib/events/bus'
import { createQueuedMockSupabase } from '@/tests/helpers'

vi.mock('@/lib/bokslut/arsredovisning/version-service', () => ({
  loadCurrentAnnualReportArtifact: vi.fn(),
}))
vi.mock('@/lib/bokslut/ixbrl/build-input', () => ({
  buildIxbrlInput: vi.fn(async () => ({
    entryPointId: 'k2-ab-risbs-2024-09-12',
    faststallelseintyg: { signerFirstName: 'Anna', signerLastName: 'Svensson', signerRole: 'VD' },
    period: { start: '2025-01-01', end: '2025-12-31' },
  })),
}))
vi.mock('@/lib/bokslut/ixbrl/document/k2-document', () => ({
  generateK2IxbrlDocument: vi.fn(() => ({ xhtml: '<?xml version="1.0"?><html></html>' })),
  archivedGenerationDate: vi.fn(() => null),
  embedKontrollsumma: vi.fn((xhtml: string) => xhtml),
}))
vi.mock('@/lib/bokslut/ixbrl/validate/rules', () => ({
  runPreflightChecks: vi.fn(() => ({ ok: true, issues: [] })),
}))
vi.mock('@/lib/core/documents/document-service', () => ({
  uploadDocument: vi.fn(async () => ({ id: 'doc-1' })),
}))
vi.mock('@/lib/auth/api-keys', () => ({
  createServiceClientNoCookies: vi.fn(() => {
    throw new Error('service client not expected in these tests')
  }),
}))

import { loadCurrentAnnualReportArtifact } from '@/lib/bokslut/arsredovisning/version-service'
import { uploadDocument } from '@/lib/core/documents/document-service'
import {
  applyHandelse,
  ensureSubscription,
  BolagsverketSubmissionError,
  handleWebhook,
  hashPnr,
  normalizeOrgnr,
  orderPolledHandelser,
  submitArsredovisning,
} from '../lib/submission-service'
import type { HandelseMeddelande } from '../types'

function makeLog() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

/**
 * Recording mock: chainable builder consuming queued results per terminal
 * (single/maybeSingle/await), capturing insert/update payloads per table so
 * tests can assert what was written.
 */
function makeRecordingSupabase(results: Array<{ data?: unknown; error?: unknown }>) {
  let idx = 0
  const updates: Array<{ table: string; payload: Record<string, unknown> }> = []
  const inserts: Array<{ table: string; payload: Record<string, unknown> }> = []
  const next = () => results[idx++] ?? { data: null, error: null }
  const makeBuilder = (table: string) => {
    const filters = new Map<string, unknown>()
    let update = false
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'or', 'in', 'order', 'limit', 'is']) {
      b[m] = () => b
    }
    b.eq = (key: string, value: unknown) => { filters.set(key, value); return b }
    const finish = () => {
      if (update && table === 'arsredovisning_submissions') {
        expect(filters.get('company_id')).toBe('company-1')
        expect(filters.get('id')).toBeTruthy()
      }
      return next()
    }
    b.insert = (payload: Record<string, unknown>) => {
      inserts.push({ table, payload })
      return b
    }
    b.update = (payload: Record<string, unknown>) => {
      update = true
      updates.push({ table, payload })
      return b
    }
    b.single = async () => finish()
    b.maybeSingle = async () => finish()
    b.then = (resolve: (v: unknown) => void) => resolve(finish())
    return b
  }
  return { supabase: { from: (table: string) => makeBuilder(table) } as never, updates, inserts }
}

function makeReceipt() {
  const submitted = Buffer.from('<?xml version="1.0"?><html></html>', 'utf8')
  return {
    orgnr: '5560001111',
    avsandare: '198001019876',
    undertecknare: '198001019876',
    handlingsinfo: {
      typ: 'arsredovisning_komplett',
      dokumentlangd: submitted.length,
      idnummer: '49679',
      sha256checksumma: createHash('sha256').update(submitted).digest('hex'),
    },
    url: 'https://ext.bolagsverket.se/eu/49679',
  }
}

function makeClientMock(overrides: Record<string, unknown> = {}) {
  return {
    environment: 'test',
    createInlamningToken: vi.fn(async () => ({
      token: 'tok-1',
      avtalstext: 'Avtalstext',
      avtalstextAndrad: '2017-12-06',
    })),
    createChecksumToken: vi.fn(async () => ({ token: 'tok-2', avtalstext: '', avtalstextAndrad: '' })),
    createChecksum: vi.fn(async () => ({ kontrollsumma: 'ksum', algoritm: 'SHA-256' })),
    kontrollera: vi.fn(async () => ({ orgnr: '5560001111', utfall: [] })),
    lamnaIn: vi.fn(async () => makeReceipt()),
    ...overrides,
  } as never
}

const submitParams = {
  companyId: 'company-1',
  userId: 'user-1',
  fiscalPeriodId: 'period-1',
  avsandarePnr: '198001019876',
  undertecknare: {
    pnr: '198001019876',
    fornamn: 'Anna',
    efternamn: 'Svensson',
    roll: 'VD',
    epost: 'anna@example.com',
  },
}

function message(overrides: Partial<HandelseMeddelande> = {}): HandelseMeddelande {
  return {
    typ: 'AR-v2',
    id: '5560001111',
    nr: 3,
    tid: '2026-06-01T10:00:00.000+02:00',
    data: {
      version: '2.0',
      handlingsinfo: [{ handling: 'arsredovisning', idnummer: '49679' }],
      status: 'arsred_inkommen',
    },
    ...overrides,
  }
}

describe('normalizeOrgnr / hashPnr', () => {
  it('normalizes 12-digit and dashed org numbers to the 10-digit API form', () => {
    expect(normalizeOrgnr('556000-1111')).toBe('5560001111')
    expect(normalizeOrgnr('165560001111')).toBe('5560001111')
    expect(normalizeOrgnr('5560001111')).toBe('5560001111')
  })

  it('hashes personnummer with company salt — never the raw value', () => {
    const hash = hashPnr('company-1', '19830101-9876')
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toContain('9876')
    expect(hashPnr('company-2', '198301019876')).not.toBe(hash)
    // Same pnr + company → stable.
    expect(hashPnr('company-1', '198301019876')).toBe(hash)
  })
})

describe('orderPolledHandelser', () => {
  it('orders a reversed batch by company sequence, collapsing duplicates and excluding other companies', () => {
    const newer = message({ nr: 5, data: { ...message().data, status: 'arsred_registrerad' } })
    const older = message({ nr: 4, data: { ...message().data, status: 'arsred_avslutad_ej_registrerad' } })
    expect(orderPolledHandelser([newer, message({ id: '5560002222' }), older, message(), older], older.id))
      .toEqual([message(), older, newer])
  })

  it('accepts duplicate references in different attachment and property order', () => {
    const report = { handling: 'arsredovisning' as const, idnummer: '49679' }
    const audit = { handling: 'revisionsberattelse' as const, idnummer: '49680' }
    const first = message({ data: { ...message().data, handlingsinfo: [report, audit] } })
    const last = message({ data: { ...message().data, handlingsinfo: [
      audit, { idnummer: report.idnummer, handling: report.handling },
    ] } })
    expect(orderPolledHandelser([first, last], first.id)).toHaveLength(1)
  })

  it('rejects contradictions within the same batch before deciding which message wins', () => {
    const registration = message({ data: { ...message().data, status: 'arsred_registrerad' } })
    expect(() => orderPolledHandelser([registration, message()], registration.id)).toThrow('Conflicting')
    expect(() => orderPolledHandelser([message({ nr: 1.1 })], registration.id)).toThrow('Invalid')
  })
})

describe('handleWebhook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    eventBus.clear()
  })

  it('rejects messages without a matching auth header (401)', async () => {
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({ data: [{ company_id: 'company-1', auth_secret: 'right-secret' }], error: null })

    const result = await handleWebhook(supabase as never, message(), 'wrong-secret')
    expect(result.status).toBe(401)
  })

  it('rejects messages for unknown orgnr (401)', async () => {
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({ data: [], error: null })

    const result = await handleWebhook(supabase as never, message(), 'any')
    expect(result.status).toBe(401)
  })

  it('acks the subscription test message without touching submissions', async () => {
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({ data: [{ company_id: 'company-1', auth_secret: 's3cret', environment: 'prod' }], error: null })

    const result = await handleWebhook(
      supabase as never,
      message({ nr: -1, data: { version: '2.0', status: 'test' } }),
      's3cret',
    )
    expect(result.status).toBe(200)
    expect(result.body.ok).toBe(true)
  })

  it('applies a real status event to the matching submission and emits events', async () => {
    const emitted: string[] = []
    eventBus.on('arsredovisning.status_changed', (payload) => {
      emitted.push(`changed:${payload.status}`)
    })
    eventBus.on('arsredovisning.registered', () => {
      emitted.push('registered')
    })

    const { supabase, enqueue } = createQueuedMockSupabase()
    // 1) subscription lookup
    enqueue({ data: [{ company_id: 'company-1', auth_secret: 's3cret', environment: 'prod' }], error: null })
    // 2) submission lookup by idnummer
    enqueue({
      data: [
        {
          id: 'sub-1',
          status: 'uploaded',
          fiscal_period_id: 'period-1',
          user_id: 'user-1',
          company_id: 'company-1',
        },
      ],
      error: null,
    })
    // 3) update
    enqueue({ data: { id: 'sub-1' }, error: null })

    const result = await handleWebhook(
      supabase as never,
      message({ data: { version: '2.0', handlingsinfo: [{ handling: 'arsredovisning', idnummer: '49679' }], status: 'arsred_registrerad' } }),
      's3cret',
    )
    expect(result.status).toBe(200)
    expect(emitted).toContain('changed:registrerad')
    expect(emitted).toContain('registered')
  })

  it('rejects an ambiguous environment rather than applying a test receipt to production', async () => {
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({ data: ['accept', 'prod'].map(environment => ({
      company_id: 'company-1', auth_secret: 'secret', environment,
    })) })
    expect((await handleWebhook(supabase as never, message(), 'secret')).status).toBe(409)
  })

  it('asks for redelivery if another writer wins, or if the lookup fails', async () => {
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({ error: { message: 'temporarily unavailable' } })
    expect((await handleWebhook(supabase as never, message(), 'secret')).status).toBe(503)
    enqueue({ data: [{ company_id: 'company-1', auth_secret: 'secret', environment: 'prod' }] })
    enqueue({ data: [{ id: 'one', status: 'uploaded', last_handelse_nr: null }] })
    enqueue({ data: null })
    expect((await handleWebhook(supabase as never, message(), 'secret')).status).toBe(503)
  })

  it('rejects invalid numbers and malformed document references before processing', async () => {
    const { supabase } = createQueuedMockSupabase()
    for (const invalid of [
      message({ nr: -2 }), message({ nr: 1.5 }), message({ nr: Number.MAX_SAFE_INTEGER + 1 }),
      { ...message(), data: { ...message().data, handlingsinfo: {} } },
      { ...message(), data: { ...message().data, handlingsinfo: [null] } },
      { ...message(), data: { ...message().data, handlingsinfo: [{ handling: 'arsredovisning', idnummer: ' ' }] } },
    ]) {
      const result = await handleWebhook(supabase as never, invalid as HandelseMeddelande, 'secret')
      expect(result.status).toBe(400)
    }
  })

  it('rejects malformed payloads (400)', async () => {
    const { supabase } = createQueuedMockSupabase()
    const result = await handleWebhook(
      supabase as never,
      {} as never,
      's3cret',
    )
    expect(result.status).toBe(400)
  })
})

describe('applyHandelse', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    eventBus.clear()
  })

  it('does not apply ambiguous, test-number, stale, conflicting or unknown decisions', async () => {
    const log = makeLog()
    for (const override of [
      { nr: -1 }, { nr: 2 }, { nr: 3 },
      { data: { ...message().data, handlingsinfo: [
        { handling: 'arsredovisning', idnummer: '49679' },
        { handling: 'arsredovisning', idnummer: 'other' },
      ] } },
      { data: { ...message().data, status: 'unexpected' } },
    ]) {
      const db = makeRecordingSupabase([{ data: [{ id: 'one', status: 'uploaded', last_handelse_nr: 3 }] }])
      expect(await applyHandelse(db.supabase, message(override as Partial<HandelseMeddelande>),
        ['company-1'], log, 'prod')).toBe(0)
      expect(db.updates).toHaveLength(0)
    }
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('conflicting sequence'), expect.anything())
  })

  it('uses the original decision timestamp on delayed deliveries and rejects impossible instants', async () => {
    const event = message({ data: { ...message().data, status: 'arsred_registrerad' } })
    const db = makeRecordingSupabase([{ data: [{ id: 'one', status: 'inkommen' }] }, { data: { id: 'one' } }])
    expect(await applyHandelse(db.supabase, event, ['company-1'], undefined, 'prod')).toBe(1)
    expect(db.updates[0].payload.registered_at).toBe('2026-06-01T08:00:00.000Z')
    for (const tid of ['2099-01-01T00:00:00Z', '2026-02-29T11:00:00Z', '2026-03-01T11:00:00']) {
      expect(await applyHandelse(db.supabase, { ...event, tid }, ['company-1'], undefined, 'prod')).toBe(0)
    }
    expect(db.updates).toHaveLength(1)
    expect(() => orderPolledHandelser([event, { ...event, tid: '2026-06-01T10:01:00+02:00' }], event.id)).toThrow('Conflicting')
  })

  it('keeps acceptance registrations out of production notifications', async () => {
    const emitted = vi.fn()
    eventBus.on('arsredovisning.registered', emitted)
    eventBus.on('arsredovisning.status_changed', emitted)
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({ data: [{ id: 'one', status: 'inkommen', last_handelse_nr: 2 }] })
    enqueue({ data: { id: 'one' } })
    const event = message({ data: { ...message().data, status: 'arsred_registrerad' } })
    expect(await applyHandelse(supabase as never, event, ['company-1'], undefined, 'accept')).toBe(1)
    expect(emitted).not.toHaveBeenCalled()
  })

  it('emits forelagd event on föreläggande and skips unknown statuses', async () => {
    const emitted: string[] = []
    eventBus.on('arsredovisning.forelagd', () => {
      emitted.push('forelagd')
    })

    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({
      data: [
        {
          id: 'sub-1',
          status: 'inkommen',
          fiscal_period_id: 'period-1',
          user_id: 'user-1',
          company_id: 'company-1',
        },
      ],
      error: null,
    })
    enqueue({ data: { id: 'sub-1' }, error: null })

    await applyHandelse(
      supabase as never,
      message({ data: { version: '2.0', handlingsinfo: [{ handling: 'arsredovisning', idnummer: '49679' }], status: 'arsred_forelaggande_skickat' } }),
      ['company-1'], undefined, 'prod',
    )
    expect(emitted).toEqual(['forelagd'])

    // Unknown status: nothing should be queried or emitted.
    await applyHandelse(
      supabase as never,
      message({ data: { version: '2.0', status: 'test' } }),
      ['company-1'], undefined, 'prod',
    )
    expect(emitted).toEqual(['forelagd'])
  })

  it('does not emit when the stored status already matches', async () => {
    const emitted: string[] = []
    eventBus.on('arsredovisning.status_changed', () => {
      emitted.push('changed')
    })
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({
      data: [
        {
          id: 'sub-1',
          status: 'inkommen',
          fiscal_period_id: 'period-1',
          user_id: 'user-1',
          company_id: 'company-1',
        },
      ],
      error: null,
    })

    enqueue({ data: { id: 'sub-1' }, error: null })
    await applyHandelse(supabase as never, message(), ['company-1'], undefined, 'prod')
    expect(emitted).toEqual([])
  })

  it('does not emit registration after a closed case or lost concurrent update', async () => {
    const emitted: string[] = []
    eventBus.on('arsredovisning.registered', () => { emitted.push('registered') })
    for (const status of ['avslutad', 'inkommen']) {
      const { supabase, enqueue } = createQueuedMockSupabase()
      enqueue({ data: [{ id: 'sub-1', company_id: 'company-1', status }], error: null })
      enqueue({ data: null, error: null })
      const result = applyHandelse(supabase as never,
        message({ data: { version: '2.0', handlingsinfo: [{ handling: 'arsredovisning', idnummer: '49679' }], status: 'arsred_registrerad' } }), ['company-1'], makeLog(), 'prod')
      if (status === 'avslutad') expect(await result).toBe(0)
      else await expect(result).rejects.toThrow('concurrently')
    }
    expect(emitted).toEqual([])
  })

  it('logs rejected transitions instead of silently continuing', async () => {
    const emitted: string[] = []
    eventBus.on('arsredovisning.status_changed', () => {
      emitted.push('changed')
    })
    const log = makeLog()
    const { supabase, enqueue } = createQueuedMockSupabase()
    // Stored status differs from the incoming one, but the DB trigger
    // rejects the transition.
    enqueue({
      data: [
        {
          id: 'sub-1',
          status: 'registrerad',
          fiscal_period_id: 'period-1',
          user_id: 'user-1',
          company_id: 'company-1',
        },
      ],
      error: null,
    })
    enqueue({ data: null, error: { message: 'Ogiltig statusövergång: registrerad → inkommen' } })

    await applyHandelse(supabase as never, message(), ['company-1'], log, 'prod')
    expect(log.warn).toHaveBeenCalledTimes(1)
    expect(log.warn.mock.calls[0][0]).toMatch(/rejected/)
    expect(emitted).toEqual([])
  })
})

describe('submitArsredovisning', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    eventBus.clear()
    vi.mocked(uploadDocument).mockResolvedValue({ id: 'doc-1' } as never)
  })

  it('refuses when an active submission already exists for the fiscal period', async () => {
    const { supabase, enqueue } = createQueuedMockSupabase()
    enqueue({ data: { org_number: '556000-1111' }, error: null }) // company_settings
    enqueue({ data: [{ id: 'sub-0', status: 'uploaded' }], error: null }) // active submissions

    await expect(
      submitArsredovisning(
        { supabase: supabase as never, client: makeClientMock(), appUrl: 'https://app.test', log: makeLog() },
        submitParams,
      ),
    ).rejects.toMatchObject({
      name: 'BolagsverketSubmissionError',
      code: 'BOLAGSVERKET_SUBMISSION_EXISTS',
    })
  })

  it('retains the archive pending reconciliation after a transport failure', async () => {
    const { supabase, updates } = makeRecordingSupabase([
      { data: { org_number: '5560001111' } }, // getOrgnr
      { data: [] },                            // no active submission
      { data: { id: 'acc-1' } },               // avtal acceptance exists
      { data: { id: 'sub-1' } },               // insert submission row
      { data: { id: 'sub-1' } },               // update → kontrollerad
      { data: { id: 'sub-1' } },               // prepared
    ])
    const client = makeClientMock({
      lamnaIn: vi.fn(async () => {
        throw new Error('inlamning exploded')
      }),
    })
    const log = makeLog()

    await expect(
      submitArsredovisning({ supabase, client, appUrl: 'https://app.test', log }, submitParams),
    ).rejects.toMatchObject({ code: 'BOLAGSVERKET_RECEIPT_UNCONFIRMED' })
    expect(updates.at(-1)?.payload).toMatchObject({ archived_document_id: 'doc-1' })
    expect(updates.some(u => u.payload.status === 'error')).toBe(false)
  })

  const preparation = [
    { data: { org_number: '5560001111' } }, { data: [] }, { data: { id: 'acc-1' } },
    { data: { id: 'sub-1' } }, { data: { id: 'sub-1' } },
  ]

  it.each([
    { orgnr: '5560002222', utfall: [] },
    { orgnr: '5560001111' },
    { orgnr: '5560001111', utfall: [{ typ: 'unknown' }] },
  ])('does not send with an unrelated or invalid control response %j', async response => {
    const { supabase, updates } = makeRecordingSupabase([...preparation, { data: { id: 'sub-1' } },
      { data: { id: 'sub-1' } }])
    const lamnaIn = vi.fn(async () => makeReceipt())
    await expect(submitArsredovisning({
      supabase, client: makeClientMock({ kontrollera: async () => response, lamnaIn }), appUrl: '', log: makeLog(),
    }, { ...submitParams, ignoreWarnings: true })).rejects.toThrow()
    expect(lamnaIn).not.toHaveBeenCalled()
    expect(uploadDocument).not.toHaveBeenCalled()
    expect(updates.at(-1)?.payload.status).toBe('error')
  })

  it.each([
    ['company', { orgnr: '5560002222' }],
    ['sender', { avsandare: '197507010011' }],
    ['signatory', { undertecknare: '197507010011' }],
    ['document type', { handlingsinfo: { ...makeReceipt().handlingsinfo, typ: 'revisionsberattelse' } }],
    ['document number', { handlingsinfo: { ...makeReceipt().handlingsinfo, idnummer: ' ' } }],
    ['document length', { handlingsinfo: { ...makeReceipt().handlingsinfo, dokumentlangd: 1 } }],
    ['archived bytes', { handlingsinfo: { ...makeReceipt().handlingsinfo, sha256checksumma: '0'.repeat(64) } }],
  ] as const)('D2/F140 retains the signed archive pending reconciliation on mismatched %s', async (_, mismatch) => {
    vi.mocked(loadCurrentAnnualReportArtifact).mockResolvedValueOnce({
      status: 'signed', bytes: new TextEncoder().encode('<?xml version="1.0"?><html></html>').buffer,
      version_id: 'v1', document_id: 'archive-1',
    } as never)
    const { supabase, updates } = makeRecordingSupabase([...preparation, { data: { id: 'project' } },
      { data: { id: 'sub-1' } }, { data: { id: 'sub-1' } }])
    const emitted = vi.fn()
    eventBus.on('arsredovisning.uploaded', emitted)
    const lamnaIn = vi.fn(async () => ({ ...makeReceipt(), ...mismatch }))
    await expect(submitArsredovisning({
      supabase, client: makeClientMock({ environment: 'prod', lamnaIn }), appUrl: '', log: makeLog(),
    }, submitParams)).rejects.toMatchObject({ code: 'BOLAGSVERKET_RECEIPT_UNCONFIRMED' })
    expect(lamnaIn).toHaveBeenCalledOnce()
    expect(updates.at(-1)?.payload).toMatchObject({ archived_document_id: 'archive-1' })
    expect(updates.some(u => u.payload.status === 'uploaded' || u.payload.status === 'error')).toBe(false)
    expect(emitted).not.toHaveBeenCalled()
  })

  it.each([
    { utfall: null, ignoreWarnings: false, outcome: 'uploaded' },
    { utfall: [{ typ: 'WARN' }], ignoreWarnings: false, outcome: 'kontrollera_stopped' },
    { utfall: [{ typ: 'WARN' }], ignoreWarnings: true, outcome: 'uploaded' },
    { utfall: [{ typ: 'ERROR' }], ignoreWarnings: true, outcome: 'kontrollera_stopped' },
  ])('D2 handles explicit control results and a matching base64 receipt %j', async scenario => {
    const { supabase } = makeRecordingSupabase([...preparation, { data: { id: 'sub-1' } },
      { data: { id: 'sub-1' } }])
    const receipt = makeReceipt()
    receipt.avsandare = '197507010011'
    receipt.handlingsinfo.sha256checksumma = Buffer.from(receipt.handlingsinfo.sha256checksumma, 'hex').toString('base64')
    const kontrollera = vi.fn(async () => ({ orgnr: receipt.orgnr, utfall: scenario.utfall }))
    const lamnaIn = vi.fn(async () => receipt)
    const result = await submitArsredovisning({
      supabase, client: makeClientMock({ kontrollera, lamnaIn }), appUrl: '', log: makeLog(),
    }, { ...submitParams, avsandarePnr: receipt.avsandare, ignoreWarnings: scenario.ignoreWarnings })
    expect(result.outcome).toBe(scenario.outcome)
    expect(lamnaIn).toHaveBeenCalledTimes(scenario.outcome === 'uploaded' ? 1 : 0)
  })

  it('refuses a change of signer or role before requesting a token', async () => {
    for (const change of [{ roll: 'Styrelseledamot' }, { efternamn: 'Persson' }]) {
      const { supabase } = makeRecordingSupabase(preparation)
      const createInlamningToken = vi.fn()
      const result = await submitArsredovisning(
        { supabase, client: makeClientMock({ createInlamningToken }), appUrl: '', log: makeLog() },
        { ...submitParams, undertecknare: { ...submitParams.undertecknare, ...change } },
      )
      expect(result).toMatchObject({ outcome: 'preflight_failed', issues: [{ code: 'ACC-CERT' }] })
      expect(createInlamningToken).not.toHaveBeenCalled()
    }
  })

  it('does not send if the signed artifact is missing or differs from the checked document', async () => {
    for (const archive of [null, { status: 'signed', bytes: new ArrayBuffer(1) }]) {
      vi.mocked(loadCurrentAnnualReportArtifact).mockResolvedValueOnce(archive as never)
      const { supabase } = makeRecordingSupabase(preparation)
      const createInlamningToken = vi.fn()
      const result = await submitArsredovisning(
        { supabase, client: makeClientMock({ environment: 'prod', createInlamningToken }), appUrl: '', log: makeLog() },
        submitParams,
      )
      expect(result).toMatchObject({ outcome: 'preflight_failed', issues: [{ code: 'ACC-ARCHIVE' }] })
      expect(createInlamningToken).not.toHaveBeenCalled()
    }
  })

  it('sends only unchanged signed bytes, using the existing document id and no optional injection', async () => {
    const bytes = new TextEncoder().encode('<?xml version="1.0"?><html></html>').buffer
    vi.mocked(loadCurrentAnnualReportArtifact).mockResolvedValueOnce({
      status: 'signed', bytes, version_id: 'v1', document_id: 'archive-1',
    } as never)
    const { supabase, updates } = makeRecordingSupabase([...preparation, { data: { id: 'project' } },
      { data: { id: 'sub-1' } }, { data: { id: 'sub-1' } }])
    const createChecksumToken = vi.fn()
    const emitted = vi.fn()
    eventBus.on('arsredovisning.uploaded', emitted)
    const client = makeClientMock({ environment: 'prod', createChecksumToken })
    const result = await submitArsredovisning({ supabase, client, appUrl: '', log: makeLog() }, submitParams)
    expect(result.outcome).toBe('uploaded')
    expect(result).toMatchObject({ subscriptionConfirmed: false })
    expect(emitted).toHaveBeenCalledOnce()
    expect(uploadDocument).not.toHaveBeenCalled()
    expect(createChecksumToken).not.toHaveBeenCalled()
    expect(updates.at(-1)?.payload).toMatchObject({ status: 'uploaded', archived_document_id: 'archive-1' })
  })

  it('D2 returns a conflict before transmission when the competing preparation wins', async () => {
    const { supabase, updates } = makeRecordingSupabase([
      ...preparation, { error: { code: '23505', message: 'annual_submission_reservation' } },
    ])
    const lamnaIn = vi.fn()
    const emitted = vi.fn()
    eventBus.on('arsredovisning.uploaded', emitted)
    await expect(submitArsredovisning({
      supabase, client: makeClientMock({ lamnaIn }), appUrl: '', log: makeLog(),
    }, submitParams)).rejects.toMatchObject({
      code: 'BOLAGSVERKET_SUBMISSION_EXISTS', details: { submission_id: 'sub-1' },
    })
    expect(lamnaIn).not.toHaveBeenCalled()
    expect(emitted).not.toHaveBeenCalled()
    expect(updates.at(-2)?.payload).toMatchObject({ archived_document_id: 'doc-1', dokument_id: 'doc-1' })
    expect(updates.at(-1)?.payload.status).toBe('error')
  })

  it('does not send when archive marking fails or the current project changed', async () => {
    for (const environment of ['test', 'prod']) {
      if (environment === 'prod') vi.mocked(loadCurrentAnnualReportArtifact).mockResolvedValueOnce({
        status: 'signed', bytes: new TextEncoder().encode('<?xml version="1.0"?><html></html>').buffer,
        version_id: 'v1', document_id: 'archive-1',
      } as never)
      const { supabase } = makeRecordingSupabase([...preparation, { data: null }])
      const lamnaIn = vi.fn()
      await expect(submitArsredovisning({
        supabase, client: makeClientMock({ environment, lamnaIn }), appUrl: '', log: makeLog(),
      }, submitParams)).rejects.toThrow()
      expect(lamnaIn).not.toHaveBeenCalled()
    }
  })

  it('requires manual reconciliation if a successful upload cannot be recorded locally', async () => {
    const emitted = vi.fn()
    eventBus.on('arsredovisning.uploaded', emitted)
    const { supabase, updates } = makeRecordingSupabase([...preparation, { data: { id: 'sub-1' } },
      { error: { message: 'write failed' } }])
    await expect(submitArsredovisning({
      supabase, client: makeClientMock(), appUrl: '', log: makeLog(),
    }, submitParams)).rejects.toMatchObject({ code: 'BOLAGSVERKET_RECEIPT_UNCONFIRMED' })
    expect(updates.some(u => u.payload.status === 'error')).toBe(false)
    expect(emitted).not.toHaveBeenCalled()
    const pending = makeRecordingSupabase([preparation[0], { data: [{ id: 'sub-1', status: 'kontrollerad' }] }])
    const createInlamningToken = vi.fn()
    await expect(submitArsredovisning({
      supabase: pending.supabase, client: makeClientMock({ createInlamningToken }), appUrl: '', log: makeLog(),
    }, submitParams)).rejects.toMatchObject({ code: 'BOLAGSVERKET_RECEIPT_UNCONFIRMED' })
    expect(createInlamningToken).not.toHaveBeenCalled()
  })

  it('BLOCKS the filing when the document archive fails (R14): row → error, throws, no lamnaIn', async () => {
    vi.mocked(uploadDocument).mockRejectedValueOnce(new Error('magic bytes rejected'))
    const { supabase, updates } = makeRecordingSupabase([
      { data: { org_number: '5560001111' } }, // getOrgnr
      { data: [] },                            // no active submission
      { data: { id: 'acc-1' } },               // avtal acceptance exists
      { data: { id: 'sub-1' } },               // insert submission row
      { data: { id: 'sub-1' } },               // update → kontrollerad
      {},                                      // update → error (archive block)
      {},                                      // markSubmissionError (outer catch)
    ])
    const log = makeLog()
    const client = makeClientMock()
    const uploaded: string[] = []
    eventBus.on('arsredovisning.uploaded', () => {
      uploaded.push('uploaded')
    })

    await expect(
      submitArsredovisning({ supabase, client, appUrl: 'https://app.test', log }, submitParams),
    ).rejects.toMatchObject({
      name: 'BolagsverketSubmissionError',
      code: 'BOLAGSVERKET_ARCHIVE_FAILED',
    })

    // The filing never reached Bolagsverket (Guard Rail #7: the exact filed
    // bytes must exist in our archive BEFORE upload).
    expect((client as { lamnaIn: ReturnType<typeof vi.fn> }).lamnaIn).not.toHaveBeenCalled()
    expect(uploaded).toEqual([])

    // The failure is logged AND persisted on the row as status 'error'.
    expect(log.error).toHaveBeenCalled()
    expect(String(log.error.mock.calls[0][0])).toMatch(/archive/)
    const errorUpdate = updates.find(
      (u) =>
        u.payload.status === 'error' &&
        typeof u.payload.error_message === 'string' &&
        (u.payload.error_message as string).includes('magic bytes rejected'),
    )
    expect(errorUpdate).toBeDefined()
    expect(errorUpdate!.table).toBe('arsredovisning_submissions')
    expect(updates.some((u) => u.payload.status === 'uploaded')).toBe(false)
  })

  it('successful path inserts payload_hash + idempotency_key and records archived_document_id (R14)', async () => {
    const { supabase, updates, inserts } = makeRecordingSupabase([
      { data: { org_number: '5560001111' } }, // getOrgnr
      { data: [] },                            // no active submission
      { data: { id: 'acc-1' } },               // avtal acceptance exists
      { data: { id: 'sub-1' } },               // insert submission row
      { data: { id: 'sub-1' } },               // update → kontrollerad
      { data: { id: 'sub-1' } },               // prepared
      { data: { id: 'sub-1' } },               // update → uploaded
      // ensureSubscription throws on the empty appUrl before any query.
    ])
    const log = makeLog()

    const result = await submitArsredovisning(
      { supabase, client: makeClientMock(), appUrl: '', log },
      submitParams,
    )
    expect(result.outcome).toBe('uploaded')
    expect(result).toMatchObject({ subscriptionConfirmed: false })

    // The draft row carries the exact-payload hash and a deterministic
    // idempotency key so retrying the identical document cannot double-file.
    const insert = inserts.find((i) => i.table === 'arsredovisning_submissions')
    expect(insert).toBeDefined()
    const xhtml = '<?xml version="1.0"?><html></html>'
    const expectedHash = createHash('sha256').update(xhtml, 'utf8').digest('hex')
    expect(insert!.payload.payload_hash).toBe(expectedHash)
    expect(insert!.payload.idempotency_key).toBe(`test:period-1:${expectedHash.slice(0, 32)}`)

    // The uploaded row references the archived räkenskapsinformation copy.
    const uploadedUpdate = updates.find((u) => u.payload.status === 'uploaded')
    expect(uploadedUpdate).toBeDefined()
    expect(uploadedUpdate!.payload.dokument_id).toBe('doc-1')
    expect(uploadedUpdate!.payload.archived_document_id).toBe('doc-1')

    // Subscription failure (invalid appUrl) is logged, not swallowed.
    expect(log.warn.mock.calls.some(([msg]) => /prenumeration/.test(String(msg)))).toBe(true)
  })

  it('exports BolagsverketSubmissionError with a stable code', () => {
    const err = new BolagsverketSubmissionError('BOLAGSVERKET_SUBMISSION_EXISTS', 'exists', {
      submission_id: 'sub-1',
    })
    expect(err.code).toBe('BOLAGSVERKET_SUBMISSION_EXISTS')
    expect(err.details).toEqual({ submission_id: 'sub-1' })
  })
})

describe('D2 – subscription confirmation', () => {
  it.each([{ error: { message: 'write failed' } }, { data: null }])('requires a stored renewal %j', async result => {
    const { supabase } = makeRecordingSupabase([{ data: { id: 'existing' } }, result])
    const createSubscription = vi.fn()
    const deps = { supabase, client: makeClientMock({ createSubscription }), appUrl: 'https://app.test', log: makeLog() }
    await expect(ensureSubscription(deps, 'company-1', 'user-1', '5560001111')).rejects.toThrow()
    expect(createSubscription).toHaveBeenCalledOnce()
  })
  it('confirms a persisted renewal', async () => {
    const { supabase } = makeRecordingSupabase([{ data: { id: 'existing' } }, { data: { id: 'existing' } }])
    const deps = { supabase, client: makeClientMock({ createSubscription: vi.fn() }), appUrl: 'https://app.test', log: makeLog() }
    await expect(ensureSubscription(deps, 'company-1', 'user-1', '5560001111')).resolves.toBeUndefined()
  })
})
