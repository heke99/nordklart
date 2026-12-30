# Omgång 123 · Produktionsdatabas, eget kapital och företagsbyten

30 december 2026. [Ändringsförslag 30](https://github.com/heke99/nordklart/pull/30) och [öppna fynd](slutprov.md). Programversion `6a1dd735`. Ändringarna i `dfd69fd8` gäller testmiljön. Inga skarpa betalningar eller inlämningar har gjorts.

## R3 · Avstämd i Nordklarts produktionsdatabas

Användaren godkände produktionsmigreringarna och sammanslagning till main med automatisk driftsättning. Före körningen fanns 493 registrerade filer. Alla 108 referenstexter stämde. En rad för svensk e-fakturering hade version 3 och 3 147 uppskattade token där seedfilen anger version 4 och 3 149. [Fjorton förkontroller](underlag/fore-123.sql) gav noll avvikelser. Det fanns inga ansökningar om fakturafinansiering.

En isolerad PostgreSQL 17 med utgångslägets schema, 493 registreringar och samma avvikelse användes för en provkörning i en transaktion. Alla 108 texter var byteidentiska före och efter. Den testade SQL-filen kördes sedan i Supabase. Endast versionsnummer, uppskattning och uppdateringstid ändrades på registerraden. Källan `reconciled-20261230-metadata-only` på den tillagda liggarraden redovisar en ny avstämning. Vilka kommandon som kördes i september är fortfarande okänt. Ingen historisk körning har antagits eller bakdaterats.

Därefter kördes filerna 495–580 i [manifestordning](../../../MIGRATION_ORDER.md) i samma transaktion, med gemensamt migreringslås och tre sekunders väntetid för lås. Filernas yttre transaktionsgränser ersattes av samlingskörningens gräns. Kontrollsummorna gäller de oförändrade originalfilerna. Efteråt gav jämförelsen av samtliga 580 filnamn och SHA-256-värden mot Git noll avvikelser. [Registerjämförelsen](../../../tests/audit/agent-register-check.py) gav 108 av 108 identiska rader inklusive metadata. Inga ogiltiga index i public.

[Supabases körkvitto](underlag/liggare-123.sql) har version `20261230210334` och namn `nordklart_reconcile_registry_and_apply_495_to_580`. Den enda SQL-texten omfattar 425 930 byte. SHA-256 är `b166cace0df7dc13d8eae629ca929d6a9659d03a0326f96c80213332555d8932`, samma som i det lokala omprovet. Nordklarts egen liggare bevarar filnivån.

## Å3 och Å4 · Första årets egna kapital

Den tidigare vägen kunde uppmana ett nybildat bolag att importera föregående års årsredovisning. En [bekräftad första period](../../../lib/bokslut/arsredovisning/build-data.ts) kräver nu att regelval och bedömningsperiod stämmer samt att tidigare period saknas. Årets resultat visas även i PDF. [Förändringarna i eget kapital](../../../lib/bokslut/arsredovisning/equity-rollforward.ts) särredovisar dokumenterade tillskott och återbetalningar.

En oförklarad differens om 1 000 kr kunde tidigare godkännas. Nu stoppas slutlig PDF och iXBRL. Ett styrkt tillskott om 1 500 kr och en återbetalning om 500 kr passerade. Sex nya fall föll före rättning. Efteråt passerade 459 av 459 prov i 27 filer. Kontrollera aktiekapital och överkursfond mot företagets underlag. Separat registrering av tillskott i användargränssnittet återstår att bekräfta. K3 är ett utkast.

## F17 · Konton vid export och återimport

[Exporten](../../../lib/reports/sie-export.ts) deklarerar även konton från ingående balans, transaktioner och jämförelsetal som saknas i en fullständigt läst kontoplan. Konto 1930 utan tillgängligt namn blir exempelvis Konto 1930. Ogiltiga kontonummer och ofullständigt läst kontoplan stoppar exporten. [Vid återimport](../../../lib/import/account-sync.ts) får exakt detta reservnamn inte ersätta ett befintligt eget namn, även om avsändaren valde benämningen med avsikt. Sex av åtta nya prov föll före rättning. 232 prov i sju filer passerade med simulerade svar och Nordklarts egen tolk.

## F09 · Tid i Node

På version `2023782e` kördes [en process](underlag/last-1-123.tsv) och [tre processer](underlag/last-3-123.tsv) på samma maskin som lastgeneratorn. Alla 1 990 anrop gav rätt svar och innehåll. Hälsans P95 vid blandad last med 50 användare var 777, 1 661 och 945 ms med en process samt 986, 202 och 647 ms med tre. Endast en av sex serier klarade 500 ms. Andra testjobb förekom.

[Mätningen i Node](../../../tests/audit/health-stalls.cjs) loggar hur mycket en timer med intervallet 20 ms försenas när fördröjningen är minst 50 ms. Vid [en process](underlag/vantan-1-123.tsv) gick upp till 648 ms innan HEAD-anropet skickades och 685 ms till mottagna svarshuvuden för samma anrop. [Med tre processer](underlag/vantan-3-123.tsv) var motsvarande tider 529 och 598 ms. Tiden före sändning kan ensam överskrida gränsen. Timern bevisar inte vilken kod som orsakade fördröjningen. Produktionsinställningarna har inte ändrats med anledning av mätningen.

## Kontroller av migreringar och testmiljö

[Integritetskontrollen](../../../scripts/checks/migration-integrity.mjs) i `514d347f` läser i en skrivskyddad ögonblicksbild. Den kräver exakt version, namn, antal SQL-texter och SHA-256 för samlingskvittot, rätt lokal filkedja och överensstämmelse för samtliga registrerade filnamn och kontrollsummor. Ingen SQL i kvittot körs av kontrollen. 16 lokala prov mot PostgreSQL och [15 enhetsprov](../../../tests/unit/migration-receipt.test.ts) passerade. Testerna omfattar ändrat kvitto, okända poster, tom liggare och ändrade summor.

GitHub Actions saknade PDF-verktygen och använde Node 20 som saknar inbyggt WebSocket-stöd. Byggkontrollen använder nu Node 22 och Poppler. Regelgranskningen använder låsfilen för att undvika motstridiga beroenden. Tre demoprov misslyckades när databasmiljön saknade auth.jwt(). Den gemensamma [teststarten](../../../tests/pg/bootstrap.sql) tillhandahåller funktionen endast om den saknas, utan att ändra en installerad funktion. En ny lokal PostgreSQL 17 med samtliga 580 migreringar klarade 1 091 av 1 091 prov i 169 filer. GitHubs separata PostgreSQL-körning för `dfd69fd8` passerade också.

## F70 · Förhämtningar vid företagsbyten

[Två Chromium-profiler](underlag/forhamtning-123.tsv) öppnade kundlistan, valde ett bolag och bytte tillbaka via menyn. [Mätningen](../../../tests/audit/extended/agency-switch.mjs) räknar begäranden med next-router-prefetch under hela förloppet. Tidigare kom 16 sådana förfrågningar från startsidan på dator och 18 på mobil. Nu kom noll från startsidan. Totalen sjönk från 32 till 16 på dator och från 33 till 16 på mobil. Kundlistans länk till byråöversikten är oförändrad. Alla 250 syntetiska användare hade ursprungsbolaget valt efter provet.

Automatisk förhämtning är avstängd för snabbstart, nyckeltal och arbetslista. Länkmålen behålls. Fyra prov föll före rättning och 47 av 47 passerade efteråt. En länk som användaren faktiskt väljer kan nu börja hämta innehåll först vid klick.

[Vid blandad last](underlag/byten-123.tsv) nådde alla tolv byten rätt bolag. Medianen gick från 6 698,5 till 5 694 ms. Inget byte klarade tre sekunder. [Tider för delstegen](underlag/val-123.tsv) gäller båda omgångarna. [282 av 282 listläsningar](underlag/listor-123.tsv) passerade. [Sex exporter under blandad last](underlag/sie-123.tsv) gav en median om 13 757,5 ms, jämfört med 14 851 ms i omgång 122. Fyra upprepade enskilda exporter tog i median 8 433,5 ms, jämfört med 7 637 ms. Båda körningarna använde föregående års 100 000 syntetiska verifikationer. Tidsskillnaden kan inte tillskrivas en enskild ändring.

## PDF i GitHub Actions

I GitHubs prov av `dfd69fd8` återstod en avvikelse när Poppler utelämnade mellanrum i en radbruten etikett. [PDF-provet](../../../lib/bokslut/arsredovisning/__tests__/paired-pdf.test.ts) accepterar nu den observerade sammanskrivningen. Samtliga bokstäver, nothänvisningar, radföljden, båda årens belopp och kolumngränser kontrolleras. Två riktade prov passerade lokalt efter ändringen. Den ändrar inte innehållet i de genererade rapporterna.

## Samlad verifiering

Bygget av 6a1dd735 skapade 365 av 365 sidor och rutter. 8 945 av 8 945 enhetsprov i 681 filer godkändes. Typkontroll, ESLint på ändrade filer och projektkontroller passerade. 1 091 av 1 091 separata PostgreSQL-prov godkända. Lastproven kördes lokalt på en delad maskin. Produktionsdatabasen har 580 verifierade migreringsposter. Inga skarpa betalningar eller inlämningar.

## Oberoende mellan kärnan och tillägg

I [GitHub-körningen för ecab678b](https://github.com/heke99/nordklart/actions/runs/52841887190) passerade alla 8 961 enhetsprov inklusive PDF och migreringskvitto. Den efterföljande importkontrollen identifierade två beroenden från kärnan till Skatteverkets tillägg. Saldotypen finns nu i kärnans `types/skatteverket.ts` och återexporteras av tillägget. AGI-provet ligger i tilläggets testkatalog. Importkontrollen är oförändrad. Alla 119 riktade prov passerade efter flytten.
