// Isolated UI test with synthetic report responses. No service login or submission.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')
const bundle = await build({
  bundle: true, minify: true, jsx: 'automatic', write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'local-year-end-reports',
    setup(builder) {
      builder.onResolve({ filter: /^(next\/(navigation|link|dynamic)|@\/components\/reports\/views)$/ },
        ({ path }) => ({ path, namespace: 'stub' }))
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({
        resolveDir: process.cwd(), loader: 'tsx',
        contents: path === 'next/dynamic'
          ? "import {lazy} from 'react';export default load => lazy(async()=>({default:await load()}))"
          : `
            export const useSearchParams = () => new URLSearchParams('company_id=buyer&period=year')
            export default ({href,children})=><a href={href}>{children}</a>
            export const IncomeStatementView = () => null
            export {IncomeStatementView as BalanceSheetView, IncomeStatementView as GeneralLedgerView}
          `,
      }))
    },
  }],
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import Page from '@/app/(dashboard)/bookkeeping/year-end/reports/page'
    const rows = Array.from({length:11}, (_,i) => 'R'+(i+1))
    window.requests = []
    window.fetch = async (url) => {
      window.requests.push(url)
      if (url.startsWith('/api/bookkeeping/')) return Response.json({
        entityType:window.entityType, periods:[{company_id:'buyer',id:'year',name:'2026',is_closed:true}]
      })
      if (url.includes('format=sru')) return Response.json({validation:{errors:['Kontrollera postort.']}}, {status:422})
      return Response.json({data:{
        fiscalYear:{id:'year',name:'2026'}, companyInfo:{companyName:'Prov'}, warnings:[],
        taxAnalysis:{blockerCount:window.blocked ? 1 : 0}, totals:{}, ink2r:{},
        ink2s:{'7670':500,'7672':250},ink2:{'7104':500,'7114':250},
        rutor:Object.fromEntries(rows.map(row=>[row,0])),balance:{B1:0,B9:100,B10:100},
        breakdown:Object.fromEntries(rows.map(row=>[row,{accounts:[],total:0}]))
      }})
    }
    createRoot(document.getElementById('root')).render(<Page/>)
  ` },
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const [entityType, blocked] of [['aktiebolag', false], ['aktiebolag', true], ['enskild_firma', true]]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 840 } })
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    const ab = entityType === 'aktiebolag'
    await page.setContent('<div id="root"></div>')
    await page.evaluate(props => Object.assign(window,props) && true, {entityType, blocked})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const button = name => page.getByRole('button', {name,exact:true})
    await button(ab ? 'INK2' : 'NE-underlag').click()
    assert.equal(await button(ab ? 'NE-underlag' : 'INK2').count(), 0)
    await button(ab ? 'Hämta INK2' : 'Hämta NE-bilaga').click()
    const download = button(ab ? 'Ladda ner SRU-filer' : 'Ladda ner SRU-utkast')
    await download.waitFor()
    if (ab) {
      assert.match(await page.getByRole('row').filter({hasText:'INK2 1.2'}).innerText(), /250/)
      assert.match(await page.getByRole('row').filter({hasText:'INK2 1.1'}).innerText(), /500/)
      assert.equal(await page.locator('a[href="https://www.skatteverket.se/filoverforing"]').count(),1)
    } else {
      await page.getByText('Lämna inte in utkastet.').waitFor()
      await page.getByText('Balansräkning B1–B16').waitFor()
    }
    assert.equal(await download.isDisabled(), ab && blocked)
    const endpoint = '/api/reports/' + (ab ? 'ink2' : 'ne-bilaga') + '?period_id=year&company_id=buyer'
    const requests = ['/api/bookkeeping/fiscal-periods?company_id=buyer', endpoint]
    if (!(ab && blocked)) {
      await download.click()
      await page.getByText('Kontrollera postort.').waitFor()
      requests.push(endpoint + '&format=sru' + (ab ? '' : '&allow_draft=1'))
    }
    assert.deepEqual(await page.evaluate(() => window.requests), requests)
    assert.deepEqual(errors, [])
    await page.close()
    console.log('OK',entityType,blocked ? 'blocked' : 'ready')
  }
} finally {
  await browser.close()
}
