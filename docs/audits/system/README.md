# Nordklart · Systemgranskning

[Genomförande, lokala omprov och öppna kontroller](plan-status.md)

**[Åtgärdsplan med 50 arbeten](plan.md)** · [Alla 317 poster](plan-fynd.md) · [Regler](plan-regler.md) · [Lön, moms och fakturor](plan-lon-moms.md) · [Bokslut](plan-bokslut.md) · [Årsredovisning](plan-arsredovisning.md)

**[Senaste systemgranskning och samlat register](helhet.md)** · 29 december 2026 · 317 poster, varav 78 P0. Börja här. [Knappar och länkar](hel-webb.md) · [Köp och bokslut](hel-kop.md) · [Fakturor och moms](hel-belopp.md) · [Lön och AGI](hel-lon.md) · [Ny läskontroll i drift](underlag/hel-drift.json)

**[Samlat register och nya fördjupningsprov](samlat.md)** · 279 poster inklusive 65 stoppande. Det äldre filtret i systemrapporten omfattar de ursprungliga 219. Den fullständiga listan finns i Nordklart-fynd.html och Nordklart-fynd.xlsx.

**26–27 december 2026 · Version 1b1bee5 · Tio lokala provomgångar och produktionskontroll**

**[Fördjupning om bokslut, årsredovisning och köp](arskontroll.md)** · [Köp](ars-kop.md) · [Skatter och bokslut](ars-bok.md) · [Digitala intyg](ars-digital.md)

[Produktionsdatabas och kod](produktion.md) · Alla 36 kontrollerade fält saknas även i drift. Alla 53 kontrollerade verifikationer balanserar.

**Avvakta med godkännande för skarp drift.** I testmiljön användes ett rensat konto på nytt i en lönefil för 14 000 kr. Ett ogiltigt konto blev tio nollor. Enter i en ny förmån raderade den tidigare förmånen och ändrade grundlönen från 24 000 till 24 700 kr. Stäm av personalkort, förmåner och mottagare innan berörda utbetalningar genomförs. Inga pengar har skickats i granskningen.

[Börja med tio prioriterade arbeten och godkännandekrav](atgarder.md) · [Nya fynd och omprov](tryck.md) · [Alla inventerade knappar](underlag/tryck-lage.tsv) · [Övriga reglage](underlag/tryck-falt.tsv)

**Kontrollera även avyttringarna.** I verktyget för inventarier blev en försäljning för `60000,00` bokförd med noll i försäljningspris och 48 000 kr i förlust. Med decimalpunkt blev priset 60 000 kr, momsen 12 000 kr och förlusten noll. Stäm av tidigare avyttringar mot faktura, betalning och momsunderlag. Se F217.

För 4–6 april visade resultaträkning, PDF och Excel 9 700 kr mot bokföringens 300 kr. Samma måltid gav antingen 72 eller 120 kr i momsavdrag beroende på hur kvittot delades upp. En importerad avgift på −14 380,55 kr blev en insättning på 380,55 kr.

Efter omöppning visade deklarationsunderlaget 20 000 kr mot bokförda 10 000 kr. Ingående balans blev ny moms. En såld faktura kunde betalas igen. Ett omkört jobb gav tre påminnelser med sammanlagt 180 kr i avgifter samma dag.

Betalfilen för en justerad lön innehöll 200 kr mer än bokföringen och AGI-filen. Rättning av två betalningar lämnade en differens på 875 kr i kundreskontran. En misslyckad SIE-import fick status lyckad. Kostnader och intäkter hamnade i fel period. Skattefrister försvann vid en inställningsändring.

Ett utkast gick att bokföra utanför räkenskapsåret. SIE visade 1 800 kr på ett konto med 900 kr. Vid omsparning av en deklaration blev 125 kr i skattejustering 250 kr även i SRU-filen. I labbet gav bankrader på 127 742 kr bokningar på 255 484 kr. En borttagen leverantörsfaktura lämnade en skuld på 200 kr. CSV-import dolde en differens på 54 öre. Ett nytt lagervärde skrevs över av ett äldre försök. Fyra registerfiler i det fullständiga arkivet innehöll fel. Även tidigare fel i lön, registrering, kund, fakturautkast och delbetalning är öppna.

[Klick och bokföring F163–192](knappar.md) · [Leverans och avstämning F125–162](leverans.md) · [Kundarbete och perioder F99–124](kundarbete.md) · [Registrering och bokslut F71–98](bokslut.md) · [Bokföring och betalningar F46–70](bokningar.md) · [Lön, flöden och API F27–45](integration.md) · [Knappar och flöden F18–26](granssnitt.md) · [Fördjupning F10–17](fortsatt.md) · [Sök i resultat](underlag/index.html) · [Grundfynd F01–09](fynd.md) · [37 områden och nio kedjor](matris.md) · [Databas](databas.md) · [Prestanda](prestanda.md) · [Kör om testerna](../../../tests/audit/README.md)

## Resultat efter tio provomgångar

De 219 tidigare numrerade fynden omfattar 47 med prioritet P0, 129 med P1, 42 med P2 och en separat utredningsfråga om SRU. Antalet inkluderar återkommande grundorsaker i olika flöden, risker och hinder för verifiering.

| Område | Vad vi vet | Kvar att verifiera |
|---|---|---|
| [Knappar och löneunderlag](underlag/tryck-prov.tsv) | 2 381 steg i 23 serier gav 2 114 godkända, 221 avvikelser och 46 blockerade försök. Omproven finns med som egna steg. 100 172 bokförda och vända verifikationer balanserade trots fel i belopp. | [F193–219](tryck.md) med 27 nya fynd. Kontrollera lönefil, förmåner och bokförda avyttringar före användning. [SQL efter prov](underlag/tryck-kontroll.txt). |
| [1 801 knappförekomster](underlag/tryck-lage.tsv) | 501 med tidigare underlag. För 1 300 uppföljningar blev senaste provet 752 klick, 267 dialoger, 216 inaktiva lägen, 52 visningar och 13 simuleringar. 25 avvikelser i dessa steg. | Följ varje bekräftelse till slutligt resultat. Filer, SQL och följdsteg kan avvika även efter ett fungerande klick. [Tolv skillnader mellan inventeringarna](underlag/tryck-skillnad.tsv). |
| [Övriga reglage](underlag/tryck-falt.tsv) | 302 av 306 klarade det sista enskilda provet. Jämkning återaktiverades och momsmenyn öppnades utan alternativ. [110 utan avläst namn](underlag/tryck-namn.tsv). | Prova fler val, riktiga tangentbord och skärmläsare. [Tab i formulär](underlag/tryck-tab.tsv) nådde 388 fält, varav 62 utan namn. [Länkarna](underlag/tryck-lankar.tsv) är grupperade per mål. |
| [Effektivitet](prestanda.md) | Kund-, artikel- och leverantörslistorna stannade vid 1 000 rader. [Separat SQL-prov](underlag/tryck-register.tsv) hämtade alla rader på 25 sidor per register. Översikten efterfrågar samma ingående saldo två gånger. | Pröva begränsade frågor i appen. Jämför [periodfrågorna](underlag/tryck-period.tsv), [räknarna](underlag/tryck-oversikt.tsv) och [200 bolagsbyten](underlag/tryck-tider.tsv) med samma provdata och last. |
| [Klick och bokföring](underlag/knapp-prov.tsv) | 1 487 steg gav 1 322 godkända, 165 avvikelser och inga blockerade. Alla 100 176 bokförda och vända verifikationer balanserade. Fel i moms, konto, import och rapportperiod kvarstår. | [F163–192](knappar.md) med rättning och omprov. [Kontroll mot SQL](underlag/knapp-kontroll.txt). Kontrollera historiska belopp och exporter innan de används. |
| [Uppföljning per knapp](underlag/knapp-lage.tsv) | 324 förekomster med riktat underlag inklusive menyer, 177 med prov för radgruppen och 683 med prov i annat urval. | Läget efter nio omgångar. De 617 utan koppling och 683 i annat urval följdes upp i omgång tio. Läs [avgränsningarna](knappar.md). |
| [Menyprov per knapp](underlag/knapp-meny.tsv) | 216 av 216 prövade ingångar visade rätt bolag. Två sidfel på /settings/api. Samtliga åtta byten mellan arbetsytor gav rätt läge i SQL. Vid alla fyra mobilbyten låg menyn kvar. | 1 585 av de 1 801 inventerade knappförekomsterna ligger utanför just detta menyprov. Flera har separata kontroller. Följ upp effekten för varje återstående handling. |
| [Leverans och avstämning](underlag/leverans-prov.tsv) | 874 steg gav 705 godkända, 167 avvikelser och två blockerade. 46 avvikelser hade ett svar i 2xx-serien. Alla 17 jobbrutter fick lokala svar. I ett löneprov gav fyra godkända PDF-svar bara tre besked i ZIP-filen. | [F125–162](leverans.md) med rättningsförslag och [avstämning av två testkopior](underlag/leverans-kontroll.txt). Kontrollera finansiering, påminnelser, deklarationer, lön och meddelanden med rätt tjänsteversioner. |
| [Kundarbete och perioder](underlag/extra-prov.tsv) | 1 147 nya steg gav 986 godkända, 158 avvikelser och 3 blockerade. Alla 100 235 bokförda och vända verifikationer balanserade trots fel i reskontra, periodisering och skatteunderlag. | [F99–124](kundarbete.md) med rättningsförslag och [SQL efter prov](underlag/extra-kontroll.txt). Kontrollera varje berört flöde från början med normala underlag efter rättning. |
| [Bolagsbyten](underlag/extra-tider.tsv) | 200 av 200 centrerade tryck och klick gav rätt bolag i vyn och SQL. På mobil gick ingen av 100 knappar att nå genom vanlig svepning. P95 för byte var 5,10 s på mobil och 4,41 s på dator. | Rätta mobilbredden, granska alla arbetsytor och prova på riktiga enheter. |
| [Registrering och bokslut](underlag/ar-prov.tsv) | 1 102 steg gav 950 godkända, 149 avvikelser och 3 blockerade. Tre bokförda poster låg utanför sina räkenskapsår. Även en anställning från v1 blockerade AGI. | [F71–98](bokslut.md) visar exakta prov, belopp, kodställen och omtest. [SQL efter prov](underlag/ar-kontroll.txt) omfattar alla testbolag i den nya kopian. |
| [Bokföring och betalningar](underlag/flode-prov.tsv) | 823 steg gav 653 godkända, 164 avvikelser och 6 blockerade. Alla 100 229 bokförda och vända verifikationer i testbolaget balanserade trots dubbelbokning och saknade underlag. | [F46–70](bokningar.md) beskriver hur varje fel uppstår, hur det kan rättas och vad som behöver provas igen. |
| [Blandad byrålast](underlag/flode-last.tsv) | 415 av 415 svar hade förväntat innehåll. Vid 250 användare låg p95 på 9,21–9,25 s för fyra listor och 15,78 s för kundbolagen. | Mät samma uppgifter med upprepade läsningar och samtidiga skrivningar. |
| [Lön och integrationer](underlag/fort-prov.tsv) | 791 steg gav 709 godkända, 77 avvikelser och 5 blockerade. Grundlön 21 000 kr och en karensrad på −775,38 kr gav 19 449,24 kr i stället för 20 224,62 kr. | [F27–45](integration.md) omfattar även raderad tid, inaktuella förmåner, kalender, underlag och bankmatchning i EUR. |
| [Integrations-API](underlag/fort-kontrakt.tsv) | Bolagslista och kunddata ger 500. Spara efter förhandsvisning kan ge 200 utan ny post. 31 av 31 fullständiga JSON-svar med kontrollerande schema avvek. | Kontrollera klientens verkliga svar och SQL efter sparande, omförsök och fel. |
| [Knappar och flöden](underlag/ui-klick.tsv) | 461 riktade UI-steg gav 417 godkända, 42 avvikande och 2 blockerade. Huvudbokens export gav 16 konton i stället för ett. | Rätta exporten, utläggets förval, leverantörsformuläret och vägen till Bankgiro. [F18–26](granssnitt.md) beskriver omprov. |
| [Knappar före klick](underlag/fort-reglage.tsv) | 2 107 reglage i ett nytt urval. Därav 1 801 knappar. I [omprov](underlag/fort-omprov.tsv) gick samtliga 397 aktiva reglage att nå efter centrering. | [Knappar per vy](underlag/extra-knappar.tsv) jämför alla 352 mätningar. Bolagsbyte, bank och roller följdes upp separat. 163 tidigare hinder saknar entydig koppling till nya visningar. |
| [Visade reglage](underlag/ui-reglage.tsv) | 16 696 förekomster i 352 mätningar. Av 281 flik- och menyprov passerade 279. Båda FAQ-fallen gick igenom separat i den öppnade dialogen. | Följ varje relevant handling till sparat resultat. Menyer, listrader och samma vy på flera bredder räknas upprepade gånger. |
| [Sidmallar](underlag/sidprov.tsv) | 151 av 151 provade. 114 klarade minst en vanlig visning. | 37 saknar sådan visning. Omdirigeringar och felbilder redovisas separat. Alla lägen och hela kedjor återstår även på öppnade sidor. |
| [HTTP-metoder](underlag/tryck-metoder.tsv) | 598 av 636 har svar med minst en jämförelse. Här ingår även fel, avslag och nio lokala dokumentationsomdirigeringar. Inom v1 finns svar för 115 av 124. | [38 saknar egna svar](underlag/tryck-kvar.tsv). Verifiera slutresultat och sidoeffekter även för metoder som gav 2xx. |
| [Ekonomi](underlag/fordjupning.tsv) | Kontosumman 125 000 kr för 2025 skulle vara 12 500 000 kr. Tre register är ofullständiga. Serie B visas som tom. | Stäm av mot SQL även vid stora datamängder. Åtgärda F03–04 och F12. |
| [Tidigare återläsning](underlag/slutprov.txt) | 100 146 verifikationer inklusive vända poster och 300 426 rader. Alla 23 kontrollrader matchade efter återläsning. Fem appkontroller passerade på kopian. | Produktionsschema, externa filer och full återställning. |
| [Byrålast](underlag/byralast.tsv) | 250 av 250 kompletta svar i isolerat prov. Den 95:e percentilen var 39,66 sekunder. | Åtta ofullständiga svar med samtidig testtrafik. Testa blandat arbete i driftslik miljö. |

## Rättningsordning

1. Börja med [de tio prioriterade arbetena](atgarder.md). Kontrollera befintliga löneunderlag, betalningar, krav och deklarationer parallellt med rättning och omprov. Rätta [36 fältavvikelser](underlag/tryck-schema.tsv) enligt [produktionskontrollen](produktion.md).
2. Följ varje rättning genom [37 områden och nio kedjor](matris.md). Kontrollera särskilt fel som ger lyckad HTTP-kod, osparade ändringar, återgång till äldre data och omförsök. Prova användning med skärmläsare, fysiska enheter och skilda roller.
3. Mät [register, bolagsbyte och rapporter](prestanda.md) efter rättning med samma datamängder. Kontrollera återläsning inklusive dokument och verifiera externa kvittenser hos respektive testtjänst.

De tio omgångarna använder samma produktversion. Byggena, enhetsproven och PostgreSQL-sviten nedan är resultaten från grundprovet. Fördjupningen tillförde [319 kontroller](underlag/fordjupning.tsv), 15 sidprov, inloggad belastning och en andra återläsning. Gränssnittsprovet tillförde 461 riktade steg, en separat inventering och jämförelser av export och bank mot SQL. Fjärde omgången utökade [metodtäckningen](underlag/fort-metoder.tsv) med 161 metoder och lade till [kontroller före klick](underlag/fort-reglage.tsv) på två bredder. Femte omgången tillförde 50 tidigare omätta metoder, lager- och bankprov, ZIP-kontroll, blandad byrålast samt ny SQL-avstämning. Sjätte omgången tillförde 82 tidigare omätta metoder, däribland nio omdirigeringar, och följde flera räkenskapsår till deklarations- och rapportfiler. Sjunde omgången tillförde 41 metoder, innehållsprov i 17 rapportfiler och jämförelser för de 60 som tidigare bara hade [svar utan jämförelse](underlag/ar-metoder.tsv). Åttonde omgången tillförde 64 tidigare omätta metoder, 11 provserier och kontroll av båda databasernas bokföring. Nionde omgången tillförde tio tidigare omätta metoder, 15 provserier och en ny jämförelse mellan bokföring, rapporter och filer. Tionde omgången tillförde tre läsanrop i frånkopplat läge, omprov av reglage, fil- och SQL-kontroller samt mätningar av register och översikt. Projektets produktkod och skarpa data är oförändrade.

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
- **Automatisering.** 16 scheman i Vercel har motsvarande rutt. Den sjuttonde cron-rutten hör till ett inaktivt push-tillägg. Ett separat databasjobb för förfallna leverantörsfakturor fanns. Samtliga 17 jobbrutter provades lokalt. För flera externa anslutningar prövades enbart tomma köer. Jobben kördes inte skarpt.
- **Visningsprov.** Chromium, Firefox och WebKit provades på 26 publika adresser i tre bredder. Inloggade prov använder Chromium, främst dator samt utvalda mobilvyer. PASS avser den enskilda mätningen. Underanrop med 400 och tillgänglighetsträffar särredovisas även vid öppnad sida. BLOCKED omfattar avsiktliga omdirigeringar och externa dokumentationslänkar. Vid grundprovet saknade 15 mallar körning och ytterligare 31 godkänd visning. Den senare [sidtabellen](underlag/sidprov.tsv) täcker alla 151. En grön sida innebär inte att formulär, lagring och nästa steg fungerar.
- **Återstår.** Återläsning av en verklig säkerhetskopia återstår. BankID, externa betalningar, dokumentlagring, e-post, myndighetskvittens och övriga leverantörskedjor kräver testmiljöer. Blandad inloggad last med flera arbetsuppgifter, samtliga roller, kontroller och varianter återstår. Inga verkliga transaktioner, utskick eller inlämningar har beställts.
- **Ändringsgräns.** Det här arbetet omfattar rapport, lokala testverktyg, syntetiska testdata och projektminne på grenen `audit/nordklart-floden-1b1bee5`. Produktkod, publicering och produktionsdata är oförändrade.

## Villkor för att godkänna granskningen

Följ upp [migrationsavvikelsen](produktion.md). Kräv godkända omtester av samtliga P0- och P1-fynd i [grundprovet](fynd.md), [fördjupningen](fortsatt.md), [gränssnittsprovet](granssnitt.md), [löne- och integrationsproven](integration.md), [bokföringsproven](bokningar.md), [bokslutsproven](bokslut.md), [kund- och periodproven](kundarbete.md), [leveransproven](leverans.md), [knapp- och beloppsproven](knappar.md) och [omproven för knappar och lön](tryck.md). Verifiera aktiva avvikelser i F05 och dokumentera kvarvarande risker med ansvarig och datum. Kör varje återstående steg i [flödesmatrisen](matris.md) med facit och bevis. Följ företag, period, belopp och spår genom hela kedjan. Mät prestanda under representativ last och genomför återställningsprov inklusive filer. Redovisa blockerade steg separat även efter rättning.
