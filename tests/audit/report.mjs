// Export only explicit fields from local artefacts. Never export fixture IDs, users or response bodies.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  appendContinuation,
  appendFlows,
  appendYear,
  appendExtra,
  appendDelivery,
  appendButtons,
  appendPress,
} from './continuation/report.mjs'
import { appendUi } from './ui/report.mjs'
import { appendExtended } from './extended/report.mjs'
import { out } from './inventory.mjs'
const folder = join(out, 'report')
mkdirSync(folder, { recursive: true })
const json = (name) => JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'))
const {
  commit,
  summary,
  pages,
  routes,
  actions,
  controls,
  calls,
  migrations,
  tests: knownTests,
} = json('inventory')
const { api, unmatched, checked } = json('contracts')
const journeys = ['journeys', 'reports', 'correction', 'purchase'].flatMap(json)
const search = json('search')
const agency = json('agency')
const views = readdirSync(out)
  .filter((f) => /^browser-.+\.json$/.test(f))
  .sort()
  .flatMap((file) => {
    const [, role, engine, size] = file.slice(0, -5).split('-')
    return json(file.slice(0, -5)).map((r) => ({ role, engine, size, ...r }))
  })
const statusOrder = ['FAIL', 'BLOCKED', 'PASS']
const count = (rows) =>
  Object.fromEntries(statusOrder.map((s) => [s, rows.filter((r) => r.status === s).length]))
const render = views.filter((r) => r.step === 'render')
const access = views.flatMap((r) =>
  (r.axe || []).map((a) => [r.path, r.role, a.id, a.impact, a.count, a.selector]),
)
const encode = (v) =>
  v == null
    ? ''
    : String(typeof v === 'object' ? JSON.stringify(v) : v)
        .replace(/[\r\n\t]/g, ' ')
        .replace(/^[=+@-]/, "'$&")
const tables = {}
function table(key, title, head, rows, show = true) {
  const header = head.split('|')
  if (rows.some((r) => r.length !== header.length)) throw Error(key)
  const data = [header, ...rows].map((r) => {
    const cells = r.map(encode)
    if (cells.at(-1) === '') cells[cells.length - 1] = '—'
    return cells
  })
  writeFileSync(join(folder, key + '.tsv'), data.map((r) => r.join('\t')).join('\n') + '\n')
  if (show) tables[title] = data
}
const ids = journeys.filter((r) => r.method).map((r) => r.method + ' ' + r.path)
table(
  'floden',
  'API och databas',
  'Test|Status|Metod|Sökväg|HTTP|Förväntat|Utfall|ms|Spår-ID',
  journeys.map((r) => [
    r.id,
    r.status,
    r.method,
    r.path,
    r.http,
    r.expected,
    r.code ?? r.reason ?? r.actual,
    r.ms,
    r.requestId,
  ]),
)
table(
  'sokning',
  'Sökning och byrå',
  'Vy|Status|Förväntat|Utfall',
  search.map((r) => [r.path, r.status, r.expected, r.actual ?? r.reason]),
)
table(
  'webb',
  'Webbläsare',
  'Sökväg|Status|Roll|Motor|Storlek|Steg|Mål|HTTP|Fel i anrop|JS-fel|Överbredd px|LCP ms|CLS|axe-regler med träff',
  views.map((r) => [
    r.path,
    r.status,
    r.role,
    r.engine,
    r.size,
    r.step,
    r.final || r.reason,
    r.http,
    r.failures?.length ? r.failures : '',
    r.problems?.[0] ?? r.errors,
    r.overflow,
    r.lcp,
    r.shift,
    r.axe?.length,
  ]),
)
table('tillganglighet', 'Tillgänglighet', 'Vy|Roll|Regel|Nivå|Antal noder|Första väljaren', access)
table(
  'schemaavvikelser',
  'Schemareferenser',
  'Tabell|Kolumn|Anrop|Fil|Rad',
  unmatched.map((r) => [r.table, r.column, r.action, r.file, r.line]),
)
const profile = []
for (const a of agency) {
  const k = json('k6-' + a.users).metrics
  const p = (metric, key) => Math.round(k[metric][key])
  for (const name of ['home', 'pricing', 'login', 'health'])
    profile.push([
      a.users,
      name,
      'HTTP',
      p(name, 'med'),
      p(name, 'p(95)'),
      k[name]['p(99)'] === undefined ? '' : p(name, 'p(99)'),
      k.checks.passes,
      k.checks.fails,
      '',
    ])
  profile.push([
    a.users,
    'agency_client_overview_v',
    'SQL',
    a.p50,
    a.p95,
    a.p99,
    a.success,
    a.users - a.success,
    a.dbP95,
  ])
}
table(
  'last',
  'Belastning',
  'Användare|Del|Typ|p50 ms|p95 ms|p99 ms|OK i hela steget|Fel i hela steget|p95 utan kö ms',
  profile,
)
const tests = new Map()
for (const [file, kind] of [
  ['unit', 'unit'],
  ['unit-retest', 'unit'],
  ['pg', 'PG'],
  ['pg-utc', 'PG'],
]) {
  for (const f of json(file).testResults) {
    const rel = knownTests.find((t) => f.name.endsWith('/' + t) || t === f.name)
    if (!rel) throw Error('Unrecognised test folder ' + f.name)
    const key = kind + ' ' + rel
    if (!tests.has(key)) tests.set(key, [rel, kind])
    const stats = ['passed', 'failed', 'skipped'].map(
      (s) => f.assertionResults.filter((t) => t.status === s).length,
    )
    tests.get(key).push(...stats)
  }
}
table(
  'tester',
  'Testfiler',
  'Fil|Svit|OK|Fel|Hoppade|Omtest OK|Omtest fel|Omtest hoppade',
  [...tests.values()].map((row) => (row.length === 5 ? [...row, '', '', ''] : row)),
)
const linked = pages.map((p) => {
  const rows = render.filter(
    (r) =>
      r.path === p.path ||
      (p.path === '/reports/[slug]' &&
        /^\/reports\/[^/]+$/.test(r.path) &&
        r.path !== '/reports/kassaflodesanalys'),
  )
  const n = count(rows)
  return [
    p.path,
    rows.length ? statusOrder.filter((s) => n[s]).join(' ') : 'EJ KÖRD',
    n.PASS,
    n.FAIL,
    n.BLOCKED,
    p.file,
  ]
})
table('sidor', 'Sidregister', 'Rutt|Utfall|OK|Fel|Blockerade|Fil', linked)
table(
  'metoder',
  'HTTP-metoder',
  'Sökväg|Metod|Tid UTC|Riktat API-prov i floden.tsv|Fil',
  routes.flatMap((r) =>
    r.methods.map((m) => [r.path, m, r.schedule, ids.includes(m + ' ' + r.path) ? 'Ja' : '', r.file]),
  ),
)
table(
  'serveratgarder',
  'Serveråtgärder',
  'Namn|Fil',
  actions.map((a) => [a.name, a.file]),
)
table(
  'kontroller',
  'Kontroller',
  'Fil|Rad|Kolumn|Element|Attribut',
  controls.map((c) => [c.file, c.line, c.column, c.tag, c.events.join(', ')]),
  false,
)
table(
  'anrop',
  'Anrop',
  'Fil|Rad|Metod|Mål eller prefix',
  calls.map((c) => [c.file, c.line, c.method, c.target.split('?')[0]]),
  false,
)
table(
  'migrationer',
  'Migrationer',
  'Fil',
  migrations.map((m) => [m]),
  false,
)
const totals = {
  commit,
  summary,
  api,
  checked,
  unmatched: unmatched.length,
  candidates: new Set(unmatched.map((x) => x.table + '.' + x.column)).size,
  views: count(views),
  render: count(render),
  renderAttempted: linked.filter((r) => r[1] !== 'EJ KÖRD').length,
  renderPassedAtLeastOnce: linked.filter((r) => r[2] > 0).length,
  axe: views.filter((r) => r.axe).length,
  axeWithHits: views.filter((r) => r.axe?.length).length,
  accessRules: [...new Set(access.map((r) => r[2]))],
  journeys: count(journeys),
  search: count(search),
  testFiles: tests.size,
}
const extra = appendExtended({ table, folder, linked, routes, journeys })
if (extra) totals.extended = extra
const tenth = process.argv.includes('--press')
const ninth = tenth || process.argv.includes('--buttons')
const eighth = ninth || process.argv.includes('--delivery')
const seventh = eighth || process.argv.includes('--extra')
const sixth = seventh || process.argv.includes('--year')
const fifth = sixth || process.argv.includes('--flows')
const more = fifth || process.argv.includes('--continuation')
if (more) totals.continuation = appendContinuation({ table, folder, routes })
if (fifth)
  totals.flows = appendFlows({ table, folder, routes }, sixth ? 'Metoder efter fem omgångar' : undefined)
if (sixth)
  totals.year = appendYear({ table, folder, routes }, seventh ? 'Metoder efter sex omgångar' : undefined)
if (more || process.argv.includes('--ui')) totals.ui = appendUi({ table })
if (seventh) totals.extraRound = appendExtra({ table, folder, routes }, eighth)
if (eighth) totals.delivery = appendDelivery({ table, folder, routes }, ninth)
if (ninth) totals.buttons = appendButtons({ table, folder, routes }, tenth)
if (tenth) totals.press = appendPress({ table, folder, routes })
writeFileSync(join(folder, 'resultat.json'), JSON.stringify(totals, null, 2) + '\n')
console.log(totals)
for (const name of [
  'quality',
  'restored',
  'schema',
  'schema-upgrade',
  'schema-web',
  'schema-restored',
  'schema-restored-path',
]) {
  writeFileSync(join(folder, name + '.txt'), readFileSync(join(out, name + '.tsv')))
}
const html = `<!doctype html>
<html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nordklart · Granskningsunderlag</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#153530;background:#f3f6f5;font:16px/1.5 system-ui,sans-serif}
header{background:#103b33;color:white;padding:2rem max(4%,calc((100% - 1460px)/2))}
main{max-width:1580px;padding:1.75rem 4%;margin:auto}h1{font-size:clamp(1.75rem,4vw,2.4rem);font-weight:550;margin:.5rem 0}p{margin:.5rem 0;max-width:84ch}
small{font-size:.875rem;letter-spacing:.04em;color:#d2f3df}section{display:flex;gap:1rem;flex-wrap:wrap;margin:1.5rem 0;align-items:end}
#pager button{font:inherit;color:#134138;padding:.58rem .8rem;border:1px solid #76968b;border-radius:.35rem;background:#fff;cursor:pointer}#pager button:disabled{opacity:.5;cursor:default}
select,input{font:inherit;display:block;padding:.65rem;background:white;border:1px solid #76968b;border-radius:.35rem;max-width:100%;margin-top:.3rem}
label{min-width:0}output{padding:.75rem 0;color:#47675e}.scroll{border:1px solid #d5e0dc;max-height:62vh;overflow:auto;background:white;border-radius:.4rem}
table{border-collapse:separate;border-spacing:0;width:100%;text-align:left;font-size:.925rem}td,th{padding:.68rem .8rem;border-bottom:1px solid #e3ebe9;vertical-align:top;min-width:5rem;overflow-wrap:anywhere}th{position:sticky;top:0;background:#e4ede8;color:#284a42;white-space:nowrap}td:first-child{min-width:13rem}tr:hover{background:#f1faf6}.FAIL{color:#a32222;font-weight:650}.PASS{color:#12654d;font-weight:650}.BLOCKED{color:#8e4d07;font-weight:650}
</style>
<header><small>NORDKLART &nbsp; / &nbsp; ${commit.slice(0, 8)} &nbsp; / &nbsp; LOKAL TESTMILJÖ</small><h1>Granskningsunderlag</h1>
<p>${more ? `Samlat finns svar för ${(totals.press ?? totals.buttons ?? totals.delivery ?? totals.extraRound ?? totals.year ?? totals.flows ?? totals.continuation).methods} av ${summary.methods} HTTP-metoder. Välj ${fifth ? 'Senaste metodtäckning' : 'Samlad metodtäckning'} och Saknar svar för att hitta nästa prov. ` : ''}${totals.ui ? 'Välj Riktade UI-prov för knappar och flöden eller Visade reglage för inventeringen. ' : ''}${extra ? `Grundprov och fördjupning täcker ${extra.pages} sidmallar och ${extra.methods} HTTP-metoder med registrerat svar. Grundprovet följer här. ` : ''}${totals.renderAttempted} av ${summary.pages} sidmallar har öppnats eller följts till en omdirigering. ${totals.renderPassedAtLeastOnce} klarade minst ett visningsprov. Ett grönt visningsprov gäller bara det testade steget.</p></header>
<main><p id="help"></p>
<section><label>Välj underlag<select id="type"></select></label><label id="filter" hidden>Visa<select id="status"></select></label><label>Filtrera rader<input type="search" id="query" placeholder="Sök på vy, kod eller status"></label><output id="num" aria-live="polite"></output><span id="pager" hidden><button type="button" id="prev">Föregående</button> <button type="button" id="next">Nästa</button></span></section>
<div class="scroll" tabindex="0" role="region" aria-label="Testresultat"><table><thead></thead><tbody></tbody></table></div></main>
<script>
const data=${JSON.stringify(tables).replaceAll('<', '\\u003c')}
const notes={
'Blandad byrålast':'Separata konton med en läsning per konto. Fem lika stora grupper i samma laststeg. Inloggning ingår inte. Tider visas i millisekunder. Ingen produktionsmätning.',
'Bokföring och betalningar':'Femte omgången. Jämför handlingar i webb, API och databas. Avvikelser omfattar även risker att följa upp. Flera prov kan visa följder av samma fel. Tider i delat labb.',
'Registrering och bokslut':'Sjätte omgången. PERIODS följer bokslut och rapporter. ANNUAL gäller årsredovisning. REDIRECTS följer enbart lokal omdirigering. FAIL anger avvikelse i ett steg. Flera avvikelser kan ha samma grundorsak.',
'Kundarbete och perioder':'Sjunde omgången. ROWMOBILE och ROWDESKTOP skiljer vanlig rullning från ett centrerat omprov. READBACK jämför rapporterna med en känd försäljning. Flera avvikelser kan ha samma grundorsak.',
'Knappar per vy':'Samma väg, roll och bredd i två mätningar. Första mätningen visar antal, namn och överbredd i hela vyn. Andra mätningen visar nåbarhet utan klick. Antalen kan skilja sig och ska inte adderas.',
'Återstående metoder':'Alla kombinationer utan jämförelse. Förslagen är grupperade efter arbetsområde och har inte körts. Använd metodtäckningen för att se även avslag och fel i övriga prov.',
'Bolagsbyten':'Ordinarie klick eller tryck efter centrering. Listans första laddning ingår inte. Byte mäts till rätt sidomeny inklusive att öppna menyn på mobil. SQL kontrollerades efter tidtagning. Parallella prov pågick i labbet.',
'Metoder efter sex omgångar':'Nya svar avser sjätte omgången. Nio metoder gav endast lokal omdirigering.',
'Leverans och avstämning':'Åttonde omgången. Leveranser, finansiering och jobb använder lokala testkopior och simulerade mottagare. Ett fel kan ge flera avvikelser.',
'Metoder efter sju omgångar':'Nya svar avser sjunde omgången. Jämförelse inkluderar avslag och fel.',
'Kvar efter sju omgångar':'Historiskt urval före åttonde omgången. Se Återstående metoder för aktuellt urval.',
'Klick och bokföring':'Nionde omgången. NAVMATRIX öppnar menyer, väljer redan aktivt bolag och kontrollerar stängning. EXPENSEUI, MEALROWS och TAXIMPORT följer belopp till SQL. Flera avvikelser kan ha samma grundorsak.',
'Knappar efter omprov':'Koden kopplar en tidigare knappförekomst till tester i Knappar och löneunderlag. Filtrera på omfattning eller senaste resultat. Ett godkänt steg kan gälla enbart visning, öppning eller ett avslag. Samtliga referenser finns kvar när samma knapp prövats flera gånger. Se också följdkontrollerna i respektive serie.',
'Knappar och löneunderlag':'Tionde omgången. Sök på K följt av fyra siffror för ett enskilt reglage. Jämför även närliggande steg i samma serie för filinnehåll och tillstånd i databasen. Även avvikelser i provmiljön och upprepade prov redovisas.',
'Översiktens periodfrågor':'Tre mätningar per fråga i lokala PostgreSQL. Ingående balans beräknas vid både månads- och årshämtning i detta testbolag. Summorna avser rörelser på resultatkonton, med klass enligt kontonumret.',
'Övriga reglage efter omprov':'Tidigare reglage av annan typ än knapp. Varje R-kod går att söka upp i Knappar och löneunderlag. Meny kan innebära enbart öppning och stängning. Simulerat avser avbrott eller kontrollerat svar i webbläsaren.',
'Reglage utan namn i ARIA-trädet':'R-koder utan avläsbart namn i Playwrights ARIA-ögonblicksbild vid minst ett prov. Synlig text i inventeringen kan vara ett värde. Bekräfta med skärmläsare.',
'Tab i formulär':'Tab i Chromium med samma roll och bredd som i den första inventeringen. Steg till fokus gäller denna körning. Hjälpfält är små fält med negativt tabbsteg. Saknas betyder att fältet inte kunde matchas på nytt. Provet omfattar inget sparande.',
'Mål för visade länkar':'Tidigare länkförekomster per normaliserat mål. En träff på en sidmall eller ett API visar var målet finns. Frågeparametrar, rätt post, ankare och klickvägar behöver egna prov.',
'Tidigare reglage utan exakt träff':'Jämförelse per vy, roll, bredd, område, typ och namn. Räkneverk och laddning kan ge olika texter. En skillnad är inte i sig ett fel.',
'Fält att stämma av':'Referenser till fält som saknas i det lokala schemat. Befintliga fält är en hjälp för att utreda betydelse och lagring. De är inga automatiska ersättare. Alla kodvägar har inte aktiverats.',
'Översiktens räknare':'Samma kontroll vid fast ögonblicksbild med exakt antal och med EXISTS. Median av sju mätningar per fråga i PostgreSQL. Block avser delade block lästa från cache eller disk.',
'Registerfrågor i SQL':'Skrivskyddat prov. De första 1 000 fullständiga raderna jämförs med 50 rader med valda kolumner. Median av sju lokala mätningar per fråga. Bytestalen gäller JSON före komprimering i PostgreSQL. Alla sidor kontrollerades i en fast ögonblicksbild.',
'Bolagsbyten för ägare':'Tider i lokalt labb med annan trafik. Mobilens knappar centrerades före tryck. Byte omfattar öppning av målvy och kontroll av bolagsnamn. Första raden per bredd har ingen återgångstid.',
'Uppföljning per knapp':'En rad per inventerad knapp. Kopplingen beskriver bevisets omfattning, inte ett godkännande. Radgrupp gäller ett helt urval med samma etikett. Annat urval gäller exempelvis en annan roll eller sida. Utan koppling kan även innefatta andra tidigare prov. Sök på provnumret i Klick och bokföring, Kundarbete och perioder eller Lön, flöden och API. Tre punkter anger första och sista referens i en grupp, med eventuella andra prov däremellan.',
'Menyprov per knapp':'Alla tidigare knappförekomster i Beredskap före klick. Menyprov gäller endast öppning, kontroll av valt bolag och stängning. Övriga knappar kan ha prövats i andra serier. Tider är lokala observationer vid parallella prov. Filtrera på omtag för att se både första och slutliga utfall.',
'Metoder efter åtta omgångar':'Historiskt urval efter åttonde omgången.',
'Kvar efter åtta omgångar':'Historiskt urval. Se Återstående metoder för aktuellt urval.',
'Senaste metodtäckning':'${tenth ? 'Nya svar avser tionde omgången. Endast steg som redovisar metod, sökväg och HTTP-kod räknas. Även avslag och fel ingår.' : ninth ? 'Nya svar avser nionde omgången. Jämförelse inkluderar avslag, fel och omdirigeringar.' : eighth ? 'Nya svar avser åttonde omgången. En jämförelse kan avse ett avslag eller fel. Ett enskilt prov täcker inte alla alternativ inom en metod.' : seventh ? 'Nya svar avser sjunde omgången. Med jämförelse betyder att minst ett villkor prövats. Även avslag och fel ingår.' : sixth ? 'Nya svar avser sjätte omgången. Nio nya metoder gav endast lokal omdirigering i REDIRECTS. Jämförelse kan avse ett avslag eller en felkod.' : 'Tidigare svar omfattar de fyra första omgångarna. Nya svar avser femte omgången.'}',
'Metoder efter fem omgångar':'Tidigare svar omfattar de fyra första omgångarna. Nya svar avser femte omgången. Ett svar kan vara ett fel. Jämförelse innebär att minst ett villkor prövats.',
'Lön, flöden och API':'Fjärde omgången. SCREEN följer sjukfrånvaro från webb till SQL. PREVIEW provar endast förhandsvisning. FAIL anger avvikelse i ett steg. Flera steg kan ha samma grundorsak. Tider i delat labb.',
'Samlad metodtäckning':'Tidigare svar enligt Metodtäckning. Nya svar avser fjärde omgången. Jämförelse inkluderar avvikelser och avsiktliga avslag. Ett svar är inget godkännande.',
'Svar mot OpenAPI':'Hela svaret jämförs med beskrivet schema. Enbart data tar bort omslaget för felsökning. OPEN innebär ett öppet schema, N/A en fil eller ett annat utfall än 200. Referenser i felsvar följs inte.',
'Knappar före klick':'Playwright trial på dator och mobil. READY innebär att reglaget kunde nås utan att någon handling utlöstes. DISABLED var avaktiverat. CHANGED försvann vid omrendering. TIMEOUT och BLOCKED kräver omprov. Index gäller just denna vy.',
'Omprov före klick':'Hela urvalet i de omprövade vyerna efter längre väntan och centrering. Index gäller bara omprovet. Jämförelse per kontroll i Knappar före klick kräver ett unikt namn i samma område, på samma vy och bredd och med samma roll.',
'Nytt visningsprov':'Alla besök från kontrollen av reglage före klick. Även omdirigeringar och externa mål utan mätta knappar ingår. Se Knappar före klick för detaljer.',
'Riktade UI-prov':'Ett steg kan omfatta flera klick, en avläsning eller en kontroll mot SQL. FAIL anger avvikelse i steget och BLOCKED att utfallet inte kunde verifieras. Flera steg kan ha samma grundorsak.',
'Export och avstämning':'Excel visar konto, antal periodrader, debet och kredit i ören per konto. För 1930 med datum visas netto och rörelse i kronor. Båda jämförs med SQL.',
'Mobil och surfplatta':'Koordinater innan rullning. Huvudreglage omfattar synliga knappar, länkar och fält i huvudinnehållet. Även avsiktligt rullbara tabeller kan ge träff. Tomt tryckprov innebär att inget sådant prov ingår.',
'Omprov av vyer':'Första och senaste mätning i samma labb. Den senaste används i tabellerna för vyer och reglage även vid försämrat utfall. Innehållet kan ändras under laddning.',
'UI per vy':'OPEN innebär ett taget stickprov på sidan. Väntan bröts när nätverket inte hann bli stilla. Dynamiska reglage kan saknas. Varje vy och bredd räknas för sig. Granska felsvar och hinder separat.',
'Visade reglage':'Likadana reglage i samma vy är grupperade. Antal räknar förekomster. Första index är nollbaserat i urvalet. Träff gäller mittpunkten efter rullning. Tomt klickprov betyder att detta automatiska prov saknas. Se även Riktade UI-prov.',
'Flikar och menyer':'PASS gäller öppning eller valt läge. TIMEOUT kräver omprov. Alternativ i en öppnad meny och effekter på lagrade uppgifter kräver egna prov.',
'Saknade texter':'Varje rad är ett kodställe. Synlig avser att nyckeln har påträffats i sidtexten på minst en vy, oavsett anropsställe.',
'Tangentbord i kod':'Kandidater från statisk läsning av klickhanterare. Kontrollera även underordnade länkar och komponenternas slutliga HTML.',
'Bankhistorik':'Tre SQL-körningar per urval. history sträcker sig till 26 december 2026. period börjar 1 januari 2026. first och last mäter första och sista sidan. aggregate summerar endast bokförda rader.',
'Fördjupning':'PASS och FAIL gäller ett enskilt villkor. HTTP_OK och HTTP_OTHER gäller enbart svarskod. Ett avvikande steg kan bero på förutsättningar eller testmetod. Läs kommentar och omtest.',
'Metodtäckning':'Unika metoder med registrerat svar i riktade prov. Jämförelse kan avse enbart status eller felkod. Ej belagd omfattar även anrop i sidbesök och enhetstest som saknar eget spår här.',
'Samtliga sidmallar':'PASS gäller ett visningsprov. INVALID_OK gäller felmeddelande för ogiltig länk. REDIRECT_OK gäller rätt målsida. REDIRECT avser extern omdirigering som inte följts.',
'Inloggad byrålast':'Separata konton med en samtidig förfrågan var. Komplett svar kräver HTTP 200, rubrik, kundnamn och 100 rader. Överlapp omfattar annan testtrafik.',
'API och databas':'Kontroller mot lokala testbolag. Summor anges i kronor. Tom HTTP-kolumn anger databasavstämning eller blockerat steg.',
'Sökning och byrå':'Register visar träff för post 1 respektive 1 201. Bokföring visar totalt antal och antal på sidan för serie B. Byrå visar antal kundbolag.',
'Webbläsare':'PASS avser sidvisning eller ett enskilt steg. BLOCKED omfattar även omdirigeringar. Enstaka LCP- och CLS-värden är ögonblicksbilder. Tomt fält innebär att mätvärde saknas.',
'Tillgänglighet':'Automatiska axe-träffar i Chromium. Samma element kan förekomma på flera sidor. Bekräfta manuellt före rättning.',
'Schemareferenser':'Statiska kandidater mot public efter lokal migrering. Varje rad är ett kodställe. Dynamiska fält kräver separat kontroll.',
'Belastning':'Millisekunder för korta belastningssteg. HTTP-kontroller räknas för alla fyra sidor ihop och upprepas på varje rad. SQL mäter byråvyn med 24 anslutningar.',
'Testfiler':'Första körning samt omtest av tre enhetstestfiler och alla PostgreSQL-filer i UTC. Tomt anger att omtest saknas.',
'Sidregister':'Utfall per sidmall. Samma sida kan provas i flera webbläsare eller roller.',
'HTTP-metoder':'Statisk inventering. Endast kolumnen för riktade prov avser anrop i floden.tsv. Komplett funktion kräver fler kontroller.',
'Serveråtgärder':'Exporter i filer med use server. Raderna är inventerade och saknar separat körstatus.'}
const q=s=>document.querySelector(s),type=q('#type'),query=q('#query')
for(const name of Object.keys(data))type.add(new Option(name,name))
function row(values,tag){const tr=document.createElement('tr');for(const v of values){const td=document.createElement(tag);td.textContent=v;if(['PASS','FAIL','BLOCKED'].includes(v))td.className=v;tr.append(td)}return tr}
if(data['Knappar och löneunderlag'])type.value='Knappar och löneunderlag'
else if(data['Klick och bokföring'])type.value='Klick och bokföring'
else if(data['Leverans och avstämning'])type.value='Leverans och avstämning'
else if(data['Kundarbete och perioder'])type.value='Kundarbete och perioder'
else if(data['Registrering och bokslut'])type.value='Registrering och bokslut'
else if(data['Bokföring och betalningar'])type.value='Bokföring och betalningar'
else if(data['Lön, flöden och API'])type.value='Lön, flöden och API'
else if(data['Riktade UI-prov'])type.value='Riktade UI-prov'
let offset=0
const chunk=150
const choice=q('#status')
const filters={
 'Knappar per vy':{'Utan namn':r=>Number(r[6])>0,'Överbredd':r=>Number(r[7])>0,'Utan säkert omprov':r=>Number(r[12])>0,'Saknar öppnad vy':r=>r[3]!=='OPEN'||r[4]!=='OPEN','Inaktiva':r=>Number(r[10])>0},
 'Lön, flöden och API':{'Avvikelse':r=>r[1]==='FAIL','Blockerat':r=>r[1]==='BLOCKED','Godkänt':r=>r[1]==='PASS','HTTP 5xx':r=>Number(r[7])>=500},
 'Samlad metodtäckning':{'Saknar svar':r=>r[4]==='0','Enbart svar':r=>Number(r[4])>0&&r[5]==='0','Med jämförelse':r=>Number(r[5])>0,'HTTP 5xx':r=>Number(r[6])>0},
 'Knappar före klick':{'Nåbara':r=>r[8]==='READY','Inaktiva':r=>r[8]==='DISABLED','Hinder vid första provet':r=>['CHANGED','BLOCKED','TIMEOUT'].includes(r[8]),'Hinder utan säkert omprov':r=>['CHANGED','BLOCKED','TIMEOUT'].includes(r[8])&&r[10]!=='READY'},
 'Svar mot OpenAPI':{'Schemafel':r=>r[7].startsWith('FAIL'),'Öppet schema':r=>r[7]==='OPEN','Ej bedömt':r=>r[7]==='N/A'}
}
filters['Leverans och avstämning']={...filters['Lön, flöden och API'],'2xx med avvikelse':r=>r[1]==='FAIL'&&Number(r[7])>=200&&Number(r[7])<300,'Minst en sekund':r=>Number(r[8])>=1000}
filters['Metoder efter nio omgångar']=filters['Samlad metodtäckning']
filters['Knappar och löneunderlag']=filters['Leverans och avstämning']
filters['Tab i formulär']={'Fokus':r=>r[10]==='Fokus','Utan namn och med fokus':r=>r[10]==='Fokus'&&r[8]==='nej','Utanför skärmen':r=>r[11]==='nej','Hjälpfält':r=>r[10]==='Hjälpfält','Inaktiv':r=>r[10]==='Inaktiv','Följ upp':r=>!['Fokus','Inaktiv','Hjälpfält'].includes(r[10]),'Omprov':r=>r[12]!=='—'}
filters['Mål för visade länkar']={'Utan godkänd visning':r=>r[7].startsWith('Utan tidigare'),'Utan namn':r=>Number(r[4])>0,'API':r=>r[5]==='GET','Filer':r=>r[5]==='Fil'}
filters['Knappar efter omprov']={...Object.fromEntries(['Klick','Dialog','Inaktiv','Visning','Simulerat','Hinder','Tidigare prov'].map(mode=>[mode,r=>r[10]===mode])),'Godkänt':r=>r[11]==='PASS','Avvikelse':r=>r[11]==='FAIL','Omtag':r=>r[12].includes(','),'Saknade koppling':r=>r[8]==='Utan koppling','Annat urval förut':r=>r[8]==='Annat urval'}
filters['Klick och bokföring']=filters['Leverans och avstämning']
filters['Uppföljning per knapp']={...Object.fromEntries(['Menyprov','Riktat prov','Radgrupp','Annat urval','Utan koppling'].map(name=>[name,r=>r[7]===name])),'Utan namn':r=>!r[5],'Inaktiv':r=>r[6]==='DISABLED'}
filters['Övriga reglage efter omprov']={...Object.fromEntries(['tab','combobox','checkbox','switch'].map(t=>[t,r=>r[6]===t])),'Godkänt':r=>r[10]==='PASS','Avvikelse':r=>r[10]==='FAIL','Blockerat':r=>r[10]==='BLOCKED','Utan namn i första mätning':r=>!r[7]}
filters['Menyprov per knapp']={'Riktat menyprov':r=>r[8]!=='Utanför menyprovet','Godkänt':r=>r[8]==='PASS','Avvikelse':r=>r[8]==='FAIL','Blockerat':r=>r[8]==='BLOCKED','Omtag':r=>!!r[9],'Utanför menyprovet':r=>r[8]==='Utanför menyprovet'}
filters['Metoder efter åtta omgångar']=filters['Samlad metodtäckning']
filters['Metoder efter sju omgångar']=filters['Samlad metodtäckning']
filters['Kundarbete och perioder']=filters['Lön, flöden och API']
filters['Metoder efter sex omgångar']=filters['Samlad metodtäckning']
filters['Registrering och bokslut']=filters['Lön, flöden och API']
filters['Metoder efter fem omgångar']=filters['Samlad metodtäckning']
filters['Senaste metodtäckning']=filters['Samlad metodtäckning']
filters['Bokföring och betalningar']=filters['Lön, flöden och API']
function chooseTable(){
 const options=Object.keys(filters[type.value]||{})
 choice.replaceChildren(new Option('Alla',''),...options.map(k=>new Option(k,k)))
 q('#filter').hidden=options.length===0
 query.value='';offset=0;update()
}
function update(){const [head,...all]=data[type.value],needle=query.value.toLowerCase().trim()
const predicate=filters[type.value]?.[choice.value]
const filtered=all.filter(r=>(!predicate||predicate(r))&&r.join(' ').toLowerCase().includes(needle))
const pages=['Visade reglage','Knappar före klick'].includes(type.value)&&filtered.length>chunk
const visible=pages?filtered.slice(offset,offset+chunk):filtered
q('#pager').hidden=!pages
q('#prev').disabled=offset===0
q('#next').disabled=offset+chunk>=filtered.length
q('#help').textContent=notes[type.value]
q('#num').textContent=(pages?(offset+1)+'–'+(offset+visible.length)+' av '+filtered.length+' träffar · ':filtered.length+' av ')+all.length+' rader'
q('thead').replaceChildren(row(head,'th'));q('tbody').replaceChildren(...visible.map(r=>row(r,'td')));q('.scroll').scrollTop=0;q('.scroll').scrollLeft=0}
q('#prev').onclick=()=>{offset-=chunk;update()}
q('#next').onclick=()=>{offset+=chunk;update()}
type.onchange=chooseTable;choice.onchange=query.oninput=()=>{offset=0;update()};chooseTable()
</script></html>`
writeFileSync(join(folder, 'index.html'), html)
