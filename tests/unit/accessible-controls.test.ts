import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AgencyClientList } from '@/components/agency/AgencyClientList'
import { ReportLibrary } from '@/components/reports/ReportLibrary'
import DocumentUploadZone from '@/components/bookkeeping/DocumentUploadZone'
import { getLibrarySections } from '@/lib/reports/catalog'
import sv from '@/messages/sv.json'
import en from '@/messages/en.json'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/lib/company/actions', () => ({ switchCompany: vi.fn() }))
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

describe('Accessible controls', () => {
  it('renders a distinct named workspace action for every agency client', () => {
    const clients = Array.from({ length: 100 }, (_, i) => ({
      agency_id: 'a', company_id: String(i), company_name: `Kund ${i}`, org_number: null,
      primary_accountant_name: null, primary_accountant_id: null, agency_client_status: 'active',
      bank_status: 'not_connected', vat_status: 'needs_attention', year_end_status: 'not_started',
      review_items_count: i, invoice_status: 'ok', supplier_invoice_status: 'ok',
      bankgiro_status: 'ok', next_deadline_at: null,
    }))
    const html = renderToStaticMarkup(createElement(AgencyClientList, { clients }))
    expect(html.match(/<button /g)).toHaveLength(100)
    expect(html.match(/<td\b/g)).toHaveLength(800)
    expect(html.match(/Ej kopplad/g)).toHaveLength(100)
    expect(html.match(/Behöver åtgärd/g)).toHaveLength(100)
    expect(html.match(/Ej startad/g)).toHaveLength(100)
    // Keep all 100 rows in the HTML without repeating lengthy utility
    // classes and icon markup for each of the 300 badges and 100 buttons.
    expect(Buffer.byteLength(html)).toBeLessThan(110_000)
    for (const client of clients) expect(html).toContain(`aria-label="Öppna ${client.company_name}"`)
  })

  it('exposes every visible report as a native button with a stable focus target', () => {
    const entityType = 'aktiebolag'
    const items = getLibrarySections(entityType, true).flatMap(section => section.items)
    const html = renderToStaticMarkup(createElement(ReportLibrary, {
      entityType, hasEmployees: true, onOpen: vi.fn(),
    }))
    expect(items.length).toBeGreaterThanOrEqual(17)
    expect(html.match(/<button /g)).toHaveLength(items.length)
    for (const report of items) {
      expect(html).toContain(`id="library-${report.slug}"`)
      expect(html).toContain(report.labelKey)
    }
  })

  it('uses a named button for file selection that respects disabled state', () => {
    for (const disabled of [true, false]) {
      const html = renderToStaticMarkup(createElement(DocumentUploadZone, {
        files: [], onFilesChange: vi.fn(), disabled,
      }))
      const button = html.match(/<button [^>]+>/)?.[0]
      expect(button).toContain('aria-label="Välj filer att ladda upp"')
      expect(button?.includes('disabled=""')).toBe(disabled)
    }
  })

  it.each([sv, en])('provides all audited article, invoice and accrual translations', messages => {
    const rows = readFileSync('docs/audits/system/underlag/ui-texter.tsv', 'utf8').trim().split('\n').slice(1)
    for (const row of rows) {
      const key = row.split('\t')[2]
      const text = key.split('.').reduce<unknown>((object, property) =>
        (object as Record<string, unknown>)?.[property], messages)
      expect(text, key).toMatch(/\S/)
    }
    expect(messages.article_detail.deactivate_confirm_title).toContain('{name}')
    expect(messages.invoice_editor.row_field).toContain('{row}')
    expect(messages.invoice_editor.row_field).toContain('{label}')
  })
})

describe('Accessible control wiring in pages with server dependencies', () => {
  const source = (path: string) => readFileSync(path, 'utf8')
  it('associates the six tax period selectors and report dates with labels', () => {
    for (const [prefix, path] of [['ps','PeriodiskSammanstallningView'], ['vat','views/index']]) {
      const file = source('components/reports/' + path + '.tsx')
      for (const field of ['year', 'period', 'type']) {
        const id = prefix + '-' + field
        expect(file).toContain('htmlFor="' + id + '"')
        expect(file).toContain('<select id="' + id + '"')
      }
    }
    const dates = source('components/common/ReportDateRange.tsx')
    for (const field of ['from', 'to']) {
      expect(dates).toContain("htmlFor={inputId + '-" + field + "'}")
      expect(dates).toContain("id={inputId + '-" + field + "'}")
    }
    expect(source('components/common/FiscalYearSelector.tsx')).toContain('aria-label={effectiveLabel')
  })
  it('distinguishes administrative status and wraps company form controls in labels', () => {
    expect(source('app/(dashboard)/platform/page.tsx')).toMatch(/<span role="status"[^<]*Superadmin aktiv/)
    const card = source('app/(dashboard)/platform/companies/[companyId]/page.tsx')
    const visible = /<(?:input|select) (?!type="hidden")/g
    expect(card.match(visible)?.length).toBeGreaterThanOrEqual(10)
    expect(card.replace(/<label\b[^>]*>[^<]+<(input|select) /g, '')).not.toMatch(visible)
    expect(source('components/agency/AddClientDialog.tsx')).toContain('aria-label="Kundbolag"')
  })
  it('labels journal notes, invoice rows and toast dismissal', () => {
    const notes = source('app/(dashboard)/bookkeeping/[id]/page.tsx')
    for (const action of ['cancel', 'edit', 'save']) expect(notes).toContain("aria-label={t('" + action + "_note_aria')}")
    const editor = source('components/invoices/InvoiceEditor.tsx')
    expect(editor.match(/aria-label=\{t\('row_field', \{ label: [^}]*row: index \+ 1/g)?.length).toBeGreaterThanOrEqual(5)
    expect(source('components/ui/toast.tsx')).toContain('aria-label="Stäng meddelande"')
  })
  it('exposes pressed and expanded states and uses the same reset on support cancellation', () => {
    expect(source('app/(auth)/register/page.tsx')).toContain('aria-pressed={active}')
    expect(source('components/reports/views/index.tsx').match(/aria-pressed=\{viewMode ===/g)).toHaveLength(2)
    expect(source('components/settings/BookingTemplatesPanel.tsx')).toContain('aria-expanded={isExpanded}')
    const support = source('components/ui/support-link.tsx')
    expect(support).toContain('onOpenChange={handleOpenChange}')
    expect(support).toContain('onClick={() => handleOpenChange(false)}')
  })
})
