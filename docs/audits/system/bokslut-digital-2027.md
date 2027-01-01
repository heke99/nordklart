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
- K1-handlingen behålls med bokföringen. NE är en **bilaga till INK1**. B1–B16 och R1–R11 är beräkningsunderlag. Slutlig SRU-export är spärrad. Färdigställ R12–R48 och övriga tillämpliga uppgifter i en lämplig deklarationstjänst. Kontrollera bland annat privata poster, fonder, räntefördelning, föregående års avgifter, årets avdrag, sjukpenning, verksamhetstyp och personliga nedsättningar. Stäm av överföringen till INK1 före underskrift.

### Aktiebolag och Bolagsverket

- Fastställ först om K2 får användas för den aktuella perioden och verksamheten. Annars behövs normalt K3. Vid första tillämpning, kontrollera även övergångsregler och jämförelsetal. K3 i Nordklart är ett utkast som måste färdigställas externt.
- Kontrollera förvaltningsberättelse, resultat- och balansräkning, noter, resultatdisposition, jämförelsetal och eventuella ytterligare delar som kassaflödesanalys. Kontrollera revision och revisionsberättelse när tillämpligt. Alla styrelseledamöter och utsedd VD ska underteckna. Verifiera den faktiska styrelsen, behörigheter, tidpunkter och den undertecknade versionen.
- Årsstämma ska hållas inom sex månader efter räkenskapsårets utgång. Kopian av årsredovisningen med erforderliga handlingar ska ha kommit in inom en månad från fastställelsen. Kontrollera även sjumånadersgränsen för förseningsavgift. En styrelseledamot eller VD ska intyga fastställelsen, dagen och stämmans beslut om vinst eller förlust.
- Följ [Bolagsverkets vägledning](https://www.bolagsverket.se/foretag/aktiebolag/arsredovisning/lamna-in-arsredovisning). Digital inlämning kräver ett anslutet program. Kontrollera att rätt taxonomi och filversion accepteras, att fastställelseintyget undertecknas, att handlingarna tagits emot och att ärendet registreras. Spara kvittens. PDF eller lokalt genererad iXBRL räcker inte som bevis. Bolagsverkets tillägg är avstängt i standardkonfigurationen.

## Kontroller och kvarstående prov

- 111 PostgreSQL-prov i 11 testfiler kördes lokalt, inklusive en engångsköpare som utan abonnemang kunde registrera underlag och export med bibehållna varningar. I Chromium prövades bland annat valt företag och år, spärrad INK2 och NE-utkast.
- 236 riktade enhetstester för deklaration och import godkändes. Före rättningen gav 99 999,98 + 0,01 + 0,01 på tre intäktskonton 99 999 i INK2R. Efter rättningen visar fält 7410 och 7104 båda 100 000 kr och kontoraderna behåller ören.
- Produktionsregistrets 612 migrationsnamn och kontrollsummor stämde med källkoden. En separat läskontroll visade att samtliga 15 aktiva prisversioner på aktiva planer saknade Stripe-pris och produktens momskod, även engångsbokslut. Kassan avbryter då före betalning. Anslutningarna i denna granskning var i testläge.

| Område | Genomförd kontroll | Kvar |
| --- | --- | --- |
| Engångsköp och abonnemang | Periodbunden åtkomst, aktivering och bokslutsregler med syntetiska databasfall. Rapportvalet behåller företags- och periodval även vid hämtning och export. | Å1, komplett betalt testköp till separat webhook och databas, därefter omprov av återbetalning. Inga testpriser i produktion. |
| SIE och ingående balans | UTF-8 och äldre teckenkodning, fel företag, år, valuta, belopp, ofullständig verifikation och differenser. Separat CSV/XLSX-kontroll av decimaler och kolumner. Ingen utjämning av IB mot 2099. | Stäm av verkliga leverantörsfiler, kontomappning, ingående historik och äldre importer. |
| Beräkning | Öresgränser innan skatteunderlaget avrundas nedåt till tiotal, redan bokad skatt på 8910, ingående periodiseringsfond, egenavgiftsprognos och dubbelräkning. | Alternativa skattekonton, avvikande beskattningsår, förtida fondåterföring, skattereduktioner och individuella förhållanden kräver avstämning. |
| SRU | SKV 269, obligatoriska avsändaruppgifter, identitet, datum, fältkoder, tecken, heltal, sammanhängande blanketter, överskott och underskott. Återläsning av ZIP med kontroll av ISO 8859-1 och CRLF. Utkast sparas separat och blockerande kontroller finns kvar. | Officiell validering av just den verkliga filen. Ny granskning av fältregler före slutlig export från 2027P4. |
| Årsredovisning | Signatärroller, fastställelseintyg, PDF, iXBRL och webbläsarprov för K2 och K3. | Kontroll mot aktuell bolagsregistrering, taxonomi och ansluten programvara samt extern signering och kvittens. |

Inga kunders bokföring, betalningar eller myndighetsärenden användes i proven. Ingen ny databasändring krävs. Kontrollera och dokumentera eventuella rättelser av tidigare stängda år separat.

## Primärkällor

- [Bokföringslagen](https://data.riksdagen.se/dokument/sfs-1999-1078.html), särskilt 3, 5–7 kap. [Årsredovisningslagen](https://data.riksdagen.se/dokument/sfs-1995-1554.html), särskilt 2 kap. 1 och 7 §§, 3–6 kap. och 8 kap. 3 och 6 §§. [Aktiebolagslagen](https://data.riksdagen.se/dokument/sfs-2005-551.html), 7 kap. 10–11 §§.
- [Bokföringsnämndens utgåvor](https://www.bfn.se/redovisningsregler/vagledningar/k-regelverk/) med [K1 för enskilda](https://www.bfn.se/wp-content/uploads/vl06-1-k1enskilda-kons2026.pdf), [K2](https://www.bfn.se/wp-content/uploads/vl16-10-k2-kons-2026.pdf) och [K3](https://www.bfn.se/wp-content/uploads/vl12-1-k3-kons2026.pdf). Utgå från räkenskapsårets början och kontrollera särskilda övergångsbestämmelser.
- [Inkomstskattelagen](https://data.riksdagen.se/dokument/sfs-1999-1229.html), 1 kap. 7 §, 30 kap. 6 a–7 §§ och 65 kap. 10 §. [Socialavgiftslagen](https://data.riksdagen.se/dokument/sfs-2000-980.html), 3 kap. 10, 12 och 14 §§. [Särskild löneskatt på vissa förvärvsinkomster](https://data.riksdagen.se/dokument/sfs-1990-659.html), 2 §. [Särskilt avdrag vid beräkning av egenavgifter](https://data.riksdagen.se/dokument/sfs-2023-748.html), 3 §.
- [Skatteverkets tekniska information om filöverföring](https://www.skatteverket.se/foretag/inkomstdeklaration/forredovisningsbyraer/tekniskinformationomfiloverforing.4.13948c0e18e810bfa0cca8.html) och [SKV 269 från 2026P4 med fältnamnstabeller](https://www.skatteverket.se/download/18.5fb2fa71a0b0adb74a564b/1794382662598/_Nyheter_from_beskattningsperiod_2026P4.zip).
