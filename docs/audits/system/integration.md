# Lön, flöden och API

**Fjärde omgången · 26 december 2026 · 1b1bee5**

**Avvakta med godkännande.** En sparad sjukdag kunde gå till granskning utan avdrag. När vi klickade på Beräkna igen drogs samma belopp två gånger. Dessutom försvann tidigare registrerad tid vid avvisade ändringar. Stoppa berörda lönekörningar före godkännande tills grundlön, rader, lönespecifikation, bokföringsförslag och betalningsunderlag stämmer per person.

[791 steg](underlag/fort-prov.tsv) · [636 metoder](underlag/fort-metoder.tsv) · [50 svar mot OpenAPI](underlag/fort-kontrakt.tsv) · [Knappar före klick](underlag/fort-reglage.tsv) · [Vyer och omprov](underlag/fort-vyer.tsv) · [Sök i resultat](underlag/index.html)

I tabellen **Lön, flöden och API** går det att söka på provnummer. Välj **Avvikelse** i listan Visa för att isolera felen. Varje rad anger mål, utfall och vid anrop även HTTP-metod, väg och tid. En avvikelse kan ge flera röda rader. De 77 avvikelserna omfattar även hypoteser om exempelvis arbetstid och avtalsvillkor. Prioriteten avser konsekvensen i labbet. Hur många kunder som berörs i drift är okänt.

| Provserie | Godkända | Avviker | Blockerade | Vad serien följer |
|---|---:|---:|---:|---|
| SCREEN | 19 | 4 | 0 | Löneutkast, webbläsarklick, ändrad frånvaro och ny granskning mot SQL |
| PAYROLL | 133 | 27 | 3 | Tid, anställning, förmåner, skatt, lönerader, betalspärrar, PDF och KU10 |
| TRANSACTIONS | 86 | 11 | 0 | Bankrader, bilagor, dubbletter, regler, tillgångar och valutaförslag |
| PLANNING | 140 | 15 | 0 | Leveranser, skattehändelser, kalender, mallar och inställningar |
| REGISTRY | 60 | 10 | 2 | Bläddring, förhandsvisning, skapa, upprepa, ändra, söka, arkivera och gruppimport |
| PREVIEW | 22 | 5 | 0 | Validering av ekonomiska handlingar före bokföring |
| READ | 65 | 5 | 0 | v1, inklusive 14 rapporter och två filformat |
| DETAILS | 64 | 0 | 0 | Ekonomidetaljer, dokumentmetadata, historik och 44 lokala omdirigeringar |
| HELP | 120 | 0 | 0 | Sex kategorier, alla 22 ord upp och ihop, sök och rensa vid 1440 och 390 px |
| **Summa** | **709** | **77** | **5** | 453 registrerade HTTP-svar på 179 olika metod- och vägkombinationer, varav 161 tillkom |

## Lön från kalender till lönebesked

| Händelse i webbläsaren | Brutto i vyn och SQL | Kontroll |
|---|---:|---|
| Beräkna september för en månadsanställd med sidoinkomst | 21 000 kr | Rätt före ändring |
| Öppna personen, välj 15 september, Frånvaro, Spara, gå tillbaka och välj Till granskning | 21 000 kr | En sparad sjukdag på 8 timmar saknar effekt. HTTP 200 vid granskning |
| Tillbaka till utkast, Beräkna | 19 449,24 kr | En lagrad karensrad på −775,38 kr ger 20 224,62 kr om den räknas en gång |
| Förhandsgranska | Vyn öppnas | Bokning, betalfil och AGI saknas i SQL, som väntat |

**F27 · P0 · Dubbelt sjukavdrag.** SCREEN-007–020 och PAYROLL-099–104 visar samma avvikelse med två olika anställningar. Efter en andra sjukdag med ytterligare −200 kr blev brutto 19 049,24 mot 20 024,62 kr. [Härledningen](../../../lib/salary/derive-absence-line-items.ts) sätter flaggan för bruttolöneavdrag på sjukraderna. [Beräkningen](../../../lib/salary/calculation-engine.ts) rad 340–355 och 383 tar med både den negativa frånvaron och ett extra avdrag. Ge varje rad en enda effekt på brutto. Kontrollera en och två sjukdagar, karens över periodskifte och övriga avdrag mot oberoende lönefacit. Här kontrollerades hur många gånger den sparade raden räknades, inte karensformeln mot alla kollektivavtal.

**F28 · P0 · Inaktuellt underlag kan granskas.** SCREEN-010–012 och PAYROLL-073–074. Efter en bonusändring från 500 till 800 kr visade SQL grundlön 21 000, bonus 800 och brutto 21 500 i granskningsläget. Ny beräkning gav rätt 21 800. [Vyn](../../../app/(dashboard)/salary/runs/[id]/page.tsx) rad 608 tillåter granskning när brutto är skilt från noll. [Statusbytet](../../../app/api/salary/runs/[id]/review/route.ts) tog emot det gamla beloppet. Markera beräkningen som inaktuell vid varje underlagsändring. Kontrollera versionen även när servern granskar eller godkänner och prova samtidiga ändringar i två flikar.

**F29 · P0 · Nekad ändring raderar tidigare tid.** PAYROLL-019–026. Utgå från fyra timmar arbete och åtta timmars ledighet. Ändra arbete till 17 timmar eller ledighet till 21 i separata prov. Båda ger 409 men ursprungsposten försvinner. Även vid gruppsvaret 207 försvann passet på konfliktdagen. [Arbete](../../../app/api/salary/employees/[id]/worked-hours/route.ts) rad 92–112, [grupp](../../../app/api/salary/employees/[id]/worked-hours/batch/route.ts) rad 46–73 och [frånvaro](../../../app/api/salary/employees/[id]/absence/route.ts) rad 90–112 raderar före insättning. Gör validering och ersättning atomisk per berörd dag. Jämför hela ursprungsraden efter avvisning, också vid samtidiga försök.

**F30 · P0 · Raderade underlag påverkar fortsatt lön.** PAYROLL-059–064 och 129–131. Efter rensning av sista passet fanns sju timmar à 200 kr kvar efter omräkning, med 1 400 brutto, 420 skatt och 980 netto. När enda personen togs bort låg 1 400 kvar i totalen. Borttagen cykelförmån på 200 kr lämnade en rad och 6 360 i skatt mot 6 300. [Omräkningen](../../../lib/salary/run-calculation.ts) rad 395, 500, 549–552 och 620–623 behöver skilja manuella timmar från tömd kalender. Bevara ursprunget för härledda rader när källan försvinner. Prova noll, en, flera, sista borttagna och upprepad omräkning. Töm endast rader som beräkningen äger.

**F31 · P1 · Förhandsvisning och lönebesked skiljer sig.** PAYROLL-104, 109, 117 och 146–150. Förmån 100 kr gav 21 100 debet och 21 000 kredit. Nettolöneavdrag gav 21 000 respektive 20 500. Lönebeskedets PDF visade manuellt ändrad skatt 6 100 och netto 14 900. [Verifikationsförslaget](../../../app/api/salary/runs/[id]/preview/route.ts) rad 51–90 visade 6 300 och 14 700 samt ursprunglig arbetsgivaravgift 6 598,20 efter ändring till 6 500. Använd samma beräknade underlag för visning och bokning. Kräv lika debet och kredit per verifikation och samma skatt, avgift och bankbelopp i alla dokument. Felen avser förslag. Ingen obalanserad verifikation bokfördes i provet.

**F32 · P1 · VAB och föräldraledighet ger 500.** PAYROLL-081–086. Båda försöken att lägga in åtta timmar gav fel i loggningen av specifikationsnummer. Inga dagar sparades. Följ [triggern och loggningen](../../../supabase/migrations/20260517135000_skatteverket_audit_franvaro_lock.sql) rad 104–136 med en vanlig testanvändare. Kontrollera aktuell databasdefinition före rättning. Bevara loggkravet. Prova två dagar med samma månad, omförsök och återtag samt kontroll av AGI. Beräkningen av de två frånvarotyperna är blockerad.

**F33 · P1 att utreda · Tid och anställningsvillkor.** PAYROLL-015, 029, 045, 065 och 093–094. Pass med 18–22 sparades utan start- och sluttid både separat och i grupp. Verifiera förväntad hantering av OB. Tjänstledighet fyra och åtta timmar gav båda 1 000 kr avdrag. Antagandet om 500 kr för halv dag behöver bekräftas mot arbetsschema och avtal. [Härledningen](../../../lib/salary/derive-absence-line-items.ts) rad 348–351 räknar poster. Byte från timlön till månadslön krävde skattetabell tills redan sparad sidoinkomst angavs på nytt. Validera hela det sammanslagna anställningsunderlaget vid ändring. Den 31 september som utbetalningsdatum gav 500. Avvisa ogiltiga kalenderdagar före lagring.

## Bank, underlag och regler

**F34 · P1 · Valutan försvinner i matchningsförslaget.** TRANSACTIONS-091. Leverantörsfaktura 125 EUR, kurs 11 och bankuttag 1 375 kr gav 125 på 2440 och 1930 i [matchningsförslaget](../../../app/api/transactions/[id]/match-supplier-invoice/preview/route.ts) rad 158–168. [Dialogen](../../../components/transactions/InvoiceMatchDialog.tsx) rad 660–678 anger SEK. Debet och kredit balanserade men båda var 1 250 kr för låga. Använd bokfört SEK-värde och betalningens SEK-belopp. Hantera kursdifferensen separat. Prova samma kurs, ändrad kurs och delbetalning. DETAILS-015–018 gäller en annan vy där belopp anges i fakturavalutan. Slutlig kontering av EUR-matchningen provades inte.

**F35 · P1 · En bortkopplad bilaga ligger kvar i inkorgen.** TRANSACTIONS-079–087. Koppla A, ångra och koppla B. Transaktionens dokumentfält töms men inkorgen pekar på A. Nästa koppling svarar 200 trots olika länkar. Även direkt utbyte lämnar kvar den gamla kopplingen. Återanvändning gav 409 trots noll kopplade transaktioner. Ändra båda sidor i samma databasoperation i [bilageflödet](../../../app/api/transactions/[id]/attach-document/route.ts) och prova ny koppling, utbyte och konkurrerande dubbelval. Underlaget bestod av lokala dokumentmetadata.

**F36 · P1 · Noll ersätts med standardvärden.** TRANSACTIONS-058–060. [Skapa konteringsregel](../../../app/api/bookkeeping/mapping-rules/route.ts) rad 40, 44–45 och 52 ersatte noll i prioritet, sannolikhet och båda beloppsgränserna med 10, 0,9 och två tomma värden. Regeln föreslogs för 125 kr trots tak 0. Hantera saknat värde och talet noll separat. Prova negativa belopp, exakt gräns och ett öre över. Om noll är otillåtet ska det stå i formuläret och avvisas innan regeln sparas.

**F37 · P2 · Oväntade förslag och tom beskrivning.** TRANSACTIONS-011 och 068–069. Mobiltelefon föreslogs som fordon och taklampa som fastighet. Avgränsa [nyckelorden](../../../lib/accounting-rules/asset-classification-engine.ts) och lägg till motexempel för sammansatta ord. Enbart blanksteg gav 201 vid skapande och 400 vid ändring. Använd samma normalisering i båda fallen.

## Kalender, deadlines och mallar

**F38 · P1 · Ångra kan slutföra en post.** PLANNING-069–070 och 089–096. Två begäranden om öppet läge i följd markerade posten som färdig. Efter bekräftelse och återöppning kunde en post vara både öppen och i slutstatus confirmed utan giltiga nästa steg. [Klienten](../../../app/(dashboard)/deadlines/page.tsx) skickar önskat läge. [Servern](../../../app/api/deadlines/[id]/complete/route.ts) växlar. Sätt uttryckligt tillstånd och håll status, färdigmarkering och sluttid samstämmiga enligt [statusreglerna](../../../lib/deadlines/status-engine.ts). Prova dubbelt klick, omförsök och Ångra efter manuell återöppning.

**F39 · P1 · Skatteuppgifter går förlorade.** PLANNING-007–014 och 023–024. [Skapandet](../../../app/api/deadlines/route.ts) rad 74–90 lämnade skattetyp, skatteperiod, rapporttyp och rapportperiod tomma både i SQL och vid omläsning. Tom rubrik nekades vid skapande men gick att spara vid ändring. Den 29 februari 2031 och 09.60 gav var för sig 500. Använd gemensam kalender- och titelvalidering för skapa och ändra. Kontrollera alla fyra fälten i svaret, databasen och kalendern.

**F40 · P2 · Kalenderurval och mallordning.** PLANNING-038, 047, 121 och 125. Kalendern skrev ut `#null` för ett onumrerat utkast och tog med en vanlig leverans vid valet Skattedeadlines. Stäm av etiketten mot [urvalet](../../../lib/calendar/ics-generator.ts) och visa utkast med läsbar beteckning eller uteslut dem. Tidpunkterna stämde vinter och sommar. [Bokföringsmallarna](../../../app/api/settings/booking-templates/route.ts) rad 107–116 visade den äldst använda först i två olika prov mot SQL. Sortera senast använd först med stabil ordning vid lika tid.

## Integrations-API och publicerade svar

**F41 · P0 för integrationer · Bolagslistan ger 500.** READ-005–007. Den tillfälliga lokala klienten hade rätt att läsa bolag. Listan gav internt fel men hämtning av det redan kända testbolaget gav 200 och rätt id. [Den gemensamma hanteraren](../../../lib/api/v1/with-api-v1.ts) rad 362–364 läser companyId från parametrar som saknas på den statiska listvägen. Loggen visar fel vid just den läsningen. Hantera vägar utan parametrar. Prova listan över HTTP på ett riktigt Next-bygge, välj ett returnerat bolag och kontrollera att dess detaljer går att läsa.

**F42 · P0 · Kund- och fakturafelen finns även i v1.** READ-015, 033–034, REGISTRY-061–070 och PREVIEW-011–012. Lokal PostgreSQL rapporterade 42703 för saknade kolumner. [Kundlistan](../../../app/api/v1/companies/[companyId]/customers/route.ts) rad 56 läser `default_payment_terms`, [kundkortet](../../../app/api/v1/companies/[companyId]/customers/[id]/route.ts) rad 59 och [fakturadetaljen](../../../app/api/v1/companies/[companyId]/invoices/[id]/route.ts) rad 63 läser `address_line2`. [Nytt utkast](../../../app/api/v1/companies/[companyId]/invoices/route.ts) rad 425 läser `vat_number_validated`. En faktura kunde listas och dess PDF hämtas trots fel på detaljen. Kundskapande gav 500 och gruppsvaret 200 innehöll två avvisade kunder av två. Samordna fältmappningen med F01–02. Kontrollera varje delresultat och antalet lagrade rader även när gruppen ger 200. Jämför först med rätt produktionsschema med läsbehörighet.

**F43 · P1 · Bekräfta efter förhandsvisning skapar ingen post.** REGISTRY-017–023, 043–049 och 063–067. Skapa först en förhandsvisning med `dry_run=true`, skicka samma kropp igen utan flaggan med samma `Idempotency-Key` enligt [anvisningen](../../../lib/api/v1/dry-run.ts) rad 6–13. Artikel, leverantör och kund gav alla 200, markering för återspelat svar och ännu en förhandsvisning. SQL gav noll nya poster. [Hanteraren](../../../lib/api/v1/with-api-v1.ts) rad 442–454 och 487–498 återanvänder resultatet. Vid ett separat direkt skapande av artikel och leverantör gick vanligt omförsök bra, med samma id och en enda rad. Hantera validering och verkligt skapande separat. Testa förhandsvisning, bekräftelse, dubbel bekräftelse och förlorat svar. Behåll kravet på högst en riktig skrivning.

**F44 · P1 · Förhandsvisningen godtar ofullständiga verifikationer.** PREVIEW-003–008 och 023–025. Debet 100 och kredit 90 avvisades. Ett konto som saknades i SQL och ett datum 2025 i vald period 2026 fick däremot 200. [Skapandets beskrivning](../../../app/api/v1/companies/[companyId]/journal-entries/route.ts) lovar kontroll av konto och datum. Vid rad 305 framgår att kontouppslag lämnas till senare. Dela validering med bokföringsmotorn och prova dagarna före och efter periodens gränser. Två identiska bankrader med samma externa id i en förfrågan gav prognosen två importer och noll dubbletter. Kontrollera både redan lagrade rader och tidigare rader i samma fil i [prognosen](../../../app/api/v1/companies/[companyId]/transactions/ingest/route.ts). Faktisk dubbelimport är inte visad.

**F45 · P1 · Genererade API-klienter får andra svar än schemat beskriver.** De 123 dokumenterade metoderna och vägarna stämde i grundprovet. Nu jämfördes även [50 GET-svar](underlag/fort-kontrakt.tsv) mot den lokala OpenAPI 3.1-filen från samma bygge.

| Utfall | Antal | Slutsats |
|---|---:|---|
| HTTP 200 med JSON och regler i schemat | 31 | Alla 31 fullständiga svar saknade minst ett obligatoriskt fält där schemat placerade det. Enbart innehållet i data klarade 4 av 31. |
| HTTP 200 med öppet JSON-schema | 12 | Schema utan kontrollerande villkor ger inget kvitto på korrekt struktur. |
| HTTP 200 med fil | 2 | PDF-signatur hittades. SIE innehöll verifikationer men [rutten](../../../app/api/v1/companies/[companyId]/reports/sie-export/route.ts) anger text/plain och skickar application/octet-stream. |
| Övriga svar | 5 | Fyra 500 enligt F41–42. Bankgiro gav förväntat 403 för testbolaget utan tillägget. Ingen bedömning av lyckat bankgiroflöde. |

[Dokumentgeneratorn](../../../lib/api/v1/registry.ts) rad 258–283 beskriver nyttolasten direkt medan [svaret](../../../lib/api/v1/response.ts) innehåller data och meta. För [saldobalansen](../../../app/api/v1/companies/[companyId]/reports/trial-balance/route.ts) används dessutom account_number och separata debet- och kreditfält där schemat anger account, opening_balance och closing_balance. Beskriv hela svaret inklusive listor, paginering, tomma värden, filformat och fel. Kör en genererad klient mot verkliga HTTP-svar i byggtesterna. De 31 träffarna är inte 31 oberoende produktfel.

### Kontroller som begränsar slutsatserna

- **Register.** REGISTRY-016 och 042 följde 13 sidor vardera med upp till 100 rader. 1 202 artiklar och 1 205 leverantörer stämde exakt i antal, unika id och ordning mot SQL i den här körningen. De extra leverantörerna omfattar syntetiska fakturaprov. Webbappens tidigare registerfel F03 kvarstår. Kundlistans sidföljd och efterföljande redigering blockerades av 500.
- **Avstämning.** READ-055 och 063–066. Huvudbok 3001 gav ett konto och 127 rader med 100 kr debet och 12 700 kr kredit, samma som SQL och uttryckligt filtrerad Excel. Saldobalansens alla 16 kontorader stämde. Perioden gav 218 563,08 kr på varje sida. Differensen 10 000 000 kr i utgående balans kommer från ingående balans, där föregående testår fortfarande är öppet och resultatet inte har förts till eget kapital. Gör om kontrollen även med avslutat år. Här finns inget belägg för obalanserade periodverifikationer.
- **Betalningar.** PREVIEW-015 och 020 visade 50 betalt och 75 kvar för både kund och inköp. Det säger inget om verklig bokning i F10. Före och efter serien var antal och summerade radversioner oförändrade i fem kontrollerade tabeller. Detta fångar vanliga tillägg och ändringar men är ingen fullständig databasjämförelse.
- **Svarstid.** READ-060 tog 89 074 ms för SIE. En annan körning bröts efter 90 sekunder. Mät databasfrågor, serialisering, minne och överföring var för sig. För 117 löneanrop var p95 270 ms, för 81 transaktionsanrop 145 ms och för 92 planeringsanrop 91 ms. Tiderna gäller enskilda blandade anrop i delat labb och ska inte användas som kapacitetslöfte.
- **Extern gräns.** DETAILS-021–064 verifierade 308 och exakt destination för 44 lokala dokumentationslänkar. Inga externa mål följdes. Omdirigeringarna sker före respektive rutt och har därför inte lagts till i metodtäckningen. Lagring, OCR, riktiga avtal, myndighetskvittenser, e-post, externt BankID och bankfiler med giltiga betaluppgifter återstår. Inga riktiga meddelanden, myndighetsärenden eller pengar skickades.

## Knappar på dator och mobil

[352 vyer med roll och bredd](underlag/fort-vyer.tsv) gav 284 öppnade vyer, 48 omdirigeringar, 18 externa mål och två avbrutna visningar. Båda avbrutna visningarna, /chat och /settings/skatteverket, omdirigerades vid omprov. Grundomgången mätte 2 107 synliga reglage. Playwright kontrollerade om ett klick eller ett tryck skulle nå reglaget utan att utföra handlingen. Resultatet gäller vid mättillfället. Inaktiva knappar kan vara korrekta, exempelvis när ett obligatoriskt fält är tomt.

| Reglage | Nåbara | Inaktiva | Tidsgräns | Byttes under mätningen |
|---|---:|---:|---:|---:|
| Samtliga i urvalet | 1 651 | 230 | 220 | 6 |
| Därav knappar | 1 365 | 230 | 204 | 2 |

Vid [omprov av 31 vyer](underlag/fort-omprov.tsv) centrerades reglagen och tidsgränsen höjdes från 2,4 till 6,5 sekunder. I de 29 vyer som öppnades var 397 reglage nåbara och 49 inaktiva. För 63 av de 226 ursprungliga hindren gick det att entydigt identifiera samma reglage i omprovet. Alla 63 gick att nå. Resterande 163 saknar säker koppling mellan mätningarna, bland annat upprepade Öppna på byråsidan. Det går inte att avgöra om centreringen, väntan eller lasten påverkade resultatet mest. Följ upp F23 på fysiska enheter utan automatisk centrering.

Håll isär dessa mätningar, de [461 tidigare UI-stegen](underlag/ui-klick.tsv) och de nya riktade proven SCREEN och HELP. Olika roller, rader och skärmstorlekar upprepar samma funktion. En nåbar knapp säger inget om huruvida knappen sparar rätt belopp. Även mobil och dator ska provas med felmeddelande, avbrott, försök igen och omläsning för respektive affärsflöde.

## Nästa beslut

1. **Lön och bokföring.** Återskapa F27–32 och F10 på en återläst testkopia med dubbla omförsök. Stäm av per person och konto från rådata till fil. Bekräfta F33 med löneansvarig.
2. **Register och integrationer.** Jämför produktionsschemat med migrationerna, rätta F01–02, F11 och F41–45 och prova registrering till betald faktura utan förinlagda utkast. Verifiera att inga leverantörskvittenser saknas efter omförsök.
3. **Bank och administration.** Kontrollera sparade länkar åt båda håll, avstämning i SEK och kalenderstatus enligt F34–40. Kör samtidigt om alla P1 i tidigare rapporter samt öppna prov i [flödesmatrisen](matris.md).
4. **Täckning.** 348 av 636 exporterade metod- och vägkombinationer har dokumenterade svar. 244 har minst en uttrycklig jämförelse, även vid förväntad avvisning eller fel. 104 har endast svar och 288 saknar separat svar i sammanställningen. I [sökverktyget](underlag/index.html), välj Samlad metodtäckning och filtrera på Saknar svar eller Enbart svar. I [metodtabellen](underlag/fort-metoder.tsv) finns samma uppgifter i Totalt svar och Jämförelser. Prova med dokumenterade indata och kontroll av sparat tillstånd i rätt testmiljö. Kör schemalagda jobb med kontrollerad tid och ersätt externa leverantörer med deras testmiljöer.

[Slutkontroll i SQL](underlag/fort-kontroll.txt) omfattade 100 140 bokförda och vända verifikationer med 300 412 rader i huvudbolaget. I hela det syntetiska labbet var motsvarande antal 100 146 och 300 426. Debet och kredit var vardera 12 719 313,08 kr, samma som vid tidigare återläsning. Ingen verifikation hade för få rader eller olika sidsummor. Fel konto eller belopp kan fortfarande balansera, som F34 visar.

Produktkoden lämnades orörd. Testbolaget innehåller syntetiska bankrader, fakturor, dokumentmetadata, arkiverade registerposter och inaktiva anställningar efter omproven. Testutkasten för lön städades och varje tillfällig integrationsklient avslutades med kontroll i SQL. Vid nytt prov används en ny isolerad kopia. Versionen av den skarpa databasen kunde fortfarande inte bekräftas.
