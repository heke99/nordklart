import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { sruArchive } from '../../sru/archive'
import { SKV_NE_FIELDS } from '../../sru/skv-field-codes'
import { completeNE, type NECompletionInput } from '../completion'
import {
  generateNESRUSubmission, getSRUFilename, NE_ADJUSTMENT_CODES, validateNESRUSubmission,
} from '../sru-generator'
import type { NEDeclaration } from '../types'

const complete = { requireComplete: true }

function reviewed(result: number, input: NECompletionInput = {}, year = 2026): NEDeclaration {
  const declaration: NEDeclaration = {
    companyInfo: { companyName: 'Åkeri Öst', orgNumber: '19800101-1231', postalCode: '123 45', city: 'Växjö' },
    fiscalYear: { id: 'fp', name: String(year), start: year + '-01-01', end: year + '-12-31', isClosed: true },
    rutor: { R1: Math.max(0,result), R2: 0, R3: 0, R4: 0, R5: Math.max(0,-result), R6: 0,
      R7: 0, R8: 0, R9: 0, R10: 0, R11: result },
    balance: { B1: 0, B2: 0, B3: 0, B4: 0, B5: 0, B6: 0, B7: 0, B8: 0, B9: 10000, B10: 10000,
      B11: 0, B12: 0, B13: 0, B14: 0, B15: 0, B16: 0 },
    breakdown: {} as NEDeclaration['breakdown'], warnings: [],
    review: { companyId: 'company', canWrite: true, basis: 'basis', approved: true, stale: false, blockers: [], reviewId: 'r' },
  }
  declaration.completion = completeNE(declaration, {
    businessDescription: 'Åkeri och bud', category: 'full', leasedCar: false, assisted: false,
    outsideEEA: false, simplified: true, ceased: false, allocationCapital: 0, savedAllocation: 0,
    employerPaidIncome: 0, reserveOpening: 0, expansionOpening: 0, reviewed: true, ...input,
  })
  return declaration
}

function exported(declaration: NEDeclaration) {
  const files = generateNESRUSubmission(declaration, complete)
  expect(validateNESRUSubmission(files, complete).errors).toEqual([])
  return files.blanketterSru.split('\r\n').filter(line => line.startsWith('#UPPGIFT ')).map(line => line.slice(9))
}

describe('reviewed NE in SKV 269', () => {
  it('uses the entire official set of adjustment and result codes, and no printed subtotal codes', () => {
    const expected = SKV_NE_FIELDS.filter(f => /^7[67]/.test(f.code)).map(f => f.code)
    expect([...Object.values(NE_ADJUSTMENT_CODES), '7703'].sort()).toEqual(expected.sort())
    for (const [key, code] of Object.entries(NE_ADJUSTMENT_CODES)) {
      expect(SKV_NE_FIELDS.find(f => f.code === code)?.label).toMatch(new RegExp('^' + key + '[.]'))
    }
  })

  it('encodes debit adjustments as magnitudes, handles both directions of R20 and permits a signed R41', () => {
    const loss = exported(reviewed(-50000, { R14: 150, R20: -500, R41: -500, R44: 5000,
      R45: 2000, lossStartYear: 2026, R46: 100, capitalLoss: 100 }))
    expect(loss).toEqual(expect.arrayContaining([
      '7500 50000', '7440 -50000', '7600 -50000', '7700 150', '7703 500', '7713 -500',
      '7611 5000', '7612 2000', '7613 100', '7730 43050', '8047 X',
    ]))
    expect(loss.some(line => /^(7614|7630|8046) /.test(line))).toBe(false)
    expect(exported(reviewed(50000, { R20: 1000 }))).toEqual(expect.arrayContaining(['7614 1000','7714 12750','7630 38250']))
  })

  it('writes one zero final result and both linked totals when R11 is exactly zero', () => {
    const zero = exported(reviewed(0))
    expect(zero).toEqual(expect.arrayContaining(['7440 0','7600 0','7630 0']))
    expect(zero.some(line => line.startsWith('7730 '))).toBe(false)
  })

  it('includes 7020–7025, assistance and all applicable supplemental amounts in the correct year', async () => {
    const data = reviewed(100000, {
      category: 'passive', leasedCar: true, simplified: false, assisted: true, outsideEEA: true,
      shareSource: 'lead', responsiblePerson: '198001011231', R19: 500, carDeduction: 2500, interestDeducted: 2000,
      depreciationReversal: 300, buildingDepreciation: 600, landDepreciation: 700,
      allocationCapital: 100000, R30: 5000, R36: 10000, expansionCapital: 15000,
    })
    expect(getSRUFilename(data, false)).toBe('NE_SRU_2026.zip')
    const fields = exported(data)
    expect(fields).toEqual(expect.arrayContaining([
      '7020 Åkeri och bud', '7021 X', '7023 X', '7024 X', '7025 198001011231', '8046 X',
      '8000 X', '8002 2500', '8003 2000', '8004 300', '8006 600', '8007 700', '8009 100000',
      '8011 3550', '8012 15000', '7708 5000', '7710 10000', '7714 17100', '7630 68400',
    ]))
    expect(fields.some(line => /^8008 /.test(line))).toBe(false)
    expect(exported(reviewed(1, { replacementFunds: 6000 }, 2025))).toContain('8008 6000')
    const files = generateNESRUSubmission(data, complete)
    const zip = await JSZip.loadAsync(await sruArchive(files), { checkCRC32: true })
    const blanketterSru = (await zip.file('BLANKETTER.SRU')!.async('nodebuffer')).toString('latin1')
    expect(blanketterSru).toBe(files.blanketterSru)
    expect(validateNESRUSubmission({ ...files, blanketterSru }, complete).isValid).toBe(true)
  })

  it('stores the absolute negative capital in its own code, subtracting earlier savings first', () => {
    const amounts = exported(reviewed(0, { otherNegativeCapital: 0, allocationCapital: -600000, savedAllocation: 2000,
      expansionOpening: 500, R37: 500 }))
    expect(amounts).toEqual(expect.arrayContaining(['7607 19300', '8010 600000', '7609 500', '7630 14850']))
    expect(amounts.some(line => /^(8009|8011|8012) /.test(line))).toBe(false)
  })

  it('recomputes totals from inputs and rejects unreviewed, stale, open and partial declarations', () => {
    const data = reviewed(100000)
    data.completion!.rows.R47 = 1
    expect(exported(data)).toContain('7630 75000')
    expect(() => generateNESRUSubmission(reviewed(1, { reviewed: false }))).toThrow()
    expect(() => generateNESRUSubmission({ ...data, review: { ...data.review!, stale: true } })).toThrow()
    expect(() => generateNESRUSubmission({ ...data, fiscalYear: { ...data.fiscalYear, isClosed: false } })).toThrow()
    expect(() => generateNESRUSubmission({ ...data, completion: undefined }, complete)).toThrow()
    const draft = generateNESRUSubmission({ ...data, completion: undefined, review: undefined })
    expect(validateNESRUSubmission(draft).isValid).toBe(true)
    expect(validateNESRUSubmission(draft, complete).isValid).toBe(false)
  })

  it.each([
    ['7600 100000', '7600 100001'], ['7630 75000', '7630 74999'],
    ['7630 75000', '7730 -75000'], ['7630 75000', '7630 075000'],
    ['7630 75000', '7630 75000\r\n#UPPGIFT 7730 0'],
    ['7020 Åkeri och bud', '7020 ' + 'x'.repeat(81)], ['7020 Åkeri och bud', '7020 #Ny'],
    ['8047 X', '8047 X\r\n#UPPGIFT 8046 X'], ['8047 X', '8047 X\r\n#UPPGIFT 7025 198001011232'],
    ['8047 X', '8047 X\r\n#UPPGIFT 8008 10'], ['8047 X', '8047 X\r\n#UPPGIFT 7320 0'],
    ['8047 X', '8047 X\r\n#UPPGIFT 7614 500\r\n#UPPGIFT 7703 500'],
  ])('detects an invalid or inconsistent replacement %s → %s', (before, after) => {
    const files = generateNESRUSubmission(reviewed(100000), complete)
    expect(validateNESRUSubmission({ ...files, blanketterSru: files.blanketterSru.replace(before, after) }, complete).isValid).toBe(false)
  })
})

describe('NE allocation and paper trail, 2026', () => {
  const other = '199001010017'
  it('omits the shared books and R12 when someone else reports the entire joint operation', () => {
    expect(reviewed(100000, { shareSource:'jointOnly', responsiblePerson:other }).completion?.ready).toBe(false)
    expect(reviewed(100000, { R19:0, shareSource:'jointOnly', responsiblePerson:other }).completion?.ready).toBe(true)
    const data = reviewed(100000, { R19:40000, shareSource:'jointOnly', responsiblePerson:other })
    const fields = exported(data)
    expect(fields).toContain('7630 30000')
    expect(fields).toContain('7025 ' + other)
    expect(fields.some(line => /^(72|73|74|75|7600)/.test(line))).toBe(false)
    expect(reviewed(100000, { R19:40000, responsiblePerson:other }).completion?.ready).toBe(false)
    expect(reviewed(100000, { R19:40000, shareSource:'jointOnly', responsiblePerson:'198001011231' }).completion?.ready).toBe(false)
    expect(reviewed(100000, { R19:40000, shareSource:'jointOnly', responsiblePerson:other, R13:1 }).completion?.ready).toBe(false)
  })
  it('retains the owner’s own books separately and requires an origin for R18/R19', () => {
    const own = exported(reviewed(60000, { R19:40000, shareSource:'ownPlusJoint', responsiblePerson:other }))
    expect(own).toEqual(expect.arrayContaining(['7440 60000','7630 75000']))
    const lead = exported(reviewed(100000, { R18:60000, shareSource:'lead', responsiblePerson:'198001011231' }))
    expect(lead).toContain('7630 30000')
    for (const key of ['R19','R18']) {
      const ownNea = exported(reviewed(100000, { [key]:10000, shareSource:'ownNEA' }))
      expect(ownNea.some(line => line.startsWith('7025 '))).toBe(false)
      expect(ownNea).toContain(key === 'R19' ? '7630 82500' : '7630 67500')
      expect(reviewed(100000, { [key]:10000, shareSource:'lead' }).completion?.ready).toBe(false)
    }
  })
  it('uses the combined negative amounts only for the threshold, including savings offset', () => {
    const input = {allocationCapital:-400000, otherNegativeCapital:-200000}
    expect(exported(reviewed(100000,input))).toEqual(expect.arrayContaining(['8010 400000','7607 14200']))
    expect(reviewed(100000,{ ...input, savedAllocation:2000 }).completion?.rows.R31).toBe(12200)
    expect(reviewed(100000,{ ...input, otherNegativeCapital:-100000 }).completion?.rows.R31).toBe(0)
    expect(reviewed(100000,{ ...input, otherNegativeCapital:100000 }).completion?.ready).toBe(false)
  })
  it('limits R43 using the net income for which another party paid employer fees', () => {
    const paid = { employerPaidIncome:40000, employerPaidCosts:0 }
    expect(exported(reviewed(100000,paid))).toEqual(expect.arrayContaining(['7714 15000','7630 85000']))
    const withCosts = {...paid,employerPaidCosts:8000}
    expect(exported(reviewed(80000,withCosts))).toEqual(expect.arrayContaining(['7714 12000','7630 68000']))
    expect(reviewed(80000,{...withCosts, R43:12001}).completion?.ready).toBe(false)
    expect(reviewed(80000,{employerPaidIncome:40000}).completion?.ready).toBe(false)
  })
  it('rejects remaining funds on cessation and recomputes nature deposit room after R16', () => {
    expect(reviewed(100000,{ceased:true}).completion?.ready).toBe(false)
    const nature = {depositType:'nature',depositPaid:45000,R28:45000,depositSurplus:50000,
      natureAgreement:'2026-04-04',natureCompensation:50000,natureYears:6} as const
    expect(reviewed(50000,nature).completion?.ready).toBe(true)
    expect(reviewed(50000,{...nature,R16:40000}).completion?.ready).toBe(false)
  })
})
