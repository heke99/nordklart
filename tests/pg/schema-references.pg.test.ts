import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { getPool } from './setup'
import { insertAuthUser } from './fixtures'

it('F05 checks the original field references against the migrated database', async () => {
  const snapshot = readFileSync('docs/audits/system/underlag/schemaavvikelser.tsv', 'utf8')
  const rows = snapshot.trimEnd().split('\n').slice(1)
  expect(rows.length).toBeGreaterThanOrEqual(69)
  const columns = await getPool().query(
    "select table_name || '.' || column_name as name from information_schema.columns where table_schema='public'",
  )
  const schema = new Set(columns.rows.map(row => row.name))
  const stale: string[] = []
  // Only test literal calls at the known locations. Aliases on reads preserve
  // public response names and refer to the column after the colon.
  for (const row of rows) {
    const [table, column, method, file] = row.split('\t')
    if (schema.has(`${table}.${column}`)) continue
    const code = readFileSync(file, 'utf8')
    for (const chain of code.split(`.from('${table}')`).slice(1)) {
      const query = chain.split(/\.from\(|\n\s*(?:const |let |if |return |\})/)[0]
      const call = query.split(`.${method}(`)[1]?.split(')')[0]
      if (!call) continue
      const refs = method === 'select'
        ? call.replace(/\b\w+:/g, '')
        : ['insert', 'update', 'upsert'].includes(method) ? call : call.split(',')[0]
      if (new RegExp(`\\b${column}\\b`).test(refs)) stale.push(`${file} ${table}.${column}`)
    }
  }
  expect(stale).toEqual([])
})

it('F05 creates one preference per user and preserves an opt-out when the panel reopens', async () => {
  const user = await insertAuthUser()
  const db = getPool()
  const init = 'insert into notification_settings (user_id) values ($1) on conflict (user_id) do nothing'
  await db.query(init, [user])
  const result = await db.query(
    'update notification_settings set missing_underlag_enabled=false where user_id=$1 and missing_underlag_enabled',
    [user],
  )
  expect(result.rowCount).toBe(1)
  await db.query(init, [user])
  const rows = await db.query('select missing_underlag_enabled from notification_settings where user_id=$1', [user])
  expect(rows.rows).toEqual([{ missing_underlag_enabled: false }])
})

it('F05 checks direct fields and replacement sources for all 36 extended findings', async () => {
  const snapshot = readFileSync('docs/audits/system/underlag/tryck-schema.tsv', 'utf8')
  const keys = snapshot.trimEnd().split('\n').slice(1).map(row => {
    const [, table, column] = row.split('\t')
    return `${table}.${column}`
  })
  const direct: Record<string, string> = {
    'company_settings.invoice_default_notes': 'text',
    'company_settings.clearing_number': 'text',
    'company_settings.account_number': 'text',
    'company_settings.bank_name': 'text',
    'company_settings.default_our_reference': 'text',
    'company_settings.preliminary_tax_monthly': 'numeric',
    'customers.vat_number_validated': 'boolean',
    'customers.address_line2': 'text',
    'customers.default_payment_terms': 'integer',
    'invoices.ore_rounding': 'boolean',
    'notification_settings.missing_underlag_enabled': 'boolean',
  }
  // Empty lists mean no inference. Payroll status cannot tell us headcount,
  // and a ledger balance cannot tell us the share count or quota value.
  const sources: Record<string, string[]> = {
    'company_settings.employee_count': [],
    'company_settings.has_employees': ['company_settings.pays_salaries'],
    'company_settings.contact_email': ['profiles.email', 'company_members.user_id'],
    'company_settings.status': ['company_members.status'],
    'company_settings.address': ['company_settings.address_line1', 'company_settings.address_line2'],
    'company_settings.aktiekapital': ['journal_entry_lines.account_number', 'journal_entry_lines.credit_amount', 'journal_entry_lines.debit_amount'],
    'company_settings.antal_aktier': [],
    'company_settings.kvotvarde': [],
    'webhook_deliveries.last_error': ['webhook_deliveries.error'],
    'webhooks.user_id': ['webhooks.company_id'],
    'bank_file_imports.imported_at': ['bank_file_imports.updated_at'],
    'voucher_gap_explanations.gap_number': ['voucher_gap_explanations.gap_start', 'voucher_gap_explanations.gap_end'],
    'voucher_gap_explanations.created_by': ['voucher_gap_explanations.user_id'],
    'fiscal_periods.start_date': ['fiscal_periods.period_start'],
    'fiscal_periods.end_date': ['fiscal_periods.period_end'],
    'fiscal_periods.status': ['fiscal_periods.is_closed', 'fiscal_periods.locked_at'],
    'fiscal_periods.locked_through': ['company_settings.bookkeeping_locked_through'],
    'invoices.sent_at': ['event_log.event_type', 'event_log.entity_id', 'event_log.created_at'],
    'invoices.total_amount': ['invoices.total'],
    'notification_settings.company_id': ['notification_settings.user_id'],
    'journal_entry_lines.description': ['journal_entry_lines.line_description'],
    'supplier_invoices.total_amount': ['supplier_invoices.total'],
    'deadlines.completed_by': ['deadlines.is_completed', 'deadlines.completed_at'],
    'deadlines.type': ['deadlines.tax_deadline_type'],
    'deadlines.period': ['deadlines.tax_period'],
  }
  expect(keys).toHaveLength(36)
  expect([...Object.keys(direct), ...Object.keys(sources)].sort()).toEqual(keys.sort())
  const { rows } = await getPool().query(
    "select table_name || '.' || column_name as name, data_type, is_generated from information_schema.columns where table_schema='public'",
  )
  const schema = new Map(rows.map(row => [row.name, row]))
  for (const [name, type] of Object.entries(direct)) {
    expect(schema.get(name)?.data_type, name).toBe(type)
  }
  expect(schema.get('customers.vat_number_validated')?.is_generated).toBe('ALWAYS')
  expect(schema.get('customers.vat_number_validated_at')?.data_type).toBe('timestamp with time zone')
  for (const [oldName, names] of Object.entries(sources)) {
    for (const name of names) expect(schema.has(name), `${oldName} requires ${name}`).toBe(true)
  }
})
