# Nordklart · Systemgranskning

**26 december 2026 · Version 1b1bee5 · Grundprov, fördjupning och gränssnittsprov**

**Avvakta med godkännande för skarp drift.** I labbet stoppas nyregistrering före lösenordsvalet. Ny kund och nytt fakturautkast ger HTTP 500. En delbetalning på 50 kr bokförde hela beloppet 125 kr när betalnings-API:t fick enbart belopp och datum. Webbformulärets konteringsrader gav rätt delbetalningar. Produktionsdatabasen har ännu inte kunnat granskas.

[Knappar och flöden F18–26](granssnitt.md) · [Fördjupning F10–17](fortsatt.md) · [Sök i resultat](underlag/index.html) · [Grundfynd F01–09](fynd.md) · [37 områden och nio kedjor](matris.md) · [Databas](databas.md) · [Prestanda](prestanda.md) · [Kör om testerna](../../../tests/audit/README.md)

## Resultat efter tre provomgångar

| Område | Vad vi vet | Kvar att verifiera |
|---|---|---|
| [Knappar och flöden](underlag/ui-klick.tsv) | 461 riktade UI-steg gav 417 godkända, 42 avvikande och 2 blockerade. Huvudbokens export gav 16 konton i stället för ett. | Rätta exporten, utläggets förval, leverantörsformuläret och vägen till Bankgiro. [F18–26](granssnitt.md) beskriver omprov. |
| [Visade reglage](underlag/ui-reglage.tsv) | 16 696 förekomster i 352 mätningar. Av 281 flik- och menyprov passerade 279. Båda FAQ-fallen gick igenom separat i den öppnade dialogen. | Följ varje relevant handling till sparat resultat. Menyer, listrader och samma vy på flera bredder räknas upprepade gånger. |
| [Sidmallar](underlag/sidprov.tsv) | 151 av 151 provade. 114 klarade minst en vanlig visning. | 37 saknar sådan visning. Omdirigeringar och felbilder redovisas separat. Alla lägen och hela kedjor återstår även på öppnade sidor. |
| [HTTP-metoder](underlag/tackning.tsv) | 187 av 636 har dokumenterat svar i riktade prov. 72 jämfördes mot minst ett villkor. | 449 saknar eget svar här. Kontrollera innehåll och sidoeffekter även för metoder med 2xx. |
| [Ekonomi](underlag/fordjupning.tsv) | Kontosumman 125 000 kr för 2025 skulle vara 12 500 000 kr. Tre register är ofullständiga. Serie B visas som tom. | Stäm av mot SQL även vid stora datamängder. Åtgärda F03–04 och F12. |
| [Databas](underlag/slutprov.txt) | 100 146 verifikationer inklusive vända poster och 300 426 rader. Alla 23 kontrollrader matchade efter återläsning. Fem appkontroller passerade på kopian. | Produktionsschema, externa filer och full återställning. |
| [Byrålast](underlag/byralast.tsv) | 250 av 250 kompletta svar i isolerat prov. Den 95:e percentilen var 39,66 sekunder. | Åtta ofullständiga svar med samtidig testtrafik. Testa blandat arbete i driftslik miljö. |

## Rättningsordning

1. Kontrollera schema och driftskonfiguration med läsbehörighet. Rätta registrering, kund och utkast samt risken för felaktigt bokförd delbetalning. Kör sedan hela försäljningskedjan utan förinlagda utkast.
2. Stäm av rapporturval, kontosummor, register och seriefilter mot databasen. Rätta kvitto, utlägg, bank och mobilnavigering. Följ upp dubbla anställda, omsparning av bokslut, periodlänkar och fel vid saknat deklarationsunderlag.
3. Mät byråarbete och export på nytt efter optimering. Slutför återstående roller, enheter och externa kedjor i testmiljö. Följ upp övriga schema-, gränssnitts- och testavvikelser.

De tre omgångarna använder samma produktversion. Byggena, enhetsproven och PostgreSQL-sviten nedan är resultaten från grundprovet. Fördjupningen tillförde [319 kontroller](underlag/fordjupning.tsv), 15 sidprov, inloggad belastning och en andra återläsning. Gränssnittsprovet tillförde 461 riktade steg, en separat inventering och jämförelser av export och bank mot SQL. Projektets produktkod och skarpa data är oförändrade.

## Grundprovet före fördjupningen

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

## Grundprovets omfattning

[Sidregister](underlag/sidor.tsv) · [Webbprov](underlag/webb.tsv) · [API-prov](underlag/floden.tsv) · [Sökning](underlag/sokning.tsv) · [Testfiler](underlag/tester.tsv) · [Tillgänglighet](underlag/tillganglighet.tsv) · [Databasskillnader](underlag/schemaavvikelser.tsv)

- **Inventerat.** 496 route-filer, varav 481 under /api, med [636 exporterade HTTP-metoder](underlag/metoder.tsv), [26 serveråtgärder](underlag/serveratgarder.tsv), [3 130 möjliga interaktiva kodställen](underlag/kontroller.tsv), [3 381 anropsställen](underlag/anrop.tsv) och [494 migrationer](underlag/migrationer.tsv). OpenAPI 3.1 matchade 123/123 metoder och vägar för v1, exklusive själva specifikationen. Nyttolaster återstår att jämföra. 19 metoder har egna riktade prov i flödestabellen. Övriga kan förekomma i enhetstest eller sidbesök. Inventering är ingen körningsgaranti.
- **Automatisering.** 16 scheman i Vercel har motsvarande rutt. Den sjuttonde cron-rutten hör till ett inaktivt push-tillägg. Ett separat databasjobb för förfallna leverantörsfakturor fanns. Jobben kördes inte skarpt.
- **Visningsprov.** Chromium, Firefox och WebKit provades på 26 publika adresser i tre bredder. Inloggade prov använder Chromium, främst dator samt utvalda mobilvyer. PASS avser den enskilda mätningen. Underanrop med 400 och tillgänglighetsträffar särredovisas även vid öppnad sida. BLOCKED omfattar avsiktliga omdirigeringar och externa dokumentationslänkar. Vid grundprovet saknade 15 mallar körning och ytterligare 31 godkänd visning. Den senare [sidtabellen](underlag/sidprov.tsv) täcker alla 151. En grön sida innebär inte att formulär, lagring och nästa steg fungerar.
- **Återstår.** Det anslutna Supabase-utbudet innehöll inte Nordklarts projekt. Tidigare uppgifter i projektminnet bekräftar inte dagens schema. BankID, externa betalningar, dokumentlagring, e-post, myndighetskvittens och övriga leverantörskedjor kräver testmiljöer. Blandad inloggad last med flera arbetsuppgifter, samtliga roller, kontroller och varianter återstår. Inga verkliga transaktioner, utskick eller inlämningar har beställts.
- **Ändringsgräns.** Det här arbetet omfattar rapport, lokala testverktyg, syntetiska testdata och projektminne på grenen `audit/nordklart-floden-1b1bee5`. Produktkod, publicering och produktionsdata är oförändrade.

## Villkor för att godkänna granskningen

Avstäm produktionsschemat skrivskyddat. Kräv godkända omtester av samtliga P0- och P1-fynd i [grundprovet](fynd.md), [fördjupningen](fortsatt.md) och [gränssnittsprovet](granssnitt.md), verifiera aktiva avvikelser i F05 och dokumentera kvarvarande risker med ansvarig och datum. Kör varje återstående steg i [flödesmatrisen](matris.md) med facit och bevis. Följ företag, period, belopp och spår genom hela kedjan. Mät prestanda under representativ last och genomför återställningsprov inklusive filer. Redovisa blockerade steg separat även efter rättning.
