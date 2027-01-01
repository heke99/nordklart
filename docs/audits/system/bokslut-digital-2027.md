# Från bokföringsfil till deklaration och årsredovisning

Omprov den 1 januari 2027 mot main efter PR 32. Kontrollerna gäller valda svenska fall för aktiebolag och enskild firma. En godkänd lokal filkontroll bevisar varken materiell riktighet eller mottagande hos en myndighet.

## Vad kunden gör

1. Välj företag och räkenskapsår. Vid engångsköp ska just denna period vara betald och tillgänglig. Kontrollera även användarens behörighet. Pröva avbrutet, återbetalat och utgånget köp i separat testmiljö.
2. Spara originalfilen. Stäm av organisationsnummer, valuta, räkenskapsår, antal verifikationer, ingående och utgående balans samt årets resultat mot avsändarens rapporter. Rätta felet i källan vid en avvikelse. En differens är inte belägg för ett årsresultat.
3. Stäm av bank, reskontra, moms, löner, lager, anläggningar, periodiseringar, eget kapital och skatt. Dokumentera värderingar, periodiseringsfonder och justeringar. Kontrollera att resultatöverföringen förekommer en gång och att nästa års ingående balans stämmer mot föregående års utgående balans.
4. Välj **Bokslutsrapporter** för samma företag och år. Öppna **INK2** för aktiebolag eller **NE-underlag** för enskild firma. Efter omöppning, ändring eller ny bokslutsverifikation måste alla berörda underlag genereras och granskas igen.

### Aktiebolag och Skatteverket

- Jämför INK2R mot slutlig resultat- och balansräkning. Kontrollera INK2S, ej avdragsgilla kostnader, pensioner, skattemässiga avskrivningar, fonder, outnyttjade underskott och tillämpliga spärrar. Stäm av 1.1 och 1.2 separat. Beakta 4.14c även vid överskott. Kontrollera alla tilläggsblanketter, exempelvis N9, och eventuellt gåvounderlag för 1581 i deklarationsprogrammet. Nordklart fyller inte i alla tänkbara uppgifter.
- Granska exakt det paket som ska användas. Packa upp ZIP och överför **INFO.SRU** och **BLANKETTER.SRU** tillsammans med oförändrade namn i [Skatteverkets Filöverföring](https://www.skatteverket.se/filoverforing). Kontrollera först i myndighetens testtjänst. Använd aldrig en fil märkt UTKAST för inlämning.
- Läs alla meddelanden i mottagningskvittensen. Rätta avvisade uppgifter och kontrollera mottagen version. Behörig företrädare eller behörigt ombud ska därefter granska och skriva under deklarationen på Mina sidor. Spara kvittensen för den underskrivna versionen och kontrollera att inlämningen är klar.
- SKV 269 för 2026P4 anger 1 september–31 december 2026 som slutdatum för INK2-perioden. Testingången öppnade 15 december 2026. Produktionsingången för denna period öppnar 7 januari 2027. Öppningsdatumet är inte sista deklarationsdag. Kontrollera rätt datum per företag och period.

### Enskild firma

- En enskild näringsidkare som får använda förenklat årsbokslut enligt BFL 6 kap. 3 och 6 §§ kan följa K1. Kontrollera bland annat att nettoomsättningen normalt uppgår till högst tre miljoner kronor och att företaget inte är skyldigt att upprätta årsredovisning. Kontrollera tillämplig utgåva, värderingar, förenklingar, undertecknande och arkivering. Vid annat årsbokslut krävs separat bedömning.
- K1-handlingen behålls med bokföringen. NE är en **bilaga till INK1**. I bokslutsguiden är provberäkningen en lokal arbetskopia. Öppna den separata NE-bilagan efter stängning eller via Rapporter. Kontrollera företaget, året, intäkter, kostnader och eget kapital. Gör justeringarna i NE och spara. Bokföringen ändras inte av svaren.
- B1–B16 och R1–R11 hämtas ur bokföringen. För R12–R48 behövs bland annat tidigare NE, kapitalunderlag för räntefördelning och expansionsfond, fondår, beslut om avgifter och personliga avdrag. Välj rätt avgiftskategori. Ett beräknat tak bevisar inte avdragsrätten. Stäm av delägarfördelning, sjukpenning, uttag, insättningar och hänvisningar till INK1 innan du godkänner.
- För år som slutar 31 december 2025 eller 2026 går det att exportera granskad NE som INFO.SRU och BLANKETTER.SRU i ZIP. Utkast innehåller bara bokföringsdelen. Öppna eller ändrade bokslut, motstridiga underlag, ändrade avsändaruppgifter och ofullständiga svar spärrar slutlig export. Vid ny stängning krävs ny granskning. INK1, NEA, N8 och N12 ingår inte. Kontrollera särskilt fördelning vid avvikande period, fondövertaganden, specialbeslut och övriga bilagor.
- Fälten har jämförts med SKV 269 för 2026P4. Fält 8008 hör till 2025. Avdrag i R28 behöver underlag för aktuell kontotyp. För naturvårdskonto gäller bland annat avtal från 1 april 2026 om minst fem år, högst 90 procent av ersättningen och avdrag om minst 25 000 kronor i hela hundratal. Flera konton kräver separat bedömning.

### Aktiebolag och Bolagsverket

- Fastställ först om K2 får användas för den aktuella perioden och verksamheten. Annars behövs normalt K3. Vid första tillämpning, kontrollera även övergångsregler och jämförelsetal. K3 kan färdigställas som låst PDF för mindre fristående privata aktiebolag som tillämpar fortlevnadsprincipen, redovisar i kronor och använder anskaffningsvärde enligt kapitel 11. Koncerner, större bolag, likvidation och särskilda transaktioner utanför det angivna stödet behöver separat hantering.
- Spara K3-granskningen för året. Kontrollera ingångsbalans, eventuell övergång och lättnader, komponentindelning, uppskjuten skatt, ägande, kontrollbalansräkning och företagsspecifika redovisningsprinciper. Gör nödvändiga bokningar före stängningen. I juridisk person särredovisas ingen uppskjuten skatt på obeskattade reserver. Stäm av förändringen på 1370 och 2240 mot 8940. Utred avvikelser och oförklarade förändringar av eget kapital.
- Vid övergång används tidigare fastställda jämförelsetal utan omräkning för mindre företag med upplysning om bristande jämförbarhet. Kontrollera att lättnaden är tillämplig. Omräknade jämförelsetal och frivillig kassaflödesanalys ingår inte. Granska alla noter, anläggningar, flerårsöversikt och godkänd resultatdisposition. Blanketten för granskning ersätter inte styrelsens bedömning eller en lagstadgad revision.
- När kontroller, underskriftsuppgifter och beslut är kompletta kan den granskade versionen låsas. Den arkiverade K3-filen är en PDF. K3 saknar digital inlämningsfil. En låst version eller en registrerad underskriftsuppgift i Nordklart styrker inte i sig att en handling blivit rättsligt undertecknad, inlämnad eller registrerad.
- Kontrollera förvaltningsberättelse, resultat- och balansräkning, noter, resultatdisposition, jämförelsetal och eventuella ytterligare delar som kassaflödesanalys. Kontrollera revision och revisionsberättelse när tillämpligt. Alla styrelseledamöter och utsedd VD ska underteckna. Verifiera den faktiska styrelsen, behörigheter, tidpunkter och den undertecknade versionen.
- Årsstämma ska hållas inom sex månader efter räkenskapsårets utgång. Kopian av årsredovisningen med erforderliga handlingar ska ha kommit in inom en månad från fastställelsen. Kontrollera även sjumånadersgränsen för förseningsavgift. En styrelseledamot eller VD ska intyga fastställelsen, dagen och stämmans beslut om vinst eller förlust.
- Följ [Bolagsverkets vägledning](https://www.bolagsverket.se/foretag/aktiebolag/arsredovisning/lamna-in-arsredovisning). Digital inlämning kräver ett anslutet program. Kontrollera att rätt taxonomi och filversion accepteras, att fastställelseintyget undertecknas, att handlingarna tagits emot och att ärendet registreras. Spara kvittens. PDF eller lokalt genererad iXBRL räcker inte som bevis. Bolagsverkets tillägg är avstängt i standardkonfigurationen.

## Kontroller och kvarstående prov

### Uppföljning av NE och K3 den 1 januari 2027

- Migration 613 inför lagring och versionskontroll för NE samt K3-granskning och PDF-arkiv. Produktionsregistrets 613 filnamn och SHA-256-värden överensstämmer med manifestet. Databasfunktionerna för sparande, arkivering och kvitton matchar den lokalt provade versionen.
- 31 riktade PostgreSQL-prov med syntetiska företag omfattade bland annat engångsköp, samtidiga revisioner, öppet år, ändrat bokslut, K2, K3, arkivlås och kvitton. NE-API och komponenter provades även med simulerade svar, inklusive nekad åtkomst, ändrad period, fel på exportlogg och avbruten nedladdning. K3-PDF kontrollerades genom textextraktion. Ingen ansluten myndighetstjänst provades.
- Separat prov av syntetiska engångsköp i lokal PostgreSQL 17 via PostgREST med autentiserad databasroll. I mobilvyn för NE sparades ett utkast, laddades om, godkändes och exporterades via de faktiska API-funktionerna. Med 1 000 kr i resultat och 25 procents schablonavdrag lästes 750 kr i R47 ur BLANKETTER.SRU. Exportloggen visade två varningar och inga blockerande fel. Testet ersatte inloggning och HTTP-transport mellan webbläsaren och API-funktionerna.
- K3-provet gick från bokföring till PDF och låst arkiv med samma kontrollsumma. Skatten var 2 060 kr, årets resultat 7 940 kr och balansomslutningen 32 940 kr. Objektlagringen ersattes av lokal fil och registrerad databasbilaga. Underskriftsuppgifter simulerades. Inlämning var spärrad. Vid visuell granskning hamnade en notrubrik ensam på en sida. Rättningen provas med 42 noter, varav en är längre än en sida.

### Föregående granskning före migration 613

- 111 PostgreSQL-prov i 11 testfiler kördes lokalt, inklusive en engångsköpare som utan abonnemang kunde registrera underlag och export med bibehållna varningar. I Chromium prövades bland annat valt företag och år, spärrad INK2 och NE-utkast.
- 236 riktade enhetstester för deklaration och import godkändes. Före rättningen gav 99 999,98 + 0,01 + 0,01 på tre intäktskonton 99 999 i INK2R. Efter rättningen visar fält 7410 och 7104 båda 100 000 kr och kontoraderna behåller ören.
- Produktionsregistrets 612 migrationsnamn och kontrollsummor stämde med källkoden. En separat läskontroll visade att samtliga 15 aktiva prisversioner på aktiva planer saknade Stripe-pris och produktens momskod, även engångsbokslut. Kassan avbryter då före betalning. Anslutningarna i denna granskning var i testläge.

| Område | Genomförd kontroll | Kvar |
| --- | --- | --- |
| Engångsköp och abonnemang | Periodbunden åtkomst, aktivering och bokslutsregler med syntetiska databasfall. Rapportvalet behåller företags- och periodval även vid hämtning och export. | Å1, komplett betalt testköp till separat webhook och databas, därefter omprov av återbetalning. Inga testpriser i produktion. |
| SIE och ingående balans | UTF-8 och äldre teckenkodning, fel företag, år, valuta, belopp, ofullständig verifikation och differenser. Separat CSV/XLSX-kontroll av decimaler och kolumner. Ingen utjämning av IB mot 2099. | Stäm av verkliga leverantörsfiler, kontomappning, ingående historik och äldre importer. |
| Beräkning | Öresgränser innan skatteunderlaget avrundas nedåt till tiotal, redan bokad skatt på 8910, ingående periodiseringsfond, egenavgiftsprognos och dubbelräkning. | Alternativa skattekonton, avvikande beskattningsår, förtida fondåterföring, skattereduktioner och individuella förhållanden kräver avstämning. |
| SRU | SKV 269, obligatoriska avsändaruppgifter, identitet, datum, fältkoder, tecken, heltal, sammanhängande blanketter, överskott och underskott. Återläsning av ZIP med kontroll av ISO 8859-1 och CRLF. Utkast sparas separat och blockerande kontroller finns kvar. | Officiell validering av just den verkliga filen. Ny granskning av fältregler före slutlig export från 2027P4. |
| Årsredovisning | Signatärroller, fastställelseintyg, PDF och webbläsarprov för K2 och K3 samt iXBRL för K2. | Kontroll mot aktuell bolagsregistrering, taxonomi och ansluten programvara samt extern signering och kvittens. |

Inga kunders bokföring, betalningar eller myndighetsärenden användes i proven. Kontrollera och dokumentera eventuella rättelser av tidigare stängda år separat.

## Primärkällor

- [Bokföringslagen](https://data.riksdagen.se/dokument/sfs-1999-1078.html), särskilt 3, 5–7 kap. [Årsredovisningslagen](https://data.riksdagen.se/dokument/sfs-1995-1554.html), särskilt 2 kap. 1 och 7 §§, 3–6 kap. och 8 kap. 3 och 6 §§. [Aktiebolagslagen](https://data.riksdagen.se/dokument/sfs-2005-551.html), 7 kap. 10–11 §§.
- [Bokföringsnämndens utgåvor](https://www.bfn.se/redovisningsregler/vagledningar/k-regelverk/) med [K1 för enskilda](https://www.bfn.se/wp-content/uploads/vl06-1-k1enskilda-kons2026.pdf), [K2](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf) och [K3](https://www.bfn.se/wp-content/uploads/vl12-1-k3-kons2026.pdf). Utgå från räkenskapsårets början och kontrollera särskilda övergångsbestämmelser.
- [Inkomstskattelagen](https://data.riksdagen.se/dokument/sfs-1999-1229.html), 1 kap. 7 §, 30 kap. 6 a–7 §§ och 65 kap. 10 §. [Socialavgiftslagen](https://data.riksdagen.se/dokument/sfs-2000-980.html), 3 kap. 10, 12 och 14 §§. [Särskild löneskatt på vissa förvärvsinkomster](https://data.riksdagen.se/dokument/sfs-1990-659.html), 2 §. [Särskilt avdrag vid beräkning av egenavgifter](https://data.riksdagen.se/dokument/sfs-2023-748.html), 3 §.
- [Skatteverkets tekniska information om filöverföring](https://www.skatteverket.se/foretag/inkomstdeklaration/forredovisningsbyraer/tekniskinformationomfiloverforing.4.13948c0e18e810bfa0cca8.html) och [SKV 269 från 2026P4 med fältnamnstabeller](https://www.skatteverket.se/download/18.5fb2fa71a0b0adb74a564b/1794382662598/_Nyheter_from_beskattningsperiod_2026P4.zip).

- För NE tillkommer inkomstskattelagen 16, 21, 30, 32–34, 59 och 62 kap., inklusive övergångsreglerna i SFS 2026:114, samt 3 § [lagen om särskild löneskatt på pensionskostnader](https://data.riksdagen.se/dokument/sfs-1991-687.html).
- För K3 har särskilt punkterna 3.6–3.7, 3.10–3.11, 3.14, 6.3, 8.3, 17.23, 29.31–32, 29.37 och 35.1–7 och 35.31–33 kontrollerats, tillsammans med övergångsbestämmelserna i BFNAR 2025:3. Se även [tidigare K3-vägledning](https://www.bfn.se/wp-content/uploads/vl12-1-k3-kons2024.pdf) och ÅRL 3 kap. 5 §.
