import { read } from '../inventory.mjs'
import { suite, sql, fixture, origin } from './suite.mjs'
import { item } from './client.mjs'
const scoped = (table) => 'select count(*) from ' + table + " where company_id='" + fixture.company + "'"
const bill = item('supplier_invoices', "supplier_invoice_number='Audit-2026-01'")
const paid = item('invoices', "notes='Lab sale control'")
const sent = item('invoices', "invoice_number like 'TXLAB%' and status='sent'")
const source = item('sie_imports')
const doc = item('document_attachments', "file_name like 'TXLAB%'")
const chat = item('agent_conversations', "title='Lab konversation'")
const supplier = item('suppliers', "name='Audit suppliers'")
await suite('details', async ({ check, compare, blocked }) => {
  const get = (title, path, fn, expected = true) =>
    check(title, path, 'GET', undefined, (r) => [r.http, fn(r.json?.data, r.json)], [200, expected])
  await get('Databaskontroll från applikationen', '/api/health', (_, r) => r?.status, 'healthy')
  await get(
    'Tillgängliga verktygsbeskrivningar',
    '/.well-known/skills/index.json',
    (_, r) => r?.skills?.length > 0,
  )
  await get(
    'BankID medgivanden mot SQL',
    '/api/bankid/consents',
    (d) => d?.length,
    Number(sql(scoped('signed_consents'))),
  )
  await get(
    'Webhooklista och leveranser',
    '/api/webhooks/manage',
    (d) => Array.isArray(d?.webhooks) && Array.isArray(d?.deliveries),
  )
  await get('Lista egna klienter', '/api/settings/oauth-clients', Array.isArray)
  await get(
    'Läs konversationens historik',
    '/api/agent/conversations/' + chat,
    (d) => d?.conversation?.id === chat && Array.isArray(d.messages),
  )
  await get('Läs sparad SIE-import', '/api/import/sie/' + source, (d) => d?.id === source)
  await get('Versionshistorik för dokumentmetadata', '/api/documents/' + doc + '/versions', (d) =>
    d?.some((v) => v.id === doc),
  )
  await get(
    'Tolkningsstatus för metadata',
    '/api/documents/' + doc + '/extraction-status',
    (d) => d?.id === doc && !!d.status,
  )
  await get(
    'Tidigare betald leverantörsfaktura',
    '/api/supplier-invoices/' + bill,
    (d) => [d?.id === bill, d?.status, d?.remaining_amount],
    [true, 'paid', 0],
  )
  await get(
    'Kontoförslag för tidigare leverantör',
    '/api/supplier-invoices/booking-proposal?supplier_id=' + supplier,
    (d) => Number.isInteger(d?.historyLines) && !!d?.supplier,
  )
  await get(
    'Bedömning av skickad faktura utan ansökan',
    '/api/invoices/' + sent + '/financing',
    (d) => typeof d?.eligible === 'boolean' && Array.isArray(d?.issues) && !d?.application,
  )
  for (const [table, id] of [
    ['invoices', paid],
    ['supplier-invoices', bill],
  ]) {
    await get(
      'Kandidater för betald faktura · ' + table,
      '/api/' + table + '/' + id + '/voucher-candidates',
      (d) => d?.candidates?.length,
      0,
    )
  }
  for (const currency of ['EUR', 'SEK']) {
    const id = item(
      'supplier_invoices',
      `status='registered' and supplier_invoice_number like 'TXLAB%' and currency='${currency}'`,
    )
    for (const amount of [50, 125]) {
      // The supplier dialog labels the entered amount and lines in invoice currency.
      await get(
        'Betalningsdialog · ' + amount + ' ' + currency,
        '/api/supplier-invoices/' + id + '/mark-paid/preview?amount=' + amount + '&payment_account=1930',
        (_, r) => [
          r?.entry_type,
          r?.lines?.find((l) => l.account_number === '2440')?.debit_amount,
          r?.lines?.find((l) => l.account_number === '1930')?.credit_amount,
        ],
        ['clearing', amount, amount],
      )
    }
  }
  for (const path of ['/llms.txt', '/docs/api.md']) {
    await check(
      'Läs ' + path,
      path,
      'GET',
      undefined,
      (r) => [r.http, r.type, r.bytes.length > 200, /nordklart/i.test(r.bytes.toString())],
      [200, 'text/markdown', true, true],
    )
  }

  // These addresses redirect in next.config.ts before route.ts runs, so
  // they are kept out of the method totals. Never follow an external link.
  const slugs = (file) => [
    ...new Set(
      [...read('lib/docs/content/' + file + '.ts').matchAll(/slug: '([a-z0-9-]+)'/g)].map((m) => m[1]),
    ),
  ]
  const paths = [
    '/llms-full.txt',
    '/docs/api',
    ...['reference', 'errors', 'versioning', 'webhooks', 'changelog', 'connect-claude'].map(
      (name) => '/docs/api/' + name + '.md',
    ),
    ...slugs('reference').map((slug) => '/docs/api/reference/' + slug + '.md'),
    ...slugs('cookbook/index').map((slug) => '/docs/api/cookbook/' + slug + '.md'),
  ]
  for (const path of paths) {
    const title = 'Omdirigering ' + path.replaceAll('-', ' ')
    try {
      const r = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
      const expected = path === '/docs/api' ? '/' : path.replace('/docs/api/', '/')
      compare(
        title,
        [r.status, r.headers.get('location') === 'https://docs.nordklart.se' + expected],
        [308, true],
      )
      await r.body?.cancel()
    } catch (e) {
      blocked(title, e.name)
    }
  }
})
