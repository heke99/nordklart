import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { insertAuthUser } from './fixtures'
import { insertCustomerInvoice, insertSupplierInvoice, seedSettlementCompany } from './settlement-fixtures'
import { getPool, withUserContext } from './setup'

it.each(['customer', 'supplier'])('matches %s overdue status and gives the latest snapshot precedence', async side => {
  const { companyId, userId } = await seedSettlementCompany()
  const accountant = await insertAuthUser()
  const agency = randomUUID()
  const db = getPool()
  await db.query("insert into agencies(id,name,created_by) values ($1,'Testbyrå',$2)", [agency, userId])
  await db.query("insert into agency_members(agency_id,user_id,role,status) values ($1,$2,'accountant','active')", [agency, accountant])
  await db.query("insert into agency_clients(agency_id,company_id,status,access_level) values ($1,$2,'active','bookkeeping')", [agency, companyId])
  const check = (expected: boolean) => withUserContext(accountant, async reader => {
    const { rows } = await reader.query(
      `select has_overdue_invoice, (invoice_status = 'overdue' or supplier_invoice_status = 'overdue') as previous
         from public.agency_client_overview_v where agency_id=$1 and company_id=$2`, [agency, companyId],
    )
    expect(rows).toEqual([{ has_overdue_invoice: expected, previous: expected }])
  })
  const invoice = { companyId, userId, total: 500 }
  await insertCustomerInvoice({ ...invoice, status: 'sent' })
  await insertSupplierInvoice({ ...invoice, status: 'approved' })
  await check(false)
  const first = side === 'customer' ? insertCustomerInvoice : insertSupplierInvoice
  const second = side === 'customer' ? insertSupplierInvoice : insertCustomerInvoice
  await first({ ...invoice, status: 'overdue' })
  await check(true)
  await second({ ...invoice, status: 'overdue' })
  await check(true)
  await db.query(`insert into agency_client_status_snapshots
    (agency_id,company_id,snapshot_date,invoice_status,supplier_invoice_status)
    values ($1,$2,'2026-02-01','unpaid','ok'), ($1,$2,'2026-01-01','overdue','overdue')`, [agency, companyId])
  await check(false)
  await db.query(`insert into agency_client_status_snapshots
    (agency_id,company_id,snapshot_date,invoice_status,supplier_invoice_status)
    values ($1,$2,'2026-03-01','overdue','ok')`, [agency, companyId])
  await check(true)
})
