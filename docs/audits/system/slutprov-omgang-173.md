# Omgång 173 – fakturavaluta och moms

31 december 2026 · Å1 och F17 · 112240a8

## Å1 · första fakturan och kassans valuta

Före rättning kunde samma faktura i EUR kopplas till en kassa i SEK. Båda [regressionstesterna](../../../tests/pg/stripe-lifecycle-matrix.pg.test.ts) visade felet, oavsett vilket besked som sparades först. [Migrering 611](../../../supabase/migrations/20261231182000_match_checkout_invoice_currency.sql) kontrollerar nu båda tabellerna vid registrering och vid ändring av fakturareferens eller valuta. Kontrollen gäller exakt samma faktura. Den jämför inte en senare förnyelse med en tidigare kassa.

Vid samtidiga besked låses fakturareferensen under transaktionen. I ett prov med två databasanslutningar väntade EUR-fakturan på den obekräftade kassan. Efter att SEK-kassan sparats avvisades EUR-fakturan. Ett korrekt besked i SEK kunde sedan sparas. Äldre rader har inte skrivits om. Stäm av eventuella tidigare avvikelser mot fakturaunderlaget innan driftsättning.

## Direkt beräkning i Stripe Tax

Den 31 december 2026 kl. 18.13 UTC anropades [Stripe Tax Calculations](https://docs.stripe.com/api/tax/calculations/create) i Trafexa Nordic AB:s testläge med en syntetisk svensk faktureringsadress i Stockholm, SEK och de 15 testprodukternas egna produktreferenser. En beräkning innehöll ett exemplar av varje pris utan provperiod. Kombinationen av alternativa abonnemang används bara för att kontrollera skatten per rad.

Alla 15 rader hade skattebeteendet exclusive, produktkod txcd_10103001 och skatteutfallet not_collecting för Sverige. Sammanlagt 14 061 kr och 0 kr i moms. Engångsköpet för 2 495 kr gav också 0 kr i moms. Kontrollera [resultatet](underlag/stripe-tax-173.tsv) med `python3 tests/audit/stripe-tax.py`. En utebliven uppbörd i testkontot fastställer inte vilken moms säljaren ska debitera.

## Lokalt prov med 25 procent moms

[Svenska kontrollbelopp och antaganden](slutprov-omgang-159.md) ligger till grund för [databasprovet](../../../tests/pg/stripe-checkout-activation.pg.test.ts). Den syntetiska engångsbetalningen omfattar 2 495 kr netto, 623,75 kr moms och 3 118,75 kr brutto. Bara den köpta perioden får åtkomst. Tidigare testfall utan moms finns kvar.

För vart och ett av åtta tillägg provas betald faktura före och efter kassans besked. En tidig faktura får inte ge åtkomst. Omleveranser ska ge en faktura och en händelse av varje väntad typ. Kontrollen jämför netto, moms och brutto i öre. Den tidigare kontrollen avrundade moms till hela kronor. Sex grundabonnemang har även prov för första fakturan efter provperioden.

## Kvar för Å1

Stripe Tax är aktivt men testkontot saknar skatteregistrering och händelsemottagare. Fyra tidigare genomförda testköp saknar moms och aktuell returlänk. Bekräfta säljarens registreringsland och giltighetsdatum samt produktklassificering mot avtalen. Genomför [direktprovet](slutprov-omgang-163.md) med ansluten testkassa, signerad leverans och retur till en isolerad app. Inga skarpa betalningar, inlämningar eller produktionsändringar har gjorts.

## F17 · vad räknaren kan visa

I [omgång 172](slutprov-omgang-172.md) redovisade databasen en återställning per utgående steg och noll på retur. I de 32 rena lässtegen var antalet noll. [Mätningen](../../../tests/audit/extended/agency-bursts.mjs) läser pg_stat_database för hela databasen, 1,2 sekunder efter läsarna. Den inväntar inte alla parallella skrivningar innan räknaren läses.

I ett separat PostgreSQL 17.12-prov gjordes en återställning före mätstart på en annan anslutning än den som läste statistiken. Under mätningen gjordes bara SELECT 1 och anslutningen stängdes. Efter 1,2 sekunder jämfördes räknaren. Värden före återställning, vid mätstart och vid slut blev 6/6/7, 7/7/8 och 8/8/9. Tidigare återställningar kan alltså synas först i nästa mätfönster. De två ursprungliga transaktionerna kan inte identifieras i efterhand med sparade räknare. De fyra bokningarna bekräftades före exportkonflikterna.

## Samlad verifiering

189 riktade PostgreSQL-prov godkända. Migreringskontroll, typkontroll, ESLint, projektkontroller, funktionspolicy och avstämning av 15 testpriser godkända.
