# Lokalt SQL-omprov för 6.05

[Grundprov och HTTP-mätningar](prestanda.md) · [Körbart SQL-prov](../../../tests/audit/synthetic-query-cost.mjs)

## Vad som mättes

En lokal PostgreSQL 17.12-anslutning skapade egna temporära tabeller med syntetiska rader i en transaktion. Varje frågepar läste samma data på samma maskin. Efter en uppvärmning växlade provet ordning mellan alternativen under 21 mätningar per alternativ. Tiderna är PostgreSQLs exekveringstid enligt `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)`. p95 är det näst högsta värdet av 21. Andra processer delade CPU med provet. Alla kontroller av antal, jämförda id och belopp gick igenom.

| Prov | Urval | p50 ms | p95 ms | Max temporära block skrivna |
|---|---|---:|---:|---:|
| F09 | Räkna 100 000 perioder | 12,556 | 19,722 | 0 |
| F09 | Läs högst ett period-id | 0,014 | 0,017 | 0 |
| F17 | Historik, sida 31 av 40 med offset | 26,203 | 115,741 | 0 |
| F17 | Samma 500 id efter föregående sidas sista tid och id | 0,424 | 2,432 | 0 |
| F17 och R5 | Sortera 300 000 rader efter verifikation | 116,326 | 230,057 | 959 |
| F17 och R5 | Summera 100 000 verifikationer till tre konton | 106,208 | 465,401 | 0 |
| F70 | 100 företag med beräkning av bankgirostatus | 0,879 | 3,108 | 0 |
| F70 | Samma 100 företag utan den oanvända beräkningen | 0,054 | 0,272 | 0 |

## Tolkning

- **F09** – En kontroll av databasens nåbarhet behöver inte räkna alla perioder. Ett separat enhetsprov kontrollerar att 250 samtidiga anrop till samma process delar en fråga och att ett nytt anrop efter fem sekunder gör en ny kontroll. HTTP-köer och samtidig rendering av publika sidor återstår.
- **F17** – Behandlingshistoriken strömmas i sidor om 500 rader med en inledande antalskontroll. Flera rader med samma tid sorteras även på id. Ett avbrott avslutar strömmen och en ny nedladdning startar från början. En lång export omfattar flera läsningar och ger därför ingen garanti om en gemensam databasögonblicksbild vid samtidiga sena transaktioner. Prova detta tillsammans med återupptagning och minnesmätning vid full exportstorlek.
- **F17 och R5** – SIE använder PostgreSQLs kontosummor för jämförelseåret. I provet minskade datamängden från 300 000 rader till tre saldon. p95 ökade samtidigt för summeringen. Det går därför inte att hävda att SQL-frågan alltid blev snabbare. Den förenklade frågan saknar den fulla rapportens kopplingar, behörighetskontroller, nät och serialisering.
- **F70** – Byråvyn läser enbart de kolumner sidan behöver och fortsätter förbi första sidan i stabil ordning. Provet isolerade kostnaden för en korrelerad underfråga utan sparad status. Den fulla byråvyn har fler villkor och kan också ha sparade statusvärden. Återupprepa blandningen av fem arbetsuppgifter med fristående lastgenerator, 1–250 olika inloggade användare och separata mätningar för kö, behörighetskontroll, databas och rendering.
- **R5** – Vid 4 MB `work_mem` och 8 192 byte per block skrev modellens sortering som mest 959 temporära block, cirka 7,5 MiB. Summeringen skrev inga. Det går inte att tillskriva denna fråga de tidigare observerade 2,12 TB i produktion. För det krävs differenser per tidsintervall och fråga under representativ last, med gemensamma mätgränser för databasstatistik och lästa respektive skrivna temporära block. Inga produktionsinställningar eller index ändrades.

## Kör om

Ange en lokal testsockets katalog i `PGHOST`, port i `PGPORT` och testdatabas i `PGDATABASE`. Kör `node tests/audit/synthetic-query-cost.mjs` från projektroten. Provet hämtar inga applikationsdata, använder en anslutning och avslutas med återställning av transaktionen.

## Uppföljning av p95 för jämförelseåret

[Körbart Linux-prov](../../../tests/audit/sie-query-cost.mjs) med samma lokala PostgreSQL och syntetiska 100 000 verifikationer som ovan. JIT var avstängt och PostgreSQL rapporterade att JIT saknades. Frågorna gick seriellt i samma anslutning med växlande ordning och en uppvärmning. Tabellen bygger på 31 nya prov per alternativ. Kolumnen väntan avser Linux schemaläggning för just den observation som gav p95 för SQL-tiden. Mätfönstret för processräknarna omfattar även planering och överföring till den lokala testklienten.

| Fråga | p50 ms | p95 ms | Väntan vid p95 ms | Max temporära block |
|---|---:|---:|---:|---:|
| Sortera 300 000 rader | 346,933 | 1 107,788 | 456,042 | 959 |
| Summera till tre konton | 163,211 | 624,404 | 443,376 | 0 |
| Samma summering och ett JSON-svar med resultatrörelser | 302,174 | 600,626 | 264,777 | 0 |
| Separat brett urval med 7 000 resultatkonton och ett JSON-svar | 413,031 | 837,244 | 578,309 | 0 |

CPU-begränsning registrerades i processgruppen under alla 124 frågor. Byggjobb och andra tester kördes samtidigt. Resultatet visar att schemaläggning påverkade omprovet. Det första provet saknade processräknare så vi kan inte i efterhand förklara dess enskilda p95-värde med säkerhet. Frågan med brett urval gav 105 032 byte i kompakt JSON och samtliga 31 körningar avslutades inom provets femsekundersgräns.

**Val för SIE.** En avgränsad databasfunktion summerar föregående års resultatrörelser en gång och returnerar ett enda JSON-värde. Då kräver en kontoplan med fler än 1 000 konton ingen ny beräkning för varje sida. Funktionen använder samma regler för bolag, period, bokförda och vända poster samt undantag för bokslut och deras vändningar som kontosummeringen. Exporten kontrollerar antal och talformat innan någon fil levereras. Ett uteblivet svar eller fel i en senare sida för verifikationer eller dimensioner ska stoppa exporten.

För omprov körs `node tests/audit/sie-query-cost.mjs` mot den lokala testsocketen. Verifiera separat den [verkliga databasfunktionen med behörighetskontroll](../../../tests/pg/sie-comparative-result.pg.test.ts) via `SIE_BENCHMARK=1 npm run test:pg -- --reporter=verbose --silent=false sie-comparative-result` i ett migrerat lokalt testlabb. Det senare provet bygger 7 000 resultatkonton i en verifikation för kontroll av datamängd och avgränsning. Antalet verifikationer och rollkontroller skiljer sig från modellprovet ovan.

Vid en separat tidtagning i PostgreSQL med rollen `authenticated` tog själva funktionen 2 492,226 ms. JSON-värdet som text var 119 034 byte och alla 7 000 belopp stämde. Prov med 100 000 verifikationer inklusive behörighetskontroller, nät och komplett export återstår innan svarstiden i drift kan bedömas.

## Två samtidiga exporter, F17

Två syntetiska användare hämtade samma 25 000 historikhändelser som JSON respektive CSV via rapportens GET-funktion. Testet simulerar inloggningssessionen. Bolagsval, lokal PostgREST, PostgreSQL, behörigheter och radurval körs på riktigt. Båda läsarna kontrollerade varje id och ordningen medan en nyare rad tillkom.

| Mätning | JSON, 137 325 024 byte | CSV, 129 700 069 byte | Testprocessens RSS före och efter |
| --- | ---: | ---: | ---: |
| Första omprovet | 12,557 s | 12,032 s | 314 413 056 → 333 279 232 byte |
| Under andra tester | 27,677 s | 21,261 s | 297 201 664 → 391 974 912 byte |

Minnesmåtten inkluderar Vitest, båda läsarna och rapportkoden. De mäter varken toppminne eller PostgREST och PostgreSQL. Två mätningar räcker inte för en slutsats om p95 i drift.

En sen insättning nedanför sidans sista nyckel kunde förskjuta en ursprunglig rad ur exporten när återstående antal var exakt en hel sida. Nu lämnas utrymme för en extra rad vid den sista läsningen så att avvikelsen bryter strömmen. Ett avbrutet försök kunde startas om med 1 001 av 1 001 id. Det ger ingen generell garanti för en fryst databasbild över flera anrop.

Kör `node_modules/.bin/vitest run --config tests/audit/export-concurrency.vitest.ts` i ett separat lokalt PostgreSQL-testkluster med `LOCAL_POSTGREST_BIN` och de lokala PG-variablerna i `tests/audit/export-concurrency.spec.ts`. Nästa steg är att mäta även webbläsare, Next-server och nätverk vid inloggad last med separat lastgenerator.

## R5, skrivskyddat omprov 29 december 2026

**Fyndet är delvis utrett.** Det går nu att skilja två katalogfrågor från övriga temporära skrivningar i den bevarade frågestatistiken. Den visar inte hela perioden i databasräknaren. Ingen minnesinställning eller indexering har ändrats på denna grund.

| UTC | Temporära byte i databasen | Antal temporära filer | Skrivna block i bevarad frågestatistik | Därav de två katalogfrågorna |
| --- | ---: | ---: | ---: | ---: |
| 21.47.25 | 2 137 794 405 057 | 531 781 | 506 083 | 463 631 |
| 21.51.51 | 2 137 827 877 160 | 531 791 | 506 701 | 463 631 |
| 21.52.03 | 2 137 832 938 798 | 531 792 | 507 319 | 463 631 |
| 21.52.40 | 2 137 834 835 908 | 531 793 | 507 551 | 463 631 |

- Databasräknaren startade den 22 maj och frågeräknaren den 16 juni. Fem utrensningar i frågestatistiken registrerades. De bevarade 506 083 blocken à 8 192 byte vid första provet är bara cirka 4,15 GB. De kan inte förklara historiska 2,12 TB. Block och filstorlek mäter dessutom olika saker.
- Bland bevarade frågor identifierades två med referenser till PostgreSQL:s funktionskatalog, namnrymder, typer, språk och JSON-aggregering. De hade 234 respektive 81 anrop och skrev 319 613 respektive 144 018 block. Frågorna ändrade inte sina räknare under intervallet. Inget underlag knyter dem till en viss användare, applikation eller kundåtgärd.
- Under första intervallet ökade filvolymen med 33 472 103 byte, medan synliga frågor ökade med bara 618 block. Mätning av statistik kan i sig skapa temporära filer. De två sista avläsningarna utelämnade frågetexter. Även det intervallet var för kort för att bedöma representativ last.
- Upprepa `tests/audit/temp-write-counts.sql` vid dokumenterad jämförbar aktivitet. Kontrollera återställningstider, bortfall och aktuella fråge-ID:n innan deltan jämförs. Skilj på övervakning och affärsflöden. Det finns inget stöd för att belasta driftmiljön med syntetisk trafik eller att tillskriva SIE-exporten totalsumman.
