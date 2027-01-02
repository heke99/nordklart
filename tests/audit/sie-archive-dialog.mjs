// CHROMIUM=/usr/bin/chromium node tests/audit/sie-archive-dialog.mjs
// Mount only the production SIE wizard. API behavior is tested separately in import-recovery.spec.ts.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')

const pageSource = readFileSync('app/(dashboard)/import/page.tsx', 'utf8')
const wizard = pageSource.slice(
  pageSource.indexOf('const SIE_STEP_LABELS:'),
  pageSource.indexOf('// Opening Balance Flow'),
)
const bundle = await build({
  bundle: true,
  jsx: 'automatic',
  platform: 'browser',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: {
    contents: `
import {createRoot} from 'react-dom/client'
import {useState,useCallback} from 'react'
import {Card,CardContent} from '@/components/ui/card'
import {Progress} from '@/components/ui/progress'
import {cn} from '@/lib/utils'
import {DestructiveConfirmDialog,useDestructiveConfirm} from '@/components/ui/destructive-confirm-dialog'
import SIEUploadStep from '@/components/import/SIEUploadStep'
import SIEPreviewStep from '@/components/import/SIEPreviewStep'
import AccountMappingStep from '@/components/import/AccountMappingStep'
import {applyMappingOverride} from '@/lib/import/account-mapper'
const useToast=()=>({toast:({title})=>{
  document.querySelector('#toast').textContent=title
  window.titles.push(title)
}})
const getErrorMessage=()=> 'Test error'
${wizard}
const root = createRoot(document.querySelector('#app'))
window.resetWizard = (key) => {
  window.titles = []
  root.render(<section data-case={key}><SIEImportWizard key={key}/></section>)
}
window.resetWizard('archive')
`,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  const commands = []
  const pageErrors = []
  let mode = 'archive'
  page.on('pageerror', error => pageErrors.push(error.message))
  const warning = 'Redan importerad (#FLAGGA 1)'
  const parsed = {
    success: true, parseSessionId: 'staged',
    parsed: { accounts: [], stats: { totalAccounts: 1, totalVouchers: 1 }, issues: [{ severity: 'warning', line: 1, message: warning }] },
    validation: { valid: true, warnings: [warning, 'Kontrollera #KTYP T'] },
    mappings: [{ sourceAccount: '4000', sourceName: 'Fordran', targetAccount: '', targetName: '', requiredType: 'T', confidence: 0 }],
    preview: {
      companyName: 'Test AB', accountCount: 1, openingBalanceTotal: 0, requiresMapping: true,
      excludedSystemAccounts: [], voucherCount: 1, transactionLineCount: 2,
      mappingStatus: { total: 1, mapped: 0, unmapped: 1, lowConfidence: 0 },
      trialBalance: { totalDebit: 0, totalCredit: 0, isBalanced: true },
    },
  }
  await page.route('**/*', async (route) => {
    const req = route.request()
    if (req.url() === 'http://localhost/import')
      return route.fulfill({ contentType: 'text/html', body: '<div id="app"></div><div id="toast"></div>' })
    if (req.url() === 'http://localhost/api/bookkeeping/accounts') return route.fulfill({ json: { data: [] } })
    if (req.url() === 'http://localhost/api/import/sie/parse') {
      if (mode === 'archive')
        return route.fulfill({ json: { retryArchiveId: 'previous', parseSessionId: 'new' } })
      if (!req.postDataBuffer().includes('replaceImportId') || mode === 'again') {
        return route.fulfill({ status: 409, json: { error: { code: 'SIE_DUPLICATE_PERIOD', details: { importId: 'old' } } } })
      }
      if (mode === 'offline') return route.abort()
      if (mode === 'malformed') return route.fulfill({ status: 502, body: 'Bad gateway' })
      if (mode === 'invalid') return route.fulfill({
        status: 422, json: { error: { code: 'SIE_PARSE_VALIDATION_FAILED', details: { errors: ['Saldot avviker'] } } },
      })
      return route.fulfill({ json: parsed })
    }
    if (req.url() === 'http://localhost/api/import/sie/execute') {
      const data = await new Request(req.url(), {
        method: req.method(),
        headers: req.headers(),
        body: req.postDataBuffer(),
      }).formData()
      commands.push(Object.fromEntries(data))
      return route.fulfill({ json: { success: true, archiveRestored: true } })
    }
    await route.abort()
  })
  await page.goto('http://localhost/import')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const choose = async (name) =>
    page
      .locator('input[type=file]')
      .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('#SIETYP 4') })
  await choose('bok.se')
  await page.getByRole('button', { name: 'Avbryt' }).click()
  assert.equal(commands.length, 0)
  await choose('ny.se')
  await page.getByRole('button', { name: 'Arkivera originalfil' }).click()
  await page.getByText('Originalfilen har arkiverats').waitFor()
  assert.deepEqual(commands, [
    { parseSessionId: 'new', options: JSON.stringify({ retryArchiveId: 'previous' }) },
  ])
  console.log('F15 cancel and confirm passed in Chromium')

  // Reuse the same isolated page across cases, remounting the wizard so
  // a previous successful upload cannot hide a false success notification.
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    for (mode of ['offline', 'invalid', 'malformed', 'again', 'valid']) {
      await page.evaluate(key => window.resetWizard(key), mode + width)
      await page.locator(`[data-case="${mode}${width}"]`).waitFor()
      await choose('korrigerad.se')
      await page.getByRole('button', { name: 'Ersätt befintlig import' }).click()
      await page.waitForFunction(() => window.titles.length >= 2)
      const titles = await page.evaluate(() => window.titles)
      assert.equal(titles.includes('Korrigerad fil validerad'), mode === 'valid', mode)
      assert.equal(titles.length, 2)
      if (mode !== 'valid') {
        await page.getByText(/^Steg 1\//).waitFor()
        continue
      }
      await page.getByText(/^Steg 2\//).waitFor()
      assert.equal(await page.getByText(warning).count(), 1)
      await page.getByText('Kontrollera #KTYP T').waitFor()
      await page.getByRole('button', { name: 'Granska mappningar' }).click()
      const target = page.getByRole('combobox', { name: 'Målkonto för 4000' })
      await target.waitFor()
      assert.ok(await page.getByRole('button', { name: '1 konton saknar mappning' }).isDisabled())
      await target.click()
      const allowed = page.getByRole('option', { name: /1680/ })
      await allowed.waitFor()
      assert.equal(await page.getByRole('option', { name: /4000/ }).count(), 0)
      await allowed.press('Enter')
      await page.getByRole('button', { name: 'Fortsätt till granskning' }).waitFor()
    }
    console.log('S4, S9, S12 passed at', width)
  }
  assert.deepEqual(pageErrors, [])
} finally {
  await browser.close()
}
