# Bokslut, lön, köp och digital inlämning den 30 december 2026

Utgångspunkt `de48a8b`. [Återstående slutprov](slutprov.md) gäller fortsatt. Skrivningar gjordes lokalt och i Stripes testläge. Inga köp, myndighetsinlämningar eller driftändringar genomfördes.

## Det äldre bokslutsstoppet Å2

**Den historiska feltexten går att återskapa.** Den enda raden med YE_NOT_READY matchade ord för ord en framgångstext i det äldre SQL-flödet. Den bekräftar ett importerat SIE-saldo och säger att ingen ny verifikation skapats. Sex underlag för samma period var bekräftade före försöket. Ingen av de observerade underlagsraderna hade senare ändringstid. Uppgifterna identifierar inte vilket konto eller belopp som avvek.

I [PostgreSQL-provet](../../../lib/core/bookkeeping/__tests__/year-end-historical-support.pg.test.ts) bokfördes 11 250 kr på 1510 och SIE-saldot bekräftades. Ytterligare 11 250 kr bokfördes. Kontrollen redovisade differensen −11 250,00 och spärrade stängning. Trots detta fick användaren samma bekräftelsetext som i det äldre stoppet. SQL valde meddelande från det äldre godkännandet utan att väga in dagens differens.

- [Migration 567](../../../supabase/migrations/20261230004500_year_end_workpaper_difference_message.sql) prioriterar avvikelsen vid minst ett öre för tidigare avstämda, godkända, externt verifierade och manuellt justerade underlag. Konflikt efter ny import har fortfarande företräde. En jämförelse mot definitionen i 20260924100000 visar en enda ny gren för meddelandet. Belopp, spärr, företagskontroll och journal är oförändrade.
- Första körningen gav en underkänd och fem godkända kontroller i filen. Efter migrationen gav fyra bokslutsfiler 43 godkända prov. Kontrollvyn och databasspärren anger nu samma avvikelse. Det är ett reproducerat fel i beskedet. Historiskt huvudboksläge vid själva försöket behöver fortfarande styrkas.
- I det nyare avtalet för stängning skickar databasen de blockerande kontrollernas koder i DETAIL. Tjänsten sparade bara MESSAGE. Två prov föll före rättning. Nu sparas kända kontrollkoder i den tekniska felraden, inklusive fx_revaluation. Fritext och okända fält från DETAIL kopieras inte. Tre enhetsfiler gav 47 godkända prov.

**Det andra försöket, YE_UNKNOWN, gällde en saknad databasfunktion.** Den historiska felraden matchade anropsformen `digest(bytea, unknown)` under steget executing. Inga tidigare kursrader hittades för perioden. Den senare lyckade stängningen saknade omvärderingsverifikation.

[Omvärderingsprovet](../../../lib/core/bookkeeping/__tests__/year-end-atomic-close.pg.test.ts) körde definitionen ur 20260720130000 under ett tillfälligt funktionsnamn i en transaktion som rullades tillbaka. Med tillägget pgcrypto i schemat extensions och äldre sökväg public uppstod SQLSTATE 42883 med samma funktionssignatur, även när inga valutaposter fanns. Den aktuella funktionen med sökvägen från 20260731163000 lyckades med samma indata utan att skapa verifikation. 16 av 16 prov gick igenom i filen. Det nya provet ingick inte i de tidigare 43.

Båda historiska försöken följdes av stängning för rätt period. De tre relevanta migreringarna i liggaren har samma tillämpningstid, senare än det första försöket. Tidpunkten kan därför inte användas som bevis för exakt driftsatt kod vid felet. Ingen gammal felrad har skrivits om.

## Digital årsredovisning D2

Sju underkända prov före rättning i [tillägget](../../../extensions/general/bolagsverket/__tests__/index.test.ts) och [tjänsten](../../../extensions/general/bolagsverket/__tests__/submission-service.test.ts) följdes av 59 godkända prov i tre filer.

- Ett läsfel för företagets miljö stoppar processen. Ett fel vid hämtning av en prenumeration skiljs från avsaknad av prenumeration. Felaktigt tidsfilter avvisas.
- En lagrad uppladdning förblir uppladdad även när aviseringen inte kunde bekräftas. Bekräftelse på prenumeration kräver en sparad rad. Vid oklar uppladdning hänvisas användaren till kontroll av ärendet.
- Vyn uppgav att status hade uppdaterats vid simulerat HTTP 503. Nu krävs ett giltigt antal ändringar och lyckad omläsning av historiken. Noll ändringar får ett eget besked. Tidigare validering, avtal och kvitto följer inte med vid årsbyte.
- [Chromium](../../../tests/audit/annual-poll.mjs) vid 390 och 1 280 px blockerade extern trafik och visade inlämningspanelen endast i testets tillfälliga kopia. Produktens spärr är kvar. [Sju lokala statusfall](../../../tests/audit/annual-status-regression.sh) gick igenom med PostgreSQL, inklusive avslutad utan registrering. Ett oberoende v2-kvitto återstår.

## Lön F100, F101, L1 och R2

- [LB-generatorn](../../../lib/salary/payment/bg-lb-generator.ts) kunde skriva 251231 som skapandedag när klockan var 00.01 i Sverige den 1 januari 2026. Båda huvudena följer nu svensk dag. Direktanrop kunde omvandla ett negativt skattebelopp till positivt. Generatorerna avvisar bland annat bråkdelar av ören, ogiltiga kalenderdagar och icke ändliga tal. Löner med noll eller negativt netto hoppas som tidigare över.
- 92 av 92 prov godkändes i fyra filer med tidszon America/New_York. Ett skattefall gav 12 898 kr utan justering, 12 698 kr efter enbart skattejustering, 12 800 kr efter enbart avgiftsjustering och 12 600 kr med båda. Historiska körningar behöver kontrolleras mot dåvarande omsättningsklass och faktisk bankdag.
- Fyra tidigare godkända felaktiga AGI-kombinationer gav efter ändring 409 utan skrivning. Mottagare och specifikationsnummer FK570 kontrolleras mot tidigare uppgift vid rättelse och borttag. Giltigt borttag FK205 gav noll i skatt, avgift och brutto i provet.
- Manuell kvittenshämtning valde tidigare första svaret. Nu används [gemensamt urval](../../../lib/salary/agi/receipts.ts) för schemalagd och manuell kontroll. Omvänd ordning gav samma kvitto. Ingen träff ger vänteläge och mer än en möjlig kvittens kräver avstämning. 119 godkända AGI-prov i sex filer. Skatteverkets svar simulerades.

## Engångsköp och abonnemang KÖP-6 och KÖP-8

Fyra riktade prov föll innan ändringen. 51 enhetsprov och 27 lokala [databasprov](../../../tests/pg/stripe-lifecycle-matrix.pg.test.ts) godkändes efteråt.

- Händelsetypen charge.refund.updated för en separat återbetalning tappades. I SQL gav den nu rätt återbetalnings-id, status succeeded och 123 750 öre. Dubblett, alternativ händelsetyp och sen betalning lämnade en köprad, samma återbetalda belopp och indragen åtkomst.
- En identifierad abonnemangsfaktura före företagskopplingen fick tidigare HTTP 200 utan lagrad rad. Nu begärs omleverans. Samma händelse-id efter koppling och en äldre öppen faktura gav en enda betald rad på 125 kr. Kontrollera fall utan företagsmetadata eller utebliven omleverans separat.

## Skrivskyddat omprov mot Nordklarts Supabase

[Kontrollfrågor](../../../tests/audit/remaining-readonly.sql) kördes den 30 december kl. 00.44–00.53 UTC med READ ONLY, tidsgräns och aggregerade svar. Ingen separat Supabase-gren fanns i den valda anslutningen.

- Å1 har fortsatt sju av sju aktuella prisversioner utan prisreferens. Inga fakturarader i den kontrollerade Stripe-tabellen.
- R3 har 493 liggarposter. 20260925142001 saknas fortfarande. R4 har noll avvikande perioder och inbjudningsroller, men båda reglerna saknar formell validering.
- Inga AGI-rader, markeringar för skattens betalfil eller betald skatt, LB-lönefiler enligt filmarkeringen, årsredovisningsversioner eller inlämningsrader hittades. Det utesluter inte externa handlingar eller betalningar.

## Stripe Checkout och moms för Å1

- Efter användarens besked att valfritt testkonto fick användas bekräftade Stripe testläge för Trafexa Nordic AB. Nordklart har ingen egen etablerad testkatalog enligt användaren. Skrivskyddad kontroll av Nordklarts Supabase gav sju aktiva versioner. Samtliga saknade både prisreferens och momskod på tillhörande produkt. Kassan kontrollerar båda. Inga kopplingar i drift ändrades.
- Sökning på sju unika nycklar gav noll träffar. Sju testprodukter med priser och en syntetisk testkund utan e-post skapades. Återläsning med expanderade produkter verifierade belopp i öre, SEK, versionens intervall, aktivt testläge och priser exklusive moms. Se [mätvärden per plan](underlag/stripe-test-75.tsv). Testantagandet txcd_10103001 avser standardiserad molnprogramvara för företag. Det behöver bedömas separat för den faktiska leveransen, inklusive bokslut.
- Stripe avvisade abonnemang med "Received unknown parameter: subscription_data[automatic_tax]". Enligt [Checkout API](https://docs.stripe.com/api/checkout/sessions/create) omfattar sessionens automatic_tax även efterföljande abonnemang. Den ogiltiga dubbletten är borttagen i [klienten](../../../lib/billing/stripe.ts). [Formulärprovet](../../../lib/billing/__tests__/stripe.test.ts) föll före ändring. Efteråt gick 86 prov i fyra filer igenom.
- Med korrigerade parametrar via Stripe-anslutningen öppnades sju obetalda testkassor. Sex abonnemang med 14 dagars provtid hade delsumma noll. Bokslut gav 249 500 öre. Ingen kassa slutfördes. Provet täckte Stripe-delen, inte hela vägen från Nordklarts inloggning till leverans.
- En separat Stripe Tax-beräkning med svensk faktureringsadress och en rad per produkt gav 12 489 kr före moms och noll i moms med orsaken **not_collecting**. Detta visar testkontots beteende. Det fastställer inte rätt skattesats. Om samtliga testleveranser är momspliktiga med 25 procent i Sverige skulle momsen bli 3 122,25 kr. Kontots skatteinställningar är orörda.
- Behåll köpstoppet. Bekräfta säljarens registrering, leveransernas klassificering och förväntad moms i rätt provmiljö. Prova prisflödet med nya utkast i isolerad databas eftersom platform_bind_stripe_price kräver utkast. Använd inga testreferenser i drift. Följ sedan både provtid och köp till faktura, rätt åtkomst, uppsägning och återbetalning. Publicering beslutas separat.

## Koncern och NE för Å3 och B7

- Sex prov på [regelverksbedömningen](../../../lib/bokslut/arsredovisning/framework-assessment.ts) föll före ändringen. Egen koncernredovisning utesluter nu K2 även vid motstridig koncernroll. Första årets koncern tar hänsyn till moderföretagets storlek. Prov täcker också reglerade dotterföretag och motsägelsefull uppgift om tidigare K2 första året. Se [BFNAR 2006:11 punkterna 13–15](https://www.bfn.se/wp-content/uploads/vl-2006-11-gransvarden-kons-2026.pdf), ÅRL 1 kap. 3 § och K2 kap. 1 för tillämplig version. Efteråt gick 209 prov i 18 filer igenom.
- Två nya NE-prov föll. Saknat kapitalunderlag tillät 10 000 kr i R30 trots okänd kvittning enligt IL 33 kap. 7 §. [Förhandsgranskningen](../../../lib/bokslut/enskild-firma/ef-declaration-preview.ts) kräver nu ett värde när sparat belopp ska utnyttjas. Noll kan anges uttryckligen. Vid läsfel för momsinställningar gick 80 kr till R1. [NE-motorn](../../../lib/reports/ne-bilaga/ne-engine.ts) avbryter nu vid läsfel. Omförsök med rätt uppgifter gav 80 kr i R2. Efteråt gick 80 prov i sju filer igenom.
