// Server-render then hydrate the real panel with deterministic synthetic data.
// Run from repo root with CHROMIUM=/usr/bin/chromium.
const { build } = require('esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const origin = 'http://127.0.0.1:3420'
const endpoint = '/api/extensions/ext/mcp-server/mcp'
const fixtures = {
  'next-intl': 'const t=Object.assign(k=>k,{rich:k=>k});export const useTranslations=()=>t',
  '@/lib/auth/api-keys': 'export const STAGING_SCOPES=[]',
  '@/lib/branding/service': 'export const getBranding=()=>({appName:"Nordklart"})',
  '@/components/ui/use-toast': 'const toast=()=>{};export const useToast=()=>({toast})',
}
async function bundle(server) {
  const script = await build({
    bundle: true,
    write: false,
    platform: server ? 'node' : 'browser',
    jsx: 'automatic',
    format: server ? 'cjs' : 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents:
        "import {ApiKeysPanel} from '@/components/settings/ApiKeysPanel';" +
        (server
          ? "import {renderToString} from 'react-dom/server';module.exports=renderToString(<ApiKeysPanel/>)"
          : "import {hydrateRoot} from 'react-dom/client';hydrateRoot(document.querySelector('main'),<ApiKeysPanel/>,{onRecoverableError:e=>window.failures.push(e.message)})"),
    },
    plugins: [
      {
        name: 'fixtures',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (args) =>
            Object.hasOwn(fixtures, args.path) ? { path: args.path, namespace: 'fixture' } : undefined,
          )
          b.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({ contents: fixtures[args.path] }))
        },
      },
    ],
  })
  return script.outputFiles[0].text
}
;(async () => {
  const mod = { exports: {} }
  new Function('module', 'require', await bundle(true))(mod, require)
  assert(mod.exports.includes(endpoint))
  assert(!mod.exports.includes(origin))
  const script = await bundle(false)
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' })
      page.setDefaultTimeout(10000)
      const errors = []
      page.on('pageerror', (err) => errors.push(err.message))
      await page.route('**/*', (r) =>
        r.request().url() === origin + '/settings/api'
          ? r.fulfill({ contentType: 'text/html', body: '<!doctype html><main>' + mod.exports + '</main>' })
          : r.fulfill({ contentType: 'application/json', body: '{"data":[]}' }),
      )
      await page.addInitScript(() => {
        window.failures = []
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (text) => {
              window.copied = text
            },
          },
        })
      })
      for (let pass = 0; pass < 2; pass++) {
        if (pass) await page.reload()
        else await page.goto(origin + '/settings/api')
        await page.addScriptTag({ content: script })
        await page.waitForFunction(
          (url) => document.querySelector('pre')?.textContent === url,
          origin + endpoint,
        )
        const button = page.locator('pre + button').first()
        await button.focus()
        await page.keyboard.press('Enter')
        assert.equal(await page.evaluate(() => window.copied), origin + endpoint)
        assert.deepEqual(await page.evaluate(() => window.failures), [])
        assert.deepEqual(errors, [])
      }
      console.log(width, 'SSR, hydration, keyboard copy, reload passed')
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
