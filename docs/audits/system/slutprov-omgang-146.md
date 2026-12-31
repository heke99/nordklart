# Företagslistan under last och äldre betalningsreturer

31 december 2026 · PR 31 · 2ba9cdd5

## Å1 – fel besked i en tidigare avbruten kassa

En användare kunde lämna betalningen, slutföra den via samma länk och sedan öppna den gamla avbrottsfliken. Tidigare visades en uppmaning att återuppta köpet trots att betalningen var klar. Omvänt kunde en tidigare lyckad återgång ge ett aktiveringsbesked efter en senare misslyckad betalning.

[Betalningssidan](../../../app/(dashboard)/settings/billing/page.tsx) kontrollerar nu den aktuella beställningens status, betalningsbesked, inbetalda belopp och återbetalningar i det valda företaget. Beskedet skiljer på registrerad betalning, beställning utan betalningskrav, hel eller partiell återbetalning, misslyckat försök och utgången länk. Avvikelser som behöver stämmas av visas före vanliga besked. Osäkert utfall ger en uppmaning att kontrollera betalningsstatus. Retursidan ändrar ingen behörighet.

I [sidproven](../../../tests/unit/subscription-change.test.ts) föll 35 av 121 fall före ändringen. Efter rättningen gick 405 riktade prov för sida, kassa, portal och bokslutserbjudande igenom. Databassvaren var simulerade. Det återstår att följa händelser från en separat Stripe-testmiljö till en testdatabas och tillbaka till appen samt kontrollera prisbindningar och moms.

## F17 och F70 – företagsurval i databasen

Vid läsning av flera register anropas `user_company_ids()`. Den äldre funktionen tog först fram möjliga företag och gjorde sedan ett nytt uppslag per företag. [Migrering 593](../../../supabase/migrations/20261231081000_company_ids_from_directory.sql) använder den befintliga [företagslistan](../../../supabase/migrations/20261230111600_specialize_company_list.sql), som beräknar alla medlemskap i en fråga. Endast läsbara, ej arkiverade företag ingår. Funktionen har kvar sin signatur, användaridentitet, sökväg och tidigare tilldelade rättigheter.

I [PostgreSQL-proven](../../../tests/pg/accessible-company-list.pg.test.ts) jämfördes id-mängden med både det tidigare villkoret och uppslag per företag. Proven omfattade direkta medlemskap, överlappande roller, begränsad behörighet, inaktiva byrårelationer, arkiverade företag samt tilldelad och återkallad plattformsroll. Av 42 riktade databasprov föll inget. Migreringen kördes bara i lokal testmiljö.

| Profil | Företag | Median före i ms | Median efter i ms | Cacheträffar före och efter |
|---|---:|---:|---:|---:|
| Konsult | 100 | 10,756 | 1,639 | 709 → 9 |
| Ägare | 103 | 13,124 | 1,335 | 710 → 9 |
| Läsare | 1 | 2,756 | 1,061 | 10 → 8 |

[Id-provet](../../../tests/audit/extended/company-id-cost.mjs) kontrollerade att företagsmängden var identisk med katalogens för varje testanvändare. Därefter kördes 20 växlande par i en skrivskyddad transaktion per version. Tabellen avser själva id-funktionen, variant id, i mätningarna [före](underlag/id-fore-146.tsv) och [efter](underlag/id-efter-146.tsv). Cacheträffar är delade datablock som hämtades ur PostgreSQLs cache. Tiderna gäller exekvering.

Även [kundlistans fråga](../../../tests/audit/extended/agency-overdue.mjs) mättes med samma 100 kunder. Med förseningsindikatorn från migrering 592 var medianen för 12 mätningar [49,339 ms före](underlag/oversikt-fore-146.tsv) och [24,484 ms efter](underlag/oversikt-efter-146.tsv). Antalet cacheträffar sjönk från 3 145 till 1 745. Proven inkluderar inte övriga frågor på sidan, nätverk eller rendering.

## F70 – mindre data i bolagsväljaren

[Sidlayouten](../../../app/(dashboard)/layout.tsx) skickar bara id, visningsnamn och roll för varje val. Det aktiva företaget har kvar sin fullständiga post. För 100 företag minskade okomprimerad JSON från 25 715 till 9 415 byte med aktivt bolag och från 25 712 till 9 412 utan aktivt bolag. Det är en minskning med 63,4 procent av menyunderlaget. Procenttalet gäller inte hela sidans storlek.

Tre [storleksprov](../../../lib/agency/__tests__/directory-layout.test.ts) föll före ändringen. Efteråt kontrollerades ordning, visningsnamn, roller, aktivt företag, K3 och skrivrätt i 64 riktade prov. Dessutom gick åtta serverrenderingsprov och ett prov för strömmad tabell igenom.

## Omprov med samtidig belastning

Vid 250 samtidiga konsulter blev alla [1 500 svar](underlag/last-146.tsv) kompletta. Varje serie hade två delar. Först hämtade alla kundlistan. Därefter hämtade 50 användare vardera kundlistan, kundfakturorna, leverantörsfakturorna, kontoplanen och verifikationerna. Databasräknarna gäller hela profilen och står på första raden för respektive profil.

| Kundlistans p95 i ms | A | B | C | Median av tre p95 | Motsvarande median i omgång 144 |
|---|---:|---:|---:|---:|---:|
| Alla på kundlistan | 26 031 | 19 727 | 22 510 | 22 510 | 30 379 |
| Blandad läsning | 9 294 | 9 198 | 11 384 | 9 294 | 15 468 |

Jämförelsen gäller [senaste behållna läsordning](slutprov-omgang-144.md). [Omgång 145](slutprov-omgang-145.md) mätte en variant som sedan togs bort. Lastgenerator, databas och app delade [processorkvot](underlag/cpu-146.tsv). Både layouten och databasen ändrades. Mätningen visar inte hur mycket varje ändring bidrog till sidans svarstid.

* **F70**. Samtliga [24 byten i Chromium](underlag/destination-146.tsv) gav rätt företag. Med två konsulter nådde 12 av 12 tresekundersmålet. Vid 50 användare nådde [8 av 12](underlag/byten-146.tsv) målet jämfört med 1 av 12 i omgång 144. Medianen sjönk från 3 720 till 2 634 ms. P95 var 4 077 ms. Fem ytterligare användare gjorde [30 korrekta bolagsval](underlag/byraval-146.tsv).
* **F17**. Samtliga [252 läsningar](underlag/byralistor-146.tsv) blev fullständiga i provet med 50 användare. Kundlistan klarade två sekunder vid p95 i tre av sex omgångar. Alla [sex SIE-exporter](underlag/byrasie-146.tsv) slutfördes, med median 4 230 ms. De samtidiga skrivningarna gällde bolagsval.
* **F09**. Alla [90 hälsoprov](underlag/byrahalsa-146.tsv) svarade korrekt. De 30 före blandad last hade median 14,5 ms och p95 431 ms. De 60 under blandad last hade median 30 ms och p95 210 ms. Båda klarade 500 ms i denna körning. P95 för tid före Node under last var 204 ms.

Alla 250 konsulter och ägaren hade sina ursprungliga företag efter återställning. F09, F17 och F70 behöver upprepas på separat lastvärd med driftslik testdatabas och samtidiga bokföringshändelser. Ingen status ändrades.

## Samlad verifiering

878 riktade prov i Europe/Stockholm och 764 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 42 riktade PostgreSQL-prov, bygge och lastprov i lokal testmiljö godkända avseende funktion. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
