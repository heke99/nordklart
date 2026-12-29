// CHROMIUM=/usr/bin/chromium node tests/audit/account-combobox.mjs
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { compile } from 'tailwindcss'

const source = readFileSync('components/bookkeeping/AccountCombobox.tsx', 'utf8')
const sheet = await compile(readFileSync('node_modules/tailwindcss/index.css','utf8'))
const css = sheet.build(source.split(/[\s'"`]+/))
const bundle = await build({
  bundle: true, jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import {useState} from 'react'
    import AccountCombobox from '@/components/bookkeeping/AccountCombobox'
    const accounts=['1930','2440','1910'].map(account_number=>({
      account_number,account_name:'Långtkontonamn'.repeat(10),account_class:Number(account_number[0])
    }))
    function Test(){
      const [value,setValue]=useState('')
      return <><AccountCombobox value={value} onChange={setValue} accounts={accounts} onCommit={n=>window.chosen=n}
        onCreateAccount={text=>window.created=text}/><button>Efter</button></>
    }
    createRoot(document.querySelector('main')).render(<Test/>)
  ` },
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:820}})
    await page.setContent('<main style="width:60%;margin-left:30%"></main>')
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const input=page.getByRole('combobox',{name:'Sök konto'})
    await input.fill('Långt')
    const list=page.getByRole('listbox')
    await list.waitFor()
    assert(await list.evaluate(el=>el.getBoundingClientRect().right<=innerWidth && el.scrollWidth===el.clientWidth))
    await input.press('ArrowDown')
    await input.press('Enter')
    assert.equal(await page.evaluate(()=>window.chosen),'1910')
    await input.fill('Långt')
    await page.getByRole('option',{name:/2440/}).click()
    assert.equal(await page.evaluate(()=>window.chosen),'2440')
    await input.fill('Saknas')
    await input.press('Tab')
    await page.keyboard.press('Enter')
    assert.equal(await page.evaluate(()=>window.created),'Saknas')
    await page.close()
    console.log('F176 OK',width)
  }
} finally { await browser.close() }
