# Omgång 169 – bolagsval och försenad betalning

31 december 2026 · F17, F70, Å1, BET-3 och BET-4 · e009e728 och 866be068

## F17 · svarstid för 250 samtidiga kundlistor

När varje kundlista behövde 12 REST-anrop i stället för 13 sjönk medianen av p95 från 2 771 till 2 400 ms (13,4 %). I alla fyra faser med B låg p95 över målet två sekunder (2 252–2 473 ms). F17 är fortsatt delvis verifierat. Den summerade SQL-tiden ökade från 5 468 till 6 012,5 ms (10,0 %). Förbättringen gäller svarstid inom denna körning. Den kan inte läggas ihop med procentsiffror från tidigare jämförelser.

Alla 4 000 läsningar gav rätt innehåll. Alla 40 mätningar med blandad last klarade två sekunder både på appmaskinen och vid extern styrning. Båda tillfälliga testmaskinerna stoppades.

Median av fyra fasvärden per variant och last i ms. Vid blandad last redovisas kundlistans 50 läsare.

| Variant | Kundlistor av 250 | HTTP p50 | HTTP p95 | Extern styrning p95 | SQL | CPU för appen |
|---|---:|---:|---:|---:|---:|---:|
| A | 250 | 2265 | 2771 | 2943 | 5468 | 8988 |
| A | 50 | 1070,5 | 1237,5 | 1431 | 2333,5 | 3407 |
| B | 250 | 2001 | 2400 | 2702,5 | 6012,5 | 8624 |
| B | 50 | 1063 | 1195 | 1373 | 2370 | 3545 |

För 250 kundlistor var menybehörigheterna bland de sista REST-svaren på 665 av 1 000 sidor med B. I mätningen gjordes även en kontroll av väntande juridiska dokument för varje sida. En återkommande webbläsare med en giltig bekräftelse kan ha ett annat anropsmönster. Jämför första och återkommande besök i webbläsare. Mät också om menybehörigheter och periodbundna köp kan läsas tillsammans utan att ändra prövningen för respektive köp.

## När bolagsvalet kan hämtas tillsammans

[Ändringen i mellanprogrammet](../../../lib/supabase/middleware.ts) gäller GET på `/agency/clients`. [Migrering 607](../../../supabase/migrations/20261231165000_agency_company_selection.sql) returnerar det sparade valet och användarens språk när `resolve_company_access` bekräftar läsrätt på samma bolag. Frågan körs med anroparens rättigheter. Den skriver ingenting. Vid saknat eller återkallat val och när funktionen ännu inte installerats används den befintliga hanteringen. Vid oväntade fel, fel användare, felaktigt språk eller ogiltigt bolags-id returneras 503 utan att ändra sparade inställningar.

Tolv nya [kodfall](../../../lib/supabase/__tests__/middleware-company-selection.test.ts) och två [databasfall](../../../tests/pg/agency-company-selection.pg.test.ts) föll före rättningen och passerade efteråt. PostgreSQL 17 kontrollerade bland annat två användares språk i samma bolag, byte till ett bolag med läsrätt och återkallat byråmedlemskap.

## Så mättes kundlistan

Samma [testmiljö och arbetslast som i omgång 168](slutprov-omgang-168.md), med 250 inloggade konsulter, 100 kundbolag, 100 120 verifikationer, sex Next-processer och PostgreSQL 18. Appmaskinen hade åtta virtuella processorer och 16 GB minne, styrmaskinen fyra och 8 GB. Båda fanns i Frankfurt. Samma testbygge med e009e728 och en växel i en tillfällig fil. A körde tidigare uppslag och B det nya. Före varje fas i ABBAABBA gjordes 24 uppvärmningsläsningar utanför mätningen. Därefter 250 samtidiga kundlistor och sedan 50 användare per lista för kundbolag, kundfakturor, leverantörsfakturor, kontoplan och verifikationer.

[App](underlag/bolagsval-app-169.tsv) · [Styrning](underlag/bolagsval-styrning-169.tsv) · [Arbetare](underlag/bolagsval-steg-169.tsv) · [Anrop](underlag/bolagsval-anrop-169.tsv). Kontrollera med `python3 tests/audit/agency-process.py`. Tider för SQL och CPU omfattar stegets alla 250 läsningar. Databasvärdena för den blandade lasten upprepas på fem rader och räknas bara en gång. Styrmaskinen fick mätresultaten medan hela svaret lästes på appmaskinen. Inga samtidiga skrivningar eller exporter. Mätning av hela sidan i extern webbläsare återstår.

## Å1, BET-3 och BET-4 · försenad betalning

En försenad betalningshändelse kunde ersätta ett befintligt basabonnemang med ett som redan avslutats hos Stripe. Före första slutförandet kontrollerar [webhooken](../../../app/api/stripe/webhook/route.ts) nu abonnemangets id, kund och att status är `active` eller `trialing`. Vid omleverans av ett redan genomfört byte används det sparade uppsägningsmålet för just det bytet, även om ytterligare ett byte hunnit ske.

Åtta nya [enhetsfall](../../../app/api/stripe/webhook/__tests__/route.test.ts) föll före rättningen och passerade efteråt. I ett [signerat lokalt prov mot PostgreSQL](../../../tests/pg/duplicate-checkout-refunds.pg.test.ts) gav ett simulerat svar med avslutat abonnemang 500. Kassan stod kvar öppen och ingen abonnemangsrad skapades. När testsvaret ändrades till provperiod gav samma händelse 200 på andra försöket. Kassan slutfördes med rätt abonnemang. Detta provar omleverans med ändrad testdata. Å1 kräver fortfarande [direktprov och säljarens momsunderlag](slutprov-omgang-163.md). Inga produktionsändringar, skarpa betalningar eller inlämningar.

## Samlad verifiering

557 riktade betalningstester, 72 tester av Supabase-klienten och mellanprogrammet, 53 + 68 PostgreSQL-tester, 23 tester av lastverktygen samt typkontroll, kodkontroller och funktionspolicy godkända.
