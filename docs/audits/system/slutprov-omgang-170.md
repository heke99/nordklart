# Omgång 170 – menyåtkomst och bekräftade nollköp

31 december 2026 · F17, F70, Å1 och KÖP-5 · de2d7dd2 och b355579d

## F17 · svarstid för 250 samtidiga kundlistor

Den nya läsningen minskade antalet REST-anrop per sida från 12 till 10. Medianen av p95 sjönk från 2 537 till 2 406,5 ms (5,1 %). Den långsammaste fasen med B var långsammare än samtliga faser med A. Alla fyra faser med B låg över målet två sekunder (2 223–2 797 ms). F17 är fortsatt delvis verifierat. Summerad SQL-tid steg från 6 185,5 till 6 344 ms. Procentsiffran gäller enbart denna jämförelse.

Alla 4 000 läsningar i jämförelsen gav rätt innehåll. Alla 40 mätningar med blandad last klarade två sekunder både på appmaskinen och vid extern styrning.

Median av fyra fasvärden per variant och last i ms. Vid blandad last visas kundlistans 50 läsare.

| Variant | Kundlistor av 250 | HTTP p50 | HTTP p95 | Extern styrning p95 | SQL | CPU för appen |
|---|---:|---:|---:|---:|---:|---:|
| A | 250 | 2289,5 | 2537 | 2755,5 | 6185,5 | 8824,5 |
| A | 50 | 1094 | 1318,5 | 1449 | 2453,5 | 3886,5 |
| B | 250 | 2157 | 2406,5 | 2650,5 | 6344 | 8756 |
| B | 50 | 1020 | 1179 | 1325 | 2350,5 | 3265 |

Den nya menyfrågan var bland de sista REST-svaren på 991 av 1 000 sidor med B vid 250 samtidiga kundlistor. Medianen av p95 för starttiden var 1 490,5 ms efter att HTTP-hanteraren tog emot begäran. För anropets egen varaktighet var motsvarande värde 290,5 ms. Mät väntan före frågan och rendering efter sista databassvaret var för sig. Lägg inte ihop percentilerna.

## Upprepade läsningar

Med B kördes dessutom åtta par av 250 samtidiga kundlistor. Inför varje par väntade vi 6,5 sekunder, gjorde 24 uppvärmningsläsningar och väntade 0,5 sekunder. Efter första steget i paret användes två pauser om 200 ms runt insamlingen av statistik före nästa steg. Appens anslutningar mättes på samma maskin som klienten som skickade de lokala begärandena. Även mellanliggande tjänster kan ha påverkats av pauserna. Provet isolerar därför inte enbart anslutningens kostnad.

| Median av åtta steg | Nya anslutningar | Före Node p95 | I Node p95 | HTTP p95 | Extern styrning p95 |
|---|---:|---:|---:|---:|---:|
| Första läsningen | 224,5 | 788,5 | 2 281,5 | 2 423,5 | 2 673 |
| Upprepad läsning | 1 | 77 | 2 450,5 | 2 551,5 | 2 615,5 |

Alla 4 000 läsningar i parprovet gav rätt innehåll. Färre nya anslutningar sammanföll med kortare väntan före Node. Den upprepade läsningen tog längre tid mätt på appmaskinen i sju av åtta par. Inget steg klarade två sekunder. Enbart återanvändning av anslutningar räcker alltså inte för att nå målet i denna miljö. [App](underlag/upprepad-app-170.tsv) · [Styrning](underlag/upprepad-styrning-170.tsv) · [Arbetare](underlag/upprepad-steg-170.tsv). Båda tillfälliga testmaskinerna stoppades.

## Menyn och bokslutsåtkomsten

[Layouten](../../../app/(dashboard)/layout.tsx) använder [den samlade frågan](../../../supabase/migrations/20261231171500_agency_navigation.sql) på kundlistan efter bekräftad bolagsåtkomst och byråtillhörighet. Funktionen läser företagsuppgifter, menybehörigheter och engångsköp i samma ögonblicksbild med anroparens rättigheter. Den anropar de befintliga funktionerna för företagsuppgifter och menyåtkomst. Periodköp prövas fortfarande av samma kod som tidigare. En låst destination kräver fortfarande sin egen kontroll.

Om den nya funktionen saknas eller ger fel, fel bolag, dubbla eller oönskade koder eller ogiltiga köp används de tidigare läsningarna. 35 [layoutfall](../../../lib/agency/__tests__/directory-layout.test.ts) och två [databasfall](../../../tests/pg/agency-navigation.pg.test.ts) föll före ändringen och godkändes efteråt. Testerna omfattar tre perioder, ej tilldelat köp, utgångna, framtida och återkallade köp, abonnemang med utgånget köp, rätt bolag samt återkallad byrååtkomst.

## Mätning

Samma [miljö och arbetslast som i omgång 169](slutprov-omgang-169.md). I samma testbygge med de2d7dd2 växlade en tillfällig fil mellan A med separata uppslag och B med samlad meny. 250 inloggade konsulter, 100 kundbolag, 100 120 verifikationer, sex Next-processer och PostgreSQL 18. Appmaskinen hade åtta virtuella processorer och 16 GB minne, styrmaskinen fyra och 8 GB. Båda i Frankfurt. Varje fas i ABBAABBA började med 24 uppvärmningsläsningar utanför mätningen. Därefter 250 samtidiga kundlistor och sedan 50 användare per lista för kundbolag, kundfakturor, leverantörsfakturor, kontoplan och verifikationer.

[App](underlag/menydata-app-170.tsv) · [Styrning](underlag/menydata-styrning-170.tsv) · [Arbetare](underlag/menydata-steg-170.tsv) · [Anrop](underlag/menydata-anrop-170.tsv). Kontrollera med `python3 tests/audit/agency-process.py`. SQL och CPU gäller stegets alla 250 läsningar. Den blandade lastens databasvärden upprepas på fem rader och räknas bara en gång. Styrmaskinen fick mätresultaten medan hela svaret lästes på appmaskinen. Inga samtidiga skrivningar eller exporter. Mätning av hela sidan i extern webbläsare återstår.

## Å1 och KÖP-5 · två fel i kassan

- Vid en provperiod kunde betalt med beloppet noll visas som okänd betalning. [Betalningssidan](../../../app/(dashboard)/settings/billing/page.tsx) kontrollerar både betalt belopp och kassans slutbelopp vid status paid. [Returproven](../../../tests/unit/subscription-change.test.ts) täcker också en gammal avbruten flik och motsägelsefulla belopp.
- När [kassan](../../../app/api/billing/checkout/route.ts) inte kunde spara uppgifterna kunde reservationen släppas efter ett svar som bara angav att en länk gått ut. Nu krävs rätt referens, rätt kund och en utgången, obetald kassa. [Proven](../../../app/api/billing/checkout/__tests__/route.test.ts) omfattar engångsköp och abonnemang.

16 av 26 nya betalningsprov föll före ändring b355579d. Alla 26 passerade efteråt. F19 i [navigeringsprovet](../../../tests/unit/economy-navigation.test.ts) tog 6,77 sekunder och överskred tidsgränsen i en körning. Alla fyra fall klarade omprovet och tre ytterligare körningar utan ändrad tidsgräns. Ingen säker orsak fastställd.

Å1 kräver fortfarande [direktprov och säljarens momsunderlag](slutprov-omgang-163.md). Inga produktionsändringar, skarpa betalningar eller inlämningar.

## Samlad verifiering

583 betalningsprov, 101 layoutprov, 55 + 121 PostgreSQL-prov, sju webbläsarprov och 23 prov av lastverktygen godkända. Typkontroll, kodkontroller och funktionspolicy godkända.
