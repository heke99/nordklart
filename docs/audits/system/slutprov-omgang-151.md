# SIE i webbläsaren och sena fakturabesked

31 december 2026 · PR 31 · 913657fe, e1310341 och 086030c9

## Å1 · faktura som saknar abonnemangs-id

En faktura som kom före sin abonnemangsreferens kunde fastna i upprepade webhookförsök. Vid en ny avisering uppdaterades fakturafälten men inte den saknade kopplingen. Fyra nya prov återskapade felet eller påvisade att motstridiga besked accepterades.

Migrering 595 kontrollerar företag, kund och befintliga betalningsreferenser innan kopplingen kompletteras. Ett sent utkast ska inte skriva över status, belopp eller PDF för en betald faktura. Motstridiga kopplingar och kända engångsfakturor stoppas. De fyra proven gick igenom efter lokal migrering. I en separat körning passerade samtliga fem nya prov inklusive saknad eller motstridig kund när abonnemangets ägare redan är känd.

Ingen retroaktiv ändring av lagrade fakturor görs. En äldre faktura behöver ett nytt verifierat besked. Vid eventuell senare driftsättning kan det partiella indexet i 595 blockera skrivningar i billing_checkout_sessions medan indexet byggs. Bedöm tabellstorlek och låstid före utrullning.

[Stripe-guiden](../../stripe-billing-setup.md) omfattar nu även fördröjda betalningar, återbetalningar och tvister. Vid läsning pekade de två Trafexa-anslutningarna på samma testkonto. 15 testpriser motsvarade [prisjämförelsen](underlag/stripe-148.tsv). Stripe Tax var aktivt men det fanns inga skatteregistreringar, webhookmottagare eller andra händelsedestinationer. Kvitto på engångsköp och belopp för återbetalning av abonnemang måste kontrolleras hos Stripe. Kundvyn har inget separat saldo för abonnemangsåterbetalningar. Å1 kräver fortfarande en isolerad app med kopplade testpriser och prov av faktisk skatt, webhook, åtkomst och återkomst.

## F17 · export vid samtidig bokföring

Använd den isolerade databasfixturen från [omgång 150](slutprov-omgang-150.md). Kör `node agency-bursts.mjs --switch --sie --writes --journal --browser-export` i fixturen med Playwright och Chromium. Servern använder CPU 0–1 och lastgeneratorn CPU 2–3 på samma maskin. Ägaren öppnar exportpanelen och väljer 2026 med 100 000 verifikationer under föregående år. Export sker vid 390 pixlar på vägen ut och vid 1 440 pixlar på återvägen. SIE-filen ska inkludera bokslutsposter.

En ny verifikation bokförs när en balansfråga körs. Vid 409 med SIE_EXPORT_CHANGED ska varningen synas, ingen fil sparas och knappen gå att använda igen. Manuellt omförsök ska göra ett enda anrop, ta bort varningen och ge exakt en fil. Kontrollera filnamn, PC8, varje rad, saldon och resultat. Efter serien kontrolleras även hela verifikationsregistret mot SQL. Den ändrade knappen visar ett allmänt fel vid andra uttryckliga konfliktkoder. Två enhetstester föll före rättningen. Ett tomt JSON-objekt med 409 behåller tidigare besked om ändrad bokföring.

Ett första försök med Z2 gav olika byte vid jämförelse med Chromiums felsökningsgränssnitt. Orsaken är inte fastställd. Försöket räknas inte som godkänt. Därefter jämfördes den sparade filen direkt med en kopia av det binära svaret i sidan, utan att ändra svaret. Protokollets byte redovisas separat. Tiden omfattar även kontrollen i testklienten.

Första serien på 6e905150 med Z3–Z8 gav [sex stopp och sex nedladdningar](underlag/klick-151.tsv). [Samtliga filstorlekar och byte](underlag/filstorlek-151.tsv) stämde. [Stopp](underlag/byrajournal-151.tsv) tog 4 906 ms i median och [omförsök](underlag/byrasie-151.tsv) 2 557 ms. Sista filen innehöll 129 verifikationer och 379 rader. [Läsningar](underlag/byralistor-151.tsv), [företagsval](underlag/byraval-151.tsv), [byten](underlag/byten-151.tsv) och [hälsa](underlag/byrahalsa-151.tsv) är sparade separat. En kort lokal databastestkörning på en annan kärna överlappade del av serien. Tiderna används inte för att fastställa effekten av kodändringen.

## Omprov med ändrad knapp och migrering 595

Lokalt Next-bygge av 086030c9. Samma testkopia fortsatte med Z9–Z14. [Alla tolv knapptryckningar](underlag/klick-151after.tsv) gav förväntat utfall. [Sex stopp](underlag/byrajournal-151after.tsv) med 409 tog 5 020 ms i median. Inga filer skapades vid stopp. [Sex manuella omförsök](underlag/byrasie-151after.tsv) med 200 tog 2 448 ms i median och högst 2 971 ms. [Alla filer](underlag/filstorlek-151after.tsv) stämde med både svaret i appen och protokollets byte. Sista filen innehöll 135 verifikationer och 391 rader. Samtliga 135 verifikationer kontrollerades på tre sidor i registret. Z1–Z14 summerade till 17,22 kr på respektive sida. Företagsvalen för alla 251 testkonton återställdes innan kopian togs bort.

Ett separat prov i Chromium med 2025 som valt år kontrollerade även olika konfliktkoder, HTML-svar och tom fil. Den verkliga nedladdningen av 100 000 verifikationer tog 27 976 ms och omfattade 14 589 071 byte. Från första räkenskapsåret i filen stämde 14 588 971 byte mot den tidigare generatorreferensen. De första 100 byten med bland annat program- och företagshuvud jämfördes inte. Detta är ett annat prov än export av 2026 med 100 000 verifikationer i jämförelseåret.

| Kontroll efter ändring | Resultat |
|---|---|
| [Läsning under last](underlag/byralistor-151after.tsv) | 252 av 252 kompletta svar. Kundlistans p95 låg mellan 2 684 och 4 228 ms. |
| [Sparade företagsval](underlag/byraval-151after.tsv) | 30 av 30 stämde i databasen. |
| [Företagsbyte i Chromium](underlag/byten-151after.tsv) | 12 rätt destinationer. 1 av 12 klarade 3 sekunder. Median 4 382 ms och p95 5 293 ms. |
| [Hälsa](underlag/byrahalsa-151after.tsv) | 90 godkända svar. p95 från faktisk start 269 ms före last och 297 ms under last. |

### Kvar för slutprov

F09 klarade 500 ms i den här serien men har varierat mellan körningarna. F17 har nu verifierade webbläsarnedladdningar under samtidig bokföring på delad maskin. Kundlistans svarstider och den första avvikelsen i bytejämförelsen behöver följas upp. F70 överskred tre sekunder i elva av tolv byten. Upprepa med separat lastgenerator och representativ databas. Å1, F09, F17 och F70 förblir öppna.

## Samlad verifiering

1061 riktade prov i Europe/Stockholm och 946 i ett överlappande urval i UTC godkända. Fem tester av hälsoprovets tider och kundlistans svar godkända. Lokalt Next-bygge, typkontroll, ESLint på ändrade filer och projektkontroller godkända. 122 PostgreSQL-prov samt separat körning av fem fakturaprov godkända. Blandad last med samtidig bokföring i isolerad databaskopia. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
