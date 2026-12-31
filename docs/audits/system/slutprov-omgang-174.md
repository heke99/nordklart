# Omgång 174 – faktura före kassabesked

31 december 2026 · Å1 · 3cf51707

## Vad som blev fel

[Valutakontrollen](slutprov-omgang-173.md) stoppade belopp i olika valutor. När både fakturan och kassan angav SEK kunde en redan betald faktura kopplas till en kassa för ett annat abonnemang. [Integrationsprovet](../../../tests/pg/stripe-checkout-activation.pg.test.ts) för Company Plus med tillägget API och webhooks fick HTTP 200 trots att fakturan angav ett annat abonnemang. Fyra separata insättningar med fel bolag, kund, abonnemang eller engångsköp accepterades också. Ett femte databasprov visade att ett motstridigt abonnemang kunde fyllas i efteråt.

## Rättning och omprov

[Migrering 612](../../../supabase/migrations/20261231183000_match_checkout_invoice_identity.sql) jämför de lagrade raderna för samma fakturareferens i båda leveransordningarna. Kända kopplingar måste stämma, och ett engångsköp får inte kopplas till en abonnemangsfaktura. Ett saknat abonnemangsnummer kan fortfarande kompletteras med rätt nummer. Två samtidiga besked för samma faktura delar databaslås. Tidigare rader ändras inte.

- Efter rättning fick det motstridiga kassabeskedet HTTP 500 och händelsen registrerades som misslyckad. Det ger möjlighet till omleverans. Ett kvarstående fel behöver stämmas av mot Stripes originaluppgifter.
- Reservationen förblev öppen och den redan mottagna fakturan bevarades. Ingen slutförd köphändelse eller tilläggsrad skapades. Grundabonnemanget var oförändrat och kontrollen av api.webhooks nekade åtkomst.
- [Databasproven](../../../tests/pg/stripe-lifecycle-matrix.pg.test.ts) avvisade alla fem avvikelser. Två parallellprov bekräftade att fakturan väntade på kassan och att fel valuta respektive fel abonnemang stoppades. Rätt besked accepterades därefter.

## Tidigare uppgifter och kvarstående prov

Den [skrivskyddade kontrollen](../../../tests/audit/stripe-invoice-links.sql) i Nordklarts anslutna Supabase-projekt den 31 december 2026 gav noll kassor med fakturareferens och noll rader i stripe_invoice_records. Det fanns därmed inga befintliga par att jämföra. Kontrollen ger inget besked om kassor utan fakturareferens.

Trafexa Nordic AB:s testkonto saknade fortfarande skatteregistrering, webhookmottagare och händelsedestination. Följ [direktprovet](slutprov-omgang-163.md) efter bekräftelse av säljarens registreringsland, giltighetsdatum och produktklassificering samt anslutning av en isolerad testinstallation. Testerna ovan använder simulerade händelser och lokal PostgreSQL. Ingen skarp betalning, inlämning eller produktionsändring har gjorts.

## Samlad verifiering

196 riktade PostgreSQL-prov godkända. Sju av dem kördes även separat. Migreringskontroll, typkontroll, ESLint, projektkontroller och funktionspolicy godkända.
