// The second round lists priority in its decision table rather than in each heading.
const decision = new Map([
  ['F10', 'P0'],
  ['F11', 'P0'],
  ...['F12', 'F13', 'F14', 'F15', 'F16', 'F17'].map((n) => [n, 'P1']),
])
export function addFindings(html, area, findings) {
  return html.replace(
    /<(h3|strong)(?: id="[^"]*")?>(F\d{2,3}) · ([^<]+)<\/\1>/g,
    (whole, tag, code, rest) => {
      const parts = rest.split(' · ')
      const label = decision.get(code) ?? parts.shift()
      const rank = label.startsWith('Utred') ? 'Utred' : label.slice(0, 2)
      if (!['P0', 'P1', 'P2', 'Utred'].includes(rank) || !parts[0] || findings.some((x) => x.code === code))
        throw Error('Invalid finding ' + code)
      const title = parts[0].replace(/\.$/, '')
      findings.push({ code, title, area, rank, label })
      return '<' + tag + ' id="' + code + '">' + code + ' · ' + rest + '</' + tag + '>'
    },
  )
}
export function register(findings) {
  const codes = findings.map((f) => f.code).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
  if (codes.length !== 192 || codes.some((c, i) => c !== 'F' + String(i + 1).padStart(2, '0')))
    throw Error('Incomplete finding list')
  const order = ['P0', 'P1', 'P2', 'Utred']
  const counts = order.map((p) => [p, findings.filter((f) => f.rank === p).length])
  const list = [...findings].sort(
    (a, b) =>
      order.indexOf(a.rank) - order.indexOf(b.rank) || Number(a.code.slice(1)) - Number(b.code.slice(1)),
  )
  return `<section id="register"><h2>Fynd och prioritet</h2>
 <p>Välj ett fynd för att se bevis och föreslagen rättning. Flera fynd kan ha samma grundorsak. P0 stoppar godkännande av berörda flöden. P1 kräver rättning eller ett uttryckligt riskbeslut. P2 gäller främst användbarhet och vägledning.</p>
 <div class="finding-filters"><label>Prioritet<select id="rank"><option value="">Alla</option>${counts.map(([p, n]) => '<option value="' + p + '">' + p + ' (' + n + ')</option>').join('')}</select></label>
 <label>Sök i nummer, rubrik och avsnitt<input id="find" type="search" placeholder="Exempelvis F71 eller SIE"></label>
 <output id="found" aria-live="polite">${codes.length} av ${codes.length} fynd</output></div>
 <div id="issues">${list.map((f) => '<a href="#' + f.code + '" data-rank="' + f.rank + '"><span>' + f.code + ' · ' + f.label + '</span><span>' + f.title + '<small>' + f.area + '</small></span></a>').join('')}</div>
 </section>
 <script>
 (function(){
 const field=document.querySelector('#find'),rank=document.querySelector('#rank'),hits=document.querySelector('#found')
 const rows=[...document.querySelectorAll('#issues a')]
 function filter(){
 let n=0
 const q=field.value.trim().toLocaleLowerCase('sv')
 for(const row of rows){
 row.hidden=Boolean((rank.value&&rank.value!==row.dataset.rank)||!row.textContent.toLocaleLowerCase('sv').includes(q))
 if(!row.hidden)n++
 }
 hits.textContent=n+' av '+rows.length+' fynd'
 }
 field.addEventListener('input',filter)
 rank.addEventListener('change',filter)
 filter()
 })()
 </script>`
}
