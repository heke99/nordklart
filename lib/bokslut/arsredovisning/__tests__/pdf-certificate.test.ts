import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { ArsredovisningPDF } from '../arsredovisning-pdf'
import { ArsredovisningK3PDF } from '../arsredovisning-k3-pdf'
import { validK3Data } from './k3-fixture'
import { validData } from './annual-fixture'

for (const framework of ['k2', 'k3'] as const) {
  const render = framework === 'k2' ? ArsredovisningPDF : ArsredovisningK3PDF
  const fixture = () => framework === 'k3' ? validK3Data() : validData()

  it('F140 ' + framework + ' omits future dates and unverified adoption from draft certificates', async () => {
    const data = fixture()
    Object.assign(data.forvaltningsberattelse, {
      report_date: '2099-01-02', agm_date: '2099-01-03', certificate_signed_at: '2099-01-04',
    })
    const pdf = await renderToBuffer(render({ data, isDraft: true }))
    const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], {
      input: pdf, encoding: 'utf8',
    }).replace(/\s+/g, ' ')
    expect(text).not.toContain('2099-01-')
    expect(text).not.toContain('fastställts på årsstämma den')
    expect(text).not.toContain(data.forvaltningsberattelse.agm_result_disposition_decision)
    expect(text).toContain('Fastställelseintyget kan inte bekräftas')
  })

  it.each([
    { report_date: '2026-04-31' },
    { report_date: '2026-05-01' },
    { agm_date: '2026-04-29' },
    { agm_accounts_adopted: false },
    { agm_result_disposition_decision: ' ' },
    { certificate_signed_at: '2026-05-19' },
    { certificate_signed_at: '2099-01-01' },
    { certificate_signer_name: null },
    { certificate_signer_role: 'Revisor' },
  ])('F140 ' + framework + ' rejects inconsistent final PDF details %j', changes => {
    const data = fixture()
    Object.assign(data.forvaltningsberattelse, changes)
    expect(() => render({ data, isDraft: false })).toThrow(/Fastställelseintyget/)
  })

  it('F140 ' + framework + ' checks the actual Stockholm signature date before certifying', () => {
    const data = fixture()
    data.signatures[0].signed_at = '2026-05-20T21:59:59Z'
    expect(() => render({ data, isDraft: false })).not.toThrow()
    data.signatures[0].signed_at = '2026-05-20T22:00:00Z'
    expect(() => render({ data, isDraft: false })).toThrow(/Fastställelseintyget/)
    data.signatures[0].signed_at = '2026-05-20T21:59:59Z'
    data.signatures[0].status = 'pending'
    expect(() => render({ data, isDraft: false })).toThrow(/Fastställelseintyget/)
  })
}
