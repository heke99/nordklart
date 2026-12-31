import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { insertCompanyMember, insertDraftJournalEntry } from './fixtures'
import { insertBankTransaction, insertCustomerInvoice, seedSettlementCompany } from './settlement-fixtures'
import { getPool, withUserContext } from './setup'

const empty = {
  customers: false, invoices: false, receipts: false, transactions: false,
  posted: false, sie_imports: false, skatteverket: false,
}
const activity = (user: string, company: string) => withUserContext(user, async db =>
  (await db.query('select public.dashboard_activity($1) as flags', [company])).rows[0].flags)

it('F70 reports individual activity flags only for the selected company and qualifying states', async () => {
  const a = await seedSettlementCompany()
  const b = await seedSettlementCompany()
  const db = getPool()
  await insertCompanyMember({ userId: a.userId, companyId: b.companyId, role: 'viewer' })
  const read = () => activity(a.userId, a.companyId)
  const receipt = [a.userId, a.companyId]
  await insertDraftJournalEntry(a)
  await db.query(`insert into sie_imports(user_id,company_id,filename,file_hash,sie_type,status)
    values ($1,$2,'test.se',$3,4,'failed')`, [...receipt, randomUUID()])
  expect(await read()).toEqual(empty)
  await insertBankTransaction({ ...a, amount: 50 })
  expect(await read()).toEqual({ ...empty, transactions: true })
  await db.query("insert into receipts(user_id,company_id,image_url,status) values ($1,$2,'https://example.invalid/test','pending')", receipt)
  expect(await read()).toEqual({ ...empty, transactions: true, receipts: true })
  await insertCustomerInvoice({ ...a, total: 250, status: 'sent' })
  const trading = { ...empty, transactions: true, receipts: true, customers: true, invoices: true }
  expect(await read()).toEqual(trading)
  await insertDraftJournalEntry({ ...a, status: 'posted', voucherNumber: 1 })
  expect(await read()).toEqual({ ...trading, posted: true })
  await db.query(`insert into sie_imports(user_id,company_id,filename,file_hash,sie_type,status)
    values ($1,$2,'ok.se',$3,4,'completed')`, [...receipt, randomUUID()])
  expect(await read()).toEqual({ ...trading, posted: true, sie_imports: true })
  await db.query(`insert into skatteverket_tokens(user_id,company_id,access_token,expires_at)
    values ($1,$2,'test',now()+interval '1 hour')`, receipt)
  expect(await read()).toEqual({ ...trading, posted: true, sie_imports: true, skatteverket: true })
  expect(await activity(a.userId, b.companyId)).toEqual(empty)
})

it('F70 reflects active and ended agency assignments on the next read', async () => {
  const client = await seedSettlementCompany()
  const staff = await seedSettlementCompany()
  const db = getPool()
  const agency = randomUUID()
  await insertCustomerInvoice({ ...client, total: 250, status: 'sent' })
  await db.query("insert into agencies(id,name,created_by) values ($1,'Testbyrå',$2)", [agency, staff.userId])
  await db.query("insert into agency_members(agency_id,user_id,role,status) values ($1,$2,'accountant','active')", [agency, staff.userId])
  const read = () => activity(staff.userId, client.companyId)
  expect(await read()).toBeNull()
  await db.query("insert into agency_clients(agency_id,company_id,status,access_level) values ($1,$2,'active','bookkeeping')", [agency, client.companyId])
  expect(await read()).toEqual({ ...empty, invoices: true, customers: true })
  await db.query("update agency_clients set status='ended',ended_at=now() where agency_id=$1 and company_id=$2", [agency, client.companyId])
  expect(await read()).toBeNull()
})
