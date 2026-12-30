# Register, byråkö, svarstider och databashistorik

Omprov den 30 december 2026 från `2ef06a0` till `0201b81`. All syntetisk trafik gick lokalt. Nordklarts Supabase lästes endast i skrivskyddade transaktioner.

## F17 och F70 — hela register även vid korta svar

- Före rättningen kunde två kunder med samma namn hamna på fel sida om sidgränsen. I en export med 1 001 kunder återkom den första kunden och den sista försvann. Vid en servergräns på 350 rader stannade listan på 350 av 1 000. I arkivprovet stannade bankregistret på 400 av 1 001.
- [Gemensam läsare](../../../lib/supabase/counted-rows.ts) jämför exakt totalantal för varje sida, följer faktiskt mottaget radantal och kontrollerar unika nycklar. Saknad sida, okänt eller ändrat totalantal och dubblett avbryter läsningen. Namn och datum kompletteras med unika sorteringsfält. [Kund-, artikel- och leverantörsprov](../../../app/api/export/customers/__tests__/route.test.ts) läser tillbaka CSV och för kunder även XLSX. Artiklar provades med och utan inaktiva rader.
- [Arkivexporten](../../../lib/reports/full-archive-export.ts) använder kontrollen i samtliga 14 register i data-katalogen samt för bland annat verifikationer, dokumentlista, kontoplan och behandlingshistorik. Ett saknat totalantal från PostgREST tolkades som noll i historiken. [Ett prov med Supabase-klienten](../../../lib/core/audit/audit-export-query.test.ts) visade först ett tomt, godkänt resultat. Nu får anroparen fel.
- [Integrationsprovet](../../../tests/audit/openapi-recovery.spec.ts) kördes med PostgreSQL 17 och PostgREST. Vid `AUDIT_SHORT_PAGES=1` bekräftade ett separat anrop att 1 000 begärda rader gav 350. Kundlistan, exportunderlaget och det återöppnade ZIP-arkivet stämdes av mot 1 001 ID:n i databasen. Arkivet innehöll även samtliga 1 001 banktransaktioner med identiskt datum. Filer med bilagor ingick inte i detta prov.
- [Byråkön](../../../lib/agency/__tests__/dashboard.test.ts) tappade kund 2 001 och kunde visa en ofullständig kö efter läsfel. Nu rangordnas hela underlaget före urvalet av åtta kunder. En ytterligare körning med 350 per sida gav sex sidor och rätt totalsumma. Dubbel kundrelation stoppas. Dagens förfallodag visas enligt svensk kalender. [Byte av arbetsyta](../../../lib/agency/__tests__/workspace-switch.test.ts) kan påbörjas för en rad åt gången och omförsök tillåts efter fel.

**Kvarstår.** Samma antal och unika ID:n garanterar inte en gemensam ögonblicksbild vid samtidiga ändringar. Mät kostnaden för exakt räkning, minnesbehov vid stora exporter och blandad byrålast från separat maskin.

## F09 — avbrott och återhämtning

[Transportprovet](../../../app/api/health/__tests__/transport.test.ts) fick noll av 50 svar inom 2,1 sekunder när databasens HEAD-anrop inte svarade. Ett gemensamt anrop kunde hålla efterföljande kontroller väntande. Den nya tidsgränsen på två sekunder ger marginal till fem sekunder i docker-compose.yml. Cachen delas i fem sekunder som tidigare.

[Lokalt HTTP-prov](../../../tests/audit/health-transport.mjs) med applikationens GET-funktion, Supabase-klient och simulerad HEAD-server gav följande resultat.

| Fall | Anrop | HTTP | P95 i ms | Högsta tid i ms |
|---|---:|---:|---:|---:|
| Avsiktligt stopp | 50 | 503 | 2 252 | 2 252 |
| Cachad störning | 1 | 503 | 11 | 11 |
| Återhämtning efter cachetid | 50 | 200 | 111 | 119 |
| Cachat normalt svar | 1 | 200 | 3 | 3 |

Servern såg totalt två HEAD-anrop och bekräftade att den första förbindelsen avbröts. Detta är ett isolerat funktionsprov. Gränsen 500 ms under blandad last måste bedömas separat med hela serverkedjan.

## R3 — migrationsliggaren

Git visar att `98be300` den 25 september innehöll den äldre filen. `be9705a` den 27 september kl. 20.55 UTC lade till den senare filen och ändrade manifestversionen för swedish-cius-and-specifics från 3 till 4. [Lokalt prov](../../../tests/audit/registry-replay.sql) körde de båda SQL-filerna i ordning. Båda skrev 108 rader. En text skilde sig. Version 3 och 3 147 uppskattade token blev version 4 och 3 149. Transaktionen rullades tillbaka.

[Driftavläsningen](../../../tests/audit/remaining-statistics.sql) gav den äldre liggarposten den 25 september kl. 19.56 UTC, ingen senare post för 20260925142001 och fortfarande version 3 med 3 147 för referensen. Den ändrades den 28 september kl. 13.35.41 UTC. Endast en rad hade sin senaste ändring mellan 13.30 och 13.40. Detta är en tidpunkt för sökning i driftsättningsloggen. Det visar inte vem som uppdaterade texten eller vilka andra rader som senare skrivits om. Ingen liggarpost har ändrats.

## R5 — kostnaden för själva mätningen

[Aggregat](underlag/temp-80.json) från [fyra mätningar](../../../tests/audit/temp-write-counts.sql) mellan 01.18.44 och 01.23.53 UTC visade 13 nya temporära filer och 39 278 021 byte i databasräknaren. Frågeräknarna ökade med 1 319 block à 8 192 byte. Starttiderna för statistiken var oförändrade, 22 maj respektive 16 juni, och antalet utrensningar var fem hela tiden.

Två [grupperingar](../../../tests/audit/remaining-statistics.sql) efter tredje och fjärde provet visade följande. Gruppindelningen bygger på frågemönster. Inga frågetexter eller kundrader exporterades.

| Grupp | Block efter tredje avläsningen | Block efter fjärde avläsningen |
|---|---:|---:|
| Själva räknarfrågan | 1 163 | 1 396 |
| Övrig frågestatistik | 3 700 | 4 320 |
| Två katalogfrågor | 463 631 | 463 631 |
| Övrigt | 39 988 | 39 988 |

I det sista intervallet motsvarar ökningen med 853 block exakt statistikfrågornas 233 och 620 block. Mätningen kan påverka nästa avläsning. Databasens filbyte och bevarade SQL-block har olika omfattning. Provets belastning är inte känd och de historiska 2,12 TB är fortsatt oförklarade.
