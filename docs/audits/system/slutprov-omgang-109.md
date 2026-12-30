# Omgång 109 · Databasarbete, kundbyten och två års belopp

30 december 2026. Vi använde applikationsbygget `e38d5894`, mätkoden i `710b1e94` och dokumentprovet i `505f64a8`. Inga ändringar i applikationskod, migreringar eller drift. Supabase lästes i skrivskyddade transaktioner. Lastproven gjordes på den lokala syntetiska databasen. Inga betalningar, underskrifter eller inlämningar genomfördes.

## R5 · Lokalt verifierad utredning i arbete 6.05

[Ursprungsfyndet](produktion.md#L33) krävde mätning per tidsintervall och fråga innan index eller minne ändras. Den tidigare mätningen följde bara frågor som redan skrivit temporära block. Den kunde inte visa om exempelvis fakturafrågorna hade körts under intervallet.

Vi tog nu två avläsningar per lokal serie och jämförde fråge-ID, databas, roll, anropsnivå, statistikens starttid och utträngningar. Jämförelsen avbryts om räknare har återställts, frågor försvunnit eller värden minskat. Vi summerade roller först efter jämförelsen. I [differenserna per fråge-ID](underlag/fragor-109.tsv) ingår även aktiva frågor utan tillfälliga skrivningar. Inaktiva rader utan anrop eller temporära block har utelämnats. Inga frågetexter eller kunduppgifter ingår.

| Lokal serie | Anrop på översta nivån | Kundfakturor, ms | Leverantörsfakturor, ms | Verifikationer, ms | Mätfråga, ms | Nya temporära byte |
|---|---:|---:|---:|---:|---:|---:|
| a | 12 459 | 416,94 | 401,07 | 526,32 | 39,50 | 0 |
| b | 12 353 | 307,89 | 314,41 | 420,05 | 19,19 | 0 |
| c | 12 326 | 461,01 | 418,96 | 552,82 | 48,99 | 0 |

Tiderna är medeltal för den mest anropade frågan i respektive grupp, 51, 51 och 50 anrop i varje serie. Kategorierna bygger på namn i SQL och ska tolkas som en indikation. I tidsfönstren ingår även inloggning, kontrolläsningar och utloggning. Databasens anropsantal skiljer sig därför från antalet samtidiga läsare. Det tillkom inga temporära läs- eller skrivblock i någon av de 252 redovisade frågeposterna. Ett separat [sorteringsprov](prestanda-omprov.md) och tidigare mätningar visar att temporära skrivningar kan uppstå i andra arbetsmoment.

**Slutsats för 6.05** De tre lokala serierna med samma data visar ingen grund för minnes- eller indexändring på grund av temporära skrivningar. Frågetider och störningar behöver utredas vidare under F17 och F70. Efter separat genomgång av mätfönstren och planens godkännandekrav har R5 flyttats till lokalt verifierad utredning. Ingen del av den historiska volymen har avskrivits.

### Avgränsning mot drift

[Supabase, fyra avläsningar](underlag/supabase-statistik-109.jsonl) omfattar två läsningar med frågegrupper och två med endast databasräknare. Den första gruppmätningen började 14.55.39 UTC. Databasstatistiken började 22 maj och frågestatistiken 16 juni. Utträngningar låg kvar på fem i båda gruppavläsningarna.

- Under de första 21,6 sekunderna ökade räknaren med 14 638 220 byte i fyra filer. Själva mätfrågan redovisade 623 skrivna block om 8 192 byte och 173,34 ms. De två identifierade katalogfrågorna stod kvar på 315 anrop och 463 631 block. Kundfakturor, leverantörsfakturor och verifikationer hade oförändrade räknare. Det går därför inte att beräkna deras aktuella svarstid i drift ur detta intervall.
- Nästa 17,3 sekunder tillkom 5 099 100 byte i en fil. Det motsvarar 623 block efter avrundning uppåt. Därefter tillkom noll filer och byte under 20,1 sekunder. En mätfrågas egen kostnad syns först efter utförd fråga. Sammanträffandet bevisar inte vilken fråga som skrev den enskilda filen.

De historiska 2,12 TB som rapporterades i ursprungsfyndet har fortfarande ingen tillförlitlig fördelning per fråga. Före en eventuell ändring i drift behövs samtidiga intervall med faktisk verksamhetslast och separata kontrollintervall för övervakningen. Inga räknare återställdes.

## F17 och F70 · Tid vid samma kundbyte

Tre lokala serier med 100 företag, 250 konsulter och 100 121 verifikationer. Samma testdata som i [omgång 107](slutprov-omgang-107.md). Varje serie bestod av 248 läsningar och två webbläsare som bytte kund och sedan gick tillbaka. Lastgenerator, databastjänster, webbläsare och applikation delade maskin.

| Serie | Godkända läsningar | Kundlista p50 | Kundlista p95 | Första byte dator | Första byte mobil |
|---|---:|---:|---:|---:|---:|
| a | 248 av 248 | 16,39 s | 16,56 s | 16,75 s | 16,98 s |
| b | 248 av 248 | 13,83 s | 14,03 s | 14,19 s | 14,55 s |
| c | 248 av 248 | 17,45 s | 17,68 s | 17,91 s | 18,78 s |

Alla tolv byten gav HTTP 200, ett sparat val, en navigering och rätt bolag. Efter sista serien hade alla 250 användare ursprungsbolaget aktivt. Fem av sex återbyten klarade tre sekunder. Inget första byte klarade målet. Medianen för första bytet blev 16,87 sekunder jämfört med 18,15 i omgång 107. Skillnaden mellan serierna räcker inte för att påstå en varaktig förbättring.

[Tider per klick i millisekunder](underlag/tider-109.tsv) delar upp väntan med tidsstämplar för Chromium och samma maskins Node-process. Vid första bytet tog det i median 1,05 sekunder från webbläsarens begäran till första händelsen i Node. Från mottaget bolagsval till att Node började skicka svaret tog det 9,44 sekunder. För startsidan var motsvarande tid inne i Node 4,18 sekunder. Den sista kolumnen före totalen omfattar resten av svaret, rendering och kontroll av synligt bolag. Medianer för enskilda steg går inte att summera till hela bytets median.

Själva [anropshanteraren](underlag/hanterare-109.tsv) registrerade 3,86–5,48 sekunder. Det finns därmed betydande väntan i servern utanför hanteraren. De båda anropen inom en serie är i loggordning och har inte tilldelats en viss skärmbredd. Mätningarna pekar ut tiden mellan mottagning och svarshuvud för bolagsvalet som nästa område att mäta. Separera därnäst tid i kö, mellanprogram och själva sidan. Upprepa med separat lastgenerator. Se [alla vyer med p50 och p95](underlag/byralast-109.tsv) och [samtliga byten inklusive utan övriga läsare](underlag/kundbyten-109.tsv).

## Å1 och KÖP-6 · Prisbindning och testköp

[De sju granskade planerna i Supabase](underlag/priser-109.tsv) hade en aktiv version vardera. Belopp, SEK, intervall och angivna provdagar stämde med [testunderlaget](underlag/stripe-test-75.tsv). Ingen av de sju aktiva versionerna hade en Stripe-prisreferens. Den lokala provpubliceringen i `tests/audit/catalog-drafts.sql` avslutades med ROLLBACK. Det är därför fortfarande korrekt att stoppa köp där bindningen saknas. Inga prisreferenser från testkontot kopierades till drift.

Å1 kvarstår som blockerad. KÖP-6 är delvis verifierad. Omvänd ordning på två betalningsbesked och en återbetalning behöver stämmas av mot leverantörens faktiska testkassor, order, saldo och periodåtkomst. En lokal reservation bevisar inte hur många betalningar som registrerades utanför systemet.

## Å3 och Å4 · Två år genom båda köpformerna

I `lib/bokslut/arsredovisning/__tests__/paired-pdf.test.ts` bearbetades två syntetiska SIE4-filer för 2024 och 2025 med ordinarie parser, validering och förberedelse inför import. Abonnemangsvägen fick motsvarande ingående balanser och rörelser. Vi kontrollerade utgående balanser och resultat mot underlaget. Saldobalansen, K2-modellen och de båda dokumentexporterna kördes med simulerade databasresultat, dokumentunderlag och köprättigheter.

- 122 rader med två kolumner gav 244 belopp i PDF och 244 digitala fakta per köpform. Provet kontrollerade radordning, belopp, tecken och årsanknytning. Texten lästes tillbaka från den faktiska PDF-filen med `pdftotext -raw`. Avstavning och blanksteg normaliserades.
- Den fullständiga normaliserade PDF-texten var lika för köpformerna. Verksamhetsbeskrivning, kommentar till ändrad omsättning och bolagsspecifik not till konto 1900 förekom en gång vardera i båda formaten. Ett separat gränsprov gav inget kommentarskrav för 100 till 130 men krav för 100 till 131 och 100 till 150 i den provade uppställningen.
- Å4 är fortsatt delvis verifierad. Provet avser utkast. Företagets verkliga beslut, rätt taxonomi och extern validering behöver kontrolleras. Å3 har fortfarande en frivillig preliminär prövning inför abonnemangsval. Den ersätter inte ett dokumenterat regelbeslut per bolag och år. K3 är ett utkast.

## Reproduktion och övriga avgränsningar

Kör `tests/audit/statement-window.sql` med psql i den isolerade testdatabasen före och efter `node tests/audit/extended/agency-bursts.mjs --switch`. Vänta minst två sekunder efter lastprovet. Använd `python3 tests/audit/statement-window.py before.json after.json` för differenser och `python3 tests/audit/statement-window-test.py` för att kontrollera räknarbyten och summering. Starta den lokala Next-processen med `-r ./tests/audit/local-http-timing.cjs` på 127.0.0.1 port 3420 och ange `AUDIT_SWITCH_TIMING=1` i webbläsarprovet. Isolerad testmiljö med lokala portar och installerad Playwright krävs. De skrivskyddade sammanställningarna finns i `tests/audit/statistics-summary.sql`, `tests/audit/temp-database-only.sql` och `tests/audit/catalog-summary.sql`.

Å2 och R3 saknar fortfarande samtida driftsättnings- och körningsunderlag enligt [historikgranskningen](historik-101.md). F09 har ingen ny fristående lastgenerator. Respektive hinder och nästa kontroll står i [listan över slutprov](slutprov.md).

## Samlad verifiering

Applikationskod och migreringar är oförändrade sedan e38d5894. I omgång 109 passerade 19 riktade dokumentprov och 141 regel- och rapportprov med delvis överlappande urval, två prov av statistikjämförelsen, typkontroll, ESLint och projektkontroller. 744 av 744 läsningar och tolv av tolv kundbyten lyckades. Medianen för de sex första bytena var 16,87 sekunder. Inget klarade tre sekunder. Föregående fullständiga enhetssvit gav 8 592 av 8 592 och bygget 364 av 364 i omgång 108.
