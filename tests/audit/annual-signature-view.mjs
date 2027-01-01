// F140. Real annual report page, simulated API replies and BankID dialog.
// No network access, signing or writes to a database.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')
const bundle = await build({
  bundle: true, minify: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'local-annual-signatures',
    setup(builder) {
      builder.onResolve({ filter: /^(next\/(navigation|link)|@\/components\/(common\/FiscalYearSelector|ui\/(use-toast|page-header)|bankid\/ConsentSigningDialog|bookkeeping\/year-end\/(AnnualReceipt|AnnualDeadlines|PresentationRecovery|ComparativeReview|PriorPeriodCorrectionCard)))$/ },
        ({ path }) => ({ path, namespace: 'stub' }))
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        resolveDir: process.cwd(), loader: 'tsx', contents: `
          export const useSearchParams = () => new URLSearchParams('company_id=company&period=period')
          export const useRouter = () => ({})
          export const useToast = () => ({toast: m => window.messages.push(m.title)})
          export const ConsentSigningDialog = ({onSigned}) => <button onClick={()=>onSigned('current-consent')}>Bekräfta prov</button>
          export const PageHeader = () => null
          export default ({href,children})=><a href={href}>{children}</a>
          export {PageHeader as PresentationRecovery, PageHeader as AnnualReceipt,
            PageHeader as FiscalYearSelector, PageHeader as AnnualDeadlines, PageHeader as ComparativeReview}
        `,
      }))
    },
  }],
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import Page from '@/app/(dashboard)/bookkeeping/year-end/arsredovisning/page'
    import {validData} from '@/lib/bokslut/arsredovisning/__tests__/annual-fixture'
    import {k3ReviewIssues} from '@/lib/bokslut/arsredovisning/k3-review'
    window.messages = []
    const request = { id:'current', company_id:'company', fiscal_period_id:'period', role:'Styrelseledamot',
      signer_name:'Anna Andersson', status:'pending', signed_at:null }
    const signed = { ...request, status:'signed', signed_at:'2026-04-29T22:30:00Z' }
    window.prompt = () => '2026-04-30'
    let initial = true
    window.fetch = async (url, opts) => {
      if(url.includes('/signatures')) {
        if (initial) {
          initial = false
          if(window.scenario === 'missing') return Response.json({error:{message:'Ingen läsning'}},{status:503})
          return Response.json({data:[request]})
        }
        if(opts?.method === 'PATCH') return Response.json({data:{...signed, ...window.changes}})
        return Response.json({data:[{...signed, ...window.changes}]})
      }
      if (url.includes('/approve')) {
        return Response.json({message:'Beslut sparat',data:{request_id:'abc',status:'failed'}},{status:409})
      }
      if (url.includes('/reopen') && opts?.method === 'POST') {
        return window.allowRequest
          ? Response.json({data:{status:'requested',id:'abc',reason:'Prov begäran',designated_approver_name:'Hanna'}},{status:201})
          : Response.json({message:'Konflikt'},{status:409})
      }
      if(url.includes('/reopen')) return Response.json({data:[]})
      if(window.scenario==='k3') {
        if(url.includes('/narrative')) {
          window.saved = JSON.parse(opts.body)
          window.endpoint = url
          return Response.json({data:window.saved})
        }
        const data = validData()
        data.accounting_framework = 'k3'
        data.k3_review = window.saved?.k3_review || {ownership_and_changes:'En tidigare ägaruppgift.'}
        data.k3_tax = {openingAsset:0,closingAsset:0,openingProvision:0,closingProvision:206,expense:206,hasActivity:true}
        data.generated_disposition_text = 'Till ny räkning förs 25 150 kronor.'
        data.forvaltningsberattelse.resultatdisposition = window.saved?.resultatdisposition || 'Tidigare förslag'
        const issues = k3ReviewIssues(data)
        const ok = !issues.length && data.generated_disposition_text === data.forvaltningsberattelse.resultatdisposition
        const lifecycle = {
          status:'draft',annual_report_locked:false,final_ixbrl_url:'/invalid-ixbrl',
          preflight:{preflight_status:ok?'passed':'failed', blocking_issue_count:ok?0:1,issues:ok?[]:[
            {code:'K3',message:'K3-granskning saknas',actions:[{id:'open_k3_review',label:'Öppna K3-granskningen'}]}
          ]},
        }
        return Response.json({data,lifecycle})
      }
      return Response.json({data:validData()})
    }
    createRoot(document.querySelector('main')).render(<Page/>)
  ` },
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  const cases = [
    ['k2', {}, false],
    ['k3', {}, false],
    ['bank', {bankid_signature_data:{consent_id:'current-consent'}}, true],
    ['bank', {bankid_signature_data:{consent_id:'previous-consent'}}, false],
    ['bank', {bankid_signature_data:null}, false],
    ['bank', {id:'previous',bankid_signature_data:{consent_id:'current-consent'}}, false],
    ['bank', {signed_at:'2026-05-20T22:00:00Z',bankid_signature_data:{consent_id:'current-consent'}}, false],
    ['manual', {}, true],
    ['manual', {fiscal_period_id:'previous'}, false],
    ['manual', {signer_name:'Bo Andersson'}, false],
    ['manual', {id:'previous'}, false],
    ['manual', {signed_at:'2026-05-01'}, false],
    ['manual', {signed_at:'2099-01-10'}, false],
    ['manual', {status:'pending'}, false],
    ['missing', {}, false],
  ]
  const errors = []
  for (const [scenario, changes, success] of cases) {
    const page = await browser.newPage({locale:'sv-SE',timezoneId:'America/New_York'})
    page.setDefaultTimeout(15000)
    page.on('pageerror', err => { throw err })
    await page.route('**/*', route => route.abort())
    await page.setContent('<main></main>')
    await page.evaluate(input=>Object.assign(window,input), {scenario,changes})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const button = name => page.getByRole('button',{name,exact:true})
    if (scenario === 'k2' || scenario === 'k3') {
      await page.getByText('Ladda ner PDF-utkast').waitFor()
      const ixbrl = page.getByText('Ladda ner iXBRL-utkast')
      assert.equal(await ixbrl.count(), scenario === 'k2' ? 1 : 0)
      const finalize = button('Färdigställ årsredovisning')
      assert.ok(await finalize.isDisabled())
      assert.equal(await page.locator('#ar-cert-role').inputValue(), 'Styrelseledamot')
      if (scenario === 'k2') assert.match(await ixbrl.getAttribute('href'), /company_id=company&download=1/)
      else {
        assert.equal(await page.getByText('Ladda ner slutlig iXBRL').count(),0)
        await button('Öppna K3-granskningen').click()
        assert.equal(await page.evaluate(()=>document.activeElement.id),'annual-k3-review')
        const panel = page.locator('#annual-k3-review')
        assert.equal(await panel.locator('#k3-ownership_and_changes').inputValue(),'En tidigare ägaruppgift.')
        await panel.getByLabel('Tillämpar bolaget K3 för första gången?').selectOption('true')
        await panel.getByRole('combobox',{name:'Kontrollbalansräkning'}).selectOption('not_required')
        for(const [key,text] of Object.entries({
          transition_changes:'Första räkenskapsåret. Inga ändrade principer.',
          transition_reliefs:'Inga lättnader har tillämpats.',
          accounting_policies:'Maskiner skrivs av linjärt per komponent.',
          deferred_tax_disclosure:'Temporär skillnad om 1 000 kronor ger 206 kronor i skatt.',
          additional_disclosures:'En ytterligare upplysning.',
        })) await panel.locator('#k3-'+key).fill(text)
        for(const check of await panel.getByRole('checkbox').all()) await check.check()
        await page.getByText('Jämför med aktuellt förslag i hela kronor').click()
        await button('Ersätt texten i utkastet').click()
        await button('Spara texten').click()
        await page.waitForFunction(()=>window.saved)
        assert.equal(await page.evaluate(()=>window.endpoint),'/api/bookkeeping/fiscal-periods/period/arsredovisning/narrative?company_id=company')
        const saved = await page.evaluate(()=>window.saved)
        assert.equal(saved.k3_review.components_reviewed,true)
        assert.equal(saved.k3_review.control_balance,'not_required')
        assert.equal(saved.k3_review.deferred_tax_reviewed,true)
        assert.equal(saved.resultatdisposition,'Till ny räkning förs 25 150 kronor.')
        await page.getByText('Öppna K3-granskningen').waitFor({state:'hidden'})
        assert.ok(await finalize.isEnabled())
        await panel.locator('#k3-additional_disclosures').fill('Nytt underlag')
        assert.ok(await finalize.isDisabled())
        assert.ok(!await panel.getByLabel(/Jag har kontrollerat att förvaltningsberättelsen/).isChecked())
      }
      await page.close()
      continue
    }
    if (scenario === 'missing') {
      await page.waitForFunction(()=>/undertecknare|underskrifter/.test(document.body.innerText))
      assert.match(await page.innerText('body'), /Kunde inte läsa årets undertecknare/)
    } else {
      await button(scenario === 'bank' ? 'Godkänn med BankID' : 'Markera som signerad').click()
      if(scenario === 'bank') await button('Bekräfta prov').click()
      await page.waitForFunction(()=>window.messages.length)
      const messages = await page.evaluate(()=>window.messages)
      const accepted = messages.includes(scenario === 'bank' ? 'Godkänd med BankID' : 'Underskrift registrerad')
      if(accepted !== success) errors.push({scenario,changes,messages})
      if(success) await page.getByText('Signerad 2026-04-30').waitFor()
      else await page.getByText('Väntar på underskrift').waitFor()
    }
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log('F140 annual report signature UI passed:',cases.length)

  // An HTTP conflict alone must never acknowledge a new reopen request.
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', err => { throw err })
  await page.route('**/*', route => route.abort())
  await page.setContent('<main></main>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.fill('#reopen-reason', 'Kontrollera år')
  await page.fill('#reopen-changes', 'Ny post')
  await page.fill('#reopen-approver', 'Hanna')
  const submit = page.getByText('Skapa återöppningsbegäran')
  await submit.click()
  await page.waitForFunction(() => window.messages.length === 1)
  assert.equal(await page.inputValue('#reopen-reason'), 'Kontrollera år')
  assert.equal(await page.inputValue('#reopen-changes'), 'Ny post')
  assert.equal(await page.inputValue('#reopen-approver'), 'Hanna')
  assert.equal(await page.evaluate(() => window.messages[0]), 'Återöppningsbegäran kunde inte bekräftas')
  await page.evaluate(() => { window.allowRequest = true })
  await submit.click()
  const approval = page.getByText('Godkänn och återöppna')
  await approval.click()
  await page.getByText('Beslut sparat').waitFor()
  assert.equal(await approval.count(), 0)
  assert.equal(await page.inputValue('#reopen-reason'), '')
  await page.close()
  console.log('Å2 unconfirmed request, retry and failed approval passed')
} finally { await browser.close() }
