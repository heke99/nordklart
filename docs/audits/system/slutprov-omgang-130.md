# SIE, företagsbyten och svarstider

Den 31 december 2026 provades kod `914bcea5` med syntetiska bolag i en lokal testmiljö. Å1 är fortsatt blockerad. F09, F17 och F70 är delvis verifierade. Inga ändringar i produktion.

## F17 · SIE för ett stort aktuellt räkenskapsår

Den tidigare läsningen hämtade verifikationer med alla kolumner och tillhörande rader i sidor med växande startposition. Nu hämtar `lib/reports/sie-export.ts` först id, serie och nummer i stabil ordning. För positiva nummer avgränsas detaljerna till en serie och ett nummerintervall åt gången. Övriga grupper hämtas med upp till 100 id. Antal och ordnade nycklar måste stämma, annars avbryts exporten. Prov omfattar även nummerluckor, ersatta id, kostnadsställe, projekt och en verifikation med 352 rader.

I `tests/audit/extended/sie-current.mjs` används inloggning, Supabase-klient, lokal PostgREST och PostgreSQL. Perioden 2025 är exportår. Kontrollerna kräver 100 000 verifikationer, 300 000 transaktioner, UB 1930 på 12 500 000 kr, UB 2611 på −2 500 000 kr och RES 3001 på −10 000 000 kr. Tiden gäller generering inklusive PC8-kodning efter inloggning. Datamängden avser enbart svarskroppar för journal_entries. Nedladdning genom webbservern ingår inte.

Första provet antog felaktigt 100 detaljfrågor. Serie B har 60 verifikationer och serie C har 99 940. Efter korrigering kräver provet 100 nyckelfrågor och 101 detaljfrågor. Ett separat prov med den nya koden tog 78,497 sekunder. Enhetstestet med simulerade svar har en annan fördelning och jämför alla rader mot sin egen referens.

| Version | Svarskroppar i byte | Tid | PC8-fil i byte |
| --- | ---: | ---: | ---: |
| Före | 217 323 505 | 1 726,225 s | 14 589 062 |
| Efter | 77 777 008 | 58,711 s | 14 589 062 |

De två filerna var identiska byte för byte. Den första jämförelsen avbröts eftersom PC8-kodaren lämnar en Uint8Array utan metoden equals. I `f76aef5c` jämför provet via Buffer. Omprovet använde samma sparade referensfil. Svarens volym minskade med 64,2 procent. Belastningen varierade under körningarna och särskilt referenskörningen överlappade andra prov. Tiderna visar vad som uppmättes lokalt. De ger ingen garanterad tidsvinst vid samtidig användning.

## F70 · Två samtidiga byråanvändare

Layout och startsida delar profilfrågan för samma klient och bolag under en serverrendering. I renderingsprovet minskade två profiluppslag till ett. För äldre testbolag minskade sex läsningar och två försök att skapa profil till tre läsningar och ett försök.

I [tre serier med två användare](underlag/byten-130.tsv) genomfördes tolv byten per version, inklusive återgång. Chromium kördes med 390 respektive 1 440 pixlars bredd. Varje byte gav en navigering och ett lyckat sparande. Både synligt och lagrat bolag kontrollerades. Servertiderna i tabellen mäts från mottaget anrop till svarshuvuden.

| Version | Median | Längsta byte | Inom tre sekunder |
| --- | ---: | ---: | ---: |
| Före | 1 703,5 ms | 3 636 ms | 11 av 12 |
| Efter | 1 485 ms | 2 357 ms | 12 av 12 |

Urvalet är litet och belastningen på samma dator varierade. Det går därför inte att tillskriva tidsskillnaden enbart profiländringen. Blandat byråarbete med samtidiga skrivningar återstår i driftslik testmiljö.

## Å1 och F09 · Priser och driftkontroll

Om en datakälla ignorerar avbrott släpper hälsokontrollen väntande anrop efter två sekunder och prisläsningen efter tre sekunder. Vid tidsgränsen markeras priserna som otillgängliga. Sena prisbesked får inte ersätta en nyare läsning. Endast två talformat återanvänds för 350 prisvisningar. Priserna lagras inte i formateringen.

I `tests/audit/health-transport.mjs` gav 50 samtidiga anrop till den lokala servern 503 när ett syntetiskt databasanrop hängde. P95 var 2 151 ms. Efter 5,1 sekunder fick alla 50 svar med 200 och P95 var 85 ms. En enda databasfråga startade i vardera gruppen och ett direkt extra anrop fick samma status utan ytterligare fråga.

## F09 · Lokal last

Nio serier via `tests/audit/run-health-series.sh` gav 995 korrekta svar per version. k6 rapporterade missat tidsmål i båda körningarna. Vid 50 samtidiga användare krävdes P95 under 500 ms för /api/health. Den nya versionen klarade tre isolerade serier med 412, 165 och 211 ms. När startsidan, inloggningen och prissidan ingick missades målet i alla tre serierna.

| Blandad last, 50 användare | Serie 4 | Serie 5 | Serie 7 |
| --- | ---: | ---: | ---: |
| [Före](underlag/last-fore-130.tsv) | 1 447 ms | 733 ms | 1 198 ms |
| [Efter](underlag/last-efter-130.tsv) | 2 509 ms | 890 ms | 642 ms |

I serie 4 efter ändringen var P95 för väntan före Node 2 690 ms. De två databasproven tog 6 och 4 ms. Kolumnernas percentiler gäller olika mätpunkter och kan inte adderas. Lastgenerator, server och databas delade dator och övrigt arbete varierade mellan versionerna. Nästa prov behöver en separat lastgenerator, samma kontrollerade serverresurser och mätning av väntan före och i Node.

## Samlad verifiering

579 tester i 49 filer passerade. Separat volymkörning med SIE_VOLUME_ROWS=100000 gav 25 godkända tester. Den inloggade exporten av 100 000 verifikationer och 300 000 rader gav en byteidentisk PC8-fil på 14 589 062 byte. Tolv av tolv företagsbyten efter ändringen tog högst tre sekunder. Typkontroll, ESLint på ändrade filer, projektkontroller och bygge av 365 sidor passerade. Lastproven gäller den lokala miljön.
