# Omgång 163 – meny, byrålista och extern testkassa

31 december 2026 · bygge 5c9bb550 · F17, F70 och Å1

## Vad menyn behöver

[Layouten](../../../app/(dashboard)/layout.tsx) samlar funktionerna från företags-, byrå- och plattformsmenyerna. Om aktuell sida har ett ytterligare krav följer det också med. [Migrering 603](../../../supabase/migrations/20261231144500_company_menu_feature_access.sql) begränsar katalogen före varje funktions åtkomstberäkning. Beslutet kommer fortfarande från company_feature_access. Engångsköp för ett räkenskapsår kontrolleras fortsatt mot rätt period.

[Saknad funktion](../../../lib/platform/entitlements.ts) ger den tidigare katalogfrågan. Andra läsfel går till den befintliga reservvyn. Ett osäkert svar räcker inte för att släppa in användaren på en låst sida. [Databasprovet](../../../tests/pg/company-menu-access.pg.test.ts) kontrollerar bland annat att en annan användare utan koppling till företaget får en tom lista. En tom kodlista, okänd kod eller upprepad kod ger inga extra funktioner.

I [20 par](underlag/meny-163.tsv) på PostgreSQL 17 växlade vi ordningen efter en uppvärmning. En inloggad konsult hade 100 kundbolag. För ett av bolagen jämfördes hela katalogen med den nya frågan. De åtta efterfrågade funktionerna hade identiska svar, inklusive källor och gränser. Medianen sjönk från 19,66 ms för 33 funktioner till 5,82 ms för åtta.

## Belastning med 250 konton

Två tillfälliga Vercel-maskiner i Frankfurt med fyra virtuella processorer och 8 GB minne vardera. En körde Next 16.3.2, Node 24, PostgreSQL 18, Auth 2.177.0 och PostgREST 12.2.12 med 100 kundkopplingar och 100 120 verifikationer. Den andra startade läsningar via en kö enligt [föregående omprov](slutprov-omgang-162.md). Inloggning och kontroll av hela HTTP-svaret skedde på appmaskinen.

Samma app och samma 250 inloggade användare körde åtta faser i ordningen ABBAABBA. B använde migrering 603. I A byttes endast urvalsvillkoret i den nya funktionen till sant för att mäta hela katalogen med samma anropsväg. Varje fas inleddes med 250 samtidiga kundlistor, följt av 50 anrop per lista för kundbolag, kundfakturor, leverantörsfakturor, kontoplan och verifikationer. Inga samtidiga skrivningar i detta prov.

[Appens tider](underlag/meny-app-163.tsv) och [styrningens tider](underlag/meny-styrning-163.tsv) är i millisekunder. SQL-tid och blockträffar för menyfrågan gäller hela steget. Räkna dem en gång per blandat steg. PostgREST ger ett samlat svar per anrop. Kör `python3 tests/audit/agency-role.py` för att kontrollera båda omgångarna.

Alla 4 000 läsningar klarade innehållskontrollerna. Tabellen visar medianer för fyra fasvärden per variant, inklusive första fasen.

| Kundbolag | Katalog | SQL-anrop | SQL totalt | HTTP p50 | HTTP p95 | Styrning p95 |
|---|---|---:|---:|---:|---:|---:|
| 250 | A, alla | 250 | 4 356,5 | 4 449 | 7 303,5 | 7 475,5 |
| 250 | B, urval | 250 | 1 843,5 | 4 135,5 | 6 896,5 | 7 058,5 |
| 50 av 250 | A, alla | 50 | 558,5 | 1 385 | 2 185,5 | 2 470,5 |
| 50 av 250 | B, urval | 50 | 156,5 | 1 253 | 2 107 | 2 317 |

För 250 kundlistor sjönk menyfrågornas sammanlagda tid med 58 procent. HTTP p95 varierade mellan 6 728 och 8 124 ms för A och mellan 6 370 och 7 638 ms för B. Utan första fasen A blir dess median 6 836 ms, något under B. Ingen säker förbättring av hela sidan är visad. Bara en av fyra blandade mätningar med urval nådde målet för kundlistan. Båda maskinerna stoppades.

F17 och F70 kvarstår. Nästa prov behöver skilja tiden i appens gemensamma layout från tiden för kunddata och köer, mäta från en extern webbläsare samt inkludera samtidiga bokföringar och export. [Navigationstestet](../../../tests/audit/workspace-navigation.mjs) använder simulerade databasbesked för att separat prova menyflödet.

## Å1 – extern kontroll

Stripe-anslutningen till Trafexa Nordic AB i testläge visade noll skatteregistreringar, noll webhookmottagare och noll händelsedestinationer. Det säger inget om produktionskontots inställningar. [VIES-kontrollen](slutprov-omgang-159.md) fastställer varken produktklassificering eller från vilket datum moms ska tas ut för det enskilda köpet.

För ett direkt prov behövs en isolerad testinstallation med Stripe-testnyckel, registrerad testmottagare och dess signeringshemlighet i miljön. Verifiera uppbörd, datum och produktkoder mot säljarens underlag. Stäm sedan av belopp, moms, levererad åtkomst och återkomst till appen för engångsköp och sex abonnemang. Stäm av de åtta tilläggen mot avtal. Inga skarpa betalningar, inlämningar eller produktionsändringar har gjorts.

## Samlad verifiering

26 PostgreSQL-test, 62 riktade enhetstest och sju Chromium-prov godkända. Navigationstestet gav först HTTP 500 när testdubbeln saknade dashboard_workspace. Efter rättning fungerade byrå, företag, plattform, historik, tangentbord och nekat byte. Typkontroll, ESLint för berörda appfiler, skyddskontroller och funktionsregler godkända.
