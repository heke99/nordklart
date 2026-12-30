# Omgång 105 · Kundval, prisbesked och jämförelseår

30 december 2026. Lokal provning av `5fbba3c6`, `756c5495` och `11b8a488` mot `e66a1055`. Alla uppgifter är syntetiska. Inga skarpa betalningar, inlämningar eller produktionsändringar.

## Å4 · Jämförelseår i PDF och iXBRL

Fem prov visade fel före ändring. Föregående års koncernbidrag på +100 och −100 kr gav noll i netto. Den digitala slutfilen kunde sakna jämförelsekolumnen om årskopplingen inte gick att följa. Även en balans med två motposter på +25 000 och −25 000 kr kunde felaktigt ge varning om tom balansräkning.

- Båda koncernbidragen lästes ut från den lokalt genererade slutliga PDF-filen och från iXBRL. Kontroll av periodens ID och datum görs vid uppbyggnad av filen. Slutlig generering kontrollerar även att perioderna finns kvar och överensstämmer.
- Saknad, ändrad eller tvetydig jämförelseperiod samt avvikande slutdatum stoppar slutlig digital fil. Utkast är fortfarande tillgängliga. Balanskontrollen skiljer en tom balans från en balans med motposter.
- 165 riktade tester passerade i tio filer. Se `lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts`. Databas och signaturer simulerades. Företagsspecifika noter och belopp behöver fortfarande stämmas av mot original och valideras för rätt taxonomi. K3 är ett utkast.

## Å1 · Pris och avtal efter köp

Nio fall i `tests/unit/subscription-change.test.ts` föll före rättning. 177 prov passerade i fyra sviter efter ändring.

- Befintliga och kommande priser visar hur moms hanteras även när en äldre prisreferens saknas. Kunden ser villkoren vid planbyte.
- Listans antal provdagar används inte för att räkna fram en pågående provperiods slut. Vid motstridiga registrerade datum hänvisas kunden till kontroll.
- Sökningen efter ett pågående abonnemang filtrerar på status före begränsningen av antal träffar. Ett planerat avslut visas och ett nytt planbyte eller en ytterligare uppsägning erbjuds inte i det läget.

### Tillägg när perioden börjat eller löpt ut

En fördröjd uppdatering från betaltjänsten kunde lämna status som aktiv efter att perioden löpt ut. Tio kontroller på sidan och i kassan föll före rättning. Ett elfte prov visade att perioden även kunde ta slut medan kassan jämförde priset.

I `11b8a488` kontrollerar sidan och kassan starttid, periodslut och provtid mot klockan. En redan passerad gräns vid prisjämförelsen ger HTTP 409. Saknade slutdatum behandlas som obegränsade i enlighet med databasen. Kunden får besked om att slutdatum behöver bekräftas. Ett utgånget abonnemang tillåter ny teckning utan ytterligare provtid. Uppsägning är fortfarande möjlig vid fördröjd uppdatering.

145 tester passerade i `tests/unit/subscription-change.test.ts` och `app/api/billing/checkout/__tests__/route.test.ts`. Det återstår att kontrollera en redan öppnad betalningslänk som kunden använder efter periodslutet.

Underlaget var simulerat. Se [slutproven](slutprov.md) för sju testpriser, avtal och återstående momsprov.

## F17 och F70 · Kundbyte från byrålistan

Före ändringen gav fyra byten åtta uppslag av kundöversikten. Webbläsarprovet misslyckades därför att varje byte fortfarande skickade en POST till sidan med hela kundlistan. Ett separat anrop till `/agency/clients/switch` behåller sidans sessionskontroller och använder samma bolagskontroll och lagring som tidigare. Knappen inväntar bekräftelse på valt ID innan övriga flikar aviseras och webbläsaren öppnar startsidan.

Tangentbordsprovet i `tests/audit/verify604.mjs` saknade kundlistans separata stilmall. Provet läser nu appens globala stilmall med importer. Alla 100 knappar gick att nå vid 390 och 1 440 px. Ett simulerat nekat val på första och sista raden gav felbesked och aktiverade knapparna på nytt.

I `756c5495` fick anropet en tidsgräns på 45 sekunder för både svarshuvud och svarsinnehåll. Det är en gräns för att frigöra knapparna, inte ett godkänt tidsmål för kundbyte. Ett avbrutet svar kan ha föregåtts av en lyckad skrivning. Kunden uppmanas kontrollera valt företag och appen upprepar inte bytet automatiskt. Två nya prov föll före rättningen och 82 riktade prov passerade efteråt. En samtidig sen skrivning från ett tidigare avbrutet byte behöver särskilt omprov.

Se [tider per byte](underlag/kundbyten-105.tsv) och [utfall per vy](underlag/byralast-105.tsv). Samma lokala maskin körde appen, databasen och lastgeneratorn. Underlaget omfattade 100 företag, 250 konsulter och 100 121 verifikationer. Vid blandad last startar 248 läsare när båda webbläsarna är redo. De första bytena och returbytena redovisas separat eftersom belastningen kan ha avtagit vid returen.

### Jämförelse före och efter ändrat kundval

I det isolerade provet mättes två inloggningar med fyra byten. Testet kontrollerade namnen på samtliga 100 knappar, exakt en POST och en navigering per byte, det visade bolagsnamnet, det sparade valet och ID i HttpOnly-cookien på svaret från startsidan. Cookieprovet avser utfärdandet över lokal HTTP.

| Kontroll | Före, e66a1055 | Efter, 5fbba3c6 |
|---|---:|---:|
| Uppslag av kundöversikten | 8 | 4 |
| Sparade val | 4 | 4 |
| Läsningar av användarval | 69 | 58 |
| Uppslag av inloggad användare | 75 | 64 |
| Tidsintervall från klick till visat bolag | 1,52–2,67 s | 1,31–2,50 s |

Mätningen stöder att den extra omläsningen försvann. Antalet övriga bakgrundsanrop påverkas av när webbläsarfönstren stängs. Den lilla serien visar inte någon säker tidsvinst.

I de tre serierna new105a–c på `5fbba3c6` gav 744 av 744 läsningar rätt innehåll. De sex första bytena tog 4,36–20,95 sekunder med median 15,81 sekunder. Inget klarade tre sekunder. Medianen för de sex returerna var 2,41 sekunder. P95 för den långsammaste vyn per serie var 19,77, 16,26 respektive 15,43 sekunder. Tid före navigering inkluderar webbläsarens arbete och väntan på svar från tjänsten. Separat maskin för lastgeneratorn behövs för att skilja väntetiderna åt.

### Slutversion 11b8a488

Vid fyra byten utan andra läsare gjordes fyra uppslag av kundöversikten och fyra sparanden. Tiden per byte var 0,90–2,86 sekunder. När testsviten kördes samtidigt varierade tiderna mer. Resultaten nedan gäller en separat körning efter testsviten.

| Serie | Godkända läsningar | Första byte på dator | Första byte på mobil | Avvikelser |
|---|---:|---:|---:|---|
| new105d | 247 av 248 | Ingen navigering inom 90 s | 26,70 s | En kundfakturaläsning gav 503. Loggen visar database_error för invoicing.core. |
| new105e | 248 av 248 | 24,50 s | 25,76 s | Alla fyra byten fick HTTP 200. |
| new105f | 247 av 248 | 32,79 s | 33,68 s | En kundfakturaläsning gav 503 vid användaruppslaget. Alla fyra byten fick HTTP 200. |

Kundbytet på datorn i new105d saknar bekräftat svar och returen påbörjades aldrig. De 90 sekunderna är testets tidsgräns för navigering. De visar inte hur länge själva anropet pågick. De två följande serierna kördes med utökad mätning i `1c028969` mot samma bygge. Tio av elva påbörjade byten verifierades över de tre serierna. Inget första byte klarade tre sekunder. Alla 250 konsulter stod på ursprungsbolaget efter provet.

F17 och F70 är fortsatt öppna. Följ upp utebliven navigering, de två olika tjänsteavbrotten och kötid under last på separata maskiner. Inga nya temporära byte registrerades i de sex lastserierna. Det räcker inte för att förklara historiska skrivningar i R5.

## Samlad verifiering

Slutbygget 11b8a488 skapade 364 av 364 sidor och rutter. 8 434 av 8 434 enhetsprov i 668 filer passerade. Typkontroll, ESLint och projektkontroller passerade. Inga SQL-ändringar. Senaste fullständiga PostgreSQL-prov var 1 066 av 1 066 med 577 migreringar vid 75f06610. Sex prislänkar, fem skärmbredder, teamlänken och fyra avbrutna databasuppslag omprovades. Vid fyra kundbyten minskade antalet läsningar av kundöversikten från åtta till fyra. Under samtidig last gav 742 av 744 läsningar rätt innehåll på slutversionen. Två gav HTTP 503. Ett av elva påbörjade kundbyten nådde inte startsidan inom 90 sekunder. Se slutprov-omgang-105.md.
