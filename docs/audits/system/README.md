# Nordklart · Systemgranskning

**26 december 2026 · Version 1b1bee5 · Delvis genomförd · Två lokala stoppfel**

**Godkänn inte en ny installation för skarp fakturering ännu.** Den migrerade databasen saknar två fält som koden alltid försöker skriva. Ny kund ger HTTP 500. Att spara ett fakturautkast för en befintlig kund ger också 500. Det senare felet kvarstår även om man går förbi kundsteget. Produktionsdatabasens schema har ännu inte kunnat jämföras.

[Öppna sökbara resultat](underlag/index.html) · [Prioriterade fynd och rättningar](fynd.md) · [37 områden och nio kedjor](matris.md) · [Ekonomiskt facit och databas](databas.md) · [Prestanda](prestanda.md) · [Kör om testerna](../../../tests/audit/README.md)

## Beslut och åtgärdsordning

| Ordning | Utfall | Föreslagen ansvarig och nästa åtgärd |
|---|---|---|
| 1 | **P0.** Kund och fakturautkast stoppas. F01–02 | Databas och fakturering jämför produktionsschemat skrivskyddat och rättar kontraktet i en separat ändring. Omtesta tom installation och uppgradering. |
| 2 | **P1.** Tre register missar post 1 201. Serie B visar 0 av 60. F03–04 | Register och bokföring flyttar filtrering och räkning före sidindelning. Testa webb, API, väljare och export tillsammans. |
| 3 | **P1.** 69 kodreferenser avviker från lokalt schema. F05–06 | Respektive modulägare börjar med fakturainställningar, årsredovisning och periodval. Bekräfta externa beroenden i testmiljö. |
| 4 | **P1.** p95 för publika anrop steg till 11–12 sekunder lokalt vid 250 användare. F09 | Drift och utveckling mäter köer, autentiserad byrålast och databas i en driftslik testmiljö. |
| 5 | **P2.** Mobilvy, formulär, React och miljökänsliga tester. F07–08 | Gränssnitt och testansvariga prioriterar gemensamma komponenter, datumhantering och stabila testdata. |

## Vad som faktiskt kördes

| Del | Resultat på granskad version |
|---|---|
| Produktionsversion | Vercel visade READY för `dpl_Hc4xyZGNPiJbD6PC5bfZEcjBCbes` med commit `1b1bee5b8696c1cdfb3b826158c851b07a9653dc`. Endast läsning av driftsmetadata och aggregerad statistik. |
| Byggen | Produktionsbygge med 9 aktiverade tillägg och separat kärnbygge med 0 tillägg gick igenom. I kärnbygget gav sex publika vägar 200 och /app 307 utan inloggning. |
| Kodkontroller | Typkontroll, lintgräns, guards, funktionspolicy, skills, proveniens och FAQ passerade. Lint rapporterade 0 fel och 274 varningar. Kontrollerna kördes separat. |
| Enhetstester | 6 563 godkända, 4 underkända och 2 överhoppade av 6 569. Riktat omtest av tre filer gav 21/22. PDF-testet återstod. |
| PostgreSQL | 901/903 passerade i Europe/Stockholm och 903/903 i UTC. 494 migrationer. Samma schema vid tominstallation och uppgradering i tio jämförda grupper. |
| Webbläsare | 136 av 151 sidmallar provade. 105 klarade minst en visning. 416 visningsprov gav 341 godkända, 16 avvikelser och 59 blockerade eller omdirigerade. Dessutom passerade 10 in- och utloggningssteg. |
| Riktade prov | 44 API- och databassteg gav 37 godkända, 6 fel och 1 blockerat. Fem separata UI-prov gav 4 reproducerade sök- och filterfel samt rätt antal kundbolag. |
| Ekonomi | Grunddata med 100 121 verifikationer och 300 363 rader balanserade före och efter lokal återläsning. Senare ombokning, storno, leverantörsfaktura och två delbetalningar stämde mot SQL och rapporter. |
| Belastning | 1 820 HTTP-svar uppfyllde innehållskontrollen. Svarstidskravet föll vid tre nivåer. Alla 411 läsningar av byråvyn stämde, upp till 250 samtidiga förfrågningar med 24 anslutningar. |

## Täckning och begränsningar

[Sidregister](underlag/sidor.tsv) · [Webbprov](underlag/webb.tsv) · [API-prov](underlag/floden.tsv) · [Sökning](underlag/sokning.tsv) · [Testfiler](underlag/tester.tsv) · [Tillgänglighet](underlag/tillganglighet.tsv) · [Databasskillnader](underlag/schemaavvikelser.tsv)

- **Inventerat.** 496 route-filer, varav 481 under /api, med [636 exporterade HTTP-metoder](underlag/metoder.tsv), [26 serveråtgärder](underlag/serveratgarder.tsv), [3 130 möjliga interaktiva kodställen](underlag/kontroller.tsv), [3 381 anropsställen](underlag/anrop.tsv) och [494 migrationer](underlag/migrationer.tsv). OpenAPI 3.1 matchade 123/123 metoder och vägar för v1, exklusive själva specifikationen. Nyttolaster återstår att jämföra. 19 metoder har egna riktade prov i flödestabellen. Övriga kan förekomma i enhetstest eller sidbesök. Inventering är ingen körningsgaranti.
- **Automatisering.** 16 scheman i Vercel har motsvarande rutt. Den sjuttonde cron-rutten hör till ett inaktivt push-tillägg. Ett separat databasjobb för förfallna leverantörsfakturor fanns. Jobben kördes inte skarpt.
- **Visningsprov.** Chromium, Firefox och WebKit provades på 26 publika adresser i tre bredder. Inloggade prov använder Chromium, främst dator samt utvalda mobilvyer. PASS avser den enskilda mätningen. Underanrop med 400 och tillgänglighetsträffar särredovisas även vid öppnad sida. BLOCKED omfattar avsiktliga omdirigeringar och externa dokumentationslänkar. 15 mallar saknar körning och ytterligare 31 saknar godkänd visning. En grön sida innebär inte att formulär, lagring och nästa steg fungerar.
- **Återstår.** Det anslutna Supabase-utbudet innehöll inte Nordklarts projekt. Tidigare uppgifter i projektminnet bekräftar inte dagens schema. BankID, externa betalningar, dokumentlagring, e-post, myndighetskvittens och övriga leverantörskedjor kräver testmiljöer. Full inloggad webblast med 250 användare, samtliga roller, kontroller och varianter återstår. Inga verkliga transaktioner, utskick eller inlämningar har beställts.
- **Ändringsgräns.** Det här arbetet omfattar rapport, lokala testverktyg, syntetiska testdata och projektminne på grenen `audit/nordklart-floden-1b1bee5`. Produktkod, publicering och produktionsdata är oförändrade.

## Villkor för att godkänna granskningen

Avstäm produktionsschemat skrivskyddat. Kräv godkända omtester av F01–04, verifiera aktiva avvikelser i F05 och dokumentera kvarvarande risker med ansvarig och datum. Kör varje återstående steg i [flödesmatrisen](matris.md) med facit och bevis. Följ företag, period, belopp och spår genom hela kedjan. Mät prestanda under representativ last och genomför återställningsprov inklusive filer. Redovisa blockerade steg separat även efter rättning.
