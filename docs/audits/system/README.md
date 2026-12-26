# Nordklart · Systemgranskning

**26 december 2026 · Version 1b1bee5 · Sex provomgångar**

**Avvakta med godkännande för skarp drift.** Ett utkast gick att bokföra utanför räkenskapsåret. SIE visade 1 800 kr på ett konto med 900 kr. Vid omsparning av en deklaration blev 125 kr i skattejustering 250 kr även i SRU-filen. I labbet gav bankrader på 127 742 kr bokningar på 255 484 kr. En borttagen leverantörsfaktura lämnade en skuld på 200 kr. CSV-import dolde en differens på 54 öre. Ett nytt lagervärde skrevs över av ett äldre försök. Fyra registerfiler i det fullständiga arkivet innehöll fel. Även tidigare fel i lön, registrering, kund, fakturautkast och delbetalning är öppna. Produktionsdatabasen har ännu inte kunnat granskas.

[Registrering och bokslut F71–98](bokslut.md) · [Bokföring och betalningar F46–70](bokningar.md) · [Lön, flöden och API F27–45](integration.md) · [Knappar och flöden F18–26](granssnitt.md) · [Fördjupning F10–17](fortsatt.md) · [Sök i resultat](underlag/index.html) · [Grundfynd F01–09](fynd.md) · [37 områden och nio kedjor](matris.md) · [Databas](databas.md) · [Prestanda](prestanda.md) · [Kör om testerna](../../../tests/audit/README.md)

## Resultat efter sex provomgångar

De 98 numrerade fynden omfattar 22 med prioritet P0, 64 med P1, 11 med P2 och en separat utredningsfråga om SRU. Antalet inkluderar återkommande grundorsaker i olika flöden, risker och hinder för verifiering.

| Område | Vad vi vet | Kvar att verifiera |
|---|---|---|
| [Registrering och bokslut](underlag/ar-prov.tsv) | 1 102 nya steg gav 950 godkända, 149 avvikelser och 3 blockerade. Tre bokförda poster låg utanför sina räkenskapsår. Även en anställning från v1 blockerade AGI. | [F71–98](bokslut.md) visar exakta prov, belopp, kodställen och omtest. [SQL efter prov](underlag/ar-kontroll.txt) omfattar alla testbolag i den nya kopian. |
| [Bokföring och betalningar](underlag/flode-prov.tsv) | 823 steg gav 653 godkända, 164 avvikelser och 6 blockerade. Alla 100 229 bokförda och vända verifikationer i testbolaget balanserade trots dubbelbokning och saknade underlag. | [F46–70](bokningar.md) beskriver hur varje fel uppstår, hur det kan rättas och vad som behöver provas igen. |
| [Blandad byrålast](underlag/flode-last.tsv) | 415 av 415 svar hade förväntat innehåll. Vid 250 användare låg p95 på 9,21–9,25 s för fyra listor och 15,78 s för kundbolagen. | Mät samma uppgifter med upprepade läsningar och samtidiga skrivningar. |
| [Lön och integrationer](underlag/fort-prov.tsv) | 791 steg gav 709 godkända, 77 avvikelser och 5 blockerade. Grundlön 21 000 kr och en karensrad på −775,38 kr gav 19 449,24 kr i stället för 20 224,62 kr. | [F27–45](integration.md) omfattar även raderad tid, inaktuella förmåner, kalender, underlag och bankmatchning i EUR. |
| [Integrations-API](underlag/fort-kontrakt.tsv) | Bolagslista och kunddata ger 500. Spara efter förhandsvisning kan ge 200 utan ny post. 31 av 31 fullständiga JSON-svar med kontrollerande schema avvek. | Kontrollera klientens verkliga svar och SQL efter sparande, omförsök och fel. |
| [Knappar och flöden](underlag/ui-klick.tsv) | 461 riktade UI-steg gav 417 godkända, 42 avvikande och 2 blockerade. Huvudbokens export gav 16 konton i stället för ett. | Rätta exporten, utläggets förval, leverantörsformuläret och vägen till Bankgiro. [F18–26](granssnitt.md) beskriver omprov. |
| [Knappar före klick](underlag/fort-reglage.tsv) | 2 107 reglage i ett nytt urval. Därav 1 801 knappar. I [omprov](underlag/fort-omprov.tsv) gick samtliga 397 aktiva reglage att nå efter centrering. | 163 tidigare hinder saknar entydig matchning vid omprov. Kontrollera även att varje knapp ger rätt effekt. |
| [Visade reglage](underlag/ui-reglage.tsv) | 16 696 förekomster i 352 mätningar. Av 281 flik- och menyprov passerade 279. Båda FAQ-fallen gick igenom separat i den öppnade dialogen. | Följ varje relevant handling till sparat resultat. Menyer, listrader och samma vy på flera bredder räknas upprepade gånger. |
| [Sidmallar](underlag/sidprov.tsv) | 151 av 151 provade. 114 klarade minst en vanlig visning. | 37 saknar sådan visning. Omdirigeringar och felbilder redovisas separat. Alla lägen och hela kedjor återstår även på öppnade sidor. |
| [HTTP-metoder](underlag/ar-metoder.tsv) | 480 av 636 har dokumenterat svar i riktade prov. 420 jämfördes mot minst ett villkor. Nio nya dokumentationsvägar gav lokala omdirigeringar. | 156 saknar eget svar här och 60 har enbart svar. Kontrollera innehåll och sidoeffekter även för metoder med 2xx. |
| [Ekonomi](underlag/fordjupning.tsv) | Kontosumman 125 000 kr för 2025 skulle vara 12 500 000 kr. Tre register är ofullständiga. Serie B visas som tom. | Stäm av mot SQL även vid stora datamängder. Åtgärda F03–04 och F12. |
| [Tidigare återläsning](underlag/slutprov.txt) | 100 146 verifikationer inklusive vända poster och 300 426 rader. Alla 23 kontrollrader matchade efter återläsning. Fem appkontroller passerade på kopian. | Produktionsschema, externa filer och full återställning. |
| [Byrålast](underlag/byralast.tsv) | 250 av 250 kompletta svar i isolerat prov. Den 95:e percentilen var 39,66 sekunder. | Åtta ofullständiga svar med samtidig testtrafik. Testa blandat arbete i driftslik miljö. |

## Rättningsordning

1. Stoppa bokföring utanför perioden och kontrollera föregående års resultat. Rätta SIE, deklarationens omsparning, avvisade utdelningsbeslut och AGI för v1-anställda. Stoppa dubbelbokning och radering av bokfört underlag. Stäm av bank, reskontra, lager och importer mot original. Rätta inventariedatum och säkra komplett arkiv före radering. Rätta dubbla löneavdrag och förlorade timmar. Spärra granskning och godkännande av inaktuell lön. Kontrollera schema och driftskonfiguration med läsbehörighet. Rätta registrering, kund och utkast samt risken för felaktigt bokförd delbetalning. Kör sedan hela försäljningskedjan utan förinlagda utkast.
2. Kontrollera proforma, kvittenser, kontosummor efter storno och bevarade konteringsfält vid rättelser. Kontrollera API-avtal och att rätt poster sparas vid omförsök. Stäm av bankens valutabelopp, dokumentlänkar och skattehändelser. Stäm av rapporturval, kontosummor, register och seriefilter mot databasen. Rätta kvitto, utlägg, bank och mobilnavigering. Följ upp dubbla anställda, omsparning av bokslut, periodlänkar och fel vid saknat deklarationsunderlag.
3. Mät byråarbete och export på nytt efter optimering. Slutför återstående roller, enheter och externa kedjor i testmiljö. Följ upp övriga schema-, gränssnitts- och testavvikelser.

De sex omgångarna använder samma produktversion. Byggena, enhetsproven och PostgreSQL-sviten nedan är resultaten från grundprovet. Fördjupningen tillförde [319 kontroller](underlag/fordjupning.tsv), 15 sidprov, inloggad belastning och en andra återläsning. Gränssnittsprovet tillförde 461 riktade steg, en separat inventering och jämförelser av export och bank mot SQL. Fjärde omgången utökade [metodtäckningen](underlag/fort-metoder.tsv) med 161 metoder och lade till [kontroller före klick](underlag/fort-reglage.tsv) på två bredder. Femte omgången tillförde 50 tidigare omätta metoder, lager- och bankprov, ZIP-kontroll, blandad byrålast samt ny SQL-avstämning. Sjätte omgången tillförde 82 tidigare omätta metoder, däribland nio omdirigeringar, och följde flera räkenskapsår till deklarations- och rapportfiler. Projektets produktkod och skarpa data är oförändrade.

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

- **Inventerat.** 496 route-filer, varav 481 under /api, med [636 exporterade HTTP-metoder](underlag/metoder.tsv), [26 serveråtgärder](underlag/serveratgarder.tsv), [3 130 möjliga interaktiva kodställen](underlag/kontroller.tsv), [3 381 anropsställen](underlag/anrop.tsv) och [494 migrationer](underlag/migrationer.tsv). OpenAPI 3.1 matchade 123/123 metoder och vägar för v1, exklusive själva specifikationen. Jämförelsen av [50 faktiska svar](underlag/fort-kontrakt.tsv) genomfördes i fjärde omgången. 19 metoder har egna riktade prov i flödestabellen. Övriga kan förekomma i enhetstest eller sidbesök. Inventering är ingen körningsgaranti.
- **Automatisering.** 16 scheman i Vercel har motsvarande rutt. Den sjuttonde cron-rutten hör till ett inaktivt push-tillägg. Ett separat databasjobb för förfallna leverantörsfakturor fanns. Jobben kördes inte skarpt.
- **Visningsprov.** Chromium, Firefox och WebKit provades på 26 publika adresser i tre bredder. Inloggade prov använder Chromium, främst dator samt utvalda mobilvyer. PASS avser den enskilda mätningen. Underanrop med 400 och tillgänglighetsträffar särredovisas även vid öppnad sida. BLOCKED omfattar avsiktliga omdirigeringar och externa dokumentationslänkar. Vid grundprovet saknade 15 mallar körning och ytterligare 31 godkänd visning. Den senare [sidtabellen](underlag/sidprov.tsv) täcker alla 151. En grön sida innebär inte att formulär, lagring och nästa steg fungerar.
- **Återstår.** Det anslutna Supabase-utbudet innehöll inte Nordklarts projekt. Tidigare uppgifter i projektminnet bekräftar inte dagens schema. BankID, externa betalningar, dokumentlagring, e-post, myndighetskvittens och övriga leverantörskedjor kräver testmiljöer. Blandad inloggad last med flera arbetsuppgifter, samtliga roller, kontroller och varianter återstår. Inga verkliga transaktioner, utskick eller inlämningar har beställts.
- **Ändringsgräns.** Det här arbetet omfattar rapport, lokala testverktyg, syntetiska testdata och projektminne på grenen `audit/nordklart-floden-1b1bee5`. Produktkod, publicering och produktionsdata är oförändrade.

## Villkor för att godkänna granskningen

Avstäm produktionsschemat skrivskyddat. Kräv godkända omtester av samtliga P0- och P1-fynd i [grundprovet](fynd.md), [fördjupningen](fortsatt.md), [gränssnittsprovet](granssnitt.md), [löne- och integrationsproven](integration.md), [bokföringsproven](bokningar.md) och [bokslutsproven](bokslut.md), verifiera aktiva avvikelser i F05 och dokumentera kvarvarande risker med ansvarig och datum. Kör varje återstående steg i [flödesmatrisen](matris.md) med facit och bevis. Följ företag, period, belopp och spår genom hela kedjan. Mät prestanda under representativ last och genomför återställningsprov inklusive filer. Redovisa blockerade steg separat även efter rättning.
