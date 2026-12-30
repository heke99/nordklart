# D2 och F140 – inlämning, intyg och tidpunkter

## Vad tiderna betyder

- `uploaded_at` är tiden då tjänsten behandlade uppladdningssvaret. Handlingen ligger då för signering i eget utrymme.
- `annual_report_versions.filed_at` sätts av databasen när den lokalt behandlar ett besked som för versionen från `signed` till `filed`. Ett fördröjt besked kan göra att detta klockslag är senare än myndighetens registreringstid. Fältet kommer med i versions-API. Det styr inte någon bedömning av rättidig inlämning. För sådan bedömning krävs myndighetens mottagningsbevis.
- `registered_at` på nya övergångar hämtas från tidpunkten `tid` i ett positivt registreringsbesked. Exempelvis blir 1 juni 2026 kl. 10.00 +02.00 kl. 08.00 UTC samma dag även när meddelandet hämtas senare. Ogiltig, framtida eller tidszonslös tid godtas inte. Sekvensnummer styr ordningen. Test och acceptans påverkar inte projektets lagstadgade status.
- Årsredovisningens datum, enskilda underskriftsdagar i svensk tid, stämmodag och intygsdatum kontrolleras separat. Datumfältet för senare elektronisk underskrift i iXBRL är en platshållare för genereringsdagen. Det bevisar ingen elektronisk signatur.

## Villkor för förmedling

`extensions/general/bolagsverket/lib/submission-service.ts` jämför namn och roll med fastställelseintyget. Formuläret får inte ersätta saknade uppgifter. Matchning av text bevisar inte den elektroniska identiteten.

I produktionsgrenen måste den aktuella arkiverade iXBRL-versionen vara signerad. Arkivets kontrollsumma ska stämma med både dokument och version. Återgenererade bytes måste stämma exakt med arkivet. Vid en senare kontroll används den arkiverade genereringsdagen för datumplatshållaren. Ingen extra metadata får ändra filen. Före överföring kontrolleras att projektet fortfarande är låst och signerat, har samma version och tillåter inlämning. Tjänsten återanvänder arkivets dokument-id. Export och nedladdning berörs inte.

Innan filen skickas sparas arkivreferensen på den kontrollerade raden. Ett avbrott efter detta eller misslyckad lokal lagring av uppladdningskvittensen kräver manuell avstämning. Inget lyckat uppladdningsbesked skickas vidare. Nästa försök för samma bolag, period och miljö stoppas tills läget har retts ut. Hämta originalkvittensen och jämför handling, bolag och version före rättelse.

## Reservation före överföring

Migration 566, `20261229201900_annual_submission_reservation.sql`, måste installeras före tjänsteändringen. Den kontrollerar befintliga ärenden under skrivlås. Om två rader redan gör anspråk på samma bolag, räkenskapsperiod och miljö avbryts hela migrationen med `ANNUAL_REPORT_RESERVATION_CONFLICT`. Stäm av originalkvittenserna före nytt migrationsförsök. Inga rader väljs bort eller skrivs om av migrationen.

Det nya unika indexet gäller från att en kontrollerad rad får en arkivreferens. Det gäller även under uppladdning, efter mottagande, vid föreläggande och vid komplettering. En konkurrerande överföring stoppas före `lamnaIn` med HTTP 409. Ett avslutat ärende lämnar plats för ett nytt försök. Krav på ny version, projektstatus och kontroll av redan inskickad handling gäller fortfarande. Test, acceptans och produktion har var sin reservation.

## Omprov

Migrationen provades först med motstridiga syntetiska rader i ett isolerat PostgreSQL 17-kluster. Migreringen avbröts och raderna var oförändrade. Därefter verifierades låsväntan mellan två anslutningar och felkod 23505 för det andra försöket efter att det första sparats. En separat miljö för samma bolag och period gick vidare samtidigt. Alla fyra aktiva statusar behöll reservationen. Efter avslut var alla tre dokumentreferenserna kvar. Provet använde en avgränsad tabellmodell. Motsvarande samtidighetsprov mot hela schemat finns i `tests/pg/annual-submission-reservation.pg.test.ts`. Det riktade omprovet av Bolagsverkets tre testfiler gav 53 godkända prov, inklusive att en förlorad reservation inte utlöser filöverföring.

`tests/audit/annual-status-regression.sh` gav sju godkända lokala scenarier med isolerad PostgreSQL, simulerade besked, status-API och Chromium. Det sista riktade omprovet gav 76 godkända prov i fem filer. De nya fallen finns i `extensions/general/bolagsverket/__tests__/submission-service.test.ts`, `lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts` och `annual-deadlines.test.ts`. Ingen handling lämnades in. Oberoende v2-testkvitto, kontroll av verkligt undertecknat original och avstämning av historiska ärenden återstår före skarp förmedling.
