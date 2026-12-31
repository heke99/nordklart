# Prisvalutor, flerårsöversikt, banksaldo och bolagsbyte

31 december 2026 · PR 31 · Å1, Å4, F70, F17 och F09

## Å1 – samma belopp i erbjudande och kassa

Prissättningen och avstämningen bygger på hundradelar. I ett [simulerat prov](../../../lib/billing/__tests__/price-confirmation.test.ts) kunde 799 JPY registreras som 79 900 JPY och passera jämförelsen med planen. Sex av nio nya prov föll före rättning. [Prisregistrering, jämförelse och kassa](../../../lib/billing/stripe.ts) stoppar nu valutor som använder noll eller tre decimaler i stället för att ändra beloppet. För ISK och UGX kräver [Stripes valutaformat](https://docs.stripe.com/currencies#zero-decimal) hela valutaenheter uttryckta i hundradelar. Prisprov täcker dessa undantag.

Engångsköp, månadspris och årspris i SEK ger fortfarande 125,03 kr inklusive moms för 100,02 kr plus 25 procent. Testet avser avrundningen. Det avgör inte vilken moms som ska gälla för en viss säljare, köpare eller tjänst. Inga skarpa prisposter kontrollerades eller ändrades. Å1 kräver fortfarande en separat installation med verifierad skatteklassificering, leverans och direkt återanrop från Stripe.

## Å4 – sammanhängande räkenskapsår

[BFNAR 2016:10 punkt 5.5](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf) kräver uppgifter för räkenskapsåret och de tre föregående åren. Se även [äldre K2](https://www.bfn.se/wp-content/uploads/vl16-10-k2ar-kons2024.pdf) och [regelval per period](plan-arsredovisning.md). En sorterad lista kunde tidigare hoppa över ett år eller innehålla överlappande perioder. Ett äldre år kunde då ta en saknad periods plats.

[Flerårsöversikten](../../../lib/bokslut/arsredovisning/build-data.ts) markerar den berörda raden som saknad. [Exportkontrollen](../../../lib/bokslut/arsredovisning/k2-integrity.ts) kräver att föregående period slutar dagen innan nästa börjar. [Fem prov](../../../lib/bokslut/arsredovisning/__tests__/four-year-overview.test.ts) i arbetet med översikt och [digital export](../../../lib/bokslut/arsredovisning/__tests__/overview-export.test.ts) föll före ändringen. Giltiga korta och förlängda år som möts vid skottdag går igenom. Bolagets verkliga historik, företagsspecifika noter och texter måste fortfarande stämmas av. Ingen myndighetsinlämning gjordes.

## Nytt fynd – banksaldo på startsidan

[Startsidan](../../../app/(dashboard)/app/__tests__/page.test.ts) visade tidigare 150 kr för 100 SEK och 50 EUR, 100 kr när ett andra saldo saknades och texten 10012x för ett ogiltigt belopp. [Beräkningen](../../../lib/dashboard/bank-balance.ts) kräver nu att samtliga valda konton har giltiga saldon i SEK för att visa ett totalbelopp i kronor. Ingen växelkurs antas. Inaktiverade konton räknas inte. Vid återanslutning avgör tidpunkten för saldot vilken uppgift som används för samma IBAN. 23.00 med tidszon +02 är tidigare än 22.00 UTC samma datum. I provet gav detta 0,30 kr i stället för 80,20 kr. Saldon utan känd uppdateringstid får en varning.

### Hämtning och import från banken

Vid [saldohämtning](../../../extensions/general/enable-banking/lib/__tests__/balance-sync.test.ts) kunde ett tomt svar tidigare skriva ett nytt nollsaldo eller ett saldo i fel valuta väljas. Nu lämnas tidigare saldo och tid orörda vid uteblivet eller ogiltigt belopp och när rätt valuta saknas. Ett uttryckligt nollbelopp uppdaterar som vanligt.

[Transaktionsprovet](../../../extensions/general/enable-banking/__tests__/transaction-amount.test.ts) visade att ett ogiltigt belopp som 23,45 i bankens punktseparerade format kunde läsas som 23. Ett sådant belopp på en bokförd rad stoppar nu hela det berörda kontots import före första transaktionsskrivningen. Råsvaret skickas till arkivering före tolkning. Preliminära rader utan bokföringsdatum utelämnas som tidigare. I omprovet gav bankens rättade svar två importerade belopp, −10 och −123,45, en gång vardera.

Vid manuell synk ger ogiltigt transaktionsbelopp HTTP 502 med antalet faktiskt importerade transaktioner. Om alla konton misslyckas markeras körningen som misslyckad och tidigare synktid behålls. Övriga delvisa fel med minst ett lyckat konto har kvar sitt tidigare HTTP-svar. Banksvaren, arkiveringen och importtjänsten simulerades. Ingen extern bank kontaktades. Historiska saldon eller transaktioner skrevs inte om.

## F70 – startsidans rapporter

I provet med skilda perioder för månad och år hämtades uppgifter om räkenskapsåret fem gånger och kontoplanen två gånger. [De två nyckeltalsrapporterna](../../../lib/reports/trial-balance.ts) delar nu en periodläsning och en kontoplan inom sidladdningen. Kontoplanen hämtas först när det finns rader. Nästa sidladdning läser på nytt. [Jämförelsen med ordinarie resultatrapport](../../../lib/reports/__tests__/dashboard-movements.test.ts) omfattar såväl ingående verifikation som avsaknad av den, och utesluter bokslutsverifikationer samt konto 8999. Ett annat bolag, en annan klient eller en annan period får inte återanvända uppgifterna.

## Belastningsprov med 50 inloggade användare

Samma [tre lokala serier som senast](slutprov-omgang-137.md). Bygget f80025e7 innehåller ändringarna av startsidan, årsredovisningen och priserna. Den efterföljande bankintegrationen i 26d762e0 provades separat. Tider i millisekunder. Riktning 1 är byte till kund, 2 återgång och 0 hälsosvar före byten.

| Mätning | Antal per omgång | 137 | 138 |
|---|---:|---:|---:|
| [Byte till synlig arbetsyta, median](underlag/byten-138.tsv) | 12 | 4 532,5 | 5 254,5 |
| Längsta byte | 12 | 5 943 | 9 271 |
| Före navigering, median | 12 | 1 595 | 1 877 |
| Navigering till svarshuvuden, median | 12 | 2 067,5 | 2 738,5 |
| [Separata sparningar, median](underlag/byraval-138.tsv) | 30 | 2 425 | 2 909,5 |
| [SIE-export, median](underlag/byrasie-138.tsv) | 6 | 7 183,5 | 7 951,5 |
| [Hälsa före byte, P95](underlag/byrahalsa-138.tsv) | 30 | 666 | 664 |
| Hälsa under byråarbete, P95 | 60 | 410 | 720 |

**F70.** Alla tolv byten och 30 separata sparningar stämde. Ingen navigering nådde tresekundersmålet. De sex [avbrottsproven](../../../tests/audit/extended/agency-switch-recovery.mjs) gick igenom vid 390 och 1 440 pixlar. Efter provet bekräftades ursprungliga val för ägaren och samtliga 250 konsulter. Antalet läsningar i nyckeltalsprovet avser två rapporter med innehåll. Mätningen i Chromium omfattar hela sidan och visar inte enskilda databasfrågor för destinationen.

**F17.** [252 registerläsningar](underlag/byralistor-138.tsv) stämde. Kundlistans P95 varierade mellan 3 260 och 8 182 ms. Sex SIE-filer med 122 verifikationer och 365 rader vardera stämde. Den långsammaste tog 12 354 ms.

**F09.** Alla 90 svar stämde. P95 överskred 500 ms både före och under byråarbete. Under byråarbete var P95 före Node 713 ms och i Node 39,46 ms. De två percentilerna kan inte adderas.

Ingen förbättring av den totala svarstiden är belagd. Även separata sparningar och SIE blev långsammare. Mätningen kan inte avgöra orsaken eftersom appen och lastgeneratorn delar dator. Separera dem i nästa driftslika test och mät även med samtidiga bokföringsändringar.

## F140 – datum för underskrift

I två körningar av det riktade urvalet överskred det första datumprovet fem sekunder. Även körningen utan pågående bygge påverkades. [Testfilen](../../../app/api/bookkeeping/fiscal-periods/%5Bid%5D/arsredovisning/signatures/%5BsignatureId%5D/__tests__/route.test.ts) laddar nu API-modulen före testfallen. Vid separat omprov tog importen 3,35 sekunder och de sju proven 38 ms tillsammans. Samma datum, skrivkontroller och tidsgräns gäller som förut. Själva signeringsrutten är oförändrad.

## Samlad verifiering

1253 riktade enhetstester och 243 PostgreSQL-tester i 43 sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 587 filer godkända. Lokalt Next-bygge och inloggade Chromium-prov godkända. Inga skarpa betalningar, inlämningar eller produktionsändringar.
