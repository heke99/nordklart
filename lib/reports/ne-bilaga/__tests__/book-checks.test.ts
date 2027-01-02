import { describe, expect, it } from 'vitest'
import { checkLedger, isOwnerBenefit, soleTraderReview, statementBalanceRow } from '../book-checks'
import { findNEMapping } from '../account-mappings'

const checks = (nets: Record<string, number>) => checkLedger(new Map(Object.entries(nets)), new Map())

describe('K1 och NE vid blandade konton och ändrad bokföring', () => {
  it('N1 skiljer förskott från levererat lager och kräver kontroll per avtal', () => {
    expect(checks({1480:5000}).k1Errors.join()).toContain('5 000')
    expect(checks({1480:5001}).k1Errors).toEqual([])
    expect(checks({1480:5001}).k1Confirm.join()).toContain('delprestation')
    expect(statementBalanceRow('1480',5001,true)?.row).toBe('B8')
    expect(statementBalanceRow('1460',12000,true)).toBeUndefined()
    expect(statementBalanceRow('1480',12000,false)).toBeUndefined()
  })

  it('N2/F1 skiljer avtalad kredit och momsfordran från bankmedel och momsskuld', () => {
    expect(statementBalanceRow('1930',-25000,true)).toEqual({row:'B13',asset:false})
    expect(statementBalanceRow('1930',25000,true)).toBeUndefined()
    expect(statementBalanceRow('2650',4000,true)).toEqual({row:'B8',asset:true})
    expect(statementBalanceRow('2650',-25000,true)).toEqual({row:'B14',asset:false})
    expect(statementBalanceRow('2012',-25000,true)).toBeUndefined()
  })

  it('N3/N11 särredovisar hyror, eget uttag och stöd', () => {
    const row = (n:string) => findNEMapping(n,-1000)?.ruta
    expect(['3911','3912','3913','3404','3981'].map(row)).toEqual(['R2','R2','R1','R2','R2'])
  })

  it('F2 använder kontots innebörd för R3', () => {
    expect(isOwnerBenefit('3200','Bilförmån')).toBe(true)
    expect(isOwnerBenefit('3333','Bostadsförmån för delägare')).toBe(true)
    expect(isOwnerBenefit('3200','Försäljning VMB')).toBe(false)
    expect(isOwnerBenefit('7385','Bilförmån')).toBe(false)
  })

  it('N5/N7/N8 kräver underlag för innehav, avslut och justeringar', () => {
    expect(checks({1351:40000,1810:5000}).confirm.join()).toContain('1351, 1810')
    expect(checks({1930:0.01}).outstanding).toBe(true)
    expect(checks({1930:0,2010:-10}).outstanding).toBe(false)
    expect(checks({6982:10000,8314:-2000}).adjustments).toEqual({R13:10000,R14:2000})
  })

  it('N6/N9 visar följden för K1 innan låsning och tar med förberedda rättelser', () => {
    const rows = [
      {account_number:'1012',account_name:'Program',closing_debit:40000,closing_credit:0},
      {account_number:'3800',account_name:'Aktiverat arbete',closing_debit:0,closing_credit:40000},
      {account_number:'2150',account_name:'Reserv',closing_debit:0,closing_credit:1000},
    ]
    expect(soleTraderReview(rows,[]).join()).toContain('Egenutvecklade')
    expect(soleTraderReview(rows,[]).join()).toContain('B11')
    expect(soleTraderReview(rows.slice(0,1),[]).join()).toContain('förvärvade')
    expect(soleTraderReview(rows,[
      {account_number:'3800',debit_amount:40000,credit_amount:0},
      {account_number:'1012',debit_amount:0,credit_amount:40000},
      {account_number:'2150',debit_amount:1000,credit_amount:0},
      {account_number:'8850',debit_amount:0,credit_amount:1000},
    ])).toEqual([])
  })
})
