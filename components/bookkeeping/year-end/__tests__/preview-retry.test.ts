import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PreviewStep } from '../PreviewStep'

it.each([null, 'Underlaget har ändrats.'])('Å2 offers a return path for an unusable preview (%s)', error => {
  const markup = renderToStaticMarkup(createElement(PreviewStep, {
    preview: null, isLoading: false, error, onBack: vi.fn(), onContinue: vi.fn(),
  }))
  expect(markup).toContain('role="alert"')
  expect(markup).toContain(error ?? 'Förhandsgranskning')
  expect(markup).toContain('Tillbaka')
  expect(markup).not.toContain('Verkställ bokslut')
})
