// Run in a private desktop session with Orca --debug-file="$ORCA_LOG" and synthetic data only.
import {open} from 'node:fs/promises'
import {chromium} from 'playwright'

export async function runOrca({bundle,css,show,agency,scenario}){
  const log=await open(process.env.ORCA_LOG,'r')
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',
    headless:false,args:['--force-renderer-accessibility','--lang=sv-SE','--disable-background-networking']})
  try{
    const page=await browser.newPage({locale:'sv-SE'})
    page.setDefaultTimeout(30000)
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<html lang="sv"><title>Lokalt prov</title><body><main style="padding:16px"></main></body></html>'}))
    await page.goto('http://localhost/')
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.bringToFront()
    const hear=async(expected,action)=>{
      await page.waitForTimeout(1100)
      let position=(await log.stat()).size
      await action()
      let text='',speech=''
      for(let i=0;i<80;i++){
        await page.waitForTimeout(250)
        const buffer=Buffer.alloc((await log.stat()).size-position)
        const {bytesRead}=await log.read(buffer,0,buffer.length,position)
        position+=bytesRead
        text+=buffer.toString('utf8',0,bytesRead)
        speech=Array.from(text.matchAll(/SPEECH OUTPUT: '(.*)' \{/g),m=>m[1]).join(' ')
        if(expected instanceof RegExp ? expected.test(speech) : speech.includes(expected)){console.log('PASS',expected,'|',speech);return}
      }
      throw Error('Saknar '+expected+' i talutdata '+speech)
    }
    const focus=(role,name)=>hear(name,()=>page.getByRole(role,{name,exact:true}).focus())
    const key=(key,name)=>hear(name,()=>page.keyboard.press(key))
    await page.waitForTimeout(3000)
    if(scenario)return await scenario({page,hear,key,focus})
    if(agency){
      await page.evaluate(()=>{tables.agency_clients[0].status='ended';tables.agency_clients[0].approved_at=null;tables.agency_client_overview_v=[]})
      await show(page,'clients')
      await focus('button','Koppla kundbolag · Byrå A')
      await key('Enter','Kundbolag')
      await key('Enter','Prov AB')
      return
    }
    await show(page,'journal','sample')
    await focus('button','Redigera anteckning')
    await key('Enter','Anteckning')
    await key('Tab','Avbryt')
    await key('Tab','Spara anteckning')
    await key('Shift+Tab','Avbryt')
    await key('Shift+Tab','Anteckning')
    await key('Escape','Redigera anteckning')
    for(const slug of ['income-statement','balance-sheet','resultatrapport','balansrapport']){
      console.log(slug)
      await show(page,slug)
      await focus('combobox','Räkenskapsår')
      await page.locator('button[aria-pressed]').last().press('Enter')
      await page.waitForTimeout(1000)
      for(const name of ['Från','Till'])await hear(name,()=>page.getByLabel(name,{exact:true}).focus())
    }
    for(const slug of ['vat-declaration','periodisk-sammanstallning']){
      console.log(slug)
      await show(page,slug)
      for(const name of ['Periodicitet','År','Period'])await focus('combobox',name)
    }
  }finally{await browser.close();await log.close()}
}
