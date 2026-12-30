# Skattekonto, SIE, byrå, årsredovisning och uppsägning

Omprov den 30 december 2026 från `e37e727` till `2e68b10`. Endast en summering lästes i Nordklarts Supabase. Alla skrivprov, ändringar i databasen och provdata hölls lokala. Inga betalningar, inlämningar eller driftsättningar.

## F06 · Skattekonto och matchning

- Två klockprov återgav att en betalning låg kvar som kommande efter svensk midnatt. Listan använder nu Europe/Stockholm. Den 1 april och 1 januari hamnar gårdagens obetalda poster bland förfallna, även när UTC visar föregående dag.
- Sju listprov föll med de gamla läsningarna. En senare sida kunde innehålla en förfallen post, ett andra lika bra verifikat eller en tidigare koppling. Listan läser och kontrollerar alla sidor och svarar med 503 vid ofullständigt underlag. [Listprov](../../../extensions/general/skatteverket/__tests__/skattekonto-list.test.ts).
- I dialogen kunde de 50 första kandidaterna redan vara upptagna. Nu ingår kandidat 51 vid bedömningen och begränsningen till 25 sker efter urval och rangordning. Ett läsfel stoppar sparandet. Makulerade utkast, noll uppdaterade rader och upptagna verifikat ger fel. Ett oväntat skrivfel skiljs från en konflikt. [Matchprov](../../../extensions/general/skatteverket/__tests__/skattekonto-match.test.ts).
- I PostgreSQL lyckades båda försöken att koppla olika transaktioner till samma verifikat. [Migration 568](../../../supabase/migrations/20261230014200_unique_skattekonto_match.sql) inför ett unikt index per bolag och verifikat för satta länkar. Efter ändringen vann ett försök, det andra fick 23505. Efter bortkoppling fungerade en ny matchning. [Databasprov](../../../tests/pg/skattekonto-draft.pg.test.ts).
- Spärren följer Nordklarts nuvarande modell för ett verifikat per skattekontotransaktion. Ett samlingsverifikat med flera separata 1630-rader behöver särskild hantering. Regeln är ett produktbeslut.

**Inför eventuell driftsättning** kör [dubblettkontrollen](../../../tests/audit/skattekonto-links-readonly.sql) på nytt. Nordklarts skrivskyddade svar 01.46.56 UTC visade noll kopplade rader och därmed noll dubblettgrupper. Det fanns inga verkliga kopplingar att jämföra. I båda lokala databaserna stoppade syntetiska dubbletter installationen. Endast de två testkopplingarna per databas togs bort innan omprov. Vid verkliga dubbletter krävs manuell avstämning. Planera ett installationsfönster eftersom indexbygget kan blockera skrivning.

## F17 och F70 · Korta databassvar

[Integrationsproven](../../../tests/audit/openapi-recovery.spec.ts) använde PostgreSQL 17 och lokal PostgREST med `AUDIT_SHORT_PAGES=1` som ger högst 350 rader per svar.

- F06 läste 351 bokade transaktioner, en förfallen och en kommande. En äldre rad uteslöts. Två kandidater gav inget entydigt förslag. Efter sparad koppling återstod en kandidat. Försök att återanvända verifikatet avvisades. Produktåtkomsten simulerades.
- F17 hämtade alla 352 konteringsrader i en SIE-fil. De två sista raderna kunde tidigare utelämnas utan att debet och kredit slutade balansera. Exporten kontrollerar nu antalet rader per verifikation. Fem [enhetsprov](../../../lib/reports/__tests__/sie-counted.test.ts) reproducerade även problem med verifikation 351 och ingående balans via verifikation respektive databasfunktion.
- F70 läste 351 bolag med rätt förstahandsval. [Bolagsproven](../../../lib/access/company.test.ts) täcker även 1 001 bolag, avbrott, dubblett och reservväg när databasfunktionen saknas. Båda byråvyerna hämtar medlemskap i flera steg och delar upp filtren i högst 100 byråer. [Byråprov](../../../lib/agency/__tests__/dashboard.test.ts) täcker 201 medlemskap och kö med 2 001 kunder.
- Antal och nycklar avslöjar många sidfel. Samtidiga ändringar som behåller samma antal kan fortfarande ge data från olika tidpunkter. Listfunktionen för bolag sorterar på skapandetid och har ingen särskiljande nyckel vid lika tid. Bekräfta val och svarstid vid blandad last mot representativa data.

## Å3, Å4 och F140 · Rapport och intyg

Tio nya fall för historik och intyg föll före rättning. Ett elfte visade felaktig generell text om K3. [K2-proven](../../../lib/bokslut/arsredovisning/__tests__/annual-decision.test.ts) och [K3-proven](../../../lib/bokslut/arsredovisning/__tests__/arsredovisning-k3.test.ts) kompletterar [lagunderlaget](plan.md).

- Å4 kräver kopplat jämförelseår för bolag som uppger andra året eller längre historik. Första år i Nordklart ger ingen automatisk befrielse. Motstridiga uppgifter om första år stoppar färdigställandet.
- F140 låter digitala utkast visa att underskrifter och stämmobeslut behöver kontrolleras. Slutversion kräver godkänd förkontroll. Oberoende kontroll av signerat original, intyg och mottagarkvitto återstår.
- Å3 skiljer produktens krav på kassaflödesanalys i sitt K3-utkast från [ÅRL 2 kap. 1 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/arsredovisningslag-19951554_sfs-1995-1554/). K3-valet ensamt innebär ingen generell sådan skyldighet för mindre aktiebolag. K3 behöver färdigställas externt. Bekräfta rätt regelverk, noter och jämförelsetal per bolag och år i båda köpsätten.

## KÖP-8 · Uppsägning och abonnemangsbyte

Fem [prov](../../../tests/unit/subscription-change.test.ts) återskapade hur sen handläggning, avvikande slutdag eller ett periodskifte under handläggningen kunde ge fel period. En begäran i juni behandlad efter förnyelse i juli får inte flyttas tyst till augusti. Systemet kontrollerar samtliga berörda perioder innan en ändring påbörjas och kontrollerar tiden igen inför varje skrivning. Vid stopp får administratören ett avstämningsärende med orsak. Flera ändringar hos betalningsleverantören görs i separata anrop. Kontrollera redan genomförda ändringar och eventuellt krediteringsbehov vid avbrott.

## F127 och F142 · Momsruta 21

[Webbläsarprovet](../../../tests/audit/replay/rc-browser.cjs) återgav ett visningsfel efter rättelse. Rapporten och panelen för Skatteverket hade samma React-nyckel. För april syntes tre versioner av ruta 21 samtidigt med 400, 400 respektive 1 000 kr. Rapporten får nu en separat nyckel vid varje ny hämtning. Efter tillägg av 600 kr syntes en enda rapport, en ruta med 1 000 kr och uppdaterade verifikationsrader med samma belopp. April var fortsatt vald. Testet kontrollerade även blandade skattesatser, varuimport och inaktuellt förslag vid 390 och 1 280 pixlar. Ingen deklaration skickades.

## F05, F111 och spårbarhet

- [Fältjämförelsen](schema-floden.md) förklarar alla tre extra fältparen i den längre av de båda listorna.
- F111 gav två hämtningar av kassakontona. Rapport och kontoväljare delar nu underlag och väljer sparat konto inom rätt bolag före rapportanrop. Vid tre bolag och två skärmbredder prövades bland annat EUR som alternativ, SEK som huvudkonto och borttaget sparat konto.
- [Webbläsarproven](../../../tests/audit/replay/README.md) använder lokala komponenter och simulerade svar. Äldre testdata behövde bland annat rätt kommunår, radnummer i momsfältets etikett och uppgifter om verifikationsbilagor.
- [Registerkontrollen](../../../tests/audit/plan-status.py) kräver nu en spårbar fil i båda beviskolumnerna för vart och ett av 317 ID. Filernas existens bekräftar spårbarhet. [Kvarvarande 22 slutprov](slutprov.md) kräver ytterligare underlag.

## Testresultat

Omprovet av kodversion `2e68b10` omfattade 7 998 av 7 998 godkända enhetsprov i 653 filer. PostgreSQL gav 1 017 av 1 017 godkända i 160 filer efter migration 568. Alla 73 integrationsprov godkändes med lokal PostgREST, liksom fyra särskilda prov med högst 350 rader per svar. Samtliga tolv webbläsarskript godkändes efter omprov av berörda vyer. Bygget med syntetisk konfiguration gav 363 av 363 statiska sidor. Prisuppslaget saknade svar i den miljön. Typkontroll och projektkontroller passerade. ESLint rapporterade tre befintliga varningar för fetchData i andra rapportvyer.

Den första breda enhetskörningen överlappade kodändringarna och hade nio fel i två filer. Båda filerna passerade i det riktade omprovet och i den rena körningen av hela kodversionen. Det första databasprovet före migration 568 hade ett fel där två länkar sparades. Båda testdatabaserna fick samma lokala migration efter dubblettprovet.

Efter export med `python3 tests/audit/plan-status.py --export ..` öppnade `python3 tests/audit/plan-browser.py` samtliga 66 hänvisningar offline vid både 390 och 1 280 pixlar. Provet omfattar även filtrering, stängning med tangentbord, återställning och bibehållen sökning. Hänvisningar i bevisraderna öppnar inbäddade källdokument. Kodfiler och länkar i källdokumentens text läses i projektet.
