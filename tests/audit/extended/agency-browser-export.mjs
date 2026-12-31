// Real clicks and browser downloads against the loopback-only volume lab.
// One conflict and one explicit retry per direction. No response interception.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { fixture, origin, uuid } from './local.mjs'

export async function browserExport() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' },
  })
  try {
    const period = uuid(fixture.period)
    const path = '/api/reports/sie-export?period_id=' + period
    const page = await browser.newPage({ acceptDownloads: true })
    await page.goto(origin + '/login?next=/import')
    await page.locator('[name=email]').fill('owner@audit.example.org')
    await page.locator('[name=password]').fill(process.env.NKPW)
    await page.locator('form button[type=submit]').last().click()
    await page.waitForURL(u => u.pathname !== '/login', { waitUntil: 'domcontentloaded' })
    await page.goto(origin + '/import?view=export')
    const panel = page.locator('#sie-export')
    await panel.getByRole('combobox').click()
    await page.getByRole('option', { name: /2026-01-01 — 2026-12-31/ }).click()
    await panel.getByRole('checkbox').uncheck()
    const button = panel.getByRole('button', { name: 'Ladda ner SIE' })
    const progress = panel.getByRole('button', { name: 'Skapar SIE-fil…' })
    const warning = panel.getByRole('alert').filter({ hasText: 'Bokföringen ändrades' })
    // Reading Playwright's response.body() can reissue the GET. Compare
    // the saved file with the exact Blob the application handed to Chrome.
    const diagnostic = process.argv.includes('--inspect-body')
    const cdp = diagnostic ? await page.context().newCDPSession(page) : null
    let requestId
    if (cdp) {
      await cdp.send('Network.enable')
      cdp.on('Network.responseReceived', event => {
        if (event.response.url === origin + path && event.response.status === 200) requestId = event.requestId
      })
    }
    await page.evaluate(({path, diagnostic}) => {
      const create = URL.createObjectURL.bind(URL)
      URL.createObjectURL = file => {
        window.sieBlob = file
        return create(file)
      }
      if (diagnostic) {
        const send = window.fetch.bind(window)
        window.fetch = async (...args) => {
          const result = await send(...args)
          if (args[0] === path && result.ok && window.copyResponse) {
            window.sieCopy = result.clone().arrayBuffer().then(buffer => Array.from(new Uint8Array(buffer)))
          }
          return result
        }
      }
    }, {path, diagnostic})
    const downloads = []
    let requests = 0
    page.on('download', download => downloads.push(download))
    page.on('request', req => { if (req.url() === origin + path) requests++ })
    return {
      close: () => browser.close(),
      async send(url) {
        assert.equal(url, path)
        const width = requests < 2 ? 390 : 1440
        const retry = requests % 2 === 1
        const before = requests
        const files = downloads.length
        await page.setViewportSize({width, height: 900})
        const copy = diagnostic && (width === 1440) !== process.argv.includes('--copy-first')
        requestId = undefined
        await page.evaluate(copy => {
          window.sieBlob = null
          window.sieCopy = null
          window.copyResponse = copy
        }, copy)
        if (retry) assert(await warning.isVisible())
        const start = Date.now()
        const [response, file] = await Promise.all([
          page.waitForResponse(origin + path),
          retry ? page.waitForEvent('download') : null,
          (async () => {
            await button.click()
            await progress.waitFor()
            assert(await progress.isDisabled())
            assert.equal(await warning.count(), 0)
          })(),
        ])
        const http = response.status()
        const type = response.headers()['content-type']?.split(';')[0]
        let bytes, code
        if (retry) {
          assert.equal(http, 200)
          assert.equal(file.suggestedFilename(), 'export_' + period + '.se')
          bytes = await readFile(await file.path())
          const original = Buffer.from(await page.evaluate(async () =>
            Array.from(new Uint8Array(await window.sieBlob.arrayBuffer()))))
          assert(bytes.length && bytes.equals(original))
          if (cdp) {
            if (copy) assert(bytes.equals(Buffer.from(await page.evaluate(() => window.sieCopy))))
            assert(requestId)
            const body = await cdp.send('Network.getResponseBody', {requestId})
            const observed = Buffer.from(body.body, body.base64Encoded ? 'base64' : 'utf8')
            console.log(JSON.stringify({width, copy, downloadBytes: bytes.length,
              protocolBytes: observed.length, identical: bytes.equals(observed)}))
          }
          assert.equal(await warning.count(), 0)
        } else {
          assert.equal(http, 409)
          code = (await response.json()).error?.code
          await warning.waitFor()
        }
        await button.waitFor()
        assert(await button.isEnabled())
        assert.equal(requests, before + 1)
        assert.equal(downloads.length, files + Number(retry))
        const ms = Date.now() - start
        console.log(JSON.stringify({width, retry, http, ms, files: downloads.length - files}))
        return {http, type, bytes, ms, code}
      },
    }
  } catch (error) {
    await browser.close()
    throw error
  }
}
