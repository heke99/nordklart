import { describe, expect, it } from 'vitest'
import { CreateEmployeeSchema, UpdateEmployeeSchema } from '@/lib/api/schemas'
import { generateBgLb } from '../bg-lb-generator'
import { generatePain001 } from '../pain001-generator'

const recipient = { name: 'Test', clearingNumber: '6000', bankAccountNumber: '001234567', netSalary: 14000 }
const payer = { name: 'Test AB', senderBankgiro: '123-4567', iban: 'SE00', bic: 'TEST', orgNumber: '123456-7890' }
const options = { paymentDate: '2026-04-25', periodLabel: '2026-04', messageId: 'test' }
const employee = {
  first_name: 'Test', last_name: 'Test', personnummer: '199001011234',
  employment_start: '2026-01-01', monthly_salary: 24000, tax_table_number: 32, tax_municipality: 'Test',
}

describe('Salary bank details (F193, F194, F196)', () => {
  it('distinguishes clearing fields from leaving them unchanged without injecting defaults', () => {
    const cleared = { clearing_number: null, bank_account_number: null, email: null, phone: null, employment_end: null }
    expect(UpdateEmployeeSchema.parse(cleared)).toEqual(cleared)
    expect(UpdateEmployeeSchema.parse({ first_name: 'Ada' })).toEqual({ first_name: 'Ada' })
    expect(CreateEmployeeSchema.safeParse(employee).success).toBe(true)
  })

  it('requires both parts to be changed together', () => {
    for (const partial of [{ clearing_number: null }, { bank_account_number: '1234567' }]) {
      expect(UpdateEmployeeSchema.safeParse(partial).success).toBe(false)
    }
  })

  it.each([
    ['6000', 'saknas'], ['6000', '00000000'], ['0000', '1234567'], ['6000', '123456'],
    ['6000', '1234567X'], ['6000', '12345678901'], ['83271', '1234567890'],
    ['1708', '17080000000'], ['6000', '-12345678'], ['6000', ''], ['6000', '12-34+567'],
  ])('rejects invalid pair %s / %s before saving and in mixed batches', (clearing, account) => {
    const bank = { clearing_number: clearing, bank_account_number: account }
    const batch = [recipient, { ...recipient, clearingNumber: clearing, bankAccountNumber: account }]
    expect(CreateEmployeeSchema.safeParse({ ...employee, ...bank }).success).toBe(false)
    expect(UpdateEmployeeSchema.safeParse(bank).success).toBe(false)
    expect(() => generateBgLb(payer, batch, options)).toThrow()
    expect(() => generatePain001(payer, batch, options)).toThrow()
  })

  it.each([
    ['6000', '001234567', '60000001234567', '6000001234567'],
    ['8327-1', '123 456 789', '83271123456789', '83271123456789'],
    ['1708', '17082042825', '17080002042825', '17082042825'],
  ])('encodes %s without losing digits or duplicating the clearing', (clearing, account, lb, xml) => {
    const bank = { clearing_number: clearing, bank_account_number: account }
    const batch = [{ ...recipient, clearingNumber: clearing, bankAccountNumber: account }]
    expect(UpdateEmployeeSchema.safeParse(bank).success).toBe(true)
    const lines = generateBgLb(payer, batch, options).content.split('\r\n')
    expect(lines[1].slice(2, 16)).toBe(lb)
    expect(lines[2].slice(20, 32)).toBe('000001400000')
    expect(generatePain001(payer, batch, options)).toContain('<Othr><Id>' + xml + '</Id></Othr>')
  })
})
