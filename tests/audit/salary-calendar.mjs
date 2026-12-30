// CHROMIUM=/usr/bin/chromium node tests/audit/salary-calendar.mjs
// L5. No company, employee or server is used.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

const bundle = await build({
  bundle: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { resolveDir: fileURLToPath(new URL('../../', import.meta.url)), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import {SalaryCalendar} from '@/components/salary/SalaryCalendar'
    window.saved = []
    window.fetch = async (url, options = {}) => {
      if (!url.startsWith('/api/salary/employees/synthetic/absence')) throw Error(url)
      if (options.method === 'POST') window.saved.push(JSON.parse(options.body))
      return Response.json({data: window.saved})
    }
    createRoot(document.querySelector('main')).render(<SalaryCalendar
      employeeId="synthetic" salaryType="monthly" employmentDegree={50}
      periodStart="2026-03-01" periodEnd="2026-03-31"
    />)
  ` },
})

const browser = await chromium.launch({executablePath: process.env.CHROMIUM})
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({viewport: {width, height: 820}})
    page.setDefaultTimeout(10000)
    await page.setContent('<main></main>')
    await page.addScriptTag({content: bundle.outputFiles[0].text})
    for (const [day, hours] of [[10, 4], [11, 8]]) {
      await page.getByText(String(day), {exact: true}).first().click()
      await page.getByRole('button', {name: 'Frånvaro…'}).click()
      const field = page.getByLabel('Timmar per dag')
      assert.equal(await field.inputValue(), '4')
      await page.getByRole('combobox').click()
      await page.getByRole('option', {name: 'Tjänstledig utan lön'}).click()
      await field.fill(String(hours))
      await page.getByRole('button', {name: 'Spara'}).click()
      await field.waitFor({state: 'hidden'})
      const row = await page.evaluate(() => window.saved.at(-1))
      assert.equal(row.hours, hours)
      assert.equal(row.absence_date, `2026-03-${day}`)
      assert.equal(row.absence_type, 'unpaid_leave')
    }
    console.log('PASS', width, '50%, default 4h and explicit 8h')
    await page.close()
  }
} finally {
  await browser.close()
}
