# Årshistorik, NE, myndighetsbesked, dubbelköp och last

30 december 2026. [Aktuell lista](slutprov.md) och [bevis per ID](plan-status.md). Prov med lokala tjänster och syntetiska uppgifter. Inga skarpa betalningar, myndighetsinlämningar eller produktionsändringar.

## Å3 · Bolagets första och andra år

Det gick att välja andra året fast det fanns två tidigare räkenskapsår. En importerad period behöver inte ha någon länk till föregående år. Nio negativa fall påvisade problemet. I `0424351` räknar `frameworkHistoryProblem` alla företagets perioder som slutat före det aktuella årets början. Ett tidigare år motsäger första året och två motsäger andra året. Köp och rapporttext stoppas med 422 vid motsägelse. Vid databasfel eller okänt antal blir det 503. Även slutkontrollen i `k2-integrity.ts` prövar andra året.

69 riktade prov passerade i checkout och `framework-delivery.test.ts` efter sista ändringen. Få importerade år bevisar inte hur gammalt ett bolag är. Å3 kvarstår för bedömning av K2, övergångsregler och revisionsplikt före båda köpsätten. K3 är fortfarande ett utkast. Se [årsredovisningsplanen](plan-arsredovisning.md).

## B7 · Samma NE-rutor i agentverktyget och webben

49 prov passerade. I `lib/bokslut/__tests__/ef-declaration-preview.test.ts` jämförs både MCP och webb med i förväg beräknade belopp. Utgångspunkt är R11. Se [regelunderlaget](plan-bokslut.md), IL 30 kap. 6–7 §§, 33 kap. 3–5 §§, 34 kap. 4 § och SKV 306 utgåva 18, NE sida 2. Beloppen är kronor i separata exempel.

| Förutsättning | Förväntat och uppmätt |
|---|---|
| 100 000 i resultat, önskad fond 50 000 och 25 procent schablon | R34 blir 30 000 före R43 på 17 500. R47 blir 52 500. Utan val sätts ingen fond av. |
| 10 000 i resultat och tillräckliga kapitalunderlag | R30 på 10 000 lämnar 0 i R36. Utan positiv fördelning kan R36 bli 10 000. Saknat utgående underlag ger ingen ökning. |
| 100 000 i resultat och en miljon i fördelningsunderlag | R30 blir 79 600 för 2025 och 85 500 för 2026. Återstår för R36 högst 20 400 respektive 14 500 i dessa fall. |
| 10 000 i resultat, negativt kapitalunderlag på en miljon 2025 och återförd expansionsfond | R31 blir 29 600, R37 blir 5 000 och R47 blir 33 450. |
| Äldre periodiseringsfond på 5 000 återförs | 5 000 i R32 och 11 250 i R47. |

Sju SRU-koder stämde mot projektets tabell. `tests/audit/ef-form.mjs` kontrollerade även den nedladdade arbetskopian i Chromium vid 390 och 1 280 px. Det ursprungliga räknefelet är lokalt verifierat. Slutexport ger fortsatt 409. Före skarp användning krävs oberoende kontroll av individuella avdrag, historik och filformat.

## D2 · Uppladdning, inlämning och registrering

`tests/audit/annual-status-regression.sh` gav sju godkända steg med riktiga databastriggers på avgränsade PostgreSQL 17-tabeller, simulerade besked, API och Chromium. Uppladdning behöll signerad version och projekt. Inkommen, föreläggande och komplettering gav inlämnad status. Sent eller upprepat besked gav ingen extra registrering. Avslut utan registrering lämnade registreringstiden tom och versionen inlämnad. Motstridiga direkta uppdateringar stoppades. Bara positivt besked gav registrerad version och exakt en registreringshändelse med beskedets tid 1 juni 2026 kl. 10.00 svensk sommartid.

`tests/pg/annual-submission-reservation.pg.test.ts` passerade separat med 570 migrationer. Nytt försök efter negativt besked behöll det tidigare ärendet och dokumentkopplingen. Den ursprungliga felaktiga statusövergången är lokalt omprovad. Oberoende v2-kvittenser och historisk avstämning återstår enligt [kvittensunderlaget](ars-kvittenser.md).

## KÖP-6 · Två betalningar för samma period

29 av 29 lokala PostgreSQL-prov passerade i `tests/pg/stripe-lifecycle-matrix.pg.test.ts`. Två nya fall varierar ordningen mellan ursprunglig och ersättande session, återbetalning och sena upprepningar. Båda betalningarna var 123 750 öre. Den ena gav netto 123 750, den andra 0 efter återbetalning. Samma köp och en enda periodbehörighet kvarstod. Upprepade besked ökade inte antalet faktureringshändelser.

En extra betalning kan sakna egen köporder. Saldot på sessionen kan då vara bevarat trots svaret `purchase_not_found`. En enskild återbetalning kan behöva invänta det samlade beloppet. Stäm av manuellt. Ingen automatisk återbetalning har införts. Två riktiga testbetalningar i Stripe återstår och Å1 kräver fortfarande avstämning av moms och avtal.

## F09 · Hälsokontroll och samtidiga sidvisningar

I [förmätningen](underlag/last-lokal-97.tsv) kördes bygget av `7f43570` med en lokal databas och PostgREST. k6 kördes på CPU 0, Next på 1–3 och lokal gateway samt PostgREST på 4. Samma maskin och sammanlagd CPU-kvot. Uppvärmda sidor, sex sekunder mellan serierna. Blandad last hämtar startsida, priser, inloggning och hälsokontroll. Varje serie jämför samtliga HTTP-svar i k6 med serverloggen. Kolumnerna med p95 är separata fördelningar och får inte summeras.

I ett första prov med andra testjobb igång gav en blandad körning 25 fel av 200 svar. Utan samtidiga testjobb klarade hälsokontrollen ensam 150 av 150 vid 50 användare. Alla tre blandade serierna gav däremot 25 fel av 200 vardera. Hälsans p95 var 2 373–2 920 ms. Samtliga sex mätta PostgREST-anrop gav 200 på 8–21 ms. Next loggade avbruten kontroll vid tvåsekundersgränsen. Detta motiverar fokus på serverns arbete vid sidvisningar. Det bevisar inte att databasen alltid är snabb.

I `2a72de5` flyttades de två publika ordlistorna till klientens cachebara JavaScript. Svensk ordlista gav tidigare ungefär 208 kB okomprimerad data i en separat mätning med Reacts serverkomponenter. Båda språken ingår nu vid första hämtning av klientkoden. Språk, tidszon och tid bestäms fortfarande per begäran. Gränserna för svarstid och fel är oförändrade.

### Omprov och avgränsning

I [eftermätningen](underlag/last-lokal-97-efter.tsv) passerade alla 875 kontroller av svar och innehåll. Lastprovet som helhet underkändes på svarstid. I tabellen anges hälsokontrollens p95 i millisekunder för respektive serie samt fel bland samtliga svar i profilen.

| Profil | Före | Efter | Fel före | Fel efter |
|---|---|---|---|---|
| En användare, enbart hälsa | 26 | 172 | 0/25 | 0/25 |
| En användare, blandad | 63 | 45 | 0/100 | 0/100 |
| 50 användare, enbart hälsa | 216, 109, 310 | 512, 248, 196 | 0/150 | 0/150 |
| 50 användare, blandad | 2 373, 2 920, 2 538 | 990, 707, 1 183 | 75/600 | 0/600 |

I den blandade 50-profilen gick prissidans p95 från 4,07–6,74 sekunder till 2,27–2,85 sekunder. Tid före Node för hälsa var efteråt 383–712 ms vid p95. En isolerad serie överskred också 500 ms. Separata maskiner, jämförbar verksamhetsdata och fortsatt mätning av väntan före Node krävs. Detta är inte en kapacitetsgaranti. Ändra inte gränsen eller returnera friska svar när kontrollen misslyckas.

För omprov används `tests/audit/local-http-timing.cjs` i lokal serverprocess, `tests/audit/run-health-series.sh` med k6 1.3.0 och `tests/audit/health-series.py`. Förbered lokala tjänster och separata öppna loggar enligt skriptens anvisningar. `tests/audit/locale-load.mjs` gav svenska, engelska och svensk reservtext i Chromium. Svensk HTML för inloggning var 20 704 byte och engelsk 20 696. Mätningen av HTML inkluderar inte externa JavaScript-filer.

## Samlad verifiering

På 2a72de5 passerade 8 151 av 8 151 enhetsprov i 657 filer. Bygget genererade 363 av 363 sidor. Publika priser gick inte att hämta i den syntetiska byggmiljön. På 1c5f654 efter en ändrad typ för barnkomponenten och motsvarande testanrop passerade tre riktade språkprov, typkontroll, ESLint och projektets skyddskontroller. På lokal PostgreSQL med 570 migrationer passerade 29 betalningsprov och ett separat återförsök efter negativt årsbesked. Sju statussteg passerade även i Chromium. F09 gav 0 fel av 600 svar efter ändring mot 75 före i blandad 50-profil. Hälsans p95 på 707–1 183 ms överskred målet 500 ms. Överlappande prov summeras inte.
