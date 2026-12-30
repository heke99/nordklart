// node tests/audit/f07-switcher.mjs
// Test the current component and color tokens without rebuilding the app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { compile } from 'tailwindcss'
import { chromium } from 'playwright'
const read = (path) => readFileSync(path, 'utf8')
// Include the exact rendered warning headings and import format tags.
const labels = [
  ...['Account', 'Company'].map(
    (subject) =>
      read('components/settings/' + subject + 'DangerZone.tsx').match(/<h2 className="([^"]+)"/)?.[1],
  ),
  ...Array.from(
    read('app/(dashboard)/import/page.tsx').matchAll(/<span key=\{(?:fmt|chip\.key)\} className="([^"]+)"/g),
    (match) => match[1],
  ),
]
assert.equal(labels.length, 5)
assert.ok(labels.every(Boolean))
const mocks = {
  '@/lib/auth/platform': 'export async function requirePlatformRole(){}',
  '@/lib/supabase/server':
    'export function createServiceClient(){const result={count:0,eq:()=>result,in:()=>result};return {from:()=>({select:()=>result})}}',
  '@/lib/skatteverket/sysorg':
    'export function getSkvConfigStatus(){return {environment:"test",checks:Array.from({length:22},(_,i)=>({key:String(i),label:"Kontroll "+i,required:true,ok:i<11}))}}',
  'next/navigation': 'export const usePathname=()=>"/app"',
  '@/components/dashboard/WorkspaceSwitcher': 'export default ()=>null',
  '@/lib/branding/service': 'export const getBranding=()=>({appName:"Nordklart"})',
  '@/lib/recapt': 'export const clearRecaptIdentity=()=>{}',
  '@/lib/navigation/nav-builder':
    'export const buildNavGroups=()=>[{label:"Prov",items:[{href:"/salary",icon:"bank",label:"Löner",feature:"salary.runs",locked:true}]}]',
  '@/lib/navigation/feature-access-routing': 'export const purchaseHrefForFeature=()=>"/local"',
  'next/link': 'export default "a"',
  'next-intl': "import sv from '@/messages/sv.json';export const useTranslations=ns=>key=>sv[ns][key]",
  '@/contexts/CompanyContext': `const company={name:'Prov AB',id:'a'}
    export const useCompany=()=>({company,companies:[{company,role:'owner'},{company:{name:'Nästa AB',id:'b'},role:'viewer'}]})`,
  '@/lib/company/actions': 'export function switchCompany(){throw Error("Read-only test")}',
}
const bundle = await build({
  bundle: true,
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents: `
    import {createRoot} from 'react-dom/client'
    import {useState} from 'react'
    import {Tabs,TabsList,TabsTrigger,useListTabs} from './components/ui/tabs'
    import {DataList} from './components/ui/data-list'
    function Filters() {
      const [active,setActive]=useState("all")
      const listTabs=useListTabs(active)
      return <>
        <Tabs value={active} onValueChange={setActive}>
          <TabsList aria-label="Filtrera fakturor">
            <TabsTrigger {...listTabs.trigger("all")}>Alla</TabsTrigger>
            <TabsTrigger {...listTabs.trigger("paid")}>Betalda</TabsTrigger>
          </TabsList>
        </Tabs>
        <DataList {...listTabs.panel}>{active}</DataList>
      </>
    }
    import Platform from './app/(dashboard)/platform/skatteverket/page'
    import {NordklartStatCard} from './components/nordklart/NordklartShell'
    import {Badge} from './components/ui/badge'
    import {CashAccountSelector} from './components/common/CashAccountSelector'
    import DashboardNav from './components/dashboard/DashboardNav'
    import CompanySwitcher from './components/dashboard/CompanySwitcher'
    import {Input} from './components/ui/input'
    import {Textarea} from './components/ui/textarea'
    Platform().then(platform=>createRoot(document.querySelector('main')).render(<>
      <DashboardNav /><CompanySwitcher /><Filters />
      {${JSON.stringify(labels)}.map((className,i)=><span className={className} key={i}>Prov</span>)}
      {['success','warning','destructive','secondary','outline','default'].map(v=>
        <Badge key={v} id={'case-'+v} variant={v}>{v}</Badge>)}
      <Badge id="solid-success" className="bg-success text-success-foreground">Balanserar</Badge>
      <span className="text-success">Importerade</span>
      <span className="text-success bg-success/10">Aktiv</span>
      <CashAccountSelector value="1930" onChange={()=>{}} />
      <CashAccountSelector value="1930" onChange={()=>{}} label="Betalkonto" />
      <Input aria-label="Namn" placeholder="Exempelnamn" />
      <NordklartStatCard label="Koppling" value="Ej kopplad" tone="warning" />
      <Textarea aria-label="Anteckning" placeholder="Exempeltext" />
      {platform}
    </>))`,
  },
  plugins: [
    {
      name: 'fixture',
      setup(b) {
        b.onResolve({ filter: /.*/ }, ({ path }) =>
          Object.hasOwn(mocks, path) ? { path, namespace: 'mock' } : undefined,
        )
        b.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({
          contents: mocks[path],
          resolveDir: process.cwd(),
        }))
      },
    },
  ],
})
const tokens = read('app/globals.css').match(/:root\s*\{[\s\S]*?@theme inline\s*\{[^}]+\}/)?.[0]
assert.ok(tokens)
const darkVariant = read('app/globals.css').match(/@custom-variant dark[^;]+;/)?.[0]
assert.ok(darkVariant)
const sheet = await compile([read('node_modules/tailwindcss/index.css'), darkVariant, tokens].join('\n'))
const css = sheet.build([
  ...labels.flatMap((label) => label.split(' ')),
  ...read('components/dashboard/DashboardNav.tsx').split(/[\s'"`]+/),
  ...read('components/dashboard/CompanySwitcher.tsx').split(/[\s'"`]+/),
  ...read('components/common/CashAccountSelector.tsx').split(/[\s'"`]+/),
  ...read('components/ui/tabs.tsx').split(/[\s'"`]+/),
  ...read('components/nordklart/NordklartShell.tsx').split(/[\s'"`]+/),
  ...read('app/(dashboard)/platform/skatteverket/page.tsx').split(/[\s'"`]+/),
  ...read('components/ui/select.tsx').split(/[\s'"`]+/),
  ...read('components/ui/badge.tsx').split(/[\s'"`]+/),
  ...read('components/ui/input.tsx').split(/[\s'"`]+/),
  ...read('components/ui/textarea.tsx').split(/[\s'"`]+/),
  'text-success-foreground',
  'bg-success',
  'text-success',
  'bg-background',
  'text-foreground',
])
const axe = read(createRequire(import.meta.url).resolve('axe-core/axe.min.js'))
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ locale: 'sv-SE' })
  await page.route('**/*', (r) =>
    r.request().url() === 'http://localhost/api/cash-accounts'
      ? r.fulfill({ json: { data: [{ ledger_account: '1930', name: 'Provkonto', is_primary: true }] } })
      : r.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  )
  await page.goto('http://localhost/')
  for (const theme of ['light', 'dark']) {
    await page.setContent(
      '<html lang="sv" class="' +
        theme +
        '"><body class="bg-background text-foreground"><main style="margin-left:340px;width:290px;padding:24px"></main></body></html>',
    )
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await page.evaluate(axe)
    const trigger = page.getByRole('button', { name: /Prov AB/ })
    await page.getByRole('link', { name: /Löner/ }).waitFor()
    await trigger.waitFor()
    for (const text of ['OK', 'Saknas/av'])
      assert.equal(await page.getByText(text, { exact: true }).count(), 11)
    const tabs = page.getByRole('tab')
    await tabs.first().focus()
    for (const [direction, name] of [
      ['ArrowRight', 'Betalda'],
      ['ArrowLeft', 'Alla'],
    ]) {
      await page.keyboard.press(direction)
      const active = page.getByRole('tab', { selected: true, name })
      await active.waitFor()
      const panel = page.getByRole('tabpanel', { name })
      await panel.waitFor()
      assert.equal(await panel.evaluate((el) => el.tabIndex), -1)
      for (const tab of await tabs.all())
        assert.equal(await tab.getAttribute('aria-controls'), await panel.getAttribute('id'))
      assert.equal(await panel.getAttribute('aria-labelledby'), await active.getAttribute('id'))
    }
    for (const name of ['Konto', 'Betalkonto']) {
      const account = page.getByRole('combobox', { name, exact: true })
      await account.waitFor()
      await account.getByText('1930 Provkonto').waitFor()
    }
    // axe may omit pseudo-elements. Measure the actual browser colors after
    // compositing the placeholder on each control's opaque background.
    const ratios = await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('2d')
      function luminance(color) {
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data)
          .slice(0, 3)
          .map((c) => c / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const solid = document.querySelector('#solid-success')
      const solidBg = luminance(getComputedStyle(solid).backgroundColor)
      const solidFg = luminance(getComputedStyle(solid).color)
      const success = (Math.max(solidBg, solidFg) + 0.05) / (Math.min(solidBg, solidFg) + 0.05)
      return [
        success,
        ...Array.from(document.querySelectorAll('input,textarea'), (el) => {
          const bg = luminance(getComputedStyle(el).backgroundColor)
          const fg = luminance(getComputedStyle(el, '::placeholder').color)
          return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)
        }),
      ]
    })
    console.log(theme, 'success and placeholder contrast', ratios)
    if (ratios.length !== 3 || ratios.some((v) => v < 4.5)) process.exitCode = 1
    for (const state of ['closed', 'open']) {
      if (state === 'open') {
        await trigger.click()
        await page.getByRole('option', { name: /viewer/ }).waitFor()
      }
      await page.mouse.move(790, 400)
      await page.waitForTimeout(300)
      const result = await page.evaluate(async () => {
        const { violations, passes } = await window.axe.run(document, {
          runOnly: { type: 'rule', values: ['color-contrast', 'button-name', 'aria-valid-attr-value'] },
        })
        return {
          pass: passes.flatMap((r) => r.nodes.map((n) => n.target[0])),
          fail: violations.flatMap((r) => r.nodes.map((n) => [n.target[0], n.any[0]?.data?.contrastRatio])),
        }
      })
      console.log(theme, state, JSON.stringify(result))
      if (result.fail.length || !result.pass.length) process.exitCode = 1
    }
  }
} finally {
  await browser.close()
}
