import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { generateNESRUSubmission, getSRUFilename, neIdentity, validateNESRUSubmission } from '../../ne-bilaga/sru-generator'
import type { NEDeclaration } from '../../ne-bilaga/types'
import { sruArchive } from '../archive'
import { personalIdentityValid, sruStamp, validateForms } from '../transfer'
import { reportEndpoint } from '@/components/reports/sru-download'

const declaration = {
  companyInfo: { companyName: 'Åkeri Öst', orgNumber: '19800101-1231', postalCode: '123 45', city: 'Växjö' },
  rutor: { R1: 100, R5: 120, R11: -20 },
  balance: { B9: 200, B10: 200 },
  fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
} as NEDeclaration

describe('NE draft and shared SRU packaging', () => {
  it('round-trips both exact filenames and preserves Latin-1, CRLF and signed result', async () => {
    const files = generateNESRUSubmission(declaration)
    expect(validateNESRUSubmission(files).errors).toEqual([])
    expect(getSRUFilename(declaration)).toBe('NE_SRU_2026_UTKAST.zip')
    const zip = await JSZip.loadAsync(await sruArchive(files), { checkCRC32: true })
    expect(Object.keys(zip.files)).toEqual(['INFO.SRU', 'BLANKETTER.SRU'])
    const infoSru = (await zip.file('INFO.SRU')!.async('nodebuffer')).toString('latin1')
    const blanketterSru = (await zip.file('BLANKETTER.SRU')!.async('nodebuffer')).toString('latin1')
    expect(infoSru).toMatch(/#POSTNR 12345\r\n#POSTORT Växjö\r\n/)
    expect(blanketterSru).toContain('#UPPGIFT 7440 -20\r\n')
    expect({ infoSru, blanketterSru }).toMatchObject({ infoSru: files.infoSru, blanketterSru: files.blanketterSru })
    expect(validateNESRUSubmission({ ...files, infoSru, blanketterSru }).errors).toEqual([])
  })

  it('rejects missing postort, wrong check digit, removed codes and lossy encoding', async () => {
    const files = generateNESRUSubmission(declaration)
    expect(validateNESRUSubmission({ ...files, infoSru: files.infoSru.replace('#POSTORT Växjö\r\n', '') }).isValid).toBe(false)
    expect(validateForms(files.blanketterSru.replace('198001011231', '198001011232'), 'NE').length).toBeGreaterThan(0)
    expect(validateForms(files.blanketterSru.replace('7400', '8008'), 'NE').length).toBeGreaterThan(0)
    await expect(sruArchive({ ...files, infoSru: files.infoSru + '€' })).rejects.toThrow('ISO 8859-1')
  })

  it('resolves Stockholm midnight, birth dates and plus signs at the century boundary', () => {
    const now = new Date('2026-12-31T23:01:02Z')
    expect(sruStamp(now)).toEqual('20270101 000102')
    expect(neIdentity('271231+1234', now)).toEqual('192712311234')
    expect(neIdentity('800101-1231', now)).toEqual('198001011231')
    expect(personalIdentityValid('198001011231', '1979-12-31')).toBe(false)
  })

  it('uses the selected company for both purchased and subscription report requests', () => {
    expect(reportEndpoint('ink2', { companyId: 'company', periodId: 'p' })).toBe('/api/reports/ink2?period_id=p&company_id=company')
    expect(reportEndpoint('ne-bilaga', { periodId: 'p' })).toBe('/api/reports/ne-bilaga?period_id=p')
  })
})
