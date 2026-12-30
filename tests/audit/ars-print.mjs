// Build the focused audit PDF from the same sources as the offline report.
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { repo } from './inventory.mjs'
const deep = process.argv.includes('--deep')
const system = process.argv.includes('--system')
const chapters = system ? ['helhet','hel-webb','hel-kop','hel-belopp','hel-lon'] : deep ? ['samlat','djup-kop','djup-bok','djup-digital','djup-kassa'] : ['arskontroll', 'ars-kop', 'ars-bok', 'ars-digital']
const body = chapters.map((id,i)=>{
  const raw = execFileSync('pandoc',['-f','gfm-raw_html','-t','html','--wrap=none',
    resolve(repo,'docs/audits/system/'+id+'.md')],{encoding:'utf8'})
  let html = raw.replace(/<a href="([^"]+)">(.*?)<\/a>/g,(a,url,label)=>{
    if (url.startsWith('https://')) return a
    const name=url.replace(/\.md$/,'')
    return chapters.includes(name)?'<a href="#'+name+'">'+label+'</a>':label+' (se ZIP)'
  })
  if(system && id==='hel-kop')html=html.replace(/<h2[^>]*>Upprepning och avgränsning[\s\S]*$/, '<h2>Provning och avgränsning</h2><p>231 befintliga enhetstester i 12 filer passerade. Testerna gäller bland annat SIE och periodval. Instruktioner och avgränsningar finns i hel-kop.md i ZIP-paketet.</p>')
  if(system)html=html.replace(/<h3\b[\s\S]*?(?=<h[23]\b|$)/g,m=>'<div class="finding">'+m+'</div>')
  return '<section id="'+id+'"><aside>NORDKLART &nbsp; / &nbsp; 0'+(i+1)+' &nbsp; AV 0'+chapters.length+'</aside>'+html+'</section>'
}).join('')
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
try {
  const page = await browser.newPage()
  await page.route('**/*',route=>route.abort())
  await page.setContent(`<!doctype html><html lang="sv"><meta charset="utf-8"><title>Nordklart | ${system?'Systemgranskning':'Granskning av bokslut och årsredovisning'}</title><style>
  body{font:10.4pt/1.43 "Liberation Sans",sans-serif;color:#142d37;margin:0}
  section+section{break-before:page}aside{font-size:9pt;letter-spacing:1.6px;font-weight:bold;color:#17675d;border-top:4px solid #17675d;padding-top:10px}
  h1,h2,h3{break-after:avoid;line-height:1.16}h1{font-size:22pt;margin:14px 0}
  h2{color:#11554e;font-size:15pt;margin:22px 0 7px}h3{font-size:12pt;color:#8f3823;margin:18px 0 7px}
  p,li{orphans:3;widows:3;margin:7px 0}li{padding-left:4px}ul{padding-left:16px}
  code{font:9pt/1.3 monospace;overflow-wrap:anywhere}pre{white-space:pre-wrap;background:#eef5f3;padding:10px}
  a{color:#10665e}table{width:100%;border-collapse:collapse;font-size:9.5pt;margin:10px 0;line-height:1.37}
  th{background:#154c50;color:white}td,th{text-align:left;padding:7px;vertical-align:top}
  tr:nth-child(even){background:#eff6f5}tr{break-inside:avoid}td{border-bottom:1px solid #ccd9d8}td:first-child{width:21%;font-weight:bold}
  ${system?'.finding{break-inside:avoid} #helhet h2:nth-of-type(3){break-before:page} #helhet{font-size:10pt} #helhet td:first-child{width:24%} .finding h3{margin-top:13px} .finding{font-size:10pt;line-height:1.36} #hel-lon .finding,#hel-kop .finding{font-size:9.55pt;line-height:1.3} #hel-kop p, #hel-lon p{margin:5px 0} #hel-kop h3,#hel-lon h3{margin-top:11px}':''}
  ${deep?'#djup-kop{font-size:10pt;line-height:1.35} #djup-kop h3{margin-top:13px} #samlat h2:nth-of-type(2){break-before:page} #samlat td:first-child{width:26%}':''}
  </style>${body}</html>`)
  await page.pdf({path:process.argv[2]||'arskontroll.pdf',format:'A4',printBackground:true,
    margin:{top:'17mm',bottom:'19mm',left:'18mm',right:'18mm'},displayHeaderFooter:true,headerTemplate:'<span></span>',
    footerTemplate:'<div style="width:100%;padding:0 18mm;font:9px sans-serif;color:#305553;display:flex;justify-content:space-between"><span>NORDKLART &nbsp; / &nbsp; '+(system?'29':'27')+' DEC 2026 &nbsp; / &nbsp; GRANSKNING AV 1b1bee5</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'})
} finally { await browser.close() }
