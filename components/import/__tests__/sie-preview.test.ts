import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { generateImportPreview } from '@/lib/import/sie-import'
import { parseSIEFile, validateSIEFile } from '@/lib/import/sie-parser'
import SIEPreviewStep from '../SIEPreviewStep'

it.each([0, 1])('S2/S12 shows the actual opening and each validation warning once (#FLAGGA %i)', flag => {
  const file = parseSIEFile(`#FLAGGA ${flag}
#SIETYP 1
#FNAMN "Demo AB"
#KPTYP EUBAS97
#RAR 0 20260101 20261231
#IB 0 1930 25000
#IB 0 2081 -25000
#UB 0 1930 33000
#UB 0 2081 -25000
#RES 0 3001 -8000`)
  const { warnings } = validateSIEFile(file)
  const markup = renderToStaticMarkup(createElement(SIEPreviewStep, {
    preview: { ...generateImportPreview(file, []), warnings },
    issues: warnings.map(message => ({ line: 1, severity: 'warning' as const, message })),
    onContinue: vi.fn(), onBack: vi.fn(), onCreateAccounts: vi.fn(), isCreatingAccounts: false, missingAccounts: [],
  }))
  expect(markup).toContain('Saldounderlag')
  expect(markup).toContain('1930')
  expect(markup).toContain('2081')
  expect(markup).not.toContain('3001')
  expect(markup).not.toContain('EUBAS97')
  expect(markup.match(/#FLAGGA 1/g) ?? []).toHaveLength(flag)
  expect(markup.match(/SIE1 är saldounderlag/g)).toHaveLength(1)
})
