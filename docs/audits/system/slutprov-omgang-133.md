# Provperiod, extra användare och avrundning i årsredovisningen

31 december 2026 · PR 31 · Å1, Å3 och Å4 förblir öppna.

## Å1 – från pris till uppsägning

En läsning av katalogen gav 15 aktiva planer. Alla saknade prisreferens och produktens skattekod i Supabase. Tre ytterligare aktiva versioner hörde till arkiverade planer. I Stripes testkonto kompletterades de sju tidigare priserna med åtta tillägg. Belopp, SEK, period och skattebeteende stämdes av. Produktkoden txcd_10103001 är ett testantagande. Testreferenser får aldrig användas i drift.

[Pris- och fakturaunderlaget](underlag/stripe-test-133.tsv) visar ören. Alla 14 månadspriser gav väntat belopp i förhandsvisningen. Alla sex basplaner gav dessutom noll att betala vid start med 14 dagars provtid. Streck markerar engångsköpet som prövades i [omgång 132](slutprov-omgang-132.md). Samtliga 20 beräkningar för en svensk testköpare gav complete och not_collecting. Stripe tog alltså inte ut någon moms. Det styrker inte säljarens klassificering, registrering eller rätt momsbelopp.

I en isolerad PostgreSQL-databas prövades alla 15 testreferenser via utkast och publicering. Åtta tillägg prövades även med syntetiska referenser. Funktioner och gränser bevarades. Alla tre transaktionerna rullades tillbaka. Prov finns i tests/audit/catalog-drafts.sql och catalog-addon-drafts.sql.

Två kassor skapades via Stripes test-API med syntetiska beställningar och genomfördes i webbläsare. Företag Start gav 0 kr på första fakturan och exakt 14 dagar till nästa period med pris 799 kr per månad. Extra bolagsanvändare blev aktiv för 79 kr. Båda abonnemangen avslutades i testkontot och uppsägningarna bekräftades. Tilläggsbetalningen i testläge återbetalades inte.

Första returen till den lokala appen visade ett kontrollfel. Den lokala webbappens databas saknade kolumnen base_replacement_review från migrering 580. Efter att testdatabasen uppdaterats visade både den omladdade returen och tilläggets retur korrekt väntan på bekräftelse. Webbprovet kördes på ee545363.

I tests/pg/duplicate-checkout-refunds.pg.test.ts återges sex avidentifierade händelser för 2026-07-29.dahlia med lokala signaturer, flyttade tider och simulerad Stripe-läsning. Webhooken anropar riktiga databasfunktioner. Båda skapandebeskeden kom före respektive kassabesked och kunde behandlas vid omleverans. Antalet platser gick från en till två, tillbaka till en och sedan försvann åtkomsten till bokföring. Dubbletter gav ingen ny rättighet.

Kassan startades utanför appen. Direktleverans till en isolerad installation och hela kedjan från köpknapp till aktivering återstår. Prova övriga fem grundabonnemang och sju tillägg i kassan. Kontrollera avtal och säljarens moms innan köpstoppet hävs.

## Å3 – omsättning för olika långa år

Formuläret och den nedladdade bedömningen förklarar nu hur användaren räknar om omsättningen till tolv månader. För sex månader fördubblas beloppet och för arton månader används två tredjedelar. För tolv månader används hela beloppet. Regelmotorn använder det redan omräknade värdet en gång.

Chromiumprovet framework-purchase-years.mjs gick från rött till grönt i åtta köp- och årsfall. Sex fält, 390 och 1 280 pixlar, exakt 3 000 000 kr och ett öre över gränsen ingick. Gränsvärdet bedömdes tillsammans med övriga villkor i testbolaget. Faktiskt regelval och revisionsplikt kräver respektive företags underlag.

## Å4 – samma tillgångsnot i PDF och iXBRL

Två tillgångar på 1 000,50 kr vardera visas som 1 001 kr var. Nu förklarar noten differensen −1 kr mot balansposten 2 001 kr. Vid 1 000,40 kr vardera blir differensen +1 kr. Förklaringen visas bara när både exakt belopp och avrundad balanspost stämmer. Det oavrundade underlaget följer med till kontrollen så att även en senare ändring på ett öre upptäcks.

Tre nya prov i amount-lines.test.ts föll före rättning och passerade efteråt. Texten i PDF kontrollerades med pdftotext mot genererad iXBRL. Bevara tidigare signerade original. Ny generering kan ändra dokumentets innehåll och kräver ny kontroll före eventuell signering och inlämning. Stäm av mot verkliga anläggningsregister och jämförelseår.

## Samlad verifiering

904 riktade enhetstester och 164 PostgreSQL-tester i tio sviter passerade. Delsviter räknas inte en gång till. Typkontroll, ESLint på ändrade filer, projektkontroller och lokalt migreringsregister med 586 filer godkända. Katalogproven gav 23 verifierade rader och tre återställda transaktioner. Inga skarpa betalningar, inlämningar eller produktionsändringar.
