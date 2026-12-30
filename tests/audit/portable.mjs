// Bundle the reviewed snapshot only. No raw requests, identities or environment files.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { repo, out } from './inventory.mjs'
import { addFindings, register } from './findings.mjs'
const findings = []
const docs = join(repo, 'docs/audits/system')
const read = (path) => readFileSync(resolve(docs, path))
const summary = JSON.parse(read('underlag/resultat.json'))
const sections = new Map([
  ['README.md', ['oversikt', 'Översikt']],
  ['arskontroll.md', ['arskontroll', 'Årsredovisning och regler']],
  ['ars-kop.md', ['ars-kop', 'Engångsköp och abonnemang']],
  ['ars-bok.md', ['ars-bok', 'Skatt och bokslut']],
  ['ars-digital.md', ['ars-digital', 'Intyg och kvittens']],
  ['produktion.md', ['produktion', 'Produktionsdatabas']],
  ['atgarder.md', ['atgarder', 'Rättningsordning']],
  ['tryck.md', ['tryck', 'Knappar och löneunderlag']],
  ['knappar.md', ['knappar', 'Klick och bokföring']],
  ['leverans.md', ['leverans', 'Leverans och avstämning']],
  ['kundarbete.md', ['kundarbete', 'Kundarbete och perioder']],
  ['bokslut.md', ['perioder', 'Registrering och bokslut']],
  ['bokningar.md', ['bokningar', 'Bokföring och betalningar']],
  ['integration.md', ['integration', 'Lön, flöden och API']],
  ['granssnitt.md', ['granssnitt', 'Knappar och flöden']],
  ['fortsatt.md', ['fordjupning', 'Fördjupning']],
  ['fynd.md', ['fynd', 'Grundfynd']],
  ['matris.md', ['matris', 'Flöden']],
  ['databas.md', ['databas', 'Databas']],
  ['prestanda.md', ['prestanda', 'Prestanda']],
  ['underlag/index.html', ['tabeller', 'Sök i resultat']],
  ['../../../tests/audit/README.md', ['tester', 'Omtest']],
])
const images = new Map()
const escape = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function link(_, href, label) {
  if (/^https:\/\/www\.(bfn|bas|riksdagen)\.se\//.test(href)) return '<a rel="noreferrer" href="' + escape(href) + '">' + label + '</a>'
  if (sections.has(href)) return `<a href="#${sections.get(href)[0]}">${label}</a>`
  if (/^underlag\/[a-z-]+\.(tsv|txt|json)$/.test(href))
    return `<a download="${href.slice(9)}" href="data:text/plain;charset=utf-8;base64,${read(href).toString('base64')}">${label} ↓</a>`
  if (/^bilder\/[a-z-]+\.png$/.test(href)) {
    const id = href.slice(7, -4)
    images.set(
      id,
      `<figure id="bild-${id}"><figcaption>${label} · syntetiska testdata</figcaption><img loading="lazy" alt="${label}" src="data:image/png;base64,${read(href).toString('base64')}"></figure>`,
    )
    return `<a href="#bild-${id}">${label}</a>`
  }
  return `${label} <code class="ref">${escape(decodeURIComponent(href.replace(/^(\.\.\/)+/, '')))}</code>`
}
let contents = '',
  nav = ''
for (const [file, [id, name]] of sections) {
  nav += `<a href="#${id}">${name}</a>`
  if (id === 'tabeller') {
    contents += `<section id="${id}" class="wide"><h2>Sök i resultat</h2><iframe title="Tabeller med sökbara testresultat" sandbox="allow-scripts" srcdoc="${escape(read(file).toString())}"></iframe></section>`
    continue
  }
  const html = execFileSync('pandoc', ['-f', 'gfm-raw_html', '-t', 'html', '--wrap=none'], {
    input: read(file),
    encoding: 'utf8',
  })
    .replace(/<a href="([^"]+)">(.*?)<\/a>/g, link)
    .replace(/<h1[^>]*>.*?<\/h1>/, id === 'oversikt' ? '' : '$&')
    .replace(/<table>/g, '<div class="table" tabindex="0"><table>')
    .replaceAll('</table>', '</table></div>')
    .replace(/<h1[^>]*>/g, '<h2>')
    .replaceAll('</h1>', '</h2>')
    .replace(/<h2 id="[^"]+">(.*?)<\/h2>/g, '<h3>$1</h3>')
  contents += `<section id="${id}">${addFindings(id === 'atgarder' ? html.replace(/\bF\d{2,3}\b/g, (code) => '<a href="#' + code + '">' + code + '</a>') : html, name, findings)}</section>`
  if (id === 'oversikt') nav = '<a href="#register">Fynd och prioritet</a>' + nav
}
const result = `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nordklart | Systemgranskning</title>
<style>
*{box-sizing:border-box}html{scroll-padding-top:6rem}body{margin:0;color:#173b36;background:#f5f7f5;font:17px/1.6 system-ui,sans-serif}
.finding-filters{display:flex;align-items:end;gap:1rem;flex-wrap:wrap;margin:1.6rem 0}
.finding-filters label{font-size:.92rem;font-weight:600;max-width:100%}.finding-filters select,.finding-filters input{display:block;max-width:100%;margin-top:.35rem;padding:.7rem;border:1px solid #76968b;border-radius:.4rem;font:inherit;color:inherit;background:#fff}.finding-filters input{width:24rem}
#found{padding-bottom:.65rem}#issues{border:1px solid #d5dfd9;max-height:53vh;overflow:auto;background:white;border-radius:.6rem}#issues a:not([hidden]){display:grid;grid-template-columns:8rem 1fr;border-bottom:1px solid #d5dfd9;padding:.9rem 1rem;text-decoration:none;gap:.45rem}#issues a:hover,#issues a:focus-visible{background:#e8f4ec;text-decoration:underline}#issues a span:first-child{font-weight:650}#issues a[data-rank=P0] span:first-child{color:#953d1b}#issues small{display:block;color:#546963;margin-top:.25rem}
:target:is(h3,strong){background:#ffdfb6}
@media(max-width:700px){#issues a:not([hidden]){grid-template-columns:1fr;gap:.1rem}.finding-filters label{width:100%}}
header{background:#113931;color:#fff;padding:3rem max(5%,calc((100vw - 1060px)/2))}
header a{display:inline-block;color:#fff;padding:.2rem 0}header small{letter-spacing:.14em;font-size:.81rem;color:#b9e6d6}
h1,h2,h3{line-height:1.19;letter-spacing:-.03em}h1{font-size:clamp(2rem,4.8vw,3.8rem);margin:.6rem 0 1.8rem;font-weight:550}
h2{font-size:clamp(1.7rem,3vw,2.4rem);margin:.5rem 0 1.5rem}h3{margin:2.4rem 0 .9rem;font-size:1.38rem}
.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:1.25rem}.summary div{border-top:1px solid #6b978b;padding:.75rem 0;font-size:.94rem;color:#daeee7}
b{display:block;color:white;font-size:2rem;font-weight:500;line-height:1.3}.red b{color:#ffc49c}
nav{display:flex;position:sticky;z-index:2;top:0;background:#fff;border-bottom:1px solid #d5dfd9;padding:1rem max(5%,calc((100vw - 1060px)/2));gap:1.45rem;align-items:center;font-size:.925rem}
nav details{position:relative}nav summary{cursor:pointer;font-weight:650}nav details div{position:absolute;top:calc(100% + .8rem);left:0;display:grid;max-height:65vh;overflow:auto;width:min(87vw,25rem);padding:.55rem;background:white;border:1px solid #d5dfd9;box-shadow:0 6px 12px #11393122;border-radius:.45rem}
nav details a{padding:.45rem .8rem;border-bottom:1px solid #e8f4ec}
@media(max-width:700px){nav{justify-content:space-between;gap:.45rem}nav>a:nth-last-child(-n+3){display:none}}
nav a{flex-shrink:0;text-decoration:none;font-weight:650}nav a:hover,a:focus{color:#933018;text-decoration:underline}
section,figure{max-width:1060px;width:90%;margin:auto;padding:2.2rem 0;border-bottom:1px solid #bfd4ce;overflow-wrap:anywhere}
#oversikt p:first-child{color:#94521a;font-size:.9rem}#oversikt p:nth-child(2){font-size:1.25rem;line-height:1.53}
p,li{max-width:85ch}li{margin:.5rem 0}a{color:#06594c;text-underline-offset:.18em}
code{font: .85em ui-monospace,monospace;background:#e5eee9;padding:.07rem .2rem;border-radius:.2rem}code.ref{font-size:.77em}
pre{overflow:auto;background:#e5eee9;padding:1rem}.table{overflow:auto;border:1px solid #dce5df;border-radius:.45rem;background:white}
table{width:100%;border-collapse:collapse;font-size:.94rem;line-height:1.5;overflow-wrap:normal}
th,td{text-align:left;padding:.8rem;border-bottom:1px solid #e0e9e3;min-width:6.4rem;vertical-align:top}th{background:#deede5}td:first-child{font-weight:550}
#matris table td:last-child{min-width:16rem}#matris table td:nth-child(3){min-width:14rem}
#matris td:first-child,#matris th:first-child{min-width:3rem}
.wide{max-width:1350px}iframe{width:100%;height:88vh;min-height:720px;border:1px solid #c5d6cd}
figure{text-align:center}figcaption{margin-bottom:1rem}img{max-width:100%;height:auto;border:1px solid #bbccc4}
@media(max-width:700px){body{font-size:16px}header{padding-top:2rem;padding-bottom:1.4rem}.summary{grid-template-columns:1fr 1fr}.summary div{font-size:.84rem}b{font-size:1.5rem}}
@media print{body{font-size:10pt;background:white}nav,.wide{display:none}header{background:white}header,header small,.summary div,b,.red b{color:#173b36}section{width:100%;break-before:page}#oversikt{break-before:auto}.table{overflow:visible}table{font-size:8pt}td,th,#matris table td{min-width:0!important;padding:.35rem}tr,figure{break-inside:avoid}h2,h3{break-after:avoid}}
</style></head><body>
<header><small>NORDKLART &nbsp; / &nbsp; ${summary.commit.slice(0, 8)} &nbsp; / &nbsp; TESTMILJÖ OCH PRODUKTION</small>
<h1>Systemgranskning</h1><div class="summary">
<div class="red"><b>Avvakta</b>med godkännande</div><div><b>${summary.extended.pages} / ${summary.summary.pages}</b>sidmallar med försök</div>
<div><b>${summary.press.methods} / ${summary.summary.methods}</b>HTTP-metoder med svar</div><div><b>${findings.length} tidigare fynd</b>varav ${findings.filter((f) => f.rank === 'P0').length} med prioritet P0</div>
</div><p><strong><a href="#arskontroll">Ny granskning av bokslut och årsredovisning ↓</a></strong> Båda köpvägarna berörs. I provet ändrades skatten vid godkännande och stämmans avslag återgavs som bifall i det digitala intyget.</p><p><strong>Kontrollera lönefiler och avyttringar.</strong> I testmiljön fanns ett rensat konto kvar i en betalfil för 14&nbsp;000&nbsp;kr. En försäljning för 60&nbsp;000&nbsp;kr bokfördes med noll i försäljningspris. <a href="#produktion">I produktion saknas alla 36 kontrollerade fält. Alla 53 verifikationer balanserar.</a></p>
<a href="#atgarder">Börja med rättningsordningen ↓</a> &nbsp; <a href="#register">Filtrera alla fynd efter prioritet ↓</a> &nbsp; <a href="#tabeller">Sök i provresultat ↓</a></header>
<nav aria-label="Innehåll"><details><summary>Alla avsnitt</summary><div>${nav}<a href="#bilder">Skärmbilder</a></div></details><a href="#register">Fynd</a><a href="#atgarder">Åtgärder</a><a href="#matris">Flöden</a><a href="#tabeller">Provresultat</a><a href="#databas">Databas</a><a href="#prestanda">Prestanda</a></nav>
<script>
const menu=document.querySelector('nav details')
document.addEventListener('click',e=>{if(!menu.contains(e.target)||e.target.closest('a'))menu.open=false})
document.addEventListener('keydown',e=>{if(menu.open&&e.key==='Escape'){menu.open=false;menu.querySelector('summary').focus()}})
</script>
<main>${register(findings)}${contents}<section id="bilder"><h2>Skärmbilder från proven</h2></section>${[...images.values()].join('')}</main></body></html>`
mkdirSync(out, { recursive: true })
writeFileSync(resolve(process.argv[2] || join(out, 'Nordklart-granskning.html')), result)
