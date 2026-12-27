import { fixture, localRecord as one } from './lab.mjs'
const sale = one('invoices', "notes='Lab sale control'")
const emp = one('employees', 'id in (select employee_id from salary_run_employees)')
const run = one('salary_runs', 'period_month=4 and period_year=2026')
const bill = one('supplier_invoices', "supplier_invoice_number='Audit-2026-01'")
export const paths = {
  '/settings/[[...section]]': '/salary',
  '/assets/[id]/dispose': '/assets/' + one('assets', "name='Lab inventarie'") + '/dispose',
  '/invoices/[id]': '/invoices/' + sale,
  '/invoices/[id]/credit': '/invoices/' + sale + '/credit',
  '/invoices/[id]/edit': '/invoices/' + one('invoices', "notes='Lab edit'") + '/edit',
  '/invoices/recurring/[id]': '/invoices/recurring/' + one('recurring_invoice_schedules'),
  '/salary/employees/[id]': '/salary/employees/' + emp,
  '/salary/runs/[id]': '/salary/runs/' + run,
  '/salary/runs/[id]/employees/[employeeId]': '/salary/runs/' + run + '/employees/' + emp,
  '/expenses/[id]': '/expenses/' + bill,
  '/supplier-invoices/[id]': '/supplier-invoices/' + bill,
  '/chat/[id]': '/chat/' + one('agent_conversations', "title='Lab konversation'"),
  '/customers/[id]': '/customers/' + one('customers', "name='Kund 0001'"),
  '/articles/[id]': '/articles/' + one('articles', "name='Audit articles'"),
  '/suppliers/[id]': '/suppliers/' + one('suppliers', "name='Audit suppliers'"),
  '/bookkeeping/[id]': '/bookkeeping/' + one('journal_entries', "description='Audit reference 125'"),
  '/platform/companies/[companyId]': '/platform/companies/' + fixture.company,
  '/extensions/[sector]': '/extensions/general',
  '/extensions/[sector]/[extension]': '/extensions/general/nordklart-migration',
  '/e/[sector]/[slug]': '/e/general/nordklart-migration',
  '/invite/[token]': '/invite/lab-invalid',
  '/invoice-action/[token]': '/invoice-action/lab-invalid',
  '/docs/api/reference/[slug]': '/docs/api/reference/companies',
  '/docs/api/cookbook/[slug]': '/docs/api/cookbook/quickstart',
}
