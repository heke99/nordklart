import { describe, it, expect } from 'vitest'
import { generateBankgiroPaymentBgLb } from '../bg-lb-generator'

const company = {
  name: 'Acme AB',
  senderBankgiro: '123-4567',
}

describe('generateBankgiroPaymentBgLb', () => {
  it('produces opening + TK14 + closing records', () => {
    const result = generateBankgiroPaymentBgLb(
      company,
      {
        receiverBankgiro: '5050-1055',
        ocr: '1655601234560',
        amount: 12345.67,
        receiverName: 'Skatteverket',
      },
      { paymentDate: '2026-05-12', periodLabel: '2026-04' }
    )
    const lines = result.content.split('\r\n').filter((l) => l)
    expect(lines).toHaveLength(3)
    expect(lines[0].slice(0, 2)).toBe('11')
    expect(lines[1].slice(0, 2)).toBe('14')
    expect(lines[2].slice(0, 2)).toBe('29')
    expect(result.recordCount).toBe(1)
    expect(result.totalAmount).toBe(12345.67)
  })

  it('all records are exactly 80 characters', () => {
    const result = generateBankgiroPaymentBgLb(
      company,
      { receiverBankgiro: '5050-1055', ocr: '1655601234560', amount: 1000 },
      { paymentDate: '2026-05-12', periodLabel: '2026-04' }
    )
    for (const line of result.content.split('\r\n').filter((l) => l)) {
      expect(line.length).toBe(80)
    }
  })

  it('encodes receiver bankgiro right-justified zero-padded', () => {
    const result = generateBankgiroPaymentBgLb(
      company,
      { receiverBankgiro: '5050-1055', ocr: '1655601234560', amount: 1000 },
      { paymentDate: '2026-05-12', periodLabel: '2026-04' }
    )
    const paymentLine = result.content.split('\r\n')[1]
    // Pos 3-12 = receiver BG (10 digits)
    expect(paymentLine.slice(2, 12)).toBe('0050501055')
  })

  it('encodes OCR right-justified zero-padded in pos 13-37', () => {
    const result = generateBankgiroPaymentBgLb(
      company,
      { receiverBankgiro: '5050-1055', ocr: '1655601234560', amount: 1000 },
      { paymentDate: '2026-05-12', periodLabel: '2026-04' }
    )
    const paymentLine = result.content.split('\r\n')[1]
    // OCR "1655601234560" (13 digits) padded to 25 chars right-justified = 12 zeros + OCR
    expect(paymentLine.slice(12, 37)).toBe('0000000000001655601234560')
    expect(paymentLine.slice(12, 37).length).toBe(25)
    expect(paymentLine.slice(12, 37).endsWith('1655601234560')).toBe(true)
  })

  it('encodes amount in öre (no decimal)', () => {
    const result = generateBankgiroPaymentBgLb(
      company,
      { receiverBankgiro: '5050-1055', ocr: '1655601234560', amount: 12345.67 },
      { paymentDate: '2026-05-12', periodLabel: '2026-04' }
    )
    const paymentLine = result.content.split('\r\n')[1]
    // Pos 38-49 = amount in öre (12 digits)
    expect(paymentLine.slice(37, 49)).toBe('000001234567')
  })

  it('rejects invalid receiver bankgiro', () => {
    expect(() =>
      generateBankgiroPaymentBgLb(
        company,
        { receiverBankgiro: 'invalid', ocr: '1655601234560', amount: 100 },
        { paymentDate: '2026-05-12', periodLabel: '2026-04' }
      )
    ).toThrow(/mottagar-bankgiro/)
  })

  it('rejects invalid OCR (non-numeric)', () => {
    expect(() =>
      generateBankgiroPaymentBgLb(
        company,
        { receiverBankgiro: '5050-1055', ocr: 'abcdef', amount: 100 },
        { paymentDate: '2026-05-12', periodLabel: '2026-04' }
      )
    ).toThrow(/OCR/)
  })

  it('closing record sums total amount in öre', () => {
    const result = generateBankgiroPaymentBgLb(
      company,
      { receiverBankgiro: '5050-1055', ocr: '1655601234560', amount: 100.5 },
      { paymentDate: '2026-05-12', periodLabel: '2026-04' }
    )
    const closing = result.content.split('\r\n').filter((l) => l)[2]
    expect(closing.slice(20, 32)).toBe('000000010050')  // 100.50 SEK = 10050 öre
  })
})

describe('Skattekonto OCR format', () => {
  it.each(['55601234566','1655601234569','1655601234560x'])('refuses invalid tax reference %s', ocr => {
    expect(() => generateBankgiroPaymentBgLb(
      {name:'AB',senderBankgiro:'991-2346'},
      {receiverBankgiro:'5050-1055',ocr,amount:12600},
      {paymentDate:'2026-05-12',periodLabel:'2026-04'},
    )).toThrow(/OCR/)
  })
})

it.each([-100, 0, 0.001, 12.345, Number.NaN, Number.POSITIVE_INFINITY, 1e22])(
  'rejects amounts that cannot be encoded as a positive integer number of öre (%s)', amount => {
    expect(() => generateBankgiroPaymentBgLb(
      company,
      { receiverBankgiro: '5050-1055', ocr: '1655601234560', amount },
      { paymentDate: '2026-05-12', periodLabel: '2026-04' },
    )).toThrow(/belopp/i)
  },
)
