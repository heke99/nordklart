# Kundlistans antal och betalningshistorik

31 december 2026 · PR 31 · 890acdcd

## Å1 – händelser och betalningstvister

[Betalningssidan](../../../app/(dashboard)/settings/billing/page.tsx) kände främst igen äldre interna händelsenamn. Flera aviseringar om återbetalningar, fakturor och tvister visades därför bara som betalningshändelser. Ett misslyckat uppslag kunde dessutom ge besked om att historiken var tom.

Nu har de lagrade händelserna egna svenska texter. Öppen faktura och uppdatering av återbetalning visas utan att ange ett slutligt betalningsutfall. Nettobelopp anges exklusive moms. Vid läsfel eller saknat svar visas en varning. [Köphistoriken](../../../components/billing/PurchaseHistory.tsx) skiljer en pågående betalningstvist från en avslutad och visar när åtkomst har återkallats.

Före ändringen föll 21 av 164 [sidprov](../../../tests/unit/subscription-change.test.ts) och [historikprov](../../../tests/unit/year-end-offer.test.ts). Efteråt gick 429 av 429 riktade prov inklusive kassa och portal igenom. Proven använde simulerade svar. Å1 kräver fortfarande prisbindningar, momsbedömning, direktavisering och återgång med en separat testkassa.

## F17 och F70 – antal och kundrader i en läsning

[Migrering 594](../../../supabase/migrations/20261231084000_active_agency_directory.sql) skapar en vy som räknar synliga, aktiva kunder per byrå före sidindelning. Den bygger på den befintliga översikten och använder anroparens behörigheter. [Kundlistan](../../../app/(dashboard)/agency/clients/page.tsx) använder vyn för en byrå åt gången. En grupp med flera byråer behåller den separata exakta räkningen. Samma reservväg gäller om databasen uttryckligen rapporterar att den nya vyn saknas.

Varje rad ska höra till rätt byrå och bära samma totalantal. Sidornas sammanlagda antal och kundernas identiteter kontrolleras fortfarande mot den separat hämtade historiken. Därmed kan en förändring där två kunder byter plats utan att antalet ändras fortfarande upptäckas.

* [PostgreSQL-provet](../../../tests/pg/agency-list-change.pg.test.ts) kontrollerade separata antal för två byråer, pausade kunder och offset på andra sidan. Samtliga 43 riktade databasprov gick igenom.
* [Sidproven](../../../lib/agency/__tests__/client-list.test.ts) och [felproven](../../../lib/agency/__tests__/directory-recovery.test.ts) omfattade bland annat 351 kunder med 350 som sidgräns, tom första sida, utebliven fortsättning, olika antal på samma sida, okänt antal och den äldre vyn. Alla 22 prov gick igenom.
* I [Chromium](../../../tests/audit/agency-controls.mjs) passerade 16 fall vid 390 och 1 280 pixlars bredd. Provet använder simulerade tabeller. Testmiljön behövde även en saknad export för att kunna bygga sidkomponenterna.
* [SQL-jämförelsen](../../../tests/audit/extended/agency-count.mjs) gav identiska värden och ordning för alla 100 kunder i en skrivskyddad transaktion. I [tolv växlande par](underlag/antal-147.tsv) sjönk medianen från 48,146 till 26,343 ms och antalet träffar i PostgreSQLs blockcache från 3 467 till 1 745. Jämförelsen avser SQL med en separat antalsdel jämfört med den nya vyn. PostgRESTs paketering och webbsidans rendering ingår endast i lastprovet.

## Lastprov

[Alla 1 500 svar](underlag/last-147.tsv) var kompletta vid 250 användare. Först hämtade alla kundlistan, sedan hämtade 50 användare vardera den listan, kundfakturor, leverantörsfakturor, kontoplan och verifikationer. Databasräknarna gäller hela profilen och står på första raden för varje profil.

| Kundlistans p95 i ms | A | B | C | Median av tre p95 | Median i omgång 146 |
|---|---:|---:|---:|---:|---:|
| Alla på kundlistan | 29 031 | 28 340 | 25 746 | 28 340 | 22 510 |
| Blandad läsning | 5 352 | 9 384 | 11 647 | 9 384 | 9 294 |

Under provet visade PostgreSQLs frågestatistik 911 anrop av den nya vyn. Den äldre frågans räknare var oförändrad på 2 934. Den nya frågan använde i genomsnitt 1 746 delade block i cache per anrop. Den behålls i PR 31 för minskat databasarbete och en gemensam läsning av rader och antal. **Ingen tidsvinst för hela sidan har belagts.** I jämförelsen med [omgång 146](slutprov-omgang-146.md) blev p95 sämre. Körningarna skedde vid olika tidpunkter och [delade processorkvot](underlag/cpu-147.tsv). Gör ett växlande jämförelseprov på separata värdar före produktionsbeslut.

* **F70**. Alla [24 webbläsarbyten](underlag/destination-147.tsv) gav rätt bolag. Med två användare klarade samtliga tolv tre sekunder. Vid 50 användare klarade [5 av 12](underlag/byten-147.tsv) gränsen, jämfört med 8 av 12 förra gången. Medianen var 3 311 ms och p95 4 500 ms. Fem ytterligare användare gjorde [30 korrekta bolagsval](underlag/byraval-147.tsv).
* **F17**. Alla [252 registerläsningar](underlag/byralistor-147.tsv) och [sex SIE-exporter](underlag/byrasie-147.tsv) var kompletta. Kundlistan tog 2 033–3 486 ms vid p95. Exporternas median var 5 207 ms. Skrivningarna gällde bolagsval.
* **F09**. Samtliga [90 kontroller](underlag/byrahalsa-147.tsv) svarade korrekt. De 30 proven före blandad last hade median 67 ms och p95 1 110 ms. Där var p95 för väntan före Node 1 007 ms. De 60 under last hade median 78 ms och p95 239 ms. Endast den senare gruppen klarade målet på 500 ms.

Efter återställning hade alla 250 konsulter och ägaren sina ursprungliga företag. F09, F17 och F70 behöver fortfarande separat lastgenerator, driftslik testdatabas och samtidiga bokföringshändelser. Å1 behöver verifieras med prisbindningar, moms och direktleverans i en separat Stripe-testmiljö.

## Samlad verifiering

908 riktade prov i Europe/Stockholm och 794 i ett överlappande urval i UTC godkända. Typkontroll, ESLint på ändrade filer och projektkontroller godkända. 43 riktade PostgreSQL-prov, bygge och lastprov i lokal testmiljö godkända avseende funktion. Separata svarstidskrav redovisas i omprovet. Inga skarpa betalningar, inlämningar eller produktionsändringar.
