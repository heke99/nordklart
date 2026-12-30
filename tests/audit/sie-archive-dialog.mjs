// CHROMIUM=/usr/bin/chromium node tests/audit/sie-archive-dialog.mjs
// Mount only the production SIE wizard. API behavior is tested separately in import-recovery.spec.ts.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright'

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
const useToast=()=>({toast:({title})=>document.querySelector('#toast').textContent=title})
const getErrorMessage=()=> 'Test error'
${wizard}
createRoot(document.querySelector('#app')).render(<SIEImportWizard/>)
`,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  const commands = []
  await page.route('**/*', async (route) => {
    const req = route.request()
    if (req.url() === 'http://localhost/import')
      return route.fulfill({ contentType: 'text/html', body: '<div id="app"></div><div id="toast"></div>' })
    if (req.url() === 'http://localhost/api/import/sie/parse')
      return route.fulfill({ json: { retryArchiveId: 'previous', parseSessionId: 'new' } })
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
  console.log('F15: cancel and confirm passed in Chromium')
} finally {
  await browser.close()
}
