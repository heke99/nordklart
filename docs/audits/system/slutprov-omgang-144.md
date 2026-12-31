# Hälsokontroll och försenade fakturor i kundlistan

31 december 2026 · PR 31 · 0dd7faf4

## F09 – kvarvarande timers

[Hälsokontrollen](../../../app/api/health/route.ts) skapar en Supabase-klient när ett tidigare hälsobesked har löpt ut. Klienten behöver ingen användarsession. Tidigare startade klienten ändå en återkommande timer för att förnya sessionen. Nu är automatisk förnyelse, sparade sessioner och sessionsdetektering via URL avstängda för just den klienten.

[Regressionstestet](../../../app/api/health/__tests__/transport.test.ts) körde installerad Supabase SDK 2.108.2 med simulerad klocka och simulerade HTTP-svar. Tre lyckade HEAD-anrop med drygt fem sekunders mellanrum gav 1, 2 och 3 kvarvarande timers över startnivån före rättningen och 0, 0 och 0 efter. Cachetid, tidsgräns, delning mellan samtidiga anrop och felbesked är oförändrade. Resultatet visar att klienten slutat samla timers. Hur mycket dessa påverkade tidigare p95 är okänt.

## F17 och F70 – färre fakturauppslag

[Kundlistan](../../../app/(dashboard)/agency/clients/page.tsx) räknar hur många kunder som har försenade fakturor. Den behövde tidigare två fullständiga statusar, inklusive uppslag för att skilja obetalda från övriga fakturor. [Migrering 592](../../../supabase/migrations/20261231071500_agency_overdue_indicator.sql) ger vyn ett extra fält som svarar direkt på frågan. Övriga konsumenter kan fortsätta läsa de ursprungliga fälten. Vyn kör fortfarande med anroparens behörigheter.

* [Databasprovet](../../../tests/pg/agency-overdue.pg.test.ts) visade först att kolumnen saknades i föregående version. Efter lokal migrering testades kund- och leverantörsfakturor i båda ordningsföljderna, obetalda utan försening, båda försenade och en nyare statusbild som avviker från fakturorna. Även det befintliga provet för samtidig ändring av kundlistan gick igenom.
* [Sidprovet](../../../lib/agency/__tests__/client-list.test.ts) verifierar två försenade kunder av tre både med den nya vyn och med reservvägen. Den gamla frågan används bara om databasen anger att den nya kolumnen saknas. Övriga databasfel följer befintlig felhantering.
* [SQL-provet](../../../tests/audit/extended/agency-overdue.mjs) jämförde samma 100 kunder i samma skrivskyddade transaktion som inloggad testkonsult. Efter att den gamla statusen räknats om var alla fält och radordningen identiska. PostgreSQL använde två uppslag mot fakturatabellerna i stället för fyra i denna testdatabas utan statusbilder.

| Mått i [12 växlande par](underlag/overdue-144.tsv) | Två statusar | Förseningsindikator |
|---|---:|---:|
| Median för SQL-exekvering i ms | 100,868 | 59,229 |
| Delade block hämtade ur cache per fråga | 4 565 | 3 145 |
| Block lästa från lagring per fråga | 0 | 0 |

Båda frågorna använde den utökade vyn. Mätningen avser själva radfrågan. Separat antalsfråga, historik, nätverk och rendering ingår i sidprovet under last.

## Tre serier med 250 konsulter

[Lastprovet](underlag/last-144.tsv) gav 750 av 750 fullständiga svar vid enbart kundlistan och 750 av 750 vid blandad läsning av fem register. Databasräknarna står på första raden för varje profil och omfattar hela profilen. I den blandade profilen läste 50 av 250 kundlistan. PostgreSQLs frågestatistik bekräftade att appen använde det nya fältet.

| Kundlistans p95 i ms | A | B | C | Median av tre p95 |
|---|---:|---:|---:|---:|
| Enbart kundlistan | 44 701 | 30 379 | 25 811 | 30 379 |
| Blandad läsning | 15 468 | 16 323 | 14 768 | 15 468 |

I [föregående prov](slutprov-omgang-143.md) var motsvarande medianer 45 110 och 15 307 ms. Den första profilen förbättrades i dessa körningar, medan den andra låg kvar på ungefär samma nivå. [Delad processorkvot](underlag/cpu-144.tsv) begränsade arbetet under 43–45 procent av mätperioderna. De stora skillnaderna mellan serierna hindrar en säker uppskattning av ändringens effekt på hela sidan.

## Omprov med bolagsbyten

* **F09**. Alla [90 hälsokontroller](underlag/byrahalsa-144.tsv) svarade korrekt. De 30 proven före blandad last gav median 12,5 ms och p95 357 ms. De 60 under last gav median 83 ms och p95 407 ms. Där var väntan före Node 400 ms vid p95 och tiden inne i Node 44 ms vid p95, beräknade var för sig. Båda grupperna klarade 500 ms den här gången. Föregående omgång missade målet i båda grupperna. Upprepa på separat lastvärd innan godkännande.
* **F17**. Sex [SIE-exporter](underlag/byrasie-144.tsv) slutfördes med median 6 315 ms. De 42 läsarna per omgång fick [252 fullständiga registersvar](underlag/byralistor-144.tsv). Kundlistans p95 låg mellan 2 434 och 4 344 ms. Tvåsekundersmålet nåddes inte.
* **F70**. Samtliga [24 byten](underlag/destination-144.tsv) i Chromium valde rätt företag. Med två konsulter klarade 12 av 12 tre sekunder och medianen var 1 069 ms. [Vid 50 samtidiga användare](underlag/byten-144.tsv) klarade 1 av 12 målet med median 3 720 ms jämfört med 4 592 ms i föregående prov. Ytterligare fem konsulter sparade [30 korrekta bolagsval](underlag/byraval-144.tsv). Skrivningarna avsåg val av aktivt företag. Efter återställning hade alla 250 konsulter och ägaren sina ursprungliga företag.

F09, F17 och F70 är fortsatt delvis verifierade. Prova på en driftslik testdatabas med separat lastgenerator, läsningar och samtidiga bokföringshändelser. **Å1** är fortsatt blockerad. En ny skrivskyddad kontroll av Nordklarts Supabase-anslutning visade bara ordinarie projekt och ingen testgren. [Tidigare kontroll av Stripe](slutprov-omgang-142.md) gäller fortfarande som underlag för prisbindningar, moms och direktleverans.

## Samlad verifiering

276 riktade prov i Europe/Stockholm och 158 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. Bygge, tre PostgreSQL-prov, navigeringsprov i Chromium och lastprov i lokal testmiljö genomförda. Inga skarpa betalningar, inlämningar eller produktionsändringar.
